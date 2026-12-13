import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  RotateCcw,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { useSipanda } from '../context/SipandaContext';
import { NavSectionId, PaymentMethod, TaxPaymentAllocation } from '../types';
import {
  formatDateId,
  formatOfficialName,
  formatPaymentMethodLabel,
  formatRupiah,
  getCurrentMonthNumber,
  MONTH_NAMES_ID,
} from '../utils/formatters';
import {
  getActivePagu,
  isValidBudgetRealizationTx,
  mapPaymentMethodToSpjBucket,
  resolveTaxPaymentMethodSplits,
  resolveTaxWithholdingPaymentMethod,
} from '../utils/reportEngine';
import { SearchableSelect } from './SearchableSelect';

type TaxPaymentFilterOption = 'ALL' | 'LS_GAJI' | 'LS_BARANG_JASA' | 'UP_GU_TU' | 'UP' | 'GU' | 'TU';

const MONITORED_PAYMENT_METHODS: { method: PaymentMethod; label: string; spjGroup: string }[] = [
  { method: 'LS_GAJI', label: 'LS Gaji', spjGroup: 'SPJ - LS Gaji' },
  { method: 'LS_BARANG_JASA', label: 'LS Barang & Jasa', spjGroup: 'SPJ - LS Barang & Jasa' },
  { method: 'UP', label: 'UP (Uang Persediaan)', spjGroup: 'SPJ - UP/GU/TU' },
  { method: 'GU', label: 'GU (Ganti Uang)', spjGroup: 'SPJ - UP/GU/TU' },
  { method: 'TU', label: 'TU (Tambah Uang)', spjGroup: 'SPJ - UP/GU/TU' },
];

export const MonitoringViews: React.FC<{ section: NavSectionId }> = ({ section }) => {
  const {
    activeFiscalYear,
    scopedActivities,
    scopedSubActivities,
    scopedBudgetAccounts,
    scopedTransactions,
    scopedTransactionTaxes,
    scopedTaxPayments,
    transactions,
    transactionTaxes,
    taxPaymentAllocations,
    officials,
    taxTypes,
  } = useSipanda();

  const defaultMonth = getCurrentMonthNumber();
  const [monthLimit, setMonthLimit] = useState<number>(defaultMonth);
  const [subActivityFilter, setSubActivityFilter] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [paymentMethodFilter, setPaymentMethodFilter] = useState<TaxPaymentFilterOption>('ALL');
  const [collapsedKeys, setCollapsedKeys] = useState<Record<string, boolean>>({});

  const toggleCollapse = (key: string) =>
    setCollapsedKeys((prev) => ({ ...prev, [key]: !prev[key] }));

  const expandHierarchyLevel = (level: 'KEGIATAN' | 'SUB_KEGIATAN' | 'REKENING') => {
    if (level === 'REKENING') {
      setCollapsedKeys({});
      return;
    }
    const next: Record<string, boolean> = {};
    hierarchicalMonitoring.acts.forEach((actNode) => {
      next[actNode.key] = level === 'KEGIATAN';
      actNode.subs.forEach((subNode) => {
        next[subNode.key] = true;
      });
    });
    setCollapsedKeys(next);
  };

  const accountMonitoring = useMemo(() => {
    return [...scopedBudgetAccounts]
      .sort((a, b) => a.code.localeCompare(b.code))
      .filter((acc) => !subActivityFilter || acc.subActivityId === subActivityFilter)
      .map((acc) => {
        const sub = scopedSubActivities.find((s) => s.id === acc.subActivityId);
        const act = scopedActivities.find((a) => a.id === (sub?.activityId || acc.activityId));
        const pagu = getActivePagu(acc, activeFiscalYear);
        const real = scopedTransactions
          .filter(
            (t) =>
              t.budgetAccountId === acc.id &&
              isValidBudgetRealizationTx(t) &&
              t.month <= monthLimit,
          )
          .reduce((s, t) => s + t.grossAmount, 0);
        const remaining = pagu - real;
        const pct = pagu > 0 ? (real / pagu) * 100 : 0;
        const health =
          pagu === 0
            ? 'NO_PAGU'
            : remaining < 0
              ? 'OVER'
              : pct >= 85
                ? 'WARNING'
                : 'SAFE';
        return { acc, sub, act, pagu, real, remaining, pct, health };
      })
      .filter((r) => {
        if (statusFilter !== 'ALL' && r.health !== statusFilter) return false;
        if (!searchTerm.trim()) return true;
        const q = searchTerm.toLowerCase();
        return (
          r.acc.code.toLowerCase().includes(q) ||
          r.acc.name.toLowerCase().includes(q) ||
          (r.sub?.code || '').toLowerCase().includes(q) ||
          (r.sub?.name || '').toLowerCase().includes(q) ||
          (r.act?.code || '').toLowerCase().includes(q) ||
          (r.act?.name || '').toLowerCase().includes(q)
        );
      });
  }, [
    scopedBudgetAccounts,
    scopedSubActivities,
    scopedActivities,
    scopedTransactions,
    activeFiscalYear,
    monthLimit,
    subActivityFilter,
    searchTerm,
    statusFilter,
  ]);

  const hierarchicalMonitoring = useMemo(() => {
    type MonRow = (typeof accountMonitoring)[number];
    const subMap = new Map<
      string,
      {
        key: string;
        code: string;
        name: string;
        activityId: string;
        items: MonRow[];
        definitif: number;
        pagu: number;
        real: number;
        remaining: number;
        pct: number;
      }
    >();

    accountMonitoring.forEach((r) => {
      const subId = r.sub?.id || r.acc.subActivityId || 'unknown_sub';
      const existing = subMap.get(subId);
      if (existing) {
        existing.items.push(r);
      } else {
        subMap.set(subId, {
          key: `sub_${subId}`,
          code: r.sub?.code || '-',
          name: r.sub?.name || 'Sub Kegiatan Lainnya',
          activityId: r.sub?.activityId || r.acc.activityId || 'unknown_act',
          items: [r],
          definitif: 0,
          pagu: 0,
          real: 0,
          remaining: 0,
          pct: 0,
        });
      }
    });

    const actMap = new Map<
      string,
      {
        key: string;
        code: string;
        name: string;
        subs: ReturnType<typeof Array.from<typeof subMap extends Map<any, infer V> ? V : never>>;
        definitif: number;
        pagu: number;
        real: number;
        remaining: number;
        pct: number;
      }
    >();

    Array.from(subMap.values())
      .sort((a, b) => a.code.localeCompare(b.code))
      .forEach((subNode) => {
        subNode.items.sort((a, b) => a.acc.code.localeCompare(b.acc.code));
        subNode.definitif = subNode.items.reduce((s, x) => s + x.acc.definitiveAmount, 0);
        subNode.pagu = subNode.items.reduce((s, x) => s + x.pagu, 0);
        subNode.real = subNode.items.reduce((s, x) => s + x.real, 0);
        subNode.remaining = subNode.pagu - subNode.real;
        subNode.pct = subNode.pagu > 0 ? (subNode.real / subNode.pagu) * 100 : 0;

        const actObj = scopedActivities.find((a) => a.id === subNode.activityId);
        const actId = actObj?.id || subNode.activityId || 'unknown_act';
        const actNode = actMap.get(actId);
        if (actNode) {
          actNode.subs.push(subNode);
        } else {
          actMap.set(actId, {
            key: `act_${actId}`,
            code: actObj?.code || '-',
            name: actObj?.name || 'Kegiatan Lainnya',
            subs: [subNode],
            definitif: 0,
            pagu: 0,
            real: 0,
            remaining: 0,
            pct: 0,
          });
        }
      });

    const acts = Array.from(actMap.values())
      .sort((a, b) => a.code.localeCompare(b.code))
      .map((actNode) => {
        const definitif = actNode.subs.reduce((s, sub) => s + sub.definitif, 0);
        const pagu = actNode.subs.reduce((s, sub) => s + sub.pagu, 0);
        const real = actNode.subs.reduce((s, sub) => s + sub.real, 0);
        const remaining = pagu - real;
        const pct = pagu > 0 ? (real / pagu) * 100 : 0;
        return { ...actNode, definitif, pagu, real, remaining, pct };
      });

    const grandDefinitif = acts.reduce((s, a) => s + a.definitif, 0);
    const grandPagu = acts.reduce((s, a) => s + a.pagu, 0);
    const grandReal = acts.reduce((s, a) => s + a.real, 0);
    const grandRemaining = grandPagu - grandReal;
    const grandPct = grandPagu > 0 ? (grandReal / grandPagu) * 100 : 0;

    return { acts, grandDefinitif, grandPagu, grandReal, grandRemaining, grandPct };
  }, [accountMonitoring, scopedActivities]);

  const treasurerMonitoring = useMemo(() => {
    const treasurers = officials.filter((o) => o.officialType === 'BP' || o.officialType === 'BPP');
    return treasurers.map((tr) => {
      const subs = scopedSubActivities.filter((s) => s.treasurerOfficialId === tr.id);
      const subIds = new Set(subs.map((s) => s.id));
      const pagu = scopedBudgetAccounts
        .filter((a) => subIds.has(a.subActivityId))
        .reduce((s, a) => s + getActivePagu(a, activeFiscalYear), 0);
      const npd = scopedTransactions
        .filter((t) => subIds.has(t.subActivityId) && t.txKind === 'NPD_PENERIMAAN' && t.status !== 'DIBATALKAN' && t.month <= monthLimit)
        .reduce((s, t) => s + t.grossAmount, 0);
      const belanja = scopedTransactions
        .filter((t) => subIds.has(t.subActivityId) && isValidBudgetRealizationTx(t) && t.month <= monthLimit)
        .reduce((s, t) => s + t.grossAmount, 0);
      const taxWithheld = scopedTransactionTaxes
        .filter((tt) => subIds.has(tt.subActivityId) && tt.status === 'AKTIF' && tt.month <= monthLimit)
        .reduce((s, tt) => s + tt.taxAmount, 0);
      const taxPaid = scopedTaxPayments
        .filter((tp) => subIds.has(tp.subActivityId) && tp.status === 'AKTIF' && tp.month <= monthLimit)
        .reduce((s, tp) => s + tp.amount, 0);
      const kasBalance = npd + taxWithheld - (belanja + taxPaid);
      return {
        treasurer: tr,
        subCount: subs.length,
        pagu,
        npd,
        belanja,
        taxWithheld,
        taxPaid,
        taxDue: taxWithheld - taxPaid,
        kasBalance,
      };
    });
  }, [
    officials,
    scopedSubActivities,
    scopedBudgetAccounts,
    scopedTransactions,
    scopedTransactionTaxes,
    scopedTaxPayments,
    activeFiscalYear,
    monthLimit,
  ]);

  const realizationRows = useMemo(() => {
    return scopedTransactions
      .filter((t) => isValidBudgetRealizationTx(t) && t.month <= monthLimit && (!subActivityFilter || t.subActivityId === subActivityFilter))
      .filter((t) => {
        if (!searchTerm.trim()) return true;
        const q = searchTerm.toLowerCase();
        return (
          t.description.toLowerCase().includes(q) ||
          t.bkuNumber.toLowerCase().includes(q) ||
          t.recipientName.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.txDate.localeCompare(a.txDate));
  }, [scopedTransactions, monthLimit, subActivityFilter, searchTerm]);

  const taxLookup = useMemo(() => {
    const txById = new Map((transactions.length > 0 ? transactions : scopedTransactions).map((t) => [t.id, t]));
    const allTaxes = transactionTaxes.length > 0 ? transactionTaxes : scopedTransactionTaxes;
    const taxById = new Map(allTaxes.map((tt) => [tt.id, tt]));
    const allocationsByPaymentId = new Map<string, TaxPaymentAllocation[]>();
    taxPaymentAllocations.forEach((al) => {
      const list = allocationsByPaymentId.get(al.taxPaymentId) || [];
      list.push(al);
      allocationsByPaymentId.set(al.taxPaymentId, list);
    });
    return { txById, allTaxes, taxById, allocationsByPaymentId };
  }, [transactions, scopedTransactions, transactionTaxes, scopedTransactionTaxes, taxPaymentAllocations]);

  const matchesTaxPaymentFilter = (method: PaymentMethod): boolean => {
    if (paymentMethodFilter === 'ALL') return true;
    if (paymentMethodFilter === 'UP_GU_TU') {
      return method === 'UP' || method === 'GU' || method === 'TU' || method === 'NON_BELANJA';
    }
    return method === paymentMethodFilter;
  };

  const taxMonitoringByMethod = useMemo(() => {
    const withheldMap = new Map<PaymentMethod, number>();
    const paidMap = new Map<PaymentMethod, number>();

    scopedTransactionTaxes
      .filter((w) => w.status === 'AKTIF' && w.month <= monthLimit && (!subActivityFilter || w.subActivityId === subActivityFilter))
      .forEach((w) => {
        const method = resolveTaxWithholdingPaymentMethod(w, taxLookup.txById);
        withheldMap.set(method, (withheldMap.get(method) || 0) + w.taxAmount);
      });

    const claimedFallbackTaxIds = new Set<string>();
    scopedTaxPayments
      .filter((p) => p.status === 'AKTIF' && p.month <= monthLimit && (!subActivityFilter || p.subActivityId === subActivityFilter))
      .forEach((p) => {
        const splits = resolveTaxPaymentMethodSplits({
          payment: p,
          allocationsByPaymentId: taxLookup.allocationsByPaymentId,
          taxById: taxLookup.taxById,
          txById: taxLookup.txById,
          allTaxes: taxLookup.allTaxes,
          claimedFallbackTaxIds,
        });
        splits.forEach((s) => {
          paidMap.set(s.method, (paidMap.get(s.method) || 0) + s.amount);
        });
      });

    const rows = MONITORED_PAYMENT_METHODS.map((cfg) => {
      const withheld = withheldMap.get(cfg.method) || 0;
      const paid = paidMap.get(cfg.method) || 0;
      return {
        ...cfg,
        withheld,
        paid,
        due: withheld - paid,
      };
    });

    const totals = rows.reduce(
      (acc, r) => ({
        withheld: acc.withheld + r.withheld,
        paid: acc.paid + r.paid,
        due: acc.due + r.due,
      }),
      { withheld: 0, paid: 0, due: 0 },
    );

    return { rows, totals };
  }, [scopedTransactionTaxes, scopedTaxPayments, monthLimit, subActivityFilter, taxLookup]);

  const taxMonitoringByType = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return taxTypes
      .filter((tt) => tt.status === 'AKTIF')
      .filter((tt) => !q || tt.taxCode.toLowerCase().includes(q) || tt.taxName.toLowerCase().includes(q))
      .map((tt) => {
        const methodStats = new Map<PaymentMethod, { withheld: number; paid: number }>();

        scopedTransactionTaxes
          .filter(
            (w) =>
              w.status === 'AKTIF' &&
              w.month <= monthLimit &&
              (w.taxTypeId ? w.taxTypeId === tt.id : w.taxCode === tt.taxCode) &&
              (!subActivityFilter || w.subActivityId === subActivityFilter),
          )
          .forEach((w) => {
            const method = resolveTaxWithholdingPaymentMethod(w, taxLookup.txById);
            if (!matchesTaxPaymentFilter(method)) return;
            const cur = methodStats.get(method) || { withheld: 0, paid: 0 };
            cur.withheld += w.taxAmount;
            methodStats.set(method, cur);
          });

        const claimedFallbackTaxIds = new Set<string>();
        scopedTaxPayments
          .filter(
            (p) =>
              p.status === 'AKTIF' &&
              p.month <= monthLimit &&
              (p.taxTypeId ? p.taxTypeId === tt.id : p.taxCode === tt.taxCode) &&
              (!subActivityFilter || p.subActivityId === subActivityFilter),
          )
          .forEach((p) => {
            const splits = resolveTaxPaymentMethodSplits({
              payment: p,
              allocationsByPaymentId: taxLookup.allocationsByPaymentId,
              taxById: taxLookup.taxById,
              txById: taxLookup.txById,
              allTaxes: taxLookup.allTaxes,
              claimedFallbackTaxIds,
            });
            splits.forEach((s) => {
              if (!matchesTaxPaymentFilter(s.method)) return;
              const cur = methodStats.get(s.method) || { withheld: 0, paid: 0 };
              cur.paid += s.amount;
              methodStats.set(s.method, cur);
            });
          });

        const methodBreakdown = MONITORED_PAYMENT_METHODS.map((cfg) => {
          const stat = methodStats.get(cfg.method) || { withheld: 0, paid: 0 };
          return {
            method: cfg.method,
            label: cfg.label,
            spjGroup: cfg.spjGroup,
            withheld: stat.withheld,
            paid: stat.paid,
            due: stat.withheld - stat.paid,
          };
        }).filter((m) => m.withheld > 0 || m.paid > 0);

        const withheld = Array.from(methodStats.values()).reduce((s, v) => s + v.withheld, 0);
        const paid = Array.from(methodStats.values()).reduce((s, v) => s + v.paid, 0);

        return { taxType: tt, withheld, paid, due: withheld - paid, methodBreakdown };
      })
      .filter(
        (r) =>
          r.withheld > 0 ||
          r.paid > 0 ||
          (paymentMethodFilter === 'ALL' && ['PPN', 'PPh Pasal 21', 'PPh Pasal 22', 'PPh Pasal 23'].includes(r.taxType.taxName)),
      );
  }, [taxTypes, scopedTransactionTaxes, scopedTaxPayments, monthLimit, subActivityFilter, paymentMethodFilter, searchTerm, taxLookup]);

  const unpaidTaxItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return scopedTransactionTaxes
      .filter(
        (w) =>
          w.status === 'AKTIF' &&
          w.month <= monthLimit &&
          w.remainingAmount > 0 &&
          (!subActivityFilter || w.subActivityId === subActivityFilter),
      )
      .map((w) => {
        const paymentMethod = resolveTaxWithholdingPaymentMethod(w, taxLookup.txById);
        const spjBucket = mapPaymentMethodToSpjBucket(paymentMethod);
        return { ...w, paymentMethod, spjBucket };
      })
      .filter((w) => matchesTaxPaymentFilter(w.paymentMethod))
      .filter((w) => {
        if (!q) return true;
        return (
          w.taxName.toLowerCase().includes(q) ||
          w.taxCode.toLowerCase().includes(q) ||
          w.description.toLowerCase().includes(q) ||
          formatPaymentMethodLabel(w.paymentMethod).toLowerCase().includes(q)
        );
      });
  }, [scopedTransactionTaxes, monthLimit, subActivityFilter, paymentMethodFilter, searchTerm, taxLookup]);

  return (
    <div className="space-y-5">
      {/* Shared Filter Bar (Sticky) */}
      <div className="sticky-filter-bar bg-white border border-slate-200 rounded-xl p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Cari kegiatan, sub kegiatan, rekening, atau BKU..."
              className="w-full text-xs border border-slate-300 rounded-lg pl-9 pr-3 py-2 bg-white"
            />
          </div>
          <SearchableSelect
            value={subActivityFilter}
            onChange={(e) => setSubActivityFilter(e.target.value)}
            className="text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white max-w-xs"
          >
            <option value="">Semua Sub Kegiatan</option>
            {[...scopedSubActivities]
              .sort((a, b) => a.code.localeCompare(b.code))
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} - {s.name}
                </option>
              ))}
          </SearchableSelect>
          <SearchableSelect
            value={monthLimit}
            onChange={(e) => setMonthLimit(Number(e.target.value))}
            className="text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
          >
            {MONTH_NAMES_ID.map((m, i) => (
              <option key={m} value={i + 1}>
                s.d. {m} {activeFiscalYear?.year || 2026}
              </option>
            ))}
          </SearchableSelect>
          {(section === 'monitoring-anggaran' || section === 'monitoring-sisa-pagu') && (
            <SearchableSelect
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
            >
              <option value="ALL">Semua Status Pagu</option>
              <option value="SAFE">Aman (&lt; 85%)</option>
              <option value="WARNING">Mendekati Batas (&ge; 85%)</option>
              <option value="OVER">Melebihi Pagu (&gt; 100%)</option>
            </SearchableSelect>
          )}
          {section === 'monitoring-pajak' && (
            <SearchableSelect
              value={paymentMethodFilter}
              onChange={(e) => setPaymentMethodFilter(e.target.value as TaxPaymentFilterOption)}
              className="text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
            >
              <option value="ALL">Semua Metode Pembayaran</option>
              <option value="LS_GAJI">LS Gaji</option>
              <option value="LS_BARANG_JASA">LS Barang &amp; Jasa</option>
              <option value="UP_GU_TU">UP / GU / TU (Semua)</option>
              <option value="GU">GU (Ganti Uang)</option>
              <option value="UP">UP (Uang Persediaan)</option>
              <option value="TU">TU (Tambah Uang)</option>
            </SearchableSelect>
          )}
          {(subActivityFilter || searchTerm || statusFilter !== 'ALL' || paymentMethodFilter !== 'ALL' || monthLimit !== defaultMonth) && (
            <button
              type="button"
              onClick={() => {
                setSubActivityFilter('');
                setSearchTerm('');
                setStatusFilter('ALL');
                setPaymentMethodFilter('ALL');
                setMonthLimit(getCurrentMonthNumber());
              }}
              className="inline-flex items-center gap-1 text-xs px-3 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset
            </button>
          )}
        </div>
      </div>

      {/* 1 & 3. MONITORING ANGGARAN / SISA PAGU (HIERARKI KEGIATAN -> SUB KEGIATAN -> REKENING) */}
      {(section === 'monitoring-anggaran' || section === 'monitoring-sisa-pagu') && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#121516]">
                {section === 'monitoring-sisa-pagu'
                  ? 'Pengendalian Sisa Pagu Anggaran (Kegiatan → Sub Kegiatan → Rekening)'
                  : 'Monitoring Penyerapan Pagu Anggaran (Kegiatan → Sub Kegiatan → Rekening)'}
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Jumlah pada Sub Kegiatan adalah penjumlahan Rekening Belanja, dan jumlah pada Kegiatan adalah penjumlahan Sub Kegiatan.
              </p>
            </div>
            <div className="text-xs font-mono text-right">
              <span className="text-slate-500">Total Pagu Aktif: </span>
              <span className="font-bold text-[#1B4D35]">{formatRupiah(hierarchicalMonitoring.grandPagu)}</span>
              <span className="mx-2 text-slate-300">|</span>
              <span className="text-slate-500">Sisa: </span>
              <span className={`font-bold ${hierarchicalMonitoring.grandRemaining < 0 ? 'text-[#E05252]' : 'text-[#288C54]'}`}>
                {formatRupiah(hierarchicalMonitoring.grandRemaining)}
              </span>
            </div>
          </div>

          {hierarchicalMonitoring.acts.length > 0 && (() => {
            const acts = hierarchicalMonitoring.acts;
            const isKegiatanOnly = acts.every((a) => Boolean(collapsedKeys[a.key]));
            const isSubKegiatanLevel =
              !isKegiatanOnly &&
              acts.every((a) => !collapsedKeys[a.key] && a.subs.every((s) => Boolean(collapsedKeys[s.key])));
            const isRekeningLevel =
              acts.every((a) => !collapsedKeys[a.key] && a.subs.every((s) => !collapsedKeys[s.key]));

            return (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-slate-500 mr-1">
                    Tampilan Level:
                  </span>
                  <button
                    type="button"
                    onClick={() => expandHierarchyLevel('KEGIATAN')}
                    title="Tampilkan level Kegiatan saja"
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                      isKegiatanOnly
                        ? 'bg-[#1B4D35] border-[#1B4D35] text-white shadow-xs'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-[#288C54]/10 hover:border-[#288C54]/40 hover:text-[#1B4D35]'
                    }`}
                  >
                    <ChevronsDownUp className="w-3.5 h-3.5" />
                    Buka Kegiatan
                  </button>
                  <button
                    type="button"
                    onClick={() => expandHierarchyLevel('SUB_KEGIATAN')}
                    title="Tampilkan dari Kegiatan sampai Sub Kegiatan"
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                      isSubKegiatanLevel
                        ? 'bg-[#288C54] border-[#288C54] text-white shadow-xs'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-[#E6F4EC] hover:border-[#288C54]/40 hover:text-[#15462E]'
                    }`}
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                    Buka Sub Kegiatan
                  </button>
                  <button
                    type="button"
                    onClick={() => expandHierarchyLevel('REKENING')}
                    title="Tampilkan dari Kegiatan, Sub Kegiatan, sampai Rekening"
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                      isRekeningLevel
                        ? 'bg-[#15462E] border-[#15462E] text-[#E8F838] shadow-xs'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-emerald-50 hover:border-[#288C54]/40 hover:text-[#15462E]'
                    }`}
                  >
                    <ChevronsUpDown className="w-3.5 h-3.5" />
                    Buka Rekening
                  </button>
                </div>
                <span className="text-[11px] text-slate-400">
                  Klik baris atau panah untuk buka/tutup manual per item
                </span>
              </div>
            );
          })()}

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-[#1B4D35] text-white">
                  <th className="text-left py-2.5 px-3 font-semibold">Kegiatan / Sub Kegiatan / Rekening Belanja</th>
                  <th className="text-right py-2.5 px-3 font-semibold">Definitif</th>
                  <th className="text-right py-2.5 px-3 font-semibold">Pagu Aktif</th>
                  <th className="text-right py-2.5 px-3 font-semibold">Realisasi Bruto</th>
                  <th className="text-right py-2.5 px-3 font-semibold">Sisa Pagu</th>
                  <th className="text-left py-2.5 px-3 font-semibold w-40">Serapan</th>
                  <th className="text-left py-2.5 px-3 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {hierarchicalMonitoring.acts.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      Tidak ada data anggaran yang sesuai dengan filter.
                    </td>
                  </tr>
                ) : (
                  hierarchicalMonitoring.acts.map((actNode) => {
                    const actCollapsed = Boolean(collapsedKeys[actNode.key]);
                    return (
                      <React.Fragment key={actNode.key}>
                        {/* Level 1: KEGIATAN */}
                        <tr
                          onClick={() => toggleCollapse(actNode.key)}
                          className="bg-[#288C54]/12 hover:bg-[#288C54]/18 cursor-pointer border-t border-emerald-200"
                        >
                          <td className="py-2.5 px-3 font-bold text-[#1B4D35]">
                            <div className="flex items-start gap-2">
                              {actCollapsed ? (
                                <ChevronRight className="w-4 h-4 shrink-0 mt-0.5 text-[#1B4D35]" />
                              ) : (
                                <ChevronDown className="w-4 h-4 shrink-0 mt-0.5 text-[#1B4D35]" />
                              )}
                              <div>
                                <span className="inline-block text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#1B4D35] text-white mr-2">
                                  Kegiatan
                                </span>
                                <span className="font-mono">{actNode.code}</span> — {actNode.name}
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#1B4D35]">
                            {formatRupiah(actNode.definitif)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-[#1B4D35]">
                            {formatRupiah(actNode.pagu)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-[#288C54]">
                            {formatRupiah(actNode.real)}
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right font-mono tabular-nums font-bold ${
                              actNode.remaining < 0 ? 'text-[#E05252]' : 'text-[#1B4D35]'
                            }`}
                          >
                            {formatRupiah(actNode.remaining)}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-2">
                              <div className="flex-1 h-2 bg-white/80 rounded-full overflow-hidden border border-emerald-200">
                                <div
                                  className={`h-full rounded-full ${
                                    actNode.pct > 100
                                      ? 'bg-[#E05252]'
                                      : actNode.pct >= 85
                                        ? 'bg-amber-500'
                                        : 'bg-[#1B4D35]'
                                  }`}
                                  style={{ width: `${Math.min(100, actNode.pct)}%` }}
                                />
                              </div>
                              <span className="font-mono font-bold tabular-nums text-[11px] w-11 text-right text-[#1B4D35]">
                                {actNode.pct.toFixed(1)}%
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-[11px] font-semibold text-[#1B4D35]">
                            {actNode.subs.length} Sub Keg
                          </td>
                        </tr>

                        {/* Level 2: SUB KEGIATAN */}
                        {!actCollapsed &&
                          actNode.subs.map((subNode) => {
                            const subCollapsed = Boolean(collapsedKeys[subNode.key]);
                            return (
                              <React.Fragment key={subNode.key}>
                                <tr
                                  onClick={() => toggleCollapse(subNode.key)}
                                  className="bg-[#E6F4EC] hover:bg-[#d8eee2] cursor-pointer"
                                >
                                  <td className="py-2 px-3 pl-7 font-semibold text-[#15462E]">
                                    <div className="flex items-start gap-2">
                                      {subCollapsed ? (
                                        <ChevronRight className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#288C54]" />
                                      ) : (
                                        <ChevronDown className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#288C54]" />
                                      )}
                                      <div>
                                        <span className="inline-block text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#288C54] text-white mr-2">
                                          Sub Keg
                                        </span>
                                        <span className="font-mono">{subNode.code}</span> — {subNode.name}
                                      </div>
                                    </div>
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-700">
                                    {formatRupiah(subNode.definitif)}
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-[#15462E]">
                                    {formatRupiah(subNode.pagu)}
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-[#288C54]">
                                    {formatRupiah(subNode.real)}
                                  </td>
                                  <td
                                    className={`py-2 px-3 text-right font-mono tabular-nums font-bold ${
                                      subNode.remaining < 0 ? 'text-[#E05252]' : 'text-[#288C54]'
                                    }`}
                                  >
                                    {formatRupiah(subNode.remaining)}
                                  </td>
                                  <td className="py-2 px-3">
                                    <div className="flex items-center gap-2">
                                      <div className="flex-1 h-2 bg-white rounded-full overflow-hidden">
                                        <div
                                          className={`h-full rounded-full ${
                                            subNode.pct > 100
                                              ? 'bg-[#E05252]'
                                              : subNode.pct >= 85
                                                ? 'bg-amber-500'
                                                : 'bg-[#288C54]'
                                          }`}
                                          style={{ width: `${Math.min(100, subNode.pct)}%` }}
                                        />
                                      </div>
                                      <span className="font-mono font-semibold tabular-nums text-[11px] w-11 text-right text-[#15462E]">
                                        {subNode.pct.toFixed(1)}%
                                      </span>
                                    </div>
                                  </td>
                                  <td className="py-2 px-3 text-[11px] font-medium text-slate-600">
                                    {subNode.items.length} Rekening
                                  </td>
                                </tr>

                                {/* Level 3: REKENING */}
                                {!subCollapsed &&
                                  subNode.items.map((r) => (
                                    <tr key={r.acc.id} className="bg-white hover:bg-slate-50">
                                      <td className="py-2.5 px-3 pl-14">
                                        <span className="font-mono font-semibold text-[#288C54]">{r.acc.code}</span>
                                        <p className="text-[#212529] font-medium">{r.acc.name}</p>
                                      </td>
                                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                                        {formatRupiah(r.acc.definitiveAmount)}
                                      </td>
                                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                                        {formatRupiah(r.pagu)}
                                      </td>
                                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#288C54] font-semibold">
                                        {formatRupiah(r.real)}
                                      </td>
                                      <td
                                        className={`py-2.5 px-3 text-right font-mono tabular-nums font-bold ${
                                          r.remaining < 0 ? 'text-[#E05252]' : 'text-[#1B4D35]'
                                        }`}
                                      >
                                        {formatRupiah(r.remaining)}
                                      </td>
                                      <td className="py-2.5 px-3">
                                        <div className="flex items-center gap-2">
                                          <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                                            <div
                                              className={`h-full rounded-full ${
                                                r.pct > 100
                                                  ? 'bg-[#E05252]'
                                                  : r.pct >= 85
                                                    ? 'bg-amber-500'
                                                    : 'bg-[#38B27B]'
                                              }`}
                                              style={{ width: `${Math.min(100, r.pct)}%` }}
                                            />
                                          </div>
                                          <span className="font-mono tabular-nums text-[11px] w-11 text-right">
                                            {r.pct.toFixed(1)}%
                                          </span>
                                        </div>
                                      </td>
                                      <td className="py-2.5 px-3">
                                        {r.health === 'OVER' ? (
                                          <span className="inline-flex items-center gap-1 text-[#E05252] font-semibold">
                                            <ShieldAlert className="w-3.5 h-3.5" /> Melebihi Pagu
                                          </span>
                                        ) : r.health === 'WARNING' ? (
                                          <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
                                            <AlertTriangle className="w-3.5 h-3.5" /> Hampir Habis
                                          </span>
                                        ) : (
                                          <span className="inline-flex items-center gap-1 text-[#288C54] font-semibold">
                                            <CheckCircle2 className="w-3.5 h-3.5" /> Aman
                                          </span>
                                        )}
                                      </td>
                                    </tr>
                                  ))}
                              </React.Fragment>
                            );
                          })}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
              {hierarchicalMonitoring.acts.length > 0 && (
                <tfoot>
                  <tr className="bg-[#184231] text-white font-bold">
                    <td className="py-2.5 px-3">TOTAL KESELURUHAN ANGGARAN</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {formatRupiah(hierarchicalMonitoring.grandDefinitif)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {formatRupiah(hierarchicalMonitoring.grandPagu)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#E8F838]">
                      {formatRupiah(hierarchicalMonitoring.grandReal)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {formatRupiah(hierarchicalMonitoring.grandRemaining)}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-right">
                      {hierarchicalMonitoring.grandPct.toFixed(1)}%
                    </td>
                    <td />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      )}

      {/* 2. MONITORING REALISASI */}
      {section === 'monitoring-realisasi' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-[#121516]">
              Monitoring Realisasi Belanja (Prinsip Bruto)
            </h3>
            <span className="text-xs font-mono font-bold text-[#288C54]">
              Total: {formatRupiah(realizationRows.reduce((s, t) => s + t.grossAmount, 0))}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="text-left py-2.5 px-3 font-semibold">Tanggal / BKU</th>
                  <th className="text-left py-2.5 px-3 font-semibold">Uraian &amp; Penerima</th>
                  <th className="text-left py-2.5 px-3 font-semibold">Metode</th>
                  <th className="text-right py-2.5 px-3 font-semibold">Bruto (Realisasi)</th>
                  <th className="text-right py-2.5 px-3 font-semibold">Pajak Dipotong</th>
                  <th className="text-right py-2.5 px-3 font-semibold">Dibayar Bersih</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {realizationRows.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className="font-medium text-slate-900">{formatDateId(t.txDate)}</span>
                      <span className="block text-[10px] font-mono text-slate-500">{t.bkuNumber || t.txNumber}</span>
                    </td>
                    <td className="py-2.5 px-3">
                      <p className="text-slate-800">{t.description}</p>
                      <p className="text-[11px] text-slate-500">Penerima: {t.recipientName || '-'}</p>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">{formatPaymentMethodLabel(t.paymentMethod)}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#288C54]">
                      {formatRupiah(t.grossAmount)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700">
                      {formatRupiah(t.totalTaxAmount)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                      {formatRupiah(t.netAmount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4. MONITORING PER BENDAHARA */}
      {section === 'monitoring-bendahara' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-bold text-[#121516] mb-3">
            Monitoring Kinerja &amp; Posisi Kas Per Bendahara (BP / BPP)
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="text-left py-2.5 px-3 font-semibold">Bendahara</th>
                  <th className="text-right py-2.5 px-3 font-semibold">Sub Kegiatan</th>
                  <th className="text-right py-2.5 px-3 font-semibold">Total Pagu</th>
                  <th className="text-right py-2.5 px-3 font-semibold">NPD Diterima</th>
                  <th className="text-right py-2.5 px-3 font-semibold">Belanja Bruto</th>
                  <th className="text-right py-2.5 px-3 font-semibold">Pajak Belum Disetor</th>
                  <th className="text-right py-2.5 px-3 font-semibold">Sisa Kas BKU</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {treasurerMonitoring.map((r) => (
                  <tr key={r.treasurer.id}>
                    <td className="py-2.5 px-3">
                      <p className="font-semibold text-slate-900">{formatOfficialName(r.treasurer)}</p>
                      <p className="text-[11px] text-slate-500">
                        {r.treasurer.officialType} · NIP {r.treasurer.nip}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{r.subCount}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatRupiah(r.pagu)}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatRupiah(r.npd)}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#288C54]">
                      {formatRupiah(r.belanja)}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold ${
                        r.taxDue > 0 ? 'text-[#E05252]' : 'text-[#288C54]'
                      }`}
                    >
                      {formatRupiah(r.taxDue)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                      {formatRupiah(r.kasBalance)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 5. MONITORING PAJAK */}
      {section === 'monitoring-pajak' && (
        <div className="space-y-5">
          {/* Rekapitulasi Pajak Berdasarkan Metode Pembayaran */}
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h3 className="text-sm font-bold text-[#121516]">
                  Rekapitulasi Pengendalian Pajak Berdasarkan Metode Pembayaran
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Klasifikasi pajak mengikuti metode pembayaran transaksi pengeluaran. Klik baris untuk memfilter rincian di bawah.
                </p>
              </div>
              {paymentMethodFilter !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setPaymentMethodFilter('ALL')}
                  className="text-xs text-[#1B4D35] font-semibold hover:underline cursor-pointer"
                >
                  Tampilkan Semua Metode
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="text-left py-2.5 px-3 font-semibold">Metode Pembayaran</th>
                    <th className="text-left py-2.5 px-3 font-semibold">Kolom SPJ Fungsional</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Total Dipotong</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Total Disetor</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Saldo Belum Disetor</th>
                    <th className="text-left py-2.5 px-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {taxMonitoringByMethod.rows.map((r) => {
                    const isSelected = paymentMethodFilter === r.method;
                    return (
                      <tr
                        key={r.method}
                        onClick={() =>
                          setPaymentMethodFilter((prev) =>
                            prev === r.method ? 'ALL' : (r.method as TaxPaymentFilterOption),
                          )
                        }
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-[#E6F4EC]' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-2.5 px-3 font-semibold text-slate-900">{r.label}</td>
                        <td className="py-2.5 px-3 text-slate-600">{r.spjGroup}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {formatRupiah(r.withheld)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#288C54]">
                          {formatRupiah(r.paid)}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono tabular-nums font-bold ${
                            r.due > 0 ? 'text-[#E05252]' : 'text-[#1B4D35]'
                          }`}
                        >
                          {formatRupiah(r.due)}
                        </td>
                        <td className="py-2.5 px-3">
                          {r.withheld === 0 && r.paid === 0 ? (
                            <span className="text-slate-400">Belum Ada Pajak</span>
                          ) : r.due === 0 ? (
                            <span className="inline-flex items-center gap-1 text-[#288C54] font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Lunas
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[#E05252] font-semibold">
                              <AlertTriangle className="w-3.5 h-3.5" /> Menunggu Setor
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-200 bg-slate-50 font-bold text-slate-900">
                    <td colSpan={2} className="py-2.5 px-3">
                      TOTAL PAJAK KESELURUHAN
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {formatRupiah(taxMonitoringByMethod.totals.withheld)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#288C54]">
                      {formatRupiah(taxMonitoringByMethod.totals.paid)}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono tabular-nums ${
                        taxMonitoringByMethod.totals.due > 0 ? 'text-[#E05252]' : 'text-[#1B4D35]'
                      }`}
                    >
                      {formatRupiah(taxMonitoringByMethod.totals.due)}
                    </td>
                    <td className="py-2.5 px-3">
                      {taxMonitoringByMethod.totals.due === 0 ? (
                        <span className="inline-flex items-center gap-1 text-[#288C54]">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Lunas
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[#E05252]">
                          <AlertTriangle className="w-3.5 h-3.5" /> Menunggu Setor
                        </span>
                      )}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-sm font-bold text-[#121516]">
                Rekapitulasi Pengendalian Pajak Per Jenis
                {paymentMethodFilter !== 'ALL' && (
                  <span className="font-normal text-slate-500 ml-1.5">
                    (
                    {paymentMethodFilter === 'UP_GU_TU'
                      ? 'UP / GU / TU'
                      : formatPaymentMethodLabel(paymentMethodFilter as PaymentMethod)}
                    )
                  </span>
                )}
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="text-left py-2.5 px-3 font-semibold">Kode Pajak</th>
                    <th className="text-left py-2.5 px-3 font-semibold">Jenis Pajak &amp; Rincian Metode</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Total Dipotong</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Total Disetor</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Saldo Belum Disetor</th>
                    <th className="text-left py-2.5 px-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {taxMonitoringByType.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-slate-500">
                        Tidak ada data pajak untuk filter yang dipilih.
                      </td>
                    </tr>
                  ) : (
                    taxMonitoringByType.map((r) => (
                      <React.Fragment key={r.taxType.id}>
                        <tr className="bg-white">
                          <td className="py-2.5 px-3 font-mono text-slate-600">{r.taxType.taxCode}</td>
                          <td className="py-2.5 px-3 font-semibold text-slate-900">{r.taxType.taxName}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                            {formatRupiah(r.withheld)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#288C54]">
                            {formatRupiah(r.paid)}
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right font-mono tabular-nums font-bold ${
                              r.due > 0 ? 'text-[#E05252]' : 'text-[#1B4D35]'
                            }`}
                          >
                            {formatRupiah(r.due)}
                          </td>
                          <td className="py-2.5 px-3">
                            {r.due === 0 ? (
                              <span className="inline-flex items-center gap-1 text-[#288C54] font-semibold">
                                <CheckCircle2 className="w-3.5 h-3.5" /> Lunas
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[#E05252] font-semibold">
                                <AlertTriangle className="w-3.5 h-3.5" /> Menunggu Setor
                              </span>
                            )}
                          </td>
                        </tr>
                        {paymentMethodFilter === 'ALL' &&
                          r.methodBreakdown.map((mb) => (
                            <tr key={`${r.taxType.id}_${mb.method}`} className="bg-slate-50/70 text-[11px]">
                              <td className="py-1.5 px-3" />
                              <td className="py-1.5 px-3 pl-7 text-slate-600">
                                &#8627; {mb.label}{' '}
                                <span className="text-slate-400">({mb.spjGroup})</span>
                              </td>
                              <td className="py-1.5 px-3 text-right font-mono tabular-nums text-slate-700">
                                {formatRupiah(mb.withheld)}
                              </td>
                              <td className="py-1.5 px-3 text-right font-mono tabular-nums text-[#288C54]">
                                {formatRupiah(mb.paid)}
                              </td>
                              <td
                                className={`py-1.5 px-3 text-right font-mono tabular-nums font-semibold ${
                                  mb.due > 0 ? 'text-[#E05252]' : 'text-[#1B4D35]'
                                }`}
                              >
                                {formatRupiah(mb.due)}
                              </td>
                              <td className="py-1.5 px-3 text-slate-500">
                                {mb.due === 0 ? 'Lunas' : 'Menunggu Setor'}
                              </td>
                            </tr>
                          ))}
                      </React.Fragment>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <h3 className="text-sm font-bold text-slate-900 mb-3">
              Daftar Pemotongan Pajak Belum Lunas Disetor ({unpaidTaxItems.length})
            </h3>
            {unpaidTaxItems.length === 0 ? (
              <p className="text-xs text-emerald-700 py-4 font-medium">
                Seluruh pemotongan pajak hingga {MONTH_NAMES_ID[monthLimit - 1]} telah disetor lunas
                {paymentMethodFilter !== 'ALL' ? ' pada metode pembayaran terpilih' : ''}.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="text-left py-2 px-3 font-semibold">Tanggal Pungut</th>
                      <th className="text-left py-2 px-3 font-semibold">Jenis Pajak</th>
                      <th className="text-left py-2 px-3 font-semibold">Metode Pembayaran</th>
                      <th className="text-left py-2 px-3 font-semibold">Uraian</th>
                      <th className="text-right py-2 px-3 font-semibold">Dipotong</th>
                      <th className="text-right py-2 px-3 font-semibold">Sisa Kewajiban</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {unpaidTaxItems.map((u) => (
                      <tr key={u.id}>
                        <td className="py-2 px-3 whitespace-nowrap">{formatDateId(u.withholdingDate)}</td>
                        <td className="py-2 px-3 font-semibold">{u.taxName}</td>
                        <td className="py-2 px-3 whitespace-nowrap text-slate-700">
                          {formatPaymentMethodLabel(u.paymentMethod)}
                        </td>
                        <td className="py-2 px-3">{u.description}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">{formatRupiah(u.taxAmount)}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-amber-700">
                          {formatRupiah(u.remainingAmount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-slate-200 bg-slate-50 font-bold text-slate-900">
                      <td colSpan={4} className="py-2 px-3">
                        TOTAL BELUM LUNAS DISETOR
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">
                        {formatRupiah(unpaidTaxItems.reduce((s, u) => s + u.taxAmount, 0))}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-amber-700">
                        {formatRupiah(unpaidTaxItems.reduce((s, u) => s + u.remainingAmount, 0))}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
