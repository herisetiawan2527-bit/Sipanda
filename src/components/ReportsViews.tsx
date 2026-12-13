import React, { useMemo, useState } from 'react';
import {
  Download,
  Eye,
  FileSpreadsheet,
  Filter,
  Printer,
  Sparkles,
} from 'lucide-react';
import { useSipanda } from '../context/SipandaContext';
import { NavSectionId, Organization, PdfMarginConfig, ReportFilter } from '../types';
import {
  formatDateId,
  formatNumber,
  formatOfficialName,
  formatPaymentMethodLabel,
  formatRupiah,
  getCurrentMonthNumber,
  MONTH_NAMES_ID,
  MONTH_SHORT_ID,
  terbilangRupiah,
} from '../utils/formatters';
import {
  buildBkuReport,
  buildBukuPajakReport,
  buildLraReport,
  buildRincianObjekReports,
  buildSpjFungsionalReport,
  formatReportPeriodTitle,
  getActivePagu,
  isValidBudgetRealizationTx,
  resolveReportSignatories,
} from '../utils/reportEngine';
import jsPDF from 'jspdf';
import {
  buildBkuPdf,
  buildBukuPajakPdf,
  buildLraPdf,
  buildRekapPdf,
  buildRincianObjekPdf,
  buildSpjFungsionalPdf,
  DEFAULT_LANDSCAPE_MARGINS,
  DEFAULT_PORTRAIT_MARGINS,
} from '../utils/pdfExport';
import { exportLraToExcel, exportSheetsToExcel } from '../utils/excelUtils';
import { SearchableSelect } from './SearchableSelect';
import { PdfPreviewModal } from './PdfPreviewModal';

type RekapTab =
  | 'anggaran'
  | 'kegiatan'
  | 'sub_kegiatan'
  | 'rekening'
  | 'pakpa'
  | 'pptk'
  | 'bendahara'
  | 'bulanan'
  | 'jenis_belanja'
  | 'perubahan_sisa';

const ReportKopHeader: React.FC<{
  organization: Organization;
  variant?: 'portrait' | 'landscape';
}> = ({ organization, variant = 'portrait' }) => {
  const showLogo = organization.kopShowLogo !== false && Boolean(organization.kopLogoDataUrl);
  const line1 = (organization.kopLine1 || `PEMERINTAH ${organization.regencyName || ''}`).trim();
  const line2 = (organization.kopLine2 || organization.skpdName || '').trim();
  const line3 = (organization.kopAddress || '').trim();
  const line4 = (organization.kopContact || '').trim();

  if (variant === 'landscape') {
    return (
      <div className="w-full border-b-[3px] border-double border-black pb-3 mb-4 text-black flex items-center justify-center">
        <div className="inline-flex items-center justify-center gap-4 sm:gap-5 max-w-full">
          {showLogo && organization.kopLogoDataUrl && (
            <img
              src={organization.kopLogoDataUrl}
              alt="Logo KOP"
              className="h-14 w-14 sm:h-16 sm:w-16 object-contain shrink-0"
            />
          )}
          <div className="text-center leading-snug">
            {line1 && <p className="text-xs sm:text-sm font-bold uppercase tracking-wide">{line1}</p>}
            {line2 && <p className="text-sm sm:text-base font-extrabold uppercase">{line2}</p>}
            {line3 && <p className="text-[11px] font-normal mt-0.5">{line3}</p>}
            {line4 && <p className="text-[10.5px] font-normal text-slate-700">{line4}</p>}
          </div>
          {showLogo && organization.kopLogoDataUrl && (
            <div className="hidden md:block w-14 sm:w-16 shrink-0" aria-hidden="true" />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex items-center justify-center min-h-[60px] border-b-[3px] border-double border-black pb-2.5 mb-4 text-black">
      {showLogo && organization.kopLogoDataUrl && (
        <img
          src={organization.kopLogoDataUrl}
          alt="Logo KOP"
          className="h-14 w-14 object-contain sm:absolute sm:left-2 mr-3 sm:mr-0 shrink-0"
        />
      )}
      <div className={`text-center leading-snug ${showLogo && organization.kopLogoDataUrl ? 'sm:px-20' : ''}`}>
        {line1 && <p className="text-xs sm:text-sm font-bold uppercase tracking-wide">{line1}</p>}
        {line2 && <p className="text-sm sm:text-base font-extrabold uppercase">{line2}</p>}
        {line3 && <p className="text-[11px] font-normal mt-0.5">{line3}</p>}
        {line4 && <p className="text-[10.5px] font-normal text-slate-700">{line4}</p>}
      </div>
    </div>
  );
};

const SignatureBlockPreview: React.FC<{
  city: string;
  periodLabel: string;
  sig: ReturnType<typeof resolveReportSignatories>;
}> = ({ city, periodLabel, sig }) => (
  <div className="mt-8 text-[11px] text-black leading-snug select-text">
    <div className="grid grid-cols-3 gap-4 text-center items-end">
      <div>
        <p className="mb-14">PPTK</p>
        <p className="font-bold underline">{sig.pptkName}</p>
        <p>NIP.{sig.pptkNip}</p>
      </div>
      <div />
      <div>
        <p>{city}, &nbsp;&nbsp;&nbsp; {periodLabel}</p>
        <p className="mb-12">{sig.treasurerLabel}</p>
        <p className="font-bold underline">{sig.treasurerName}</p>
        <p>NIP.{sig.treasurerNip}</p>
      </div>
    </div>
    <div className="mt-5 text-center">
      <p>Mengetahui</p>
      <p className="mb-12">{sig.kpaLabel}</p>
      <p className="font-bold underline">{sig.kpaName}</p>
      <p>NIP.{sig.kpaNip}</p>
    </div>
  </div>
);

export const ReportsViews: React.FC<{ section: NavSectionId }> = ({ section }) => {
  const {
    organization,
    fiscalYears,
    selectedFiscalYearId,
    setSelectedFiscalYearId,
    activeFiscalYear,
    scopedActivities,
    scopedSubActivities,
    scopedBudgetAccounts,
    scopedTransactions,
    scopedTransactionTaxes,
    scopedTaxPayments,
    taxPaymentAllocations,
    officials,
    taxTypes,
    cashAccounts,
    effectiveRole,
    duplicateBudgetStats,
    cleanupDuplicateBudgetData,
    pushToast,
  } = useSipanda();

  const [cleaningDupes, setCleaningDupes] = useState(false);

  const [month, setMonth] = useState<number>(() => getCurrentMonthNumber());
  const [activityId, setActivityId] = useState<string>('');
  const [subActivityId, setSubActivityId] = useState<string>('');
  const [treasurerOfficialId, setTreasurerOfficialId] = useState<string>('');
  const [budgetAccountId, setBudgetAccountId] = useState<string>('');
  const [showPreview, setShowPreview] = useState<boolean>(true);
  const [lraMode, setLraMode] = useState<'REKAP' | 'RINCIAN'>('REKAP');
  const [pdfPreview, setPdfPreview] = useState<{
    title: string;
    fileName: string;
    defaultMargins: PdfMarginConfig;
    buildPdf: (margins: PdfMarginConfig) => jsPDF;
  } | null>(null);

  const defaultRekapTab: RekapTab =
    section === 'report-rekap-kegiatan'
      ? 'kegiatan'
      : section === 'report-rekap-sub-kegiatan'
        ? 'sub_kegiatan'
        : 'anggaran';
  const [rekapTab, setRekapTab] = useState<RekapTab>(defaultRekapTab);

  React.useEffect(() => {
    if (section === 'report-rekap-kegiatan') setRekapTab('kegiatan');
    else if (section === 'report-rekap-sub-kegiatan') setRekapTab('sub_kegiatan');
    else if (section === 'report-rekap-anggaran') setRekapTab('anggaran');
  }, [section]);

  const filter: ReportFilter = useMemo(
    () => ({
      fiscalYearId: selectedFiscalYearId,
      month,
      activityId,
      subActivityId,
      treasurerOfficialId,
      budgetAccountId,
    }),
    [selectedFiscalYearId, month, activityId, subActivityId, treasurerOfficialId, budgetAccountId],
  );

  const activeSubForSig = useMemo(
    () =>
      scopedSubActivities.find((s) => s.id === subActivityId) ||
      scopedSubActivities.find((s) => !activityId || s.activityId === activityId) ||
      scopedSubActivities[0],
    [scopedSubActivities, subActivityId, activityId],
  );

  const sig = useMemo(
    () => resolveReportSignatories({ subActivity: activeSubForSig, officials }),
    [activeSubForSig, officials],
  );

  const year = activeFiscalYear?.year || 2026;
  const periodLabel = formatReportPeriodTitle(month, year);
  const skpdClean = organization.skpdName.replace(/ KABUPATEN CILACAP$/i, '');

  const rincianReports = useMemo(
    () =>
      buildRincianObjekReports({
        filter,
        fiscalYear: activeFiscalYear,
        activities: scopedActivities,
        subActivities: scopedSubActivities,
        budgetAccounts: scopedBudgetAccounts,
        transactions: scopedTransactions,
      }),
    [filter, activeFiscalYear, scopedActivities, scopedSubActivities, scopedBudgetAccounts, scopedTransactions],
  );

  const bkuReportRaw = useMemo(
    () =>
      buildBkuReport({
        filter,
        subActivities: scopedSubActivities,
        budgetAccounts: scopedBudgetAccounts,
        transactions: scopedTransactions,
        transactionTaxes: scopedTransactionTaxes,
        taxPayments: scopedTaxPayments,
        taxPaymentAllocations,
      }),
    [
      filter,
      scopedSubActivities,
      scopedBudgetAccounts,
      scopedTransactions,
      scopedTransactionTaxes,
      scopedTaxPayments,
      taxPaymentAllocations,
    ],
  );

  const scopedSubIds = useMemo(
    () => new Set(scopedSubActivities.map((s) => s.id)),
    [scopedSubActivities],
  );

  const bkuReport = useMemo(() => {
    const isFullOrgScope = effectiveRole === 'ADMIN' || effectiveRole === 'BP';
    const matchedCash = cashAccounts.filter(
      (c) =>
        c.fiscalYearId === selectedFiscalYearId &&
        (isFullOrgScope || scopedSubIds.has(c.subActivityId)) &&
        (!subActivityId || c.subActivityId === subActivityId) &&
        (!treasurerOfficialId || c.treasurerOfficialId === treasurerOfficialId),
    );
    if (matchedCash.length > 0 && bkuReportRaw.sisaKas > 0) {
      const cashOnHand = matchedCash.reduce((s, c) => s + c.cashOnHand, 0);
      const bankBalance = matchedCash.reduce((s, c) => s + c.bankBalance, 0);
      if (cashOnHand + bankBalance === bkuReportRaw.sisaKas) {
        return { ...bkuReportRaw, tunai: cashOnHand, saldoBank: bankBalance };
      }
    }
    return bkuReportRaw;
  }, [bkuReportRaw, cashAccounts, effectiveRole, scopedSubIds, selectedFiscalYearId, subActivityId, treasurerOfficialId]);

  const spjReport = useMemo(
    () =>
      buildSpjFungsionalReport({
        filter,
        organization,
        fiscalYear: activeFiscalYear,
        subActivities: scopedSubActivities,
        budgetAccounts: scopedBudgetAccounts,
        transactions: scopedTransactions,
        transactionTaxes: scopedTransactionTaxes,
        taxPayments: scopedTaxPayments,
        taxPaymentAllocations,
        taxTypes,
      }),
    [
      filter,
      organization,
      activeFiscalYear,
      scopedSubActivities,
      scopedBudgetAccounts,
      scopedTransactions,
      scopedTransactionTaxes,
      scopedTaxPayments,
      taxPaymentAllocations,
      taxTypes,
    ],
  );

  const bukuPajakReport = useMemo(
    () =>
      buildBukuPajakReport({
        filter,
        subActivities: scopedSubActivities,
        taxTypes,
        transactionTaxes: scopedTransactionTaxes,
        taxPayments: scopedTaxPayments,
      }),
    [filter, scopedSubActivities, taxTypes, scopedTransactionTaxes, scopedTaxPayments],
  );

  const lraReport = useMemo(
    () =>
      buildLraReport({
        filter,
        organization,
        fiscalYear: activeFiscalYear,
        activities: scopedActivities,
        subActivities: scopedSubActivities,
        budgetAccounts: scopedBudgetAccounts,
        transactions: scopedTransactions,
      }),
    [filter, organization, activeFiscalYear, scopedActivities, scopedSubActivities, scopedBudgetAccounts, scopedTransactions],
  );

  const treasurers = useMemo(
    () => officials.filter((o) => o.officialType === 'BP' || o.officialType === 'BPP'),
    [officials],
  );

  // --- Recapitulation computed datasets ---
  const rekapData = useMemo(() => {
    const subs = scopedSubActivities.filter((s) => {
      if (activityId && s.activityId !== activityId) return false;
      if (subActivityId && s.id !== subActivityId) return false;
      if (treasurerOfficialId && s.treasurerOfficialId !== treasurerOfficialId) return false;
      return true;
    });
    const subSet = new Set(subs.map((s) => s.id));
    const accs = scopedBudgetAccounts.filter(
      (a) => subSet.has(a.subActivityId) && (!budgetAccountId || a.id === budgetAccountId),
    );
    const spendTxs = scopedTransactions.filter(
      (t) =>
        isValidBudgetRealizationTx(t) &&
        subSet.has(t.subActivityId) &&
        t.month <= month &&
        (!budgetAccountId || t.budgetAccountId === budgetAccountId),
    );

    const byAccount = accs.map((acc) => {
      const sub = subs.find((s) => s.id === acc.subActivityId);
      const act = scopedActivities.find((a) => a.id === acc.activityId);
      const pagu = getActivePagu(acc, activeFiscalYear);
      const realBulanIni = spendTxs
        .filter((t) => t.budgetAccountId === acc.id && t.month === month)
        .reduce((s, t) => s + t.grossAmount, 0);
      const realKumulatif = spendTxs
        .filter((t) => t.budgetAccountId === acc.id)
        .reduce((s, t) => s + t.grossAmount, 0);
      return {
        acc,
        sub,
        act,
        pagu,
        definitif: acc.definitiveAmount,
        perubahan: acc.revisedAmount,
        selisihPerubahan: acc.revisedAmount - acc.definitiveAmount,
        realBulanIni,
        realKumulatif,
        sisa: pagu - realKumulatif,
        pct: pagu > 0 ? (realKumulatif / pagu) * 100 : 0,
      };
    });

    const byActivity = scopedActivities
      .filter((a) => !activityId || a.id === activityId)
      .map((act) => {
        const items = byAccount.filter((r) => r.acc.activityId === act.id);
        const pagu = items.reduce((s, r) => s + r.pagu, 0);
        const definitif = items.reduce((s, r) => s + r.definitif, 0);
        const perubahan = items.reduce((s, r) => s + r.perubahan, 0);
        const realBulanIni = items.reduce((s, r) => s + r.realBulanIni, 0);
        const realKumulatif = items.reduce((s, r) => s + r.realKumulatif, 0);
        const pa = officials.find((o) => o.id === act.paKpaOfficialId);
        return {
          act,
          paName: formatOfficialName(pa),
          pagu,
          definitif,
          perubahan,
          realBulanIni,
          realKumulatif,
          sisa: pagu - realKumulatif,
          pct: pagu > 0 ? (realKumulatif / pagu) * 100 : 0,
        };
      });

    const bySubActivity = subs.map((sub) => {
      const items = byAccount.filter((r) => r.acc.subActivityId === sub.id);
      const pagu = items.reduce((s, r) => s + r.pagu, 0);
      const realBulanIni = items.reduce((s, r) => s + r.realBulanIni, 0);
      const realKumulatif = items.reduce((s, r) => s + r.realKumulatif, 0);
      const pptk = officials.find((o) => o.id === sub.pptkOfficialId);
      const bend = officials.find((o) => o.id === sub.treasurerOfficialId);
      return {
        sub,
        pptkName: formatOfficialName(pptk),
        bendName: formatOfficialName(bend),
        pagu,
        realBulanIni,
        realKumulatif,
        sisa: pagu - realKumulatif,
        pct: pagu > 0 ? (realKumulatif / pagu) * 100 : 0,
      };
    });

    const groupByOfficial = (type: 'PA_KPA' | 'PPTK' | 'TREASURER') => {
      const map = new Map<string, { officialName: string; nip: string; subCount: number; pagu: number; real: number }>();
      subs.forEach((sub) => {
        const offId =
          type === 'PA_KPA'
            ? sub.paKpaOfficialId
            : type === 'PPTK'
              ? sub.pptkOfficialId
              : sub.treasurerOfficialId;
        const off = officials.find((o) => o.id === offId);
        const key = offId || 'unassigned';
        const cur = map.get(key) || {
          officialName: off ? formatOfficialName(off) : 'Belum Ditugaskan',
          nip: off?.nip || '-',
          subCount: 0,
          pagu: 0,
          real: 0,
        };
        const items = byAccount.filter((r) => r.acc.subActivityId === sub.id);
        cur.subCount += 1;
        cur.pagu += items.reduce((s, r) => s + r.pagu, 0);
        cur.real += items.reduce((s, r) => s + r.realKumulatif, 0);
        map.set(key, cur);
      });
      return Array.from(map.values()).map((v) => ({
        ...v,
        sisa: v.pagu - v.real,
        pct: v.pagu > 0 ? (v.real / v.pagu) * 100 : 0,
      }));
    };

    const byMonth = MONTH_NAMES_ID.map((name, idx) => {
      const m = idx + 1;
      const npd = scopedTransactions
        .filter((t) => t.txKind === 'NPD_PENERIMAAN' && t.status !== 'DIBATALKAN' && subSet.has(t.subActivityId) && t.month === m)
        .reduce((s, t) => s + t.grossAmount, 0);
      const real = scopedTransactions
        .filter((t) => isValidBudgetRealizationTx(t) && subSet.has(t.subActivityId) && t.month === m)
        .reduce((s, t) => s + t.grossAmount, 0);
      const taxIn = scopedTransactionTaxes
        .filter((tt) => tt.status === 'AKTIF' && subSet.has(tt.subActivityId) && tt.month === m)
        .reduce((s, tt) => s + tt.taxAmount, 0);
      const taxOut = scopedTaxPayments
        .filter((tp) => tp.status === 'AKTIF' && subSet.has(tp.subActivityId) && tp.month === m)
        .reduce((s, tp) => s + tp.amount, 0);
      return { month: m, name, npd, real, taxIn, taxOut };
    });

    const byExpenseType = Array.from(
      byAccount.reduce<Map<string, { type: string; pagu: number; real: number }>>((map, r) => {
        const key = r.acc.expenseType || 'Belanja Barang dan Jasa';
        const cur = map.get(key) || { type: key, pagu: 0, real: 0 };
        cur.pagu += r.pagu;
        cur.real += r.realKumulatif;
        map.set(key, cur);
        return map;
      }, new Map()).values(),
    ).map((v) => ({ ...v, sisa: v.pagu - v.real, pct: v.pagu > 0 ? (v.real / v.pagu) * 100 : 0 }));

    const byPaymentMethod = (['LS_GAJI', 'LS_BARANG_JASA', 'UP', 'GU', 'TU'] as const).map((pm) => {
      const monthVal = spendTxs
        .filter((t) => t.paymentMethod === pm && t.month === month)
        .reduce((s, t) => s + t.grossAmount, 0);
      const totalVal = spendTxs
        .filter((t) => t.paymentMethod === pm)
        .reduce((s, t) => s + t.grossAmount, 0);
      return { method: formatPaymentMethodLabel(pm), monthVal, totalVal };
    });

    return {
      byAccount,
      byActivity,
      bySubActivity,
      byPaKpa: groupByOfficial('PA_KPA'),
      byPptk: groupByOfficial('PPTK'),
      byTreasurer: groupByOfficial('TREASURER'),
      byMonth,
      byExpenseType,
      byPaymentMethod,
    };
  }, [
    scopedActivities,
    scopedSubActivities,
    scopedBudgetAccounts,
    scopedTransactions,
    scopedTransactionTaxes,
    scopedTaxPayments,
    officials,
    activeFiscalYear,
    activityId,
    subActivityId,
    treasurerOfficialId,
    budgetAccountId,
    month,
  ]);

  const isOfficialPdfSection =
    section === 'report-bku' ||
    section === 'report-rincian-objek' ||
    section === 'report-spj-fungsional' ||
    section === 'report-buku-pajak' ||
    section === 'report-lra';

  const handleOpenPrintPreview = () => {
    const safePeriod = periodLabel.replace(/\s+/g, '_');
    if (section === 'report-bku') {
      setPdfPreview({
        title: `Buku Kas Umum (${periodLabel})`,
        fileName: `BKU_${safePeriod}.pdf`,
        defaultMargins: DEFAULT_PORTRAIT_MARGINS,
        buildPdf: (margins) =>
          buildBkuPdf({ organization, periodLabel, bku: bkuReport, sig, margins }),
      });
    } else if (section === 'report-rincian-objek') {
      if (rincianReports.length === 0) {
        pushToast('error', 'Tidak ada rekening belanja pada filter ini.');
        return;
      }
      setPdfPreview({
        title: `Rincian Objek Pengeluaran (${periodLabel})`,
        fileName: `Rincian_Objek_${safePeriod}.pdf`,
        defaultMargins: DEFAULT_PORTRAIT_MARGINS,
        buildPdf: (margins) =>
          buildRincianObjekPdf({
            organization,
            year,
            periodLabel,
            reports: rincianReports,
            sig,
            margins,
          }),
      });
    } else if (section === 'report-spj-fungsional') {
      setPdfPreview({
        title: `SPJ Fungsional C3 (${periodLabel})`,
        fileName: `SPJ_Fungsional_${safePeriod}.pdf`,
        defaultMargins: DEFAULT_LANDSCAPE_MARGINS,
        buildPdf: (margins) =>
          buildSpjFungsionalPdf({ organization, periodLabel, spj: spjReport, sig, margins }),
      });
    } else if (section === 'report-buku-pajak') {
      setPdfPreview({
        title: `Buku Pajak / PPh (${periodLabel})`,
        fileName: `Buku_Pajak_PPh_${safePeriod}.pdf`,
        defaultMargins: DEFAULT_PORTRAIT_MARGINS,
        buildPdf: (margins) =>
          buildBukuPajakPdf({
            organization,
            periodLabel,
            bukuPajak: bukuPajakReport,
            sig,
            margins,
          }),
      });
    } else if (section === 'report-lra') {
      if (lraReport.programs.length === 0) {
        pushToast('error', 'Tidak ada data program/kegiatan pada filter ini.');
        return;
      }
      const modeTitle = lraMode === 'REKAP' ? 'Rekap per Sub Kegiatan' : 'Rincian sampai Rekening';
      setPdfPreview({
        title: `Laporan Realisasi Anggaran - ${modeTitle} (${periodLabel})`,
        fileName: `LRA_${lraMode}_${safePeriod}.pdf`,
        defaultMargins: DEFAULT_LANDSCAPE_MARGINS,
        buildPdf: (margins) =>
          buildLraPdf({
            organization,
            periodLabel,
            report: lraReport,
            mode: lraMode,
            sig,
            margins,
          }),
      });
    } else {
      if (rekapData.byAccount.length === 0) {
        pushToast('error', 'Tidak ada data rekening anggaran untuk dicetak.');
        return;
      }
      setPdfPreview({
        title: `Rekapitulasi Anggaran & Realisasi (${periodLabel})`,
        fileName: `Rekapitulasi_SIPANDA_${safePeriod}.pdf`,
        defaultMargins: DEFAULT_LANDSCAPE_MARGINS,
        buildPdf: (margins) =>
          buildRekapPdf({
            organization,
            year,
            periodLabel,
            rows: rekapData.byAccount.map((r) => ({
              code: r.acc.code,
              name: r.acc.name,
              subCode: r.sub?.code || '-',
              definitif: r.definitif,
              perubahan: r.perubahan,
              pagu: r.pagu,
              realBulanIni: r.realBulanIni,
              realKumulatif: r.realKumulatif,
              sisa: r.sisa,
              pct: r.pct,
            })),
            sig,
            margins,
          }),
      });
    }
  };

  const handleExportExcel = () => {
    if (section === 'report-bku') {
      exportSheetsToExcel(`BKU_${periodLabel.replace(/\s+/g, '_')}`, [
        {
          name: 'Buku_Kas_Umum',
          rows: [
            ['No', 'Tanggal', 'Nomor', 'Kode Rekening', 'Uraian', 'Penerimaan', 'Pengeluaran'],
            ...bkuReport.rows.map((r) => [
              r.no,
              r.txDate ? formatDateId(r.txDate) : '-',
              r.bkuNumber,
              r.kodeRekening,
              r.description,
              r.penerimaan,
              r.pengeluaran,
            ]),
            ['', '', '', '', `Jumlah Bulan ${MONTH_NAMES_ID[month - 1]}`, bkuReport.bulanIni.penerimaan, bkuReport.bulanIni.pengeluaran],
            ['', '', '', '', 'Jumlah Sampai Bulan Lalu', bkuReport.sdBulanLalu.penerimaan, bkuReport.sdBulanLalu.pengeluaran],
            ['', '', '', '', `Jumlah Sampai Dengan Bulan ${MONTH_NAMES_ID[month - 1]}`, bkuReport.sdBulanIni.penerimaan, bkuReport.sdBulanIni.pengeluaran],
            ['', '', '', '', 'Sisa Kas Pada Hari Ini', bkuReport.sisaKas, ''],
          ],
        },
      ]);
      pushToast('success', 'Excel Buku Kas Umum berhasil diunduh.');
      return;
    }

    if (section === 'report-rincian-objek') {
      const sheets = rincianReports.map((rep) => ({
        name: rep.account.code.slice(0, 31),
        rows: [
          ['Kode Rekening', rep.account.code, 'Nama Rekening', rep.account.name, 'Pagu', rep.pagu],
          ['No', 'Tanggal', 'Nomor BKU', 'Uraian', 'LS', 'TU', 'UP/GU', 'Jumlah'],
          ...rep.rows.map((r) => [r.no, formatDateId(r.txDate), r.bkuNumber, r.description, r.lsAmount, r.tuAmount, r.upGuAmount, r.totalAmount]),
          ['', '', '', 'Jumlah bulan ini', rep.bulanIni.ls, rep.bulanIni.tu, rep.bulanIni.upGu, rep.bulanIni.total],
          ['', '', '', 'Jumlah Sampai Dengan Bulan Lalu', rep.sdBulanLalu.ls, rep.sdBulanLalu.tu, rep.sdBulanLalu.upGu, rep.sdBulanLalu.total],
          ['', '', '', 'Jumlah Sampai Dengan Bulan Ini', rep.sdBulanIni.ls, rep.sdBulanIni.tu, rep.sdBulanIni.upGu, rep.sdBulanIni.total],
          ['', '', '', 'Saldo Anggaran', '', '', '', rep.saldoAnggaran],
        ],
      }));
      exportSheetsToExcel(`Rincian_Objek_${periodLabel.replace(/\s+/g, '_')}`, sheets);
      pushToast('success', 'Excel Rincian Objek berhasil diunduh.');
      return;
    }

    if (section === 'report-spj-fungsional') {
      exportSheetsToExcel(`SPJ_Fungsional_${periodLabel.replace(/\s+/g, '_')}`, [
        {
          name: 'Halaman_1_Belanja',
          rows: [
            [
              'Kode Rekening',
              'Uraian',
              'Jumlah Anggaran',
              'LS Gaji (sd lalu)',
              'LS Gaji (bln ini)',
              'LS Gaji (sd ini)',
              'LS BJ (sd lalu)',
              'LS BJ (bln ini)',
              'LS BJ (sd ini)',
              'UP/GU/TU (sd lalu)',
              'UP/GU/TU (bln ini)',
              'UP/GU/TU (sd ini)',
              'Jumlah SPJ',
              'Sisa Pagu',
            ],
            ...spjReport.budgetRows.map((r) => [
              r.code,
              r.name,
              r.jumlahAnggaran,
              r.lsGaji.sdBulanLalu,
              r.lsGaji.bulanIni,
              r.lsGaji.sdBulanIni,
              r.lsBarangJasa.sdBulanLalu,
              r.lsBarangJasa.bulanIni,
              r.lsBarangJasa.sdBulanIni,
              r.upGuTu.sdBulanLalu,
              r.upGuTu.bulanIni,
              r.upGuTu.sdBulanIni,
              r.jumlahSpjKumulatif,
              r.sisaPagu,
            ]),
          ],
        },
        {
          name: 'Halaman_2_Kas',
          rows: [
            [
              'Bagian',
              'Uraian',
              'LS Gaji (sd lalu)',
              'LS Gaji (bln ini)',
              'LS Gaji (sd ini)',
              'LS BJ (sd lalu)',
              'LS BJ (bln ini)',
              'LS BJ (sd ini)',
              'UP/GU/TU (sd lalu)',
              'UP/GU/TU (bln ini)',
              'UP/GU/TU (sd ini)',
              'Jumlah Kumulatif',
            ],
            ...spjReport.penerimaanRows.map((r) => [
              'PENERIMAAN',
              r.label,
              r.lsGaji.sdBulanLalu,
              r.lsGaji.bulanIni,
              r.lsGaji.sdBulanIni,
              r.lsBarangJasa.sdBulanLalu,
              r.lsBarangJasa.bulanIni,
              r.lsBarangJasa.sdBulanIni,
              r.upGuTu.sdBulanLalu,
              r.upGuTu.bulanIni,
              r.upGuTu.sdBulanIni,
              r.jumlahKumulatif,
            ]),
            ...spjReport.pengeluaranRows.map((r) => [
              'PENGELUARAN',
              r.label,
              r.lsGaji.sdBulanLalu,
              r.lsGaji.bulanIni,
              r.lsGaji.sdBulanIni,
              r.lsBarangJasa.sdBulanLalu,
              r.lsBarangJasa.bulanIni,
              r.lsBarangJasa.sdBulanIni,
              r.upGuTu.sdBulanLalu,
              r.upGuTu.bulanIni,
              r.upGuTu.sdBulanIni,
              r.jumlahKumulatif,
            ]),
            [
              'SALDO',
              'Saldo',
              spjReport.saldo.lsGaji.sdBulanLalu,
              spjReport.saldo.lsGaji.bulanIni,
              spjReport.saldo.lsGaji.sdBulanIni,
              spjReport.saldo.lsBarangJasa.sdBulanLalu,
              spjReport.saldo.lsBarangJasa.bulanIni,
              spjReport.saldo.lsBarangJasa.sdBulanIni,
              spjReport.saldo.upGuTu.sdBulanLalu,
              spjReport.saldo.upGuTu.bulanIni,
              spjReport.saldo.upGuTu.sdBulanIni,
              spjReport.saldo.jumlah,
            ],
          ],
        },
      ]);
      pushToast('success', 'Excel SPJ Fungsional berhasil diunduh.');
      return;
    }

    if (section === 'report-buku-pajak') {
      const rows: (string | number)[][] = [['No', 'Tanggal', 'Uraian', 'Pemotongan', 'Penyetoran', 'Saldo']];
      bukuPajakReport.groups.forEach((g) => {
        g.rows.forEach((r) => rows.push([r.no, formatDateId(r.date), r.description, r.pemotongan, r.penyetoran, '']));
        rows.push(['', g.taxType.taxCode, `${g.taxType.taxName} - Bulan Ini`, g.bulanIni.pemotongan, g.bulanIni.penyetoran, g.bulanIni.saldo]);
        rows.push(['', '', `${g.taxType.taxName} - s.d Bulan lalu`, g.sdBulanLalu.pemotongan, g.sdBulanLalu.penyetoran, g.sdBulanLalu.saldo]);
        rows.push(['', '', `${g.taxType.taxName} - s.d Bulan ini`, g.sdBulanIni.pemotongan, g.sdBulanIni.penyetoran, g.sdBulanIni.saldo]);
      });
      exportSheetsToExcel(`Buku_Pajak_${periodLabel.replace(/\s+/g, '_')}`, [{ name: 'Buku_Pajak', rows }]);
      pushToast('success', 'Excel Buku Pajak/PPh berhasil diunduh.');
      return;
    }

    if (section === 'report-lra') {
      exportLraToExcel(`LRA_${lraMode}_${periodLabel.replace(/\s+/g, '_')}`, lraReport, lraMode);
      pushToast('success', `Excel LRA (${lraMode === 'REKAP' ? 'Rekap per Sub Kegiatan' : 'Rincian sampai Rekening'}) berhasil diunduh.`);
      return;
    }

    // Recapitulations multi-sheet export
    exportSheetsToExcel(`Rekapitulasi_SIPANDA_${periodLabel.replace(/\s+/g, '_')}`, [
      {
        name: 'Rekap_Rekening',
        rows: [
          ['Kode Kegiatan', 'Kode Sub Kegiatan', 'Kode Rekening', 'Nama Rekening', 'Definitif', 'Perubahan', 'Pagu Aktif', 'Realisasi Bln Ini', 'Realisasi s.d. Ini', 'Sisa Pagu', 'Serapan (%)'],
          ...rekapData.byAccount.map((r) => [
            r.act?.code || '',
            r.sub?.code || '',
            r.acc.code,
            r.acc.name,
            r.definitif,
            r.perubahan,
            r.pagu,
            r.realBulanIni,
            r.realKumulatif,
            r.sisa,
            Number(r.pct.toFixed(2)),
          ]),
        ],
      },
      {
        name: 'Rekap_Kegiatan',
        rows: [
          ['Kode Kegiatan', 'Nama Kegiatan', 'PA/KPA', 'Pagu Aktif', 'Realisasi s.d. Ini', 'Sisa Pagu', 'Serapan (%)'],
          ...rekapData.byActivity.map((r) => [r.act.code, r.act.name, r.paName, r.pagu, r.realKumulatif, r.sisa, Number(r.pct.toFixed(2))]),
        ],
      },
      {
        name: 'Rekap_Sub_Kegiatan',
        rows: [
          ['Kode Sub Kegiatan', 'Nama Sub Kegiatan', 'PPTK', 'Bendahara', 'Pagu Aktif', 'Realisasi s.d. Ini', 'Sisa Pagu', 'Serapan (%)'],
          ...rekapData.bySubActivity.map((r) => [r.sub.code, r.sub.name, r.pptkName, r.bendName, r.pagu, r.realKumulatif, r.sisa, Number(r.pct.toFixed(2))]),
        ],
      },
      {
        name: 'Realisasi_Bulanan',
        rows: [
          ['Bulan', 'Penerimaan NPD', 'Realisasi Belanja Bruto', 'Pemotongan Pajak', 'Penyetoran Pajak'],
          ...rekapData.byMonth.map((m) => [m.name, m.npd, m.real, m.taxIn, m.taxOut]),
        ],
      },
    ]);
    pushToast('success', 'Excel Rekapitulasi Lengkap berhasil diunduh.');
  };

  return (
    <div className="space-y-5">
      {/* Sticky Filter & Action Toolbar */}
      <div className="sticky-filter-bar bg-white/95 backdrop-blur-xs border border-slate-200 rounded-xl p-4 space-y-3 shadow-xs no-print">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 text-xs font-bold text-[#15462E]">
              <Filter className="w-4 h-4 text-[#288C54]" />
              <span>Parameter Filter & Aksi Laporan</span>
            </div>
            {section === 'report-lra' && (
              <div className="inline-flex items-center rounded-lg border border-slate-300 bg-slate-100 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setLraMode('REKAP')}
                  className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer transition-colors ${
                    lraMode === 'REKAP'
                      ? 'bg-[#288C54] text-white shadow-xs'
                      : 'text-slate-700 hover:text-slate-900'
                  }`}
                >
                  Rekap per Sub Kegiatan
                </button>
                <button
                  type="button"
                  onClick={() => setLraMode('RINCIAN')}
                  className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer transition-colors ${
                    lraMode === 'RINCIAN'
                      ? 'bg-[#288C54] text-white shadow-xs'
                      : 'text-slate-700 hover:text-slate-900'
                  }`}
                >
                  Rincian sampai Rekening
                </button>
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowPreview((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              {showPreview ? 'Sembunyikan Tabel' : 'Tampilkan Tabel'}
            </button>
            <button
              type="button"
              onClick={handleOpenPrintPreview}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#E8F838] hover:bg-[#dce92f] text-[#15462E] text-xs font-bold cursor-pointer shadow-xs"
            >
              <Printer className="w-3.5 h-3.5" />
              Preview &amp; Cetak PDF
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#288C54] hover:bg-[#1B4D35] text-white text-xs font-semibold cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Export Excel
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <SearchableSelect
            value={selectedFiscalYearId}
            onChange={(e) => setSelectedFiscalYearId(e.target.value)}
            className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
          >
            {fiscalYears.map((fy) => (
              <option key={fy.id} value={fy.id}>
                TA {fy.year}
              </option>
            ))}
          </SearchableSelect>
          <SearchableSelect
            value={month}
            onChange={(e) => setMonth(Number(e.target.value))}
            className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
          >
            {MONTH_NAMES_ID.map((m, i) => (
              <option key={m} value={i + 1}>
                Bulan: {m}
              </option>
            ))}
          </SearchableSelect>
          <SearchableSelect
            value={activityId}
            onChange={(e) => {
              setActivityId(e.target.value);
              setSubActivityId('');
              setBudgetAccountId('');
            }}
            className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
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
            onChange={(e) => {
              setSubActivityId(e.target.value);
              setBudgetAccountId('');
            }}
            className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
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
            value={treasurerOfficialId}
            onChange={(e) => setTreasurerOfficialId(e.target.value)}
            className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
          >
            <option value="">Semua Bendahara</option>
            {treasurers.map((t) => (
              <option key={t.id} value={t.id}>
                {formatOfficialName(t)}
              </option>
            ))}
          </SearchableSelect>
          <SearchableSelect
            value={budgetAccountId}
            onChange={(e) => setBudgetAccountId(e.target.value)}
            className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
          >
            <option value="">Semua Rekening Belanja</option>
            {scopedBudgetAccounts
              .filter((a) => (!activityId || a.activityId === activityId) && (!subActivityId || a.subActivityId === subActivityId))
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} - {a.name}
                </option>
              ))}
          </SearchableSelect>
        </div>
      </div>

      {effectiveRole === 'PBPP' && scopedSubActivities.length === 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-900 no-print">
          <p className="font-bold">Belum Ada Sub Kegiatan yang Ditugaskan</p>
          <p className="mt-0.5 text-amber-800">
            Akun Pembantu BPP Anda belum diampu ke Sub Kegiatan mana pun pada Tahun Anggaran ini. Hubungi Administrator untuk mengatur penugasan di menu Penugasan Kegiatan.
          </p>
        </div>
      )}

      {effectiveRole === 'ADMIN' && duplicateBudgetStats.totalDuplicateDocs > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 no-print">
          <div className="text-xs text-red-800">
            <p className="font-bold">
              Terdeteksi {duplicateBudgetStats.totalDuplicateDocs} dokumen anggaran ganda di database
              ({duplicateBudgetStats.duplicateActivities} kegiatan, {duplicateBudgetStats.duplicateSubActivities} sub kegiatan, {duplicateBudgetStats.duplicateBudgetAccounts} rekening).
            </p>
            <p className="text-[11px] text-red-700 mt-0.5">
              Tampilan sudah digabungkan otomatis. Klik tombol di samping untuk menghapus dokumen ganda permanen dari database.
            </p>
          </div>
          <button
            type="button"
            disabled={cleaningDupes}
            onClick={async () => {
              setCleaningDupes(true);
              try {
                await cleanupDuplicateBudgetData();
              } finally {
                setCleaningDupes(false);
              }
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#E05252] hover:bg-[#c84343] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer shrink-0"
          >
            <Sparkles className={`w-3.5 h-3.5 ${cleaningDupes ? 'animate-spin' : ''}`} />
            {cleaningDupes ? 'Membersihkan...' : `Bersihkan Data Ganda (${duplicateBudgetStats.totalDuplicateDocs})`}
          </button>
        </div>
      )}

      {/* 1. BUKU KAS UMUM (08 BKU) */}
      {showPreview && section === 'report-bku' && (
        <div className="bg-white border border-slate-300 rounded-xl p-6 sm:p-10 shadow-sm print:shadow-none print:border-0 print:p-0 text-black max-w-[920px] mx-auto overflow-x-auto">
          <ReportKopHeader organization={organization} />
          <div className="text-center font-bold text-sm leading-tight uppercase">
            <p>BUKU KAS UMUM</p>
          </div>

          <div className="mt-5 grid grid-cols-[230px_1fr] gap-y-1 text-xs">
            <span>S K P D</span>
            <span className="font-bold">{skpdClean}</span>
            <span>Pengguna Anggaran/Kuasa PA</span>
            <span className="font-bold">{sig.kpaName}</span>
            <span>Bendahara Penerimaan/Pengeluaran</span>
            <span />
            <span>PA/KPA/PPTK-NIP</span>
            <span className="font-bold">{sig.pptkName} / {sig.pptkNip}</span>
            <span>Bendahara Pembantu - NIP</span>
            <span className="font-bold">{sig.treasurerName} / {sig.treasurerNip}</span>
            <span>Bulan</span>
            <span className="font-bold">{periodLabel}</span>
          </div>

          <table className="w-full border-collapse border border-black text-[11px] mt-3">
            <thead>
              <tr className="font-bold text-center bg-white">
                <th className="border border-black px-1.5 py-1.5 w-9">No.</th>
                <th className="border border-black px-1.5 py-1.5 w-24">Tanggal</th>
                <th className="border border-black px-1.5 py-1.5 w-28">Nomor</th>
                <th className="border border-black px-1.5 py-1.5 w-32">Kode Rekening</th>
                <th className="border border-black px-2 py-1.5">Uraian</th>
                <th className="border border-black px-2 py-1.5 w-24">Penerimaan</th>
                <th className="border border-black px-2 py-1.5 w-24">Pengeluaran</th>
              </tr>
            </thead>
            <tbody>
              {bkuReport.rows.map((r) => (
                <tr key={`${r.no}_${r.sortKey}`} className="align-top">
                  <td className="border border-black px-1.5 py-1 text-center tabular-nums">{r.no}</td>
                  <td className="border border-black px-1.5 py-1 text-center whitespace-nowrap">
                    {r.txDate ? formatDateId(r.txDate) : '-'}
                  </td>
                  <td className="border border-black px-1.5 py-1 text-[10px] break-all">{r.bkuNumber}</td>
                  <td className="border border-black px-1.5 py-1 text-center text-[10px] break-all">{r.kodeRekening}</td>
                  <td className="border border-black px-2 py-1">{r.description}</td>
                  <td className="border border-black px-2 py-1 text-right tabular-nums">{formatNumber(r.penerimaan)}</td>
                  <td className="border border-black px-2 py-1 text-right tabular-nums">{formatNumber(r.pengeluaran)}</td>
                </tr>
              ))}
              {bkuReport.rows.length === 0 && (
                <tr>
                  <td colSpan={7} className="border border-black px-3 py-6 text-center text-slate-500">
                    Tidak ada transaksi BKU pada bulan {periodLabel}.
                  </td>
                </tr>
              )}
              <tr className="font-bold">
                <td colSpan={4} className="border border-black px-2 py-1" />
                <td className="border border-black px-2 py-1 text-center">Jumlah Bulan &nbsp; {MONTH_NAMES_ID[month - 1]}</td>
                <td className="border border-black px-2 py-1 text-right tabular-nums">{formatNumber(bkuReport.bulanIni.penerimaan)}</td>
                <td className="border border-black px-2 py-1 text-right tabular-nums">{formatNumber(bkuReport.bulanIni.pengeluaran)}</td>
              </tr>
              <tr className="font-bold">
                <td colSpan={4} className="border border-black px-2 py-1" />
                <td className="border border-black px-2 py-1 text-center">Jumlah Sampai Bulan Lalu</td>
                <td className="border border-black px-2 py-1 text-right tabular-nums">{formatNumber(bkuReport.sdBulanLalu.penerimaan)}</td>
                <td className="border border-black px-2 py-1 text-right tabular-nums">{formatNumber(bkuReport.sdBulanLalu.pengeluaran)}</td>
              </tr>
              <tr className="font-bold">
                <td colSpan={4} className="border border-black px-2 py-1" />
                <td className="border border-black px-2 py-1 text-center">Jumlah Sampai Dengan Bulan &nbsp; {MONTH_NAMES_ID[month - 1]}</td>
                <td className="border border-black px-2 py-1 text-right tabular-nums">{formatNumber(bkuReport.sdBulanIni.penerimaan)}</td>
                <td className="border border-black px-2 py-1 text-right tabular-nums">{formatNumber(bkuReport.sdBulanIni.pengeluaran)}</td>
              </tr>
            </tbody>
          </table>

          <div className="mt-3 text-xs space-y-1.5">
            <div className="flex justify-between items-center">
              <span>Sisa Kas Pada hari ini</span>
              <span className="font-bold tabular-nums">{formatNumber(bkuReport.sisaKas)}</span>
            </div>
            <p className="pt-1">Oleh kami Didapat Rp. {bkuReport.sisaKas > 0 ? formatNumber(bkuReport.sisaKas) : ''}</p>
            <p>Terbilang : {bkuReport.sisaKas > 0 ? terbilangRupiah(bkuReport.sisaKas) : '(rupiah)'}</p>
            <div className="pl-4 pt-1 space-y-0.5">
              <p>a. Tunai &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; Rp. {bkuReport.tunai > 0 ? formatNumber(bkuReport.tunai) : ''}</p>
              <p>b. Saldo Bank &nbsp; Rp. {bkuReport.saldoBank > 0 ? formatNumber(bkuReport.saldoBank) : ''}</p>
            </div>
          </div>

          <SignatureBlockPreview
            city={organization.citySignature || 'Cilacap'}
            periodLabel={periodLabel}
            sig={sig}
          />
        </div>
      )}

      {/* 2. REKAPITULASI PENGELUARAN PER RINCIAN OBJEK */}
      {showPreview && section === 'report-rincian-objek' && (
        <div className="space-y-8">
          {rincianReports.map((rep) => (
            <div
              key={rep.account.id}
              className="bg-white border border-slate-300 rounded-xl p-6 sm:p-10 shadow-sm print:shadow-none print:border-0 print:p-0 text-black max-w-[920px] mx-auto overflow-x-auto break-after-page"
            >
              <ReportKopHeader organization={organization} />
              <div className="text-center font-bold text-sm leading-tight uppercase">
                <p>BUKU REKAPITULASI PENGELUARAN</p>
                <p>PER RINCIAN OBJEK</p>
              </div>

              <div className="mt-5 grid grid-cols-[150px_1fr] gap-y-1 text-xs">
                <span>S K P D</span>
                <span className="font-bold">{skpdClean}</span>
                <span>Kode Rekening</span>
                <span className="font-bold">{rep.account.code}</span>
                <span>Nama Rekening</span>
                <span className="font-bold">{rep.account.name}</span>
                <span>Jumlah Anggaran</span>
                <span className="font-bold tabular-nums">Rp. &nbsp;&nbsp;&nbsp; {formatNumber(rep.pagu)}</span>
                <span>Tahun Anggaran</span>
                <span className="font-bold">{year}</span>
                <span>Bulan</span>
                <span>{periodLabel}</span>
              </div>

              <p className="text-[11px] mt-3 mb-1.5">
                ---{rep.subActivity?.code || ''}. {rep.subActivity?.name || ''}
              </p>

              <table className="w-full border-collapse border border-black text-[11px]">
                <thead>
                  <tr className="font-bold text-center">
                    <th rowSpan={2} className="border border-black px-1.5 py-1.5 w-9">No.</th>
                    <th rowSpan={2} className="border border-black px-1.5 py-1.5 w-24">Tanggal</th>
                    <th rowSpan={2} className="border border-black px-1.5 py-1.5 w-24">Nomor<br />BKU</th>
                    <th rowSpan={2} className="border border-black px-2 py-1.5">Uraian</th>
                    <th colSpan={4} className="border border-black px-2 py-1">Pengeluaran</th>
                  </tr>
                  <tr className="font-bold text-center">
                    <th className="border border-black px-1.5 py-1 w-20">LS</th>
                    <th className="border border-black px-1.5 py-1 w-20">TU</th>
                    <th className="border border-black px-1.5 py-1 w-24">UP/GU</th>
                    <th className="border border-black px-1.5 py-1 w-24">Jumlah</th>
                  </tr>
                </thead>
                <tbody>
                  {rep.rows.map((r) => (
                    <tr key={r.txId} className="align-top">
                      <td className="border border-black px-1.5 py-1 text-center tabular-nums">{r.no}</td>
                      <td className="border border-black px-1.5 py-1 text-center whitespace-nowrap">{formatDateId(r.txDate)}</td>
                      <td className="border border-black px-1.5 py-1 text-[10px] break-all">{r.bkuNumber}</td>
                      <td className="border border-black px-2 py-1">{r.description}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.lsAmount)}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.tuAmount)}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.upGuAmount)}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.totalAmount)}</td>
                    </tr>
                  ))}
                  {rep.rows.length === 0 && (
                    <tr>
                      <td colSpan={8} className="border border-black px-3 py-4 text-center text-slate-500">
                        Belum ada transaksi belanja bulan {periodLabel} pada rekening ini.
                      </td>
                    </tr>
                  )}
                  <tr className="font-bold">
                    <td colSpan={3} className="border-l border-t border-black" />
                    <td className="border-r border-t border-black px-2 py-1">Jumlah bulan ini</td>
                    <td className="border border-black px-1.5 py-1 text-right tabular-nums font-normal">{formatNumber(rep.bulanIni.ls)}</td>
                    <td className="border border-black px-1.5 py-1 text-right tabular-nums font-normal">{formatNumber(rep.bulanIni.tu)}</td>
                    <td className="border border-black px-1.5 py-1 text-right tabular-nums font-normal">{formatNumber(rep.bulanIni.upGu)}</td>
                    <td className="border border-black px-1.5 py-1 text-right tabular-nums font-normal">{formatNumber(rep.bulanIni.total)}</td>
                  </tr>
                  <tr className="font-bold">
                    <td colSpan={3} className="border-l border-black" />
                    <td className="border-r border-black px-2 py-1">Jumlah Sampai Dengan Bulan Lalu</td>
                    <td className="border border-black px-1.5 py-1 text-right tabular-nums font-normal">{formatNumber(rep.sdBulanLalu.ls)}</td>
                    <td className="border border-black px-1.5 py-1 text-right tabular-nums font-normal">{formatNumber(rep.sdBulanLalu.tu)}</td>
                    <td className="border border-black px-1.5 py-1 text-right tabular-nums font-normal">{formatNumber(rep.sdBulanLalu.upGu)}</td>
                    <td className="border border-black px-1.5 py-1 text-right tabular-nums font-normal">{formatNumber(rep.sdBulanLalu.total)}</td>
                  </tr>
                  <tr className="font-bold">
                    <td colSpan={3} className="border-l border-b border-black" />
                    <td className="border-r border-b border-black px-2 py-1">Jumlah Sampai Dengan Bulan Ini</td>
                    <td className="border border-black px-1.5 py-1 text-right tabular-nums font-normal">{formatNumber(rep.sdBulanIni.ls)}</td>
                    <td className="border border-black px-1.5 py-1 text-right tabular-nums font-normal">{formatNumber(rep.sdBulanIni.tu)}</td>
                    <td className="border border-black px-1.5 py-1 text-right tabular-nums font-normal">{formatNumber(rep.sdBulanIni.upGu)}</td>
                    <td className="border border-black px-1.5 py-1 text-right tabular-nums font-normal">{formatNumber(rep.sdBulanIni.total)}</td>
                  </tr>
                  <tr className="font-bold">
                    <td colSpan={3} className="border border-black" />
                    <td className="border border-black px-2 py-1">Saldo Anggaran</td>
                    <td className="border border-black" />
                    <td className="border border-black" />
                    <td className="border border-black" />
                    <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(rep.saldoAnggaran)}</td>
                  </tr>
                </tbody>
              </table>

              <SignatureBlockPreview
                city={organization.citySignature || 'Cilacap'}
                periodLabel={periodLabel}
                sig={sig}
              />
            </div>
          ))}
        </div>
      )}

      {/* 3. SPJ FUNGSIONAL (C3) */}
      {showPreview && section === 'report-spj-fungsional' && (
        <div className="space-y-6">
          {/* Page 1 */}
          <div className="bg-white border border-slate-300 rounded-xl p-5 sm:p-8 shadow-sm print:shadow-none print:border-0 print:p-0 text-black overflow-x-auto break-after-page">
            <div className="min-w-[1060px]">
              <ReportKopHeader organization={organization} variant="landscape" />
              <div className="text-center font-bold text-sm leading-tight uppercase">
                <p>LAPORAN PERTANGGUNGJAWABAN BENDAHARA PENGELUARAN PEMBANTU</p>
                <p className="underline">(SPJ BELANJA)</p>
              </div>

              <div className="mt-4 grid grid-cols-[310px_1fr] gap-y-1 text-xs">
                <span>S K P D</span>
                <span className="font-bold">{skpdClean}</span>
                <span>Pengguna Anggaran / Kuasa PA / PPTK</span>
                <span className="font-bold">{sig.kpaName}</span>
                <span>Bendahara Pengeluaran / Pengeluaran Pembantu</span>
                <span className="font-bold">{sig.treasurerName}</span>
                <span>Bulan</span>
                <span className="font-bold">{periodLabel}</span>
              </div>

              <table className="w-full border-collapse border border-black text-[10px] mt-3">
              <thead>
                <tr className="font-bold text-center">
                  <th rowSpan={2} className="border border-black px-1.5 py-1.5 w-28">Kode<br />Rekening</th>
                  <th rowSpan={2} className="border border-black px-2 py-1.5">Uraian</th>
                  <th rowSpan={2} className="border border-black px-1.5 py-1.5 w-22">Jumlah<br />Anggaran</th>
                  <th colSpan={3} className="border border-black px-1 py-1">SPJ - LS Gaji</th>
                  <th colSpan={3} className="border border-black px-1 py-1">SPJ - LS Barang &amp; Jasa</th>
                  <th colSpan={3} className="border border-black px-1 py-1">SPJ - UP/GU/TU</th>
                  <th rowSpan={2} className="border border-black px-1.5 py-1.5 w-24">Jumlah SPJ<br />Bulan Ini</th>
                  <th rowSpan={2} className="border border-black px-1.5 py-1.5 w-24">Sisa Pagu<br />Anggaran</th>
                </tr>
                <tr className="font-bold text-center">
                  <th className="border border-black px-1 py-1">sd. bln lalu</th>
                  <th className="border border-black px-1 py-1">bulan ini</th>
                  <th className="border border-black px-1 py-1">sd. bln ini</th>
                  <th className="border border-black px-1 py-1">sd. bln lalu</th>
                  <th className="border border-black px-1 py-1">bulan ini</th>
                  <th className="border border-black px-1 py-1">sd. bln ini</th>
                  <th className="border border-black px-1 py-1">sd. bln lalu</th>
                  <th className="border border-black px-1 py-1">bulan ini</th>
                  <th className="border border-black px-1 py-1">sd. bln ini</th>
                </tr>
              </thead>
              <tbody>
                {spjReport.budgetRows.map((r, idx) => {
                  const isBold = r.level !== 'ACCOUNT';
                  return (
                    <tr key={`${r.code}_${idx}`} className={`align-top ${isBold ? 'font-bold' : ''}`}>
                      <td className={`border border-black px-1.5 py-1 ${r.level === 'ACCOUNT' ? 'text-center' : 'text-left'}`}>
                        {r.code}
                      </td>
                      <td className={`border border-black px-2 py-1 ${r.level === 'TOTAL' ? 'text-right' : 'text-left'}`}>
                        {r.name}
                      </td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.jumlahAnggaran)}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.lsGaji.sdBulanLalu)}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.lsGaji.bulanIni)}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.lsGaji.sdBulanIni)}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.lsBarangJasa.sdBulanLalu)}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.lsBarangJasa.bulanIni)}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.lsBarangJasa.sdBulanIni)}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.upGuTu.sdBulanLalu)}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.upGuTu.bulanIni)}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.upGuTu.sdBulanIni)}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.jumlahSpjKumulatif)}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.sisaPagu)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </div>

          {/* Page 2: Penerimaan & Pengeluaran */}
          <div className="bg-white border border-slate-300 rounded-xl p-5 sm:p-8 shadow-sm print:shadow-none print:border-0 print:p-0 text-black overflow-x-auto">
            <table className="w-full border-collapse border border-black text-[10px] min-w-[1060px]">
              <thead>
                <tr className="font-bold text-center">
                  <th rowSpan={2} className="border border-black px-1.5 py-1.5 w-28">Kode<br />Rekening</th>
                  <th rowSpan={2} className="border border-black px-2 py-1.5">Uraian</th>
                  <th rowSpan={2} className="border border-black px-1.5 py-1.5 w-22">Jumlah<br />Anggaran</th>
                  <th colSpan={3} className="border border-black px-1 py-1">SPJ - LS Gaji</th>
                  <th colSpan={3} className="border border-black px-1 py-1">SPJ - LS Barang &amp; Jasa</th>
                  <th colSpan={3} className="border border-black px-1 py-1">SPJ - UP/GU/TU</th>
                  <th rowSpan={2} className="border border-black px-1.5 py-1.5 w-24">Jumlah SPJ<br />Bulan Ini</th>
                  <th rowSpan={2} className="border border-black px-1.5 py-1.5 w-24">Sisa Pagu<br />Anggaran</th>
                </tr>
                <tr className="font-bold text-center">
                  <th className="border border-black px-1 py-1">sd. bln lalu</th>
                  <th className="border border-black px-1 py-1">bulan ini</th>
                  <th className="border border-black px-1 py-1">sd. bln ini</th>
                  <th className="border border-black px-1 py-1">sd. bln lalu</th>
                  <th className="border border-black px-1 py-1">bulan ini</th>
                  <th className="border border-black px-1 py-1">sd. bln ini</th>
                  <th className="border border-black px-1 py-1">sd. bln lalu</th>
                  <th className="border border-black px-1 py-1">bulan ini</th>
                  <th className="border border-black px-1 py-1">sd. bln ini</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td colSpan={14} className="border border-black px-2 py-1 font-bold">PENERIMAAN</td>
                </tr>
                {spjReport.penerimaanRows.map((r, i) => {
                  const isTotal = r.label.startsWith('Jumlah');
                  return (
                    <tr key={`in_${i}`}>
                      <td className="border border-black px-1.5 py-1" />
                      <td className={`border border-black px-2 py-1 ${r.isBold ? 'font-bold' : ''} ${r.isIndent ? 'pl-6' : ''} ${isTotal ? 'text-right' : ''}`}>
                        {r.label}
                      </td>
                      <td className="border border-black px-1.5 py-1" />
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.lsGaji.sdBulanLalu)}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.lsGaji.bulanIni)}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.lsGaji.sdBulanIni)}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.lsBarangJasa.sdBulanLalu)}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.lsBarangJasa.bulanIni)}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.lsBarangJasa.sdBulanIni)}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.upGuTu.sdBulanLalu)}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.upGuTu.bulanIni)}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.upGuTu.sdBulanIni)}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.jumlahKumulatif)}</td>
                      <td className="border border-black px-1.5 py-1" />
                    </tr>
                  );
                })}
                <tr>
                  <td colSpan={14} className="border border-black px-2 py-1 font-bold">PENGELUARAN</td>
                </tr>
                {spjReport.pengeluaranRows.map((r, i) => {
                  const isTotal = r.label.startsWith('Jumlah');
                  return (
                    <tr key={`out_${i}`}>
                      <td className="border border-black px-1.5 py-1" />
                      <td className={`border border-black px-2 py-1 ${r.isBold ? 'font-bold' : ''} ${r.isIndent ? 'pl-6' : ''} ${isTotal ? 'text-right' : ''}`}>
                        {r.label}
                      </td>
                      <td className="border border-black px-1.5 py-1" />
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.lsGaji.sdBulanLalu)}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.lsGaji.bulanIni)}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.lsGaji.sdBulanIni)}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.lsBarangJasa.sdBulanLalu)}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.lsBarangJasa.bulanIni)}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.lsBarangJasa.sdBulanIni)}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.upGuTu.sdBulanLalu)}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.upGuTu.bulanIni)}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.upGuTu.sdBulanIni)}</td>
                      <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(r.jumlahKumulatif)}</td>
                      <td className="border border-black px-1.5 py-1" />
                    </tr>
                  );
                })}
                <tr className="font-bold">
                  <td className="border border-black px-1.5 py-1" />
                  <td className="border border-black px-2 py-1 text-right">Saldo</td>
                  <td className="border border-black px-1.5 py-1" />
                  <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(spjReport.saldo.lsGaji.sdBulanLalu)}</td>
                  <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(spjReport.saldo.lsGaji.bulanIni)}</td>
                  <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(spjReport.saldo.lsGaji.sdBulanIni)}</td>
                  <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(spjReport.saldo.lsBarangJasa.sdBulanLalu)}</td>
                  <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(spjReport.saldo.lsBarangJasa.bulanIni)}</td>
                  <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(spjReport.saldo.lsBarangJasa.sdBulanIni)}</td>
                  <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(spjReport.saldo.upGuTu.sdBulanLalu)}</td>
                  <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(spjReport.saldo.upGuTu.bulanIni)}</td>
                  <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(spjReport.saldo.upGuTu.sdBulanIni)}</td>
                  <td className="border border-black px-1.5 py-1 text-right tabular-nums">{formatNumber(spjReport.saldo.jumlah)}</td>
                  <td className="border border-black px-1.5 py-1" />
                </tr>
              </tbody>
            </table>

            <SignatureBlockPreview
              city={organization.citySignature || 'Cilacap'}
              periodLabel={periodLabel}
              sig={sig}
            />
          </div>
        </div>
      )}

      {/* 4. BUKU PAJAK/PPh */}
      {showPreview && section === 'report-buku-pajak' && (
        <div className="bg-white border border-slate-300 rounded-xl p-6 sm:p-10 shadow-sm print:shadow-none print:border-0 print:p-0 text-black max-w-[920px] mx-auto overflow-x-auto">
          <ReportKopHeader organization={organization} />
          <div className="text-center font-bold text-sm leading-tight uppercase">
            <p>BUKU PAJAK/PPh</p>
          </div>

          <div className="mt-5 grid grid-cols-[240px_1fr] gap-y-1 text-xs">
            <span>S K P D</span>
            <span className="font-bold">{skpdClean}</span>
            <span>Pengguna Anggaran/Kuasa PA</span>
            <span className="font-bold">{sig.kpaName}</span>
            <span>Bendahara Penerimaan/Pengeluaran</span>
            <span className="font-bold">{sig.treasurerName}</span>
            <span>Bulan</span>
            <span>{periodLabel}</span>
          </div>

          <table className="w-full border-collapse border border-black text-[11px] mt-3">
            <thead>
              <tr className="font-bold text-center">
                <th className="border border-black px-1.5 py-1.5 w-9">No.</th>
                <th className="border border-black px-1.5 py-1.5 w-24">Tanggal</th>
                <th colSpan={2} className="border border-black px-2 py-1.5">U r a i a n</th>
                <th className="border border-black px-2 py-1.5 w-24">Pemotongan</th>
                <th className="border border-black px-2 py-1.5 w-24">Penyetoran</th>
                <th className="border border-black px-2 py-1.5 w-22">Saldo</th>
              </tr>
            </thead>
            <tbody>
              {bukuPajakReport.groups.map((grp) => (
                <React.Fragment key={grp.taxType.id}>
                  {grp.rows.map((r) => (
                    <tr key={`${grp.taxType.id}_${r.no}`} className="align-top">
                      <td className="border border-black px-1.5 py-1 text-center tabular-nums">{r.no}</td>
                      <td className="border border-black px-1.5 py-1 text-center whitespace-nowrap">{formatDateId(r.date)}</td>
                      <td colSpan={2} className="border border-black px-2 py-1">{r.description}</td>
                      <td className="border border-black px-2 py-1 text-right tabular-nums">{formatNumber(r.pemotongan)}</td>
                      <td className="border border-black px-2 py-1 text-right tabular-nums">{formatNumber(r.penyetoran)}</td>
                      <td className="border border-black px-2 py-1" />
                    </tr>
                  ))}
                  <tr>
                    <td rowSpan={3} className="border border-black" />
                    <td rowSpan={3} className="border border-black px-1.5 py-1 text-center font-bold text-[10px] align-top">
                      {grp.taxType.taxCode}
                    </td>
                    <td rowSpan={3} className="border border-black px-2 py-1 font-bold align-top">
                      {grp.taxType.taxName}
                    </td>
                    <td className="border border-black px-2 py-1 font-bold">Bulan Ini</td>
                    <td className="border border-black px-2 py-1 text-right tabular-nums">{formatNumber(grp.bulanIni.pemotongan)}</td>
                    <td className="border border-black px-2 py-1 text-right tabular-nums">{formatNumber(grp.bulanIni.penyetoran)}</td>
                    <td className="border border-black px-2 py-1 text-right tabular-nums">{formatNumber(grp.bulanIni.saldo)}</td>
                  </tr>
                  <tr>
                    <td className="border border-black px-2 py-1 font-bold">s.d Bulan lalu</td>
                    <td className="border border-black px-2 py-1 text-right tabular-nums">{formatNumber(grp.sdBulanLalu.pemotongan)}</td>
                    <td className="border border-black px-2 py-1 text-right tabular-nums">{formatNumber(grp.sdBulanLalu.penyetoran)}</td>
                    <td className="border border-black px-2 py-1 text-right tabular-nums">{formatNumber(grp.sdBulanLalu.saldo)}</td>
                  </tr>
                  <tr>
                    <td className="border border-black px-2 py-1 font-bold">s.d. Bulan ini</td>
                    <td className="border border-black px-2 py-1 text-right tabular-nums">{formatNumber(grp.sdBulanIni.pemotongan)}</td>
                    <td className="border border-black px-2 py-1 text-right tabular-nums">{formatNumber(grp.sdBulanIni.penyetoran)}</td>
                    <td className="border border-black px-2 py-1 text-right tabular-nums">{formatNumber(grp.sdBulanIni.saldo)}</td>
                  </tr>
                </React.Fragment>
              ))}
              {/* Grand total 3 rows */}
              <tr>
                <td rowSpan={3} className="border border-black" />
                <td rowSpan={3} className="border border-black" />
                <td rowSpan={3} className="border border-black" />
                <td className="border border-black px-2 py-1 font-bold">Bulan Ini</td>
                <td className="border border-black px-2 py-1 text-right tabular-nums">{formatNumber(bukuPajakReport.grandTotal.bulanIni.pemotongan)}</td>
                <td className="border border-black px-2 py-1 text-right tabular-nums">{formatNumber(bukuPajakReport.grandTotal.bulanIni.penyetoran)}</td>
                <td className="border border-black px-2 py-1 text-right tabular-nums">{formatNumber(bukuPajakReport.grandTotal.bulanIni.saldo)}</td>
              </tr>
              <tr>
                <td className="border border-black px-2 py-1 font-bold">s.d Bulan lalu</td>
                <td className="border border-black px-2 py-1 text-right tabular-nums">{formatNumber(bukuPajakReport.grandTotal.sdBulanLalu.pemotongan)}</td>
                <td className="border border-black px-2 py-1 text-right tabular-nums">{formatNumber(bukuPajakReport.grandTotal.sdBulanLalu.penyetoran)}</td>
                <td className="border border-black px-2 py-1 text-right tabular-nums">{formatNumber(bukuPajakReport.grandTotal.sdBulanLalu.saldo)}</td>
              </tr>
              <tr>
                <td className="border border-black px-2 py-1 font-bold">s.d. Bulan ini</td>
                <td className="border border-black px-2 py-1 text-right tabular-nums">{formatNumber(bukuPajakReport.grandTotal.sdBulanIni.pemotongan)}</td>
                <td className="border border-black px-2 py-1 text-right tabular-nums">{formatNumber(bukuPajakReport.grandTotal.sdBulanIni.penyetoran)}</td>
                <td className="border border-black px-2 py-1 text-right tabular-nums">{formatNumber(bukuPajakReport.grandTotal.sdBulanIni.saldo)}</td>
              </tr>
            </tbody>
          </table>

          <SignatureBlockPreview
            city={organization.citySignature || 'Cilacap'}
            periodLabel={periodLabel}
            sig={sig}
          />
        </div>
      )}

      {/* 4B. LAPORAN REALISASI ANGGARAN (LRA: Rekap Sub Kegiatan / Rincian Rekening) */}
      {showPreview && section === 'report-lra' && (
        <div className="bg-white border border-slate-300 rounded-xl p-6 sm:p-8 shadow-sm print:shadow-none print:border-0 print:p-0 text-black max-w-[1150px] mx-auto overflow-x-auto">
          <div className="min-w-[920px]">
            <ReportKopHeader organization={organization} variant="landscape" />
            <div className="text-center font-bold text-xs sm:text-sm leading-snug uppercase">
              <p>REALISASI ANGGARAN</p>
              <p>BERDASARKAN PROGRAM, KEGIATAN, SUB KEGIATAN</p>
              <p>{lraReport.skpdUpper}</p>
              <p>{lraReport.regencyUpper}</p>
              <p className="font-normal normal-case text-xs mt-1">{lraReport.periodRangeLabel}</p>
            </div>

            <div className="mt-4">
              <table className="w-full border-collapse border border-black text-[11px]">
              <thead>
                <tr className="bg-[#D9D9D9] font-bold text-center">
                  <th className="border border-black px-2 py-2 w-12">NO</th>
                  <th className="border border-black px-2 py-2">PROGRAM/KEGIATAN/SUB KEGIATAN</th>
                  <th className="border border-black px-2 py-2 w-32">PAGU</th>
                  <th className="border border-black px-2 py-2 w-32">REALISASI</th>
                  <th className="border border-black px-2 py-2 w-32">SISA</th>
                  <th className="border border-black px-2 py-2 w-20">%</th>
                </tr>
              </thead>
              <tbody>
                {lraReport.programs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="border border-black px-3 py-6 text-center text-slate-500">
                      Belum ada data anggaran/realisasi pada filter ini.
                    </td>
                  </tr>
                ) : (
                  lraReport.programs.map((prog) => (
                    <React.Fragment key={prog.code}>
                      {/* Program row - #9BC2E6 */}
                      <tr className="bg-[#9BC2E6] font-bold">
                        <td className="border border-black px-2 py-1.5 text-center" />
                        <td className="border border-black px-2 py-1.5">
                          {prog.code} - {prog.name}
                        </td>
                        <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                          {formatNumber(prog.pagu)}
                        </td>
                        <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                          {formatNumber(prog.realisasi)}
                        </td>
                        <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                          {formatNumber(prog.sisa)}
                        </td>
                        <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                          {prog.pct.toFixed(2).replace('.', ',')}%
                        </td>
                      </tr>

                      {prog.activities.map((act) => (
                        <React.Fragment key={act.activityId}>
                          {/* Kegiatan row - #FFE699 */}
                          <tr className="bg-[#FFE699] font-bold">
                            <td className="border border-black px-2 py-1.5 text-center" />
                            <td className="border border-black px-2 py-1.5">
                              {act.code} - {act.name}
                            </td>
                            <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                              {formatNumber(act.pagu)}
                            </td>
                            <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                              {formatNumber(act.realisasi)}
                            </td>
                            <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                              {formatNumber(act.sisa)}
                            </td>
                            <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                              {act.pct.toFixed(2).replace('.', ',')}%
                            </td>
                          </tr>

                          {act.subActivities.map((sub) => (
                            <React.Fragment key={sub.subActivityId}>
                              {/* Sub Kegiatan row - #D9D9D9 */}
                              <tr className="bg-[#D9D9D9] font-bold">
                                <td className="border border-black px-2 py-1.5 text-center tabular-nums">
                                  {sub.no}
                                </td>
                                <td className="border border-black px-2 py-1.5">
                                  {sub.code} - {sub.name}
                                </td>
                                <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                                  {formatNumber(sub.pagu)}
                                </td>
                                <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                                  {formatNumber(sub.realisasi)}
                                </td>
                                <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                                  {formatNumber(sub.sisa)}
                                </td>
                                <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                                  {sub.pct.toFixed(2).replace('.', ',')}%
                                </td>
                              </tr>

                              {lraMode === 'RINCIAN' && (
                                <>
                                  {/* SKPD line - #C6E0B4 */}
                                  <tr className="bg-[#C6E0B4] font-bold">
                                    <td className="border border-black px-2 py-1 text-center" />
                                    <td className="border border-black px-2 py-1">{lraReport.skpdLine}</td>
                                    <td className="border border-black px-2 py-1" />
                                    <td className="border border-black px-2 py-1" />
                                    <td className="border border-black px-2 py-1" />
                                    <td className="border border-black px-2 py-1" />
                                  </tr>
                                  {sub.rekeningRows.map((rek) => (
                                    <tr key={rek.accountId} className="bg-white">
                                      <td className="border border-black px-2 py-1 text-center" />
                                      <td className="border border-black px-2 py-1 pl-4">
                                        {rek.code} - {rek.name}
                                      </td>
                                      <td className="border border-black px-2 py-1 text-right tabular-nums">
                                        {formatNumber(rek.pagu)}
                                      </td>
                                      <td className="border border-black px-2 py-1 text-right tabular-nums">
                                        {formatNumber(rek.realisasi)}
                                      </td>
                                      <td className="border border-black px-2 py-1 text-right tabular-nums">
                                        {formatNumber(rek.sisa)}
                                      </td>
                                      <td className="border border-black px-2 py-1 text-right tabular-nums">
                                        {rek.pct.toFixed(2).replace('.', ',')}%
                                      </td>
                                    </tr>
                                  ))}
                                </>
                              )}
                            </React.Fragment>
                          ))}
                        </React.Fragment>
                      ))}
                    </React.Fragment>
                  ))
                )}
              </tbody>
              {lraReport.programs.length > 0 && (
                <tfoot>
                  <tr className="bg-[#D9D9D9] font-bold">
                    <td className="border border-black px-2 py-1.5 text-center" colSpan={2}>
                      JUMLAH
                    </td>
                    <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                      {formatNumber(lraReport.totalPagu)}
                    </td>
                    <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                      {formatNumber(lraReport.totalRealisasi)}
                    </td>
                    <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                      {formatNumber(lraReport.totalSisa)}
                    </td>
                    <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                      {lraReport.totalPct.toFixed(2).replace('.', ',')}%
                    </td>
                  </tr>
                  <tr className="bg-white font-bold">
                    <td className="border border-black px-2 py-1.5 text-center" colSpan={2}>
                      PERSENTASE REALISASI KEUANGAN
                    </td>
                    <td className="border border-black px-2 py-1.5 text-center" colSpan={4}>
                      {lraReport.totalPct.toFixed(2).replace('.', ',')}%
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
            </div>
          </div>
        </div>
      )}

      {/* 5. REKAPITULASI ANGGARAN, KEGIATAN, SUB KEGIATAN & 10 LAPORAN REKAPITULASI */}
      {showPreview && !isOfficialPdfSection && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          {/* 10 Recap Tabs */}
          <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3 no-print">
            {[
              { id: 'anggaran', label: '1. Anggaran & Realisasi' },
              { id: 'kegiatan', label: '2. Per Kegiatan' },
              { id: 'sub_kegiatan', label: '3. Per Sub Kegiatan' },
              { id: 'rekening', label: '4. Per Rekening' },
              { id: 'pakpa', label: '5. Per PA/KPA' },
              { id: 'pptk', label: '6. Per PPTK' },
              { id: 'bendahara', label: '7. Per BP/BPP' },
              { id: 'bulanan', label: '8. Realisasi Bulanan' },
              { id: 'jenis_belanja', label: '9. Per Jenis Belanja' },
              { id: 'perubahan_sisa', label: '10. Definitif vs Perubahan & Sisa Pagu' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setRekapTab(t.id as RekapTab)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                  rekapTab === t.id
                    ? 'bg-[#288C54] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <ReportKopHeader organization={organization} variant="landscape" />
          <div className="text-center">
            <h3 className="text-sm font-bold text-slate-900 uppercase">
              REKAPITULASI ANGGARAN &amp; REALISASI BELANJA
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Periode s.d. {periodLabel} · Versi Pagu: {activeFiscalYear?.activeBudgetVersion === 'PERUBAHAN' ? 'Perubahan' : 'Definitif'}
            </p>
          </div>

          {(rekapTab === 'anggaran' || rekapTab === 'rekening') && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-600 bg-slate-50">
                    <th className="text-left py-2.5 px-3 font-semibold">Kode / Rekening</th>
                    <th className="text-left py-2.5 px-3 font-semibold">Sub Kegiatan</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Pagu Aktif</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Realisasi {MONTH_SHORT_ID[month - 1]}</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Realisasi s.d. {MONTH_SHORT_ID[month - 1]}</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Sisa Pagu</th>
                    <th className="text-right py-2.5 px-3 font-semibold">%</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rekapData.byAccount.map((r) => (
                    <tr key={r.acc.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3">
                        <span className="font-mono font-semibold text-blue-600">{r.acc.code}</span>
                        <p className="text-slate-700">{r.acc.name}</p>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">{r.sub?.code}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatRupiah(r.pagu)}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatRupiah(r.realBulanIni)}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-blue-600">{formatRupiah(r.realKumulatif)}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700">{formatRupiah(r.sisa)}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{r.pct.toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {rekapTab === 'kegiatan' && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="text-left py-2.5 px-3 font-semibold">Kode Kegiatan</th>
                    <th className="text-left py-2.5 px-3 font-semibold">Nama Kegiatan</th>
                    <th className="text-left py-2.5 px-3 font-semibold">PA/KPA</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Pagu Aktif</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Realisasi s.d. {MONTH_SHORT_ID[month - 1]}</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Sisa Pagu</th>
                    <th className="text-right py-2.5 px-3 font-semibold">%</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rekapData.byActivity.map((r) => (
                    <tr key={r.act.id}>
                      <td className="py-2.5 px-3 font-mono font-semibold text-blue-600">{r.act.code}</td>
                      <td className="py-2.5 px-3">{r.act.name}</td>
                      <td className="py-2.5 px-3 text-slate-600">{r.paName}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatRupiah(r.pagu)}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">{formatRupiah(r.realKumulatif)}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700">{formatRupiah(r.sisa)}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{r.pct.toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {rekapTab === 'sub_kegiatan' && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="text-left py-2.5 px-3 font-semibold">Kode Sub Kegiatan</th>
                    <th className="text-left py-2.5 px-3 font-semibold">Uraian Sub Kegiatan</th>
                    <th className="text-left py-2.5 px-3 font-semibold">PPTK / Bendahara</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Pagu Aktif</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Realisasi s.d. {MONTH_SHORT_ID[month - 1]}</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Sisa Pagu</th>
                    <th className="text-right py-2.5 px-3 font-semibold">%</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rekapData.bySubActivity.map((r) => (
                    <tr key={r.sub.id}>
                      <td className="py-2.5 px-3 font-mono font-semibold text-blue-600">{r.sub.code}</td>
                      <td className="py-2.5 px-3">{r.sub.name}</td>
                      <td className="py-2.5 px-3 text-slate-600">
                        PPTK: {r.pptkName}
                        <br />
                        Bendahara: {r.bendName}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatRupiah(r.pagu)}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">{formatRupiah(r.realKumulatif)}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700">{formatRupiah(r.sisa)}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{r.pct.toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {(rekapTab === 'pakpa' || rekapTab === 'pptk' || rekapTab === 'bendahara') && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="text-left py-2.5 px-3 font-semibold">Nama Pejabat</th>
                    <th className="text-left py-2.5 px-3 font-semibold">NIP</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Sub Kegiatan</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Total Pagu</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Realisasi</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Sisa Pagu</th>
                    <th className="text-right py-2.5 px-3 font-semibold">%</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(rekapTab === 'pakpa'
                    ? rekapData.byPaKpa
                    : rekapTab === 'pptk'
                      ? rekapData.byPptk
                      : rekapData.byTreasurer
                  ).map((row, idx) => (
                    <tr key={idx}>
                      <td className="py-2.5 px-3 font-semibold text-slate-900">{row.officialName}</td>
                      <td className="py-2.5 px-3 font-mono text-slate-600">{row.nip}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{row.subCount}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatRupiah(row.pagu)}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatRupiah(row.real)}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700">{formatRupiah(row.sisa)}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{row.pct.toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {rekapTab === 'bulanan' && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="text-left py-2.5 px-3 font-semibold">Bulan</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Penerimaan NPD</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Realisasi Belanja Bruto</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Pemotongan Pajak</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Penyetoran Pajak</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rekapData.byMonth.map((m) => (
                    <tr key={m.month}>
                      <td className="py-2 px-3 font-medium">{m.name}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{formatRupiah(m.npd)}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-blue-600">{formatRupiah(m.real)}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{formatRupiah(m.taxIn)}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-700">{formatRupiah(m.taxOut)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {rekapTab === 'jenis_belanja' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="text-left py-2 px-3 font-semibold">Klasifikasi Jenis Belanja</th>
                    <th className="text-right py-2 px-3 font-semibold">Pagu</th>
                    <th className="text-right py-2 px-3 font-semibold">Realisasi</th>
                    <th className="text-right py-2 px-3 font-semibold">%</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rekapData.byExpenseType.map((e) => (
                    <tr key={e.type}>
                      <td className="py-2 px-3 font-medium">{e.type}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{formatRupiah(e.pagu)}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{formatRupiah(e.real)}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{e.pct.toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="text-left py-2 px-3 font-semibold">Metode Pencairan</th>
                    <th className="text-right py-2 px-3 font-semibold">Bulan {MONTH_SHORT_ID[month - 1]}</th>
                    <th className="text-right py-2 px-3 font-semibold">s.d. {MONTH_SHORT_ID[month - 1]}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rekapData.byPaymentMethod.map((pm) => (
                    <tr key={pm.method}>
                      <td className="py-2 px-3 font-medium">{pm.method}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{formatRupiah(pm.monthVal)}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold">{formatRupiah(pm.totalVal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {rekapTab === 'perubahan_sisa' && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="text-left py-2.5 px-3 font-semibold">Rekening Belanja</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Anggaran Definitif</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Anggaran Perubahan</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Selisih (+/-)</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Realisasi s.d. Ini</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Sisa Pagu Aktif</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rekapData.byAccount.map((r) => (
                    <tr key={r.acc.id}>
                      <td className="py-2.5 px-3">
                        <span className="font-mono font-semibold text-blue-600">{r.acc.code}</span>
                        <p className="text-slate-700">{r.acc.name}</p>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatRupiah(r.definitif)}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatRupiah(r.perubahan)}</td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold ${
                          r.selisihPerubahan > 0
                            ? 'text-emerald-700'
                            : r.selisihPerubahan < 0
                              ? 'text-red-600'
                              : 'text-slate-500'
                        }`}
                      >
                        {r.selisihPerubahan > 0 ? `+${formatRupiah(r.selisihPerubahan)}` : formatRupiah(r.selisihPerubahan)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatRupiah(r.realKumulatif)}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900">{formatRupiah(r.sisa)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <PdfPreviewModal
        isOpen={Boolean(pdfPreview)}
        title={pdfPreview?.title || ''}
        fileName={pdfPreview?.fileName || 'Laporan.pdf'}
        buildPdf={pdfPreview?.buildPdf}
        defaultMargins={pdfPreview?.defaultMargins}
        onClose={() => setPdfPreview(null)}
        onDownloaded={() =>
          pushToast('success', `${pdfPreview?.fileName || 'Dokumen PDF'} berhasil dicetak & diunduh.`)
        }
      />
    </div>
  );
};
