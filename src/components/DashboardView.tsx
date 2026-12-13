import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileText,
  Filter,
  Info,
  PlusCircle,
  TrendingUp,
} from 'lucide-react';
import { useSipanda } from '../context/SipandaContext';
import { NavSectionId } from '../types';
import {
  formatOfficialName,
  formatRupiah,
  getCurrentMonthNumber,
  MONTH_NAMES_ID,
} from '../utils/formatters';
import {
  computeDashboardSummary,
  getActivePagu,
  isValidBudgetRealizationTx,
} from '../utils/reportEngine';
import { SearchableSelect } from './SearchableSelect';

export const DashboardView: React.FC<{ onNavigate: (id: NavSectionId) => void }> = ({
  onNavigate,
}) => {
  const {
    organization,
    fiscalYears,
    selectedFiscalYearId,
    setSelectedFiscalYearId,
    activeFiscalYear,
    scopedActivities,
    scopedSubActivities,
    scopedBudgetAccounts,
    budgetChanges,
    officials,
    scopedTransactions,
    scopedTransactionTaxes,
    scopedTaxPayments,
    taxTypes,
    effectiveRole,
  } = useSipanda();

  const [monthLimit, setMonthLimit] = useState<number>(() => getCurrentMonthNumber());
  const [activityId, setActivityId] = useState<string>('');
  const [subActivityId, setSubActivityId] = useState<string>('');
  const [paKpaId, setPaKpaId] = useState<string>('');
  const [pptkId, setPptkId] = useState<string>('');
  const [treasurerId, setTreasurerId] = useState<string>('');

  const summary = useMemo(
    () =>
      computeDashboardSummary({
        fiscalYear: activeFiscalYear,
        monthLimit,
        activities: scopedActivities,
        subActivities: scopedSubActivities,
        budgetAccounts: scopedBudgetAccounts,
        budgetChanges,
        transactions: scopedTransactions,
        transactionTaxes: scopedTransactionTaxes,
        taxPayments: scopedTaxPayments,
        filters: {
          activityId: activityId || undefined,
          subActivityId: subActivityId || undefined,
          paKpaOfficialId: paKpaId || undefined,
          pptkOfficialId: pptkId || undefined,
          treasurerOfficialId: treasurerId || undefined,
        },
      }),
    [
      activeFiscalYear,
      monthLimit,
      scopedActivities,
      scopedSubActivities,
      scopedBudgetAccounts,
      budgetChanges,
      scopedTransactions,
      scopedTransactionTaxes,
      scopedTaxPayments,
      activityId,
      subActivityId,
      paKpaId,
      pptkId,
      treasurerId,
    ],
  );

  // Per-sub-activity realization & absorption stats (respecting all active filters)
  const subActivityStats = useMemo(() => {
    return scopedSubActivities
      .filter((sub) => {
        if (activityId && sub.activityId !== activityId) return false;
        if (subActivityId && sub.id !== subActivityId) return false;
        if (paKpaId && sub.paKpaOfficialId !== paKpaId) return false;
        if (pptkId && sub.pptkOfficialId !== pptkId) return false;
        if (treasurerId && sub.treasurerOfficialId !== treasurerId) return false;
        return true;
      })
      .sort((a, b) => a.code.localeCompare(b.code))
      .map((sub) => {
        const subAccounts = scopedBudgetAccounts.filter((acc) => acc.subActivityId === sub.id);
        const pagu = subAccounts.reduce((s, acc) => s + getActivePagu(acc, activeFiscalYear), 0);
        const real = scopedTransactions
          .filter(
            (t) =>
              t.subActivityId === sub.id &&
              isValidBudgetRealizationTx(t) &&
              (Number(t.month) || 1) <= monthLimit,
          )
          .reduce((s, t) => s + t.grossAmount, 0);
        const remaining = pagu - real;
        const pct = pagu > 0 ? (real / pagu) * 100 : 0;
        return { sub, accountCount: subAccounts.length, pagu, real, remaining, pct };
      });
  }, [
    scopedSubActivities,
    scopedBudgetAccounts,
    scopedTransactions,
    activeFiscalYear,
    monthLimit,
    activityId,
    subActivityId,
    paKpaId,
    pptkId,
    treasurerId,
  ]);

  const topSubAbsorption = useMemo(
    () =>
      [...subActivityStats]
        .sort((a, b) => b.pct - a.pct || b.real - a.real || a.sub.code.localeCompare(b.sub.code))
        .slice(0, 5),
    [subActivityStats],
  );

  const lowestSubAbsorption = useMemo(() => {
    const withPagu = subActivityStats.filter((item) => item.pagu > 0);
    const pool = withPagu.length > 0 ? withPagu : subActivityStats;
    return [...pool]
      .sort((a, b) => a.pct - b.pct || b.remaining - a.remaining || a.sub.code.localeCompare(b.sub.code))
      .slice(0, 5);
  }, [subActivityStats]);

  // Tax breakdown by type
  const taxBreakdown = useMemo(() => {
    return taxTypes
      .filter((tt) => tt.status === 'AKTIF')
      .map((tt) => {
        const withheld = scopedTransactionTaxes
          .filter((w) => w.status === 'AKTIF' && w.month <= monthLimit && w.taxTypeId === tt.id)
          .reduce((s, w) => s + w.taxAmount, 0);
        const paid = scopedTaxPayments
          .filter((p) => p.status === 'AKTIF' && p.month <= monthLimit && p.taxTypeId === tt.id)
          .reduce((s, p) => s + p.amount, 0);
        return { taxType: tt, withheld, paid, balance: withheld - paid };
      })
      .filter((r) => r.withheld > 0 || r.paid > 0 || ['PPN', 'PPh Pasal 21', 'PPh Pasal 22', 'PPh Pasal 23'].includes(r.taxType.taxName));
  }, [taxTypes, scopedTransactionTaxes, scopedTaxPayments, monthLimit]);

  const maxMonthlyVal = Math.max(
    1,
    ...summary.monthlySeries.map((m) => Math.max(m.realization, m.taxWithheld, m.taxPaid)),
  );

  const paKpaOfficials = officials.filter((o) => o.officialType === 'PA' || o.officialType === 'KPA');
  const pptkOfficials = officials.filter((o) => o.officialType === 'PPTK');
  const treasurerOfficials = officials.filter((o) => o.officialType === 'BP' || o.officialType === 'BPP');

  return (
    <div className="space-y-5">
      {/* Identity Banner & Quick Actions */}
      <div
        className="text-white rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 shadow-xs"
        style={{
          background: 'linear-gradient(135deg, #1B4D35 0%, #288C54 52%, #329F60 76%, #174E3E 100%)',
        }}
      >
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#E8F838] tracking-wide">
            {organization.regencyName} · Tahun Anggaran {activeFiscalYear?.year || 2026} (s.d. {MONTH_NAMES_ID[monthLimit - 1]})
          </p>
          <h2 className="text-lg sm:text-xl font-bold text-white mt-1 leading-snug tracking-tight">
            {organization.skpdName}
          </h2>
          <p className="text-xs text-emerald-50 mt-1">
            Versi Pagu Aktif: <span className="font-semibold text-white">{activeFiscalYear?.activeBudgetVersion === 'PERUBAHAN' ? 'Anggaran Perubahan' : 'Anggaran Definitif'}</span> · {summary.activityCount} Kegiatan · {summary.subActivityCount} Sub Kegiatan · {summary.accountCount} Rekening Belanja
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('tx-expense')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#E8F838] hover:bg-[#dce92d] text-[#15462E] font-bold text-xs transition-colors cursor-pointer whitespace-nowrap shadow-xs"
          >
            <PlusCircle className="w-4 h-4" />
            Input Pengeluaran
          </button>
          <button
            type="button"
            onClick={() => onNavigate('report-lra')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#184231] hover:bg-[#134D37] border border-white/25 text-white font-semibold text-xs transition-colors cursor-pointer whitespace-nowrap"
          >
            <FileText className="w-4 h-4 text-[#4CD964]" />
            Laporan Realisasi (LRA)
          </button>
        </div>
      </div>

      {effectiveRole === 'PBPP' && scopedSubActivities.length === 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 flex items-start gap-3 text-xs text-amber-900">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Belum Ada Sub Kegiatan yang Anda Ampu</p>
            <p className="mt-0.5 text-amber-800">
              Saat ini Anda login sebagai Pembantu BPP, namun belum ada Sub Kegiatan yang ditugaskan ke akun Anda pada Tahun Anggaran ini. Hubungi Administrator untuk menetapkan Sub Kegiatan yang Anda ampu pada menu Penugasan Kegiatan.
            </p>
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div className="sticky-filter-bar bg-white border border-slate-200 rounded-xl p-4">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#134D37] mb-3">
          <Filter className="w-3.5 h-3.5 text-[#288C54]" />
          <span>Filter Pengendalian Anggaran</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5">
          <SearchableSelect
            value={selectedFiscalYearId}
            onChange={(e) => setSelectedFiscalYearId(e.target.value)}
            className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white text-slate-800"
          >
            {fiscalYears.map((fy) => (
              <option key={fy.id} value={fy.id}>
                TA {fy.year}
              </option>
            ))}
          </SearchableSelect>
          <SearchableSelect
            value={monthLimit}
            onChange={(e) => setMonthLimit(Number(e.target.value))}
            className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white text-slate-800"
          >
            {MONTH_NAMES_ID.map((m, i) => (
              <option key={m} value={i + 1}>
                s.d. {m}
              </option>
            ))}
          </SearchableSelect>
          <SearchableSelect
            value={activityId}
            onChange={(e) => {
              setActivityId(e.target.value);
              setSubActivityId('');
            }}
            className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white text-slate-800"
          >
            <option value="">Semua Kegiatan</option>
            {scopedActivities.map((a) => (
              <option key={a.id} value={a.id}>
                {a.code} - {a.name}
              </option>
            ))}
          </SearchableSelect>
          <SearchableSelect
            value={subActivityId}
            onChange={(e) => setSubActivityId(e.target.value)}
            className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white text-slate-800"
          >
            <option value="">Semua Sub Kegiatan</option>
            {scopedSubActivities
              .filter((s) => !activityId || s.activityId === activityId)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} - {s.name}
                </option>
              ))}
          </SearchableSelect>
          <SearchableSelect
            value={paKpaId}
            onChange={(e) => setPaKpaId(e.target.value)}
            className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white text-slate-800"
          >
            <option value="">Semua PA/KPA</option>
            {paKpaOfficials.map((o) => (
              <option key={o.id} value={o.id}>
                {formatOfficialName(o)}
              </option>
            ))}
          </SearchableSelect>
          <SearchableSelect
            value={pptkId}
            onChange={(e) => setPptkId(e.target.value)}
            className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white text-slate-800"
          >
            <option value="">Semua PPTK</option>
            {pptkOfficials.map((o) => (
              <option key={o.id} value={o.id}>
                {formatOfficialName(o)}
              </option>
            ))}
          </SearchableSelect>
          <SearchableSelect
            value={treasurerId}
            onChange={(e) => setTreasurerId(e.target.value)}
            className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white text-slate-800"
          >
            <option value="">Semua BP/BPP</option>
            {treasurerOfficials.map((o) => (
              <option key={o.id} value={o.id}>
                {formatOfficialName(o)}
              </option>
            ))}
          </SearchableSelect>
        </div>
      </div>

      {/* Primary KPI Grid (4 budget cards wider + narrower absorption % card) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[repeat(4,minmax(0,1.26fr))_minmax(0,0.70fr)] gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 xl:p-4 flex flex-col justify-between min-w-0">
          <p className="text-xs text-slate-600 font-semibold leading-snug">Total Anggaran Definitif</p>
          <p className="text-sm xl:text-[15px] 2xl:text-[17px] font-bold text-slate-900 mt-2 tabular-nums whitespace-nowrap tracking-tight">
            {formatRupiah(summary.totalDefinitive)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1.5">Pagu awal penetapan DPA</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3.5 xl:p-4 flex flex-col justify-between min-w-0">
          <p className="text-xs text-slate-600 font-semibold leading-snug">Total Anggaran Perubahan</p>
          <p className="text-sm xl:text-[15px] 2xl:text-[17px] font-bold text-[#121516] mt-2 tabular-nums whitespace-nowrap tracking-tight">
            {formatRupiah(summary.totalRevised)}
          </p>
          <p
            className={`text-[11px] mt-1.5 font-medium tabular-nums whitespace-nowrap truncate ${
              summary.totalRevised - summary.totalDefinitive < 0 ? 'text-[#E05252]' : 'text-slate-500'
            }`}
            title={`Selisih: ${formatRupiah(summary.totalRevised - summary.totalDefinitive)}`}
          >
            Selisih: {formatRupiah(summary.totalRevised - summary.totalDefinitive)}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3.5 xl:p-4 flex flex-col justify-between min-w-0">
          <p className="text-xs text-slate-600 font-semibold leading-snug">Total Realisasi (Bruto)</p>
          <p className="text-sm xl:text-[15px] 2xl:text-[17px] font-bold text-[#288C54] mt-2 tabular-nums whitespace-nowrap tracking-tight">
            {formatRupiah(summary.totalRealization)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1.5">Termasuk pajak dipotong</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3.5 xl:p-4 flex flex-col justify-between min-w-0">
          <p className="text-xs text-slate-600 font-semibold leading-snug">Sisa Anggaran</p>
          <p
            className={`text-sm xl:text-[15px] 2xl:text-[17px] font-bold mt-2 tabular-nums whitespace-nowrap tracking-tight ${
              summary.remainingBudget < 0 ? 'text-[#E05252]' : 'text-[#134D37]'
            }`}
          >
            {formatRupiah(summary.remainingBudget)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1.5">Pagu Aktif - Realisasi</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3.5 xl:p-4 flex flex-col justify-between min-w-0 sm:col-span-2 lg:col-span-1">
          <p className="text-xs text-slate-600 font-semibold leading-snug">Serapan</p>
          <div className="mt-2">
            <p className="text-sm xl:text-[15px] 2xl:text-[17px] font-bold text-[#121516] tabular-nums whitespace-nowrap tracking-tight">
              {summary.absorptionPct.toFixed(2).replace('.', ',')}%
            </p>
            <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden mt-2">
              <div
                className={`h-full rounded-full ${
                  summary.absorptionPct > 100
                    ? 'bg-[#E05252]'
                    : summary.absorptionPct >= 85
                      ? 'bg-[#38B27B]'
                      : 'bg-[#288C54]'
                }`}
                style={{ width: `${Math.min(100, Math.max(0, summary.absorptionPct))}%` }}
              />
            </div>
          </div>
          <p className="text-[11px] text-slate-500 mt-1.5 whitespace-nowrap">dari Pagu Aktif</p>
        </div>
      </div>

      {/* Cash & Tax Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 xl:p-4 min-w-0">
          <p className="text-xs text-slate-600 font-semibold">Total Penerimaan NPD</p>
          <p className="text-sm xl:text-[15px] 2xl:text-base font-bold text-slate-900 mt-1.5 tabular-nums whitespace-nowrap tracking-tight">
            {formatRupiah(summary.totalNpdReceipts)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Kas masuk bendahara (non-pengurang pagu)</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3.5 xl:p-4 min-w-0">
          <p className="text-xs text-slate-600 font-semibold">Total Pemotongan Pajak</p>
          <p className="text-sm xl:text-[15px] 2xl:text-base font-bold text-slate-900 mt-1.5 tabular-nums whitespace-nowrap tracking-tight">
            {formatRupiah(summary.totalTaxWithheld)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">PPN, PPh 21, 22, 23, 4(2) &amp; Lainnya</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3.5 xl:p-4 min-w-0">
          <p className="text-xs text-slate-600 font-semibold">Total Penyetoran Pajak</p>
          <p className="text-sm xl:text-[15px] 2xl:text-base font-bold text-emerald-700 mt-1.5 tabular-nums whitespace-nowrap tracking-tight">
            {formatRupiah(summary.totalTaxPaid)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Sudah disetor ke kas negara</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3.5 xl:p-4 min-w-0">
          <p className="text-xs text-slate-600 font-semibold">Saldo Pajak Belum Disetor</p>
          <p
            className={`text-sm xl:text-[15px] 2xl:text-base font-bold mt-1.5 tabular-nums whitespace-nowrap tracking-tight ${
              summary.taxBalanceDue > 0 ? 'text-amber-600' : 'text-emerald-700'
            }`}
          >
            {formatRupiah(summary.taxBalanceDue)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            {summary.taxBalanceDue === 0 ? 'Seluruh pajak telah disetor' : 'Menunggu penyetoran NTPN'}
          </p>
        </div>
      </div>

      {/* Monthly Realization & Tax Chart */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
          <div>
            <h3 className="text-sm font-bold text-[#121516]">Realisasi Belanja & Pajak Per Bulan</h3>
            <p className="text-xs text-slate-500">Perbandingan belanja bruto, pemotongan, dan penyetoran pajak per bulan</p>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#288C54] inline-block" /> Realisasi
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#E8F838] border border-[#15462E]/30 inline-block" /> Potong Pajak
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#174E3E] inline-block" /> Setor Pajak
            </span>
          </div>
        </div>

        <div className="h-56 flex items-end justify-between gap-1.5 pt-4 border-b border-slate-200 pb-2">
          {summary.monthlySeries.map((m) => {
            const hReal = Math.max(2, (m.realization / maxMonthlyVal) * 100);
            const hWithhold = Math.max(m.taxWithheld > 0 ? 2 : 0, (m.taxWithheld / maxMonthlyVal) * 100);
            const hPaid = Math.max(m.taxPaid > 0 ? 2 : 0, (m.taxPaid / maxMonthlyVal) * 100);
            return (
              <div key={m.month} className="flex-1 flex flex-col items-center h-full justify-end group relative">
                <div className="w-full flex items-end justify-center gap-1 h-44">
                  <div
                    className="w-3 sm:w-4 bg-[#288C54] rounded-t-xs transition-all"
                    style={{ height: `${m.realization > 0 ? hReal : 1}%` }}
                    title={`${m.label} Realisasi: ${formatRupiah(m.realization)}`}
                  />
                  <div
                    className="w-2 sm:w-2.5 bg-[#E8F838] border border-[#15462E]/20 rounded-t-xs transition-all"
                    style={{ height: `${hWithhold}%` }}
                    title={`${m.label} Potong Pajak: ${formatRupiah(m.taxWithheld)}`}
                  />
                  <div
                    className="w-2 sm:w-2.5 bg-[#174E3E] rounded-t-xs transition-all"
                    style={{ height: `${hPaid}%` }}
                    title={`${m.label} Setor Pajak: ${formatRupiah(m.taxPaid)}`}
                  />
                </div>
                <span className="text-[10px] text-slate-500 mt-1.5 font-medium">{m.label}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Tax Recap & Warning Indicators */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-[#121516]">Rekapitulasi Pajak Per Jenis</h3>
            <button
              type="button"
              onClick={() => onNavigate('report-buku-pajak')}
              className="text-xs font-semibold text-[#134D37] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              Buku Pajak/PPh <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="text-left py-2 font-semibold">Jenis Pajak</th>
                  <th className="text-right py-2 font-semibold">Pemotongan</th>
                  <th className="text-right py-2 font-semibold">Penyetoran</th>
                  <th className="text-right py-2 font-semibold">Saldo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {taxBreakdown.map((item) => (
                  <tr key={item.taxType.id} className="hover:bg-slate-50">
                    <td className="py-2 pr-2 font-medium text-slate-800">
                      {item.taxType.taxName}
                      <span className="block text-[10px] text-slate-400 tabular-nums">{item.taxType.taxCode}</span>
                    </td>
                    <td className="py-2 pl-2 text-right tabular-nums whitespace-nowrap text-slate-800">
                      {formatRupiah(item.withheld)}
                    </td>
                    <td className="py-2 pl-2 text-right tabular-nums whitespace-nowrap text-emerald-700">
                      {formatRupiah(item.paid)}
                    </td>
                    <td className="py-2 pl-2 text-right tabular-nums whitespace-nowrap font-semibold text-slate-900">
                      {formatRupiah(item.balance)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-bold text-slate-900 mb-3">Indikator Peringatan Anggaran & Pajak</h3>
          <div className="space-y-2.5 max-h-64 overflow-y-auto">
            {summary.warnings.length === 0 ? (
              <div className="flex items-center gap-2.5 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Seluruh pagu rekening dan kewajiban pajak berada dalam batas aman.</span>
              </div>
            ) : (
              summary.warnings.map((w, idx) => (
                <div
                  key={idx}
                  className={`flex items-start gap-2.5 p-3 rounded-lg border text-xs ${
                    w.level === 'danger'
                      ? 'bg-red-50 border-red-200 text-red-900'
                      : w.level === 'warning'
                        ? 'bg-amber-50 border-amber-200 text-amber-950'
                        : 'bg-slate-50 border-slate-200 text-slate-800'
                  }`}
                >
                  {w.level === 'info' ? (
                    <Info className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        w.level === 'danger' ? 'text-red-600' : 'text-amber-600'
                      }`}
                    />
                  )}
                  <div>
                    <p className="font-semibold">{w.title}</p>
                    <p className="text-[11px] opacity-90 mt-0.5">{w.detail}</p>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Top & Lowest Sub-Activity Absorption Tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-[#121516]">Sub Kegiatan dengan Penyerapan Tertinggi</h3>
            <span className="text-[11px] font-semibold text-[#134D37]">
              Top 5
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="text-left py-2 font-semibold">Kode / Sub Kegiatan</th>
                  <th className="text-right py-2 pl-2 font-semibold whitespace-nowrap">Pagu Aktif</th>
                  <th className="text-right py-2 pl-2 font-semibold whitespace-nowrap">Realisasi</th>
                  <th className="text-right py-2 pl-2 font-semibold whitespace-nowrap">Serapan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {topSubAbsorption.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-slate-500">
                      Belum ada data sub kegiatan pada filter ini.
                    </td>
                  </tr>
                ) : (
                  topSubAbsorption.map(({ sub, pagu, real, pct }) => (
                    <tr key={sub.id} className="hover:bg-slate-50/70">
                      <td className="py-2 pr-2">
                        <span className="text-[11px] text-[#134D37] font-semibold tabular-nums">{sub.code}</span>
                        <p className="text-[#212529] line-clamp-1 font-medium">{sub.name}</p>
                      </td>
                      <td className="py-2 pl-2 text-right tabular-nums whitespace-nowrap text-slate-600">{formatRupiah(pagu)}</td>
                      <td className="py-2 pl-2 text-right tabular-nums whitespace-nowrap text-[#121516] font-medium">{formatRupiah(real)}</td>
                      <td
                        className={`py-2 pl-2 text-right tabular-nums whitespace-nowrap font-bold ${
                          pct > 100 ? 'text-[#E05252]' : 'text-[#288C54]'
                        }`}
                      >
                        {pct.toFixed(2).replace('.', ',')}%
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-[#121516]">Sub Kegiatan dengan Penyerapan Terendah</h3>
            <span className="text-[11px] font-semibold text-amber-700">
              Bottom 5
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="text-left py-2 font-semibold">Kode / Sub Kegiatan</th>
                  <th className="text-right py-2 pl-2 font-semibold whitespace-nowrap">Realisasi</th>
                  <th className="text-right py-2 pl-2 font-semibold whitespace-nowrap">Sisa Pagu</th>
                  <th className="text-right py-2 pl-2 font-semibold whitespace-nowrap">Serapan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lowestSubAbsorption.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-slate-500">
                      Belum ada data sub kegiatan pada filter ini.
                    </td>
                  </tr>
                ) : (
                  lowestSubAbsorption.map(({ sub, real, remaining, pct }) => (
                    <tr key={sub.id} className="hover:bg-slate-50/70">
                      <td className="py-2 pr-2">
                        <span className="text-[11px] text-[#134D37] font-semibold tabular-nums">{sub.code}</span>
                        <p className="text-[#212529] line-clamp-1 font-medium">{sub.name}</p>
                      </td>
                      <td className="py-2 pl-2 text-right tabular-nums whitespace-nowrap text-slate-700">{formatRupiah(real)}</td>
                      <td
                        className={`py-2 pl-2 text-right tabular-nums whitespace-nowrap font-semibold ${
                          remaining < 0 ? 'text-[#E05252]' : 'text-[#121516]'
                        }`}
                      >
                        {formatRupiah(remaining)}
                      </td>
                      <td
                        className={`py-2 pl-2 text-right tabular-nums whitespace-nowrap font-bold ${
                          pct <= 25 ? 'text-[#E05252]' : pct >= 85 ? 'text-[#288C54]' : 'text-amber-700'
                        }`}
                      >
                        {pct.toFixed(2).replace('.', ',')}%
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Budget vs Realization per Sub Kegiatan (Bottom Section with Independent Scroll) */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 mb-4 border-b border-slate-200">
          <div>
            <h3 className="text-sm font-bold text-[#121516]">Anggaran vs Realisasi Per Sub Kegiatan</h3>
            <p className="text-xs text-slate-500">
              Progres serapan pagu aktif per sub kegiatan hingga {MONTH_NAMES_ID[monthLimit - 1]} ({subActivityStats.length} sub kegiatan)
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <span className="tabular-nums whitespace-nowrap text-slate-600">
              Total Realisasi:{' '}
              <strong className="text-[#288C54]">{formatRupiah(summary.totalRealization)}</strong>
            </span>
            <TrendingUp className="w-4 h-4 text-[#288C54] shrink-0" />
          </div>
        </div>

        <div className="max-h-[420px] overflow-y-auto pr-2 space-y-3.5">
          {subActivityStats.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              Belum ada sub kegiatan pada filter ini.
            </p>
          ) : (
            subActivityStats.map(({ sub, accountCount, pagu, real, remaining, pct }) => (
              <div
                key={sub.id}
                className="p-3.5 rounded-lg border border-slate-200/80 bg-slate-50/60 hover:bg-emerald-50/30 transition-colors space-y-2"
              >
                <div className="flex items-start justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[11px] font-semibold text-[#134D37] tabular-nums">{sub.code}</span>
                      <span className="text-[11px] text-slate-500">· {accountCount} rekening</span>
                    </div>
                    <p className="text-[#121516] font-semibold mt-0.5 leading-snug">{sub.name}</p>
                  </div>
                  <span
                    className={`tabular-nums whitespace-nowrap font-bold text-xs shrink-0 ${
                      pct > 100
                        ? 'text-[#E05252]'
                        : pct >= 85
                          ? 'text-[#288C54]'
                          : 'text-[#121516]'
                    }`}
                  >
                    {pct.toFixed(2).replace('.', ',')}%
                  </span>
                </div>
                <div className="w-full h-2 bg-slate-200/80 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      pct > 100 ? 'bg-[#E05252]' : pct >= 85 ? 'bg-[#38B27B]' : 'bg-[#288C54]'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                  />
                </div>
                <div className="flex flex-wrap justify-between gap-3 text-[11px] text-slate-600 tabular-nums">
                  <span className="whitespace-nowrap">
                    Realisasi: <strong className="text-[#288C54]">{formatRupiah(real)}</strong>
                  </span>
                  <span className="whitespace-nowrap">
                    Sisa:{' '}
                    <strong className={remaining < 0 ? 'text-[#E05252]' : 'text-[#134D37]'}>
                      {formatRupiah(remaining)}
                    </strong>
                  </span>
                  <span className="whitespace-nowrap">
                    Pagu: <strong className="text-[#121516]">{formatRupiah(pagu)}</strong>
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
