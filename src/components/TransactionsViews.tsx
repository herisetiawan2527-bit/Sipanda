import React, { useEffect, useMemo, useState } from 'react';
import jsPDF from 'jspdf';
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  ClipboardList,
  FileEdit,
  Lock,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Send,
  ShoppingCart,
  Trash2,
  Unlock,
  X,
  XCircle,
} from 'lucide-react';
import { useSipanda } from '../context/SipandaContext';
import {
  NavSectionId,
  PaymentMethod,
  PdfFontConfig,
  PdfMarginConfig,
  TaxPayment,
  TaxType,
  Transaction,
  TransactionTax,
  TxKind,
} from '../types';
import {
  computeNextBkuSequence,
  computeNextNpdSequence,
  encodeNpdItemsNotes,
  encodeNpdLinkNotes,
  formatDateId,
  formatOfficialName,
  formatPaymentMethodLabel,
  formatRupiah,
  formatTxKindLabel,
  generateBkuNumber,
  generateNpdNumber,
  getTodayIsoDate,
  parseNpdItemsNotes,
  parseNpdLinkNotes,
} from '../utils/formatters';
import { getActivePagu } from '../utils/reportEngine';
import {
  buildKuitansiPdf,
  buildNpdPdf,
  DEFAULT_KUITANSI_FONT,
  DEFAULT_KUITANSI_MARGINS,
  DEFAULT_PORTRAIT_MARGINS,
  NpdPdfLineItem,
} from '../utils/pdfExport';
import { PdfPreviewModal } from './PdfPreviewModal';
import { SearchableSelect } from './SearchableSelect';

interface NpdCartItem {
  budgetAccountId: string;
  amount: number;
}

interface TaxDraftItem {
  localId: string;
  taxTypeId: string;
  taxBaseAmount: number;
  rate: number;
  taxAmount: number;
  manualOverride: boolean;
  withholdingDate: string;
  withholdingReference: string;
  description: string;
}

export const TransactionsViews: React.FC<{
  section: NavSectionId;
  onNavigate?: (id: NavSectionId) => void;
}> = ({ section, onNavigate }) => {
  const {
    organization,
    fiscalYears,
    selectedFiscalYearId,
    activeFiscalYear,
    scopedActivities,
    scopedSubActivities,
    scopedBudgetAccounts,
    scopedTransactions,
    scopedTransactionTaxes,
    scopedTaxPayments,
    assignments,
    users,
    officials,
    taxTypes,
    taxRates,
    effectiveRole,
    saveTransactionWithTaxes,
    updateNpdTransaction,
    updateExpenseTransactionWithTaxes,
    updateTransactionTax,
    updateTaxPayment,
    correctOrCancelTransaction,
    deleteTransaction,
    saveTaxPaymentWithAllocations,
    deleteTransactionTax,
    deleteTaxPayment,
    pushToast,
  } = useSipanda();

  const canOperateTx =
    effectiveRole === 'ADMIN' ||
    effectiveRole === 'BP' ||
    effectiveRole === 'BPP' ||
    effectiveRole === 'PBPP';

  // --- Shared defaults ---
  const sortedScopedSubs = useMemo(
    () => [...scopedSubActivities].sort((a, b) => a.code.localeCompare(b.code)),
    [scopedSubActivities],
  );
  const defaultSub = sortedScopedSubs[0];

  const todayIso = getTodayIsoDate();
  const [todayYearStr, todayMonthStr] = todayIso.split('-');

  // --- Saving states ---
  const [savingNpd, setSavingNpd] = useState(false);
  const [savingExp, setSavingExp] = useState(false);
  const [savingPay, setSavingPay] = useState(false);
  const [savingOther, setSavingOther] = useState(false);
  const [savingCorr, setSavingCorr] = useState(false);

  // --- 1. Penerimaan NPD Form & Keranjang Multi-Rekening ---
  const [npdNumberManual, setNpdNumberManual] = useState(false);
  const [npdForm, setNpdForm] = useState({
    txDate: todayIso,
    txNumber: `NPD/${todayMonthStr}/${todayYearStr}/001`,
    subActivityId: defaultSub?.id || '',
    budgetAccountId: '',
    paymentMethod: 'GU' as PaymentMethod,
    grossAmount: 0,
    description: '',
    notes: '',
  });

  const suggestedNpdNumber = useMemo(() => {
    const [yStr, mStr] = (npdForm.txDate || todayIso).split('-');
    const npdMonth = parseInt(mStr || todayMonthStr, 10) || new Date().getMonth() + 1;
    const npdYear = parseInt(yStr || todayYearStr, 10) || activeFiscalYear?.year || new Date().getFullYear();
    const pattern = organization.npdFormatPattern || 'NPD/{month}/{year}/{seq}';
    const nextSeq = computeNextNpdSequence({
      transactions: scopedTransactions,
      fiscalYearId: selectedFiscalYearId,
      month: npdMonth,
      pattern,
      resetMode: organization.npdResetMode || 'MONTHLY',
      startSeq: organization.npdStartSeq || 1,
    });
    return generateNpdNumber(
      pattern,
      nextSeq,
      npdMonth,
      npdYear,
      organization.npdPrefixCode || organization.bkuPrefixCode || '4.05.1.1',
      npdForm.paymentMethod,
    );
  }, [
    npdForm.txDate,
    npdForm.paymentMethod,
    todayIso,
    todayMonthStr,
    todayYearStr,
    activeFiscalYear?.year,
    organization.npdFormatPattern,
    organization.npdPrefixCode,
    organization.bkuPrefixCode,
    organization.npdResetMode,
    organization.npdStartSeq,
    scopedTransactions,
    selectedFiscalYearId,
  ]);

  useEffect(() => {
    if (!npdNumberManual) {
      setNpdForm((prev) => (prev.txNumber === suggestedNpdNumber ? prev : { ...prev, txNumber: suggestedNpdNumber }));
    }
  }, [npdNumberManual, suggestedNpdNumber]);

  const [npdCart, setNpdCart] = useState<NpdCartItem[]>([]);
  const [npdPdfPreview, setNpdPdfPreview] = useState<{
    title: string;
    fileName: string;
    defaultMargins: PdfMarginConfig;
    buildPdf: (margins: PdfMarginConfig) => jsPDF;
  } | null>(null);
  const [kuitansiPdfPreview, setKuitansiPdfPreview] = useState<{
    title: string;
    fileName: string;
    defaultMargins: PdfMarginConfig;
    defaultFont: PdfFontConfig;
    buildPdf: (margins: PdfMarginConfig, fontConfig: PdfFontConfig) => jsPDF;
  } | null>(null);

  // --- 2. Input Pengeluaran Belanja Form ---
  const [expForm, setExpForm] = useState({
    selectedNpdId: '',
    txDate: todayIso,
    proofNumber: '',
    spjNumber: `SPJ-${todayMonthStr}/${todayYearStr}`,
    subActivityId: defaultSub?.id || '',
    budgetAccountId: '',
    description: '',
    recipientName: '',
    paymentMethod: 'GU' as PaymentMethod,
    expenseCategory: 'Belanja Barang dan Jasa',
    grossAmount: 0,
    notes: '',
    supportingDocName: '',
    hasTax: false,
  });

  const [taxDrafts, setTaxDrafts] = useState<TaxDraftItem[]>([]);
  const [npdPickerFilter, setNpdPickerFilter] = useState<'WITH_BALANCE' | 'ALL'>('WITH_BALANCE');

  // --- Saved Vendor / Recipient Directory (Firestore transactions + localStorage) ---
  const vendorStorageKey = `sipanda_saved_vendors_${organization.id || 'default'}`;
  const [customVendors, setCustomVendors] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(vendorStorageKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string' && v.trim().length > 0) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      const raw = localStorage.getItem(vendorStorageKey);
      if (!raw) {
        setCustomVendors([]);
        return;
      }
      const parsed = JSON.parse(raw);
      setCustomVendors(
        Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string' && v.trim().length > 0) : [],
      );
    } catch {
      setCustomVendors([]);
    }
  }, [vendorStorageKey]);

  const registerVendorName = (rawName: string) => {
    const clean = rawName.trim();
    if (!clean) return;
    setCustomVendors((prev) => {
      if (prev.some((v) => v.toLowerCase() === clean.toLowerCase())) return prev;
      const next = [...prev, clean];
      try {
        localStorage.setItem(vendorStorageKey, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  };

  const savedVendorOptions = useMemo(() => {
    const map = new Map<string, string>();
    const addName = (name?: string) => {
      const clean = (name || '').trim();
      if (!clean || clean === '-') return;
      const key = clean.toLowerCase();
      if (!map.has(key)) map.set(key, clean);
    };
    scopedTransactions
      .filter((t) => t.txKind === 'BELANJA')
      .forEach((t) => addName(t.recipientName));
    customVendors.forEach((v) => addName(v));
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'id'));
  }, [scopedTransactions, customVendors]);

  // --- 3. Potongan Pajak Filters ---
  const [whStatusFilter, setWhStatusFilter] = useState<string>('ALL');
  const [whSearch, setWhSearch] = useState<string>('');

  // --- 4. Transaksi Lainnya Form ---
  const [otherForm, setOtherForm] = useState({
    txKind: 'PENERIMAAN_LAIN' as TxKind,
    txDate: todayIso,
    proofNumber: '',
    subActivityId: defaultSub?.id || '',
    description: '',
    grossAmount: 0,
    notes: '',
  });

  // --- 5. Penyetoran Pajak Form ---
  const [payTaxTypeId, setPayTaxTypeId] = useState<string>('');
  const [payDate, setPayDate] = useState<string>(todayIso);
  const [payRef, setPayRef] = useState<string>('');
  const [payNtpn, setPayNtpn] = useState<string>('');
  const [payProofFile, setPayProofFile] = useState<string>('');
  const [payDesc, setPayDesc] = useState<string>('');
  const [allocInputs, setAllocInputs] = useState<Record<string, number>>({});

  // --- 6. Daftar & Koreksi Transaksi State ---
  const [npdSearch, setNpdSearch] = useState<string>('');
  const [npdStatusFilter, setNpdStatusFilter] = useState<'ALL' | 'WITH_BALANCE' | 'EXHAUSTED'>('ALL');
  const [expSearch, setExpSearch] = useState<string>('');
  const [txFilterKind, setTxFilterKind] = useState<string>('');
  const [txSearch, setTxSearch] = useState<string>('');
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [corrReason, setCorrReason] = useState<string>('');
  const [corrAmount, setCorrAmount] = useState<number>(0);
  const [corrDesc, setCorrDesc] = useState<string>('');
  const [pendingDelete, setPendingDelete] = useState<
    | { kind: 'TX'; item: Transaction }
    | { kind: 'TAX_WH'; item: TransactionTax }
    | { kind: 'TAX_PAY'; item: TaxPayment }
    | null
  >(null);
  const [deletingItem, setDeletingItem] = useState(false);

  // --- 7. Modal Edit State (NPD, Pengeluaran, Potongan Pajak, Penyetoran Pajak) ---
  const [savingEdit, setSavingEdit] = useState(false);
  const [editingNpd, setEditingNpd] = useState<{
    tx: Transaction;
    txDate: string;
    txNumber: string;
    paymentMethod: PaymentMethod;
    description: string;
    notes: string;
    supportingDocName: string;
    items: NpdCartItem[];
    newAccountId: string;
    newAmount: number;
  } | null>(null);

  const [editingExpense, setEditingExpense] = useState<{
    tx: Transaction;
    txDate: string;
    txNumber: string;
    proofNumber: string;
    spjNumber: string;
    budgetAccountId: string;
    paymentMethod: PaymentMethod;
    expenseCategory: string;
    recipientName: string;
    description: string;
    grossAmount: number;
    notes: string;
    supportingDocName: string;
    npdId: string;
    npdNumber: string;
    lockedPaymentMethod: boolean;
    taxes: (TaxDraftItem & { id?: string; paidAmount: number })[];
  } | null>(null);

  const [editingTaxWh, setEditingTaxWh] = useState<{
    tax: TransactionTax;
    taxTypeId: string;
    taxBaseAmount: number;
    rate: number;
    taxAmount: number;
    withholdingDate: string;
    withholdingReference: string;
    description: string;
  } | null>(null);

  const [editingTaxPay, setEditingTaxPay] = useState<{
    payment: TaxPayment;
    paymentDate: string;
    paymentReference: string;
    ntpn: string;
    description: string;
    proofFileName: string;
  } | null>(null);

  // Auto-select & resync sub-activity when fiscal year / scoped subs change
  useEffect(() => {
    const validIds = new Set(sortedScopedSubs.map((s) => s.id));
    if (defaultSub?.id) {
      if (!expForm.subActivityId || !validIds.has(expForm.subActivityId)) {
        setExpForm((p) => ({ ...p, selectedNpdId: '', subActivityId: defaultSub.id, budgetAccountId: '' }));
      }
      if (!npdForm.subActivityId || !validIds.has(npdForm.subActivityId)) {
        setNpdForm((p) => ({ ...p, subActivityId: defaultSub.id, budgetAccountId: '' }));
        setNpdCart([]);
      }
      if (!otherForm.subActivityId || !validIds.has(otherForm.subActivityId)) {
        setOtherForm((p) => ({ ...p, subActivityId: defaultSub.id }));
      }
    }
  }, [defaultSub?.id, sortedScopedSubs]);

  // Sync payTaxTypeId to first active taxType when loaded
  useEffect(() => {
    const activeTypes = taxTypes.filter((t) => t.status === 'AKTIF');
    if (activeTypes.length > 0 && !activeTypes.some((t) => t.id === payTaxTypeId)) {
      setPayTaxTypeId(activeTypes[0].id);
    }
  }, [taxTypes, payTaxTypeId]);

  // Real-time NPD usage & remaining cash summary
  const npdSummaryList = useMemo(() => {
    const activeBelanja = scopedTransactions.filter(
      (t) => t.txKind === 'BELANJA' && t.status !== 'DIBATALKAN',
    );
    const npds = scopedTransactions
      .filter((t) => t.txKind === 'NPD_PENERIMAAN' && t.status !== 'DIBATALKAN')
      .sort((a, b) => b.txDate.localeCompare(a.txDate) || b.txNumber.localeCompare(a.txNumber));

    return npds.map((npd) => {
      const linkedBelanja = activeBelanja.filter((b) => {
        const link = parseNpdLinkNotes(b.notes);
        if (link.npdId) return link.npdId === npd.id;
        // Fallback hanya untuk pasangan transaksi referensi awal (seed)
        if (npd.id.startsWith('tx_2026_') && b.id.startsWith('tx_2026_')) {
          if (b.subActivityId !== npd.subActivityId || b.month !== npd.month) return false;
          if (npd.budgetAccountId) return b.budgetAccountId === npd.budgetAccountId;
          return true;
        }
        return false;
      });
      const parsedNpdItems = parseNpdItemsNotes(npd.notes).items;
      const npdItems =
        parsedNpdItems.length > 0
          ? parsedNpdItems
          : npd.budgetAccountId
            ? [{ budgetAccountId: npd.budgetAccountId, amount: npd.grossAmount }]
            : [];
      const spentAmount = linkedBelanja.reduce((s, b) => s + b.grossAmount, 0);
      const remainingNpdAmount = npd.grossAmount - spentAmount;
      return {
        npd,
        npdItems,
        linkedBelanja,
        spentAmount,
        remainingNpdAmount,
        linkedCount: linkedBelanja.length,
      };
    });
  }, [scopedTransactions]);

  // Ensure an exhausted NPD never remains selected and keep paymentMethod synced to selected NPD
  useEffect(() => {
    if (!expForm.selectedNpdId || expForm.selectedNpdId === '__LS_DIRECT__') return;
    const entry = npdSummaryList.find((x) => x.npd.id === expForm.selectedNpdId);
    if (!entry) return;
    if (entry.remainingNpdAmount <= 0) {
      setExpForm((p) => ({
        ...p,
        selectedNpdId: '',
        budgetAccountId: '',
        grossAmount: 0,
      }));
      return;
    }
    if (entry.npd.paymentMethod !== 'NON_BELANJA' && expForm.paymentMethod !== entry.npd.paymentMethod) {
      setExpForm((p) => ({
        ...p,
        paymentMethod: entry.npd.paymentMethod,
      }));
    }
  }, [expForm.selectedNpdId, expForm.paymentMethod, npdSummaryList]);

  // Real-time helper: active pagu & realization (ONLY BELANJA counts as realization, never NPD_PENERIMAAN)
  const computeRealtimeBudgetStats = (subActivityId: string, budgetAccountId?: string) => {
    const subAccounts = scopedBudgetAccounts.filter((a) => a.subActivityId === subActivityId);
    const activeBelanja = scopedTransactions.filter(
      (t) => t.txKind === 'BELANJA' && t.status !== 'DIBATALKAN' && t.subActivityId === subActivityId,
    );
    const activeNpdTotal = scopedTransactions
      .filter(
        (t) =>
          t.txKind === 'NPD_PENERIMAAN' &&
          t.status !== 'DIBATALKAN' &&
          t.subActivityId === subActivityId,
      )
      .reduce((s, t) => s + t.grossAmount, 0);

    const subPagu = subAccounts.reduce((s, a) => s + getActivePagu(a, activeFiscalYear), 0);
    const subRealization = activeBelanja.reduce((s, t) => s + t.grossAmount, 0);
    const subRemaining = subPagu - subRealization;

    const acc = budgetAccountId ? subAccounts.find((a) => a.id === budgetAccountId) : undefined;
    const accPagu = acc ? getActivePagu(acc, activeFiscalYear) : 0;
    const accRealization = acc
      ? activeBelanja
          .filter((t) => t.budgetAccountId === acc.id)
          .reduce((s, t) => s + t.grossAmount, 0)
      : 0;
    const accRemaining = accPagu - accRealization;

    return {
      subPagu,
      subRealization,
      subRemaining,
      activeNpdTotal,
      acc,
      accPagu,
      accRealization,
      accRemaining,
    };
  };

  // Tax calculation helper respecting effective dates & TaxRates
  const resolveEffectiveTaxRate = (taxType: TaxType, txDate: string) => {
    const matching = taxRates.find(
      (r) =>
        r.taxTypeId === taxType.id &&
        r.isActive &&
        (!r.effectiveStartDate || txDate >= r.effectiveStartDate) &&
        (!r.effectiveEndDate || txDate <= r.effectiveEndDate),
    );
    return {
      rate: matching ? matching.rate : taxType.defaultRate,
      method: matching ? matching.calculationMethod : taxType.calculationMethod,
    };
  };

  const computeTaxAmount = (taxType: TaxType, grossAmount: number, txDate: string, customBase?: number, customRate?: number) => {
    const eff = resolveEffectiveTaxRate(taxType, txDate);
    const rate = customRate ?? eff.rate;
    let base = customBase ?? grossAmount;
    if (customBase === undefined && eff.method === 'PERCENT_DPP') {
      base = Math.round(grossAmount / 1.11);
    }
    if (eff.method === 'FIXED') {
      return { base, rate, amount: Math.round(rate) };
    }
    if (eff.method === 'MANUAL') {
      return { base, rate, amount: 0 };
    }
    return { base, rate, amount: Math.round((base * rate) / 100) };
  };

  const addTaxDraft = () => {
    const activeTypes = taxTypes.filter((t) => t.status === 'AKTIF');
    const first = activeTypes[0];
    if (!first) return;
    const calc = computeTaxAmount(first, expForm.grossAmount, expForm.txDate);
    setTaxDrafts((prev) => [
      ...prev,
      {
        localId: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        taxTypeId: first.id,
        taxBaseAmount: calc.base,
        rate: calc.rate,
        taxAmount: calc.amount,
        manualOverride: false,
        withholdingDate: expForm.txDate,
        withholdingReference: expForm.proofNumber || '',
        description: `${first.taxName} ${expForm.description || 'Belanja SKPD'}`,
      },
    ]);
  };

  const recalcAllDrafts = () => {
    setTaxDrafts((prev) =>
      prev.map((d) => {
        const tt = taxTypes.find((t) => t.id === d.taxTypeId);
        if (!tt) return d;
        const calc = computeTaxAmount(tt, expForm.grossAmount, expForm.txDate);
        return {
          ...d,
          taxBaseAmount: calc.base,
          rate: calc.rate,
          taxAmount: calc.amount,
          manualOverride: false,
          withholdingDate: expForm.txDate,
        };
      }),
    );
    pushToast('info', 'Seluruh potongan pajak dihitung ulang sesuai tarif aktif.');
  };

  const totalTaxDraft = taxDrafts.reduce((s, d) => s + (Number(d.taxAmount) || 0), 0);
  const netPaymentDraft = Math.max(0, (Number(expForm.grossAmount) || 0) - totalTaxDraft);

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    setDeletingItem(true);
    try {
      if (pendingDelete.kind === 'TX') {
        await deleteTransaction(pendingDelete.item);
      } else if (pendingDelete.kind === 'TAX_WH') {
        await deleteTransactionTax(pendingDelete.item);
      } else if (pendingDelete.kind === 'TAX_PAY') {
        await deleteTaxPayment(pendingDelete.item);
      }
      setPendingDelete(null);
    } catch {
      // Toast and error log handled by SipandaContext
    } finally {
      setDeletingItem(false);
    }
  };

  const renderDeleteConfirmModal = () => {
    if (!pendingDelete) return null;

    let title = 'Konfirmasi Hapus Data';
    let subtitle = '';
    let referenceLabel = '';
    let dateLabel = '';
    let amountLabel = '';
    let impactNote = '';

    if (pendingDelete.kind === 'TX') {
      const tx = pendingDelete.item;
      title =
        tx.txKind === 'NPD_PENERIMAAN'
          ? 'Hapus Transaksi NPD'
          : tx.txKind === 'BELANJA'
            ? 'Hapus Transaksi Pengeluaran'
            : 'Hapus Transaksi';
      subtitle = tx.description || '-';
      referenceLabel = tx.bkuNumber || tx.txNumber || tx.id;
      dateLabel = formatDateId(tx.txDate);
      amountLabel = formatRupiah(tx.grossAmount);
      impactNote =
        tx.txKind === 'NPD_PENERIMAAN'
          ? 'NPD hanya dapat dihapus jika belum digunakan pada transaksi pengeluaran belanja. Jika sudah ada belanja terkait, hapus transaksi pengeluaran terlebih dahulu.'
          : tx.txKind === 'BELANJA'
            ? 'Menghapus pengeluaran ini akan menghapus potongan pajak terkait (selama belum disetor), mengembalikan sisa dana NPD, dan memulihkan sisa pagu anggaran.'
            : 'Transaksi akan dihapus permanen dan dicatat ke dalam log audit.';
    } else if (pendingDelete.kind === 'TAX_WH') {
      const wh = pendingDelete.item;
      title = 'Hapus Potongan Pajak';
      subtitle = `${wh.taxName} — ${wh.description || '-'}`;
      referenceLabel = wh.withholdingReference || wh.taxCode;
      dateLabel = formatDateId(wh.withholdingDate);
      amountLabel = formatRupiah(wh.taxAmount);
      impactNote =
        wh.paidAmount > 0
          ? 'Potongan pajak ini sudah memiliki setoran pajak. Hapus riwayat penyetoran pajak terkait terlebih dahulu sebelum menghapus potongan ini.'
          : 'Menghapus potongan pajak ini akan memperbarui total pajak dan nominal bersih pada transaksi pengeluaran induknya.';
    } else {
      const pay = pendingDelete.item;
      title = 'Hapus Penyetoran Pajak';
      subtitle = `${pay.taxName} — ${pay.description || '-'}`;
      referenceLabel = pay.ntpn || pay.paymentReference || pay.id;
      dateLabel = formatDateId(pay.paymentDate);
      amountLabel = formatRupiah(pay.amount);
      impactNote =
        'Menghapus penyetoran pajak ini akan membatalkan alokasi setoran dan mengembalikan sisa kewajiban potongan pajak terkait menjadi belum/sebagian disetor.';
    }

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
        <div className="bg-white border border-slate-200 rounded-2xl shadow-xl max-w-md w-full p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-full bg-red-100 text-red-600 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-slate-900">{title}</h4>
              <p className="text-xs text-slate-500 mt-0.5">
                Tindakan ini bersifat permanen dan tercatat di Audit Trail.
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Nomor / Referensi</span>
              <span className="font-mono font-semibold text-slate-900">{referenceLabel}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Tanggal</span>
              <span className="font-mono text-slate-800">{dateLabel}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Nominal</span>
              <span className="font-mono font-bold text-red-600">{amountLabel}</span>
            </div>
            <div className="pt-1 border-t border-slate-200">
              <span className="text-slate-500 block">Uraian:</span>
              <span className="text-slate-800 font-medium">{subtitle}</span>
            </div>
          </div>

          <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-900 leading-relaxed">
            {impactNote}
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={deletingItem}
              onClick={() => setPendingDelete(null)}
              className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={deletingItem}
              onClick={handleConfirmDelete}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {deletingItem ? 'Menghapus...' : 'Ya, Hapus Permanen'}
            </button>
          </div>
        </div>
      </div>
    );
  };

  const openNpdPdfPreview = (npd: Transaction) => {
    const sub = scopedSubActivities.find((s) => s.id === npd.subActivityId);
    const act = scopedActivities.find((a) => a.id === (sub?.activityId || npd.activityId));
    const yearNum = activeFiscalYear?.year || 2026;
    const parsed = parseNpdItemsNotes(npd.notes);
    const rawItems: NpdCartItem[] =
      parsed.items.length > 0
        ? parsed.items
        : npd.budgetAccountId
          ? [{ budgetAccountId: npd.budgetAccountId, amount: npd.grossAmount }]
          : [];

    const npdMonthNum = Number(npd.month) || 12;
    const activeBelanjaAll = scopedTransactions.filter(
      (t) =>
        t.txKind === 'BELANJA' &&
        t.status !== 'DIBATALKAN' &&
        t.subActivityId === npd.subActivityId &&
        (Number(t.month) || 1) <= npdMonthNum,
    );

    let pdfItems: NpdPdfLineItem[] = [];
    if (rawItems.length > 0) {
      pdfItems = rawItems.map((it) => {
        const acc = scopedBudgetAccounts.find((a) => a.id === it.budgetAccountId);
        const pagu = acc ? getActivePagu(acc, activeFiscalYear) : 0;
        const realisasiSebelumnya = activeBelanjaAll
          .filter((b) => b.budgetAccountId === it.budgetAccountId)
          .reduce((s, b) => s + b.grossAmount, 0);
        return {
          account: acc,
          code: acc?.code || '-',
          name: acc?.name || 'Rekening Belanja',
          pagu,
          realisasiSebelumnya,
          sisaPagu: pagu - realisasiSebelumnya - it.amount,
          pengajuanAmount: it.amount,
        };
      });
    } else {
      const subAccounts = scopedBudgetAccounts.filter((a) => a.subActivityId === npd.subActivityId);
      const subPagu = subAccounts.reduce((s, a) => s + getActivePagu(a, activeFiscalYear), 0);
      const subReal = activeBelanjaAll.reduce((s, b) => s + b.grossAmount, 0);
      pdfItems = [
        {
          code: sub?.code || '-',
          name: npd.description || sub?.name || 'Pengajuan Dana Sub Kegiatan',
          pagu: subPagu,
          realisasiSebelumnya: subReal,
          sisaPagu: subPagu - subReal - npd.grossAmount,
          pengajuanAmount: npd.grossAmount,
        },
      ];
    }

    const paKpaOfficial =
      officials.find((o) => o.id === (sub?.paKpaOfficialId || act?.paKpaOfficialId)) ||
      officials.find((o) => (o.officialType === 'KPA' || o.officialType === 'PA') && o.isActive);
    const kpaLabel =
      paKpaOfficial?.officialType === 'PA' ? 'Pengguna Anggaran' : 'Kuasa Pengguna Anggaran';
    const pptkOfficial =
      officials.find((o) => o.id === sub?.pptkOfficialId) ||
      officials.find((o) => o.officialType === 'PPTK' && o.isActive);
    const treasurerOfficial =
      officials.find(
        (o) => o.id === (npd.treasurerOfficialId || sub?.treasurerOfficialId) && o.officialType !== 'PBPP',
      ) || officials.find((o) => (o.officialType === 'BPP' || o.officialType === 'BP') && o.isActive);
    const treasurerLabel =
      treasurerOfficial?.officialType === 'BPP'
        ? 'Bendahara Pengeluaran Pembantu'
        : 'Bendahara Pengeluaran';

    const safeNo = (npd.txNumber || 'NPD').replace(/[^a-zA-Z0-9_-]/g, '_');
    setNpdPdfPreview({
      title: `Nota Pencairan Dana (${npd.txNumber})`,
      fileName: `NPD_${safeNo}.pdf`,
      defaultMargins: DEFAULT_PORTRAIT_MARGINS,
      buildPdf: (margins) =>
        buildNpdPdf({
          organization,
          year: yearNum,
          npd: {
            ...npd,
            notes: parsed.cleanNotes,
          },
          activity: act,
          subActivity: sub,
          items: pdfItems,
          kpaName: formatOfficialName(paKpaOfficial),
          kpaNip: paKpaOfficial?.nip || '-',
          kpaLabel,
          pptkName: formatOfficialName(pptkOfficial),
          pptkNip: pptkOfficial?.nip || '-',
          treasurerName: formatOfficialName(treasurerOfficial),
          treasurerNip: treasurerOfficial?.nip || '-',
          treasurerLabel,
          margins,
        }),
    });
  };

  const openKuitansiPdfPreview = (tx: Transaction) => {
    const activeFy = fiscalYears.find((fy) => fy.isActive) || activeFiscalYear;
    const fiscalYearNumber = activeFy?.year || 2026;
    const sub = scopedSubActivities.find((s) => s.id === tx.subActivityId);
    const act = scopedActivities.find((a) => a.id === (sub?.activityId || tx.activityId));
    const budgetAccount = scopedBudgetAccounts.find((a) => a.id === tx.budgetAccountId);
    const activeAsg =
      assignments.find((a) => a.subActivityId === tx.subActivityId && a.isActive) ||
      assignments.find((a) => a.subActivityId === tx.subActivityId);

    const paKpaOfficial =
      officials.find(
        (o) => o.id === (activeAsg?.paKpaOfficialId || sub?.paKpaOfficialId || act?.paKpaOfficialId),
      ) || officials.find((o) => (o.officialType === 'KPA' || o.officialType === 'PA') && o.isActive);
    const kpaLabel =
      paKpaOfficial?.officialType === 'PA' ? 'Pengguna Anggaran' : 'Kuasa Pengguna Anggaran';

    const pptkOfficial =
      officials.find((o) => o.id === (activeAsg?.pptkOfficialId || sub?.pptkOfficialId)) ||
      officials.find((o) => o.officialType === 'PPTK' && o.isActive);

    const assignedTreasurerId =
      activeAsg?.treasurerOfficialId || sub?.treasurerOfficialId || tx.treasurerOfficialId;
    const treasurerOfficial =
      officials.find((o) => o.id === assignedTreasurerId && o.officialType !== 'PBPP') ||
      officials.find((o) => o.id === sub?.treasurerOfficialId && o.officialType !== 'PBPP') ||
      officials.find((o) => (o.officialType === 'BPP' || o.officialType === 'BP') && o.isActive);
    const treasurerLabel =
      treasurerOfficial?.officialType === 'BPP'
        ? 'Bendahara Pengeluaran Pembantu'
        : 'Bendahara Pengeluaran';

    const receivedFromText = treasurerLabel;

    const pbppIds =
      (sub?.pbppOfficialIds && sub.pbppOfficialIds.length > 0
        ? sub.pbppOfficialIds
        : activeAsg?.pbppOfficialIds) || [];
    const creatorUser = users.find((u) => u.id === tx.createdByUid);
    const creatorOfficialId = creatorUser?.officialId || '';
    const pbppOfficial =
      (creatorOfficialId && pbppIds.includes(creatorOfficialId)
        ? officials.find((o) => o.id === creatorOfficialId && o.officialType === 'PBPP')
        : undefined) ||
      (pbppIds.length > 0
        ? officials.find((o) => pbppIds.includes(o.id) && o.isActive && o.officialType === 'PBPP') ||
          officials.find((o) => pbppIds.includes(o.id))
        : undefined);

    const pbppName = pbppOfficial ? formatOfficialName(pbppOfficial) : '';
    const pbppNip = pbppOfficial?.nip || '';

    const receiptNo = tx.txNumber || tx.bkuNumber || 'Kuitansi';
    const safeNo = receiptNo.replace(/[^a-zA-Z0-9_-]/g, '_');

    setKuitansiPdfPreview({
      title: `Surat Bukti Pembayaran / Kuitansi (${receiptNo})`,
      fileName: `Kuitansi_${safeNo}.pdf`,
      defaultMargins: DEFAULT_KUITANSI_MARGINS,
      defaultFont: DEFAULT_KUITANSI_FONT,
      buildPdf: (margins, fontConfig) =>
        buildKuitansiPdf({
          organization,
          fiscalYearNumber,
          tx,
          subActivity: sub,
          budgetAccount,
          receivedFromText,
          kpaName: formatOfficialName(paKpaOfficial),
          kpaNip: paKpaOfficial?.nip || '-',
          kpaLabel,
          pptkName: formatOfficialName(pptkOfficial),
          pptkNip: pptkOfficial?.nip || '-',
          treasurerName: formatOfficialName(treasurerOfficial),
          treasurerNip: treasurerOfficial?.nip || '-',
          treasurerLabel,
          pbppName,
          pbppNip,
          margins,
          fontFamily: fontConfig.fontFamily,
          fontSize: fontConfig.fontSize,
          receiptWidthMm: fontConfig.receiptWidthMm,
          receiptHeightMm: fontConfig.receiptHeightMm,
          showGoodsReceiverSignature: fontConfig.showGoodsReceiverSignature,
          showRecipientSignature: fontConfig.showRecipientSignature,
        }),
    });
  };

  const openEditNpdModal = (t: Transaction) => {
    const parsed = parseNpdItemsNotes(t.notes);
    const items: NpdCartItem[] =
      parsed.items.length > 0
        ? parsed.items.map((it) => ({ ...it }))
        : t.budgetAccountId
          ? [{ budgetAccountId: t.budgetAccountId, amount: t.grossAmount }]
          : [];
    setEditingNpd({
      tx: t,
      txDate: t.txDate,
      txNumber: t.txNumber,
      paymentMethod: t.paymentMethod === 'NON_BELANJA' ? 'GU' : t.paymentMethod,
      description: t.description,
      notes: parsed.cleanNotes,
      supportingDocName: t.supportingDocName || '',
      items,
      newAccountId: '',
      newAmount: 0,
    });
  };

  const openEditExpenseModal = (t: Transaction) => {
    const npdLink = parseNpdLinkNotes(t.notes);
    const linkedNpd = npdLink.npdId
      ? scopedTransactions.find((x) => x.id === npdLink.npdId && x.txKind === 'NPD_PENERIMAAN')
      : undefined;
    const lockedMethod = Boolean(linkedNpd && linkedNpd.paymentMethod !== 'NON_BELANJA');
    const existingTaxes = scopedTransactionTaxes
      .filter((tt) => tt.transactionId === t.id && tt.status === 'AKTIF')
      .map((tt) => ({
        localId: tt.id,
        id: tt.id,
        taxTypeId: tt.taxTypeId,
        taxBaseAmount: tt.taxBaseAmount,
        rate: tt.rate,
        taxAmount: tt.taxAmount,
        manualOverride: true,
        withholdingDate: tt.withholdingDate,
        withholdingReference: tt.withholdingReference,
        description: tt.description,
        paidAmount: tt.paidAmount,
      }));
    setEditingExpense({
      tx: t,
      txDate: t.txDate,
      txNumber: t.txNumber,
      proofNumber: t.proofNumber || '',
      spjNumber: t.spjNumber || '',
      budgetAccountId: t.budgetAccountId,
      paymentMethod:
        lockedMethod && linkedNpd ? linkedNpd.paymentMethod : t.paymentMethod,
      expenseCategory: t.expenseCategory || 'Belanja Barang dan Jasa',
      recipientName: t.recipientName || '',
      description: t.description,
      grossAmount: t.grossAmount,
      notes: npdLink.cleanNotes,
      supportingDocName: t.supportingDocName || '',
      npdId: npdLink.npdId,
      npdNumber: npdLink.npdNumber,
      lockedPaymentMethod: lockedMethod,
      taxes: existingTaxes,
    });
  };

  const openEditTaxWhModal = (w: TransactionTax) => {
    setEditingTaxWh({
      tax: w,
      taxTypeId: w.taxTypeId,
      taxBaseAmount: w.taxBaseAmount,
      rate: w.rate,
      taxAmount: w.taxAmount,
      withholdingDate: w.withholdingDate,
      withholdingReference: w.withholdingReference,
      description: w.description,
    });
  };

  const openEditTaxPayModal = (p: TaxPayment) => {
    setEditingTaxPay({
      payment: p,
      paymentDate: p.paymentDate,
      paymentReference: p.paymentReference,
      ntpn: p.ntpn || '',
      description: p.description,
      proofFileName: p.proofFileName || '',
    });
  };

  const renderEditModals = () => (
    <>
      {/* Modal Edit NPD */}
      {editingNpd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-xl max-w-2xl w-full p-5 space-y-4 my-6">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h4 className="text-sm font-bold text-[#15462E]">
                  Edit Transaksi NPD ({editingNpd.tx.txNumber})
                </h4>
                <p className="text-[11px] text-slate-500">
                  Perbarui tanggal, nomor, jenis pencairan, uraian, atau nominal rekening NPD.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingNpd(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              className="space-y-4"
              onSubmit={async (e) => {
                e.preventDefault();
                const cleanItems = editingNpd.items.filter((i) => i.budgetAccountId && i.amount > 0);
                if (cleanItems.length === 0) {
                  pushToast('error', 'Minimal harus ada 1 rekening belanja dengan nominal > Rp 0.');
                  return;
                }
                const totalAmount = cleanItems.reduce((s, i) => s + Math.round(Number(i.amount) || 0), 0);
                const npdSum = npdSummaryList.find((x) => x.npd.id === editingNpd.tx.id);
                if (npdSum && totalAmount < npdSum.spentAmount) {
                  pushToast(
                    'error',
                    `Total NPD (${formatRupiah(totalAmount)}) tidak boleh lebih kecil dari belanja yang sudah menggunakan NPD ini (${formatRupiah(npdSum.spentAmount)}).`,
                  );
                  return;
                }
                const serialized = cleanItems.map((i) => `${i.budgetAccountId}=${Math.round(i.amount)}`).join(';');
                const rawLen =
                  `[NPD_ITEMS:${serialized}]`.length +
                  (editingNpd.notes.trim() ? editingNpd.notes.trim().length + 1 : 0);
                if (rawLen > 500) {
                  pushToast('error', 'Jumlah rekening atau catatan melebihi batas 500 karakter.');
                  return;
                }
                const encodedNotes = encodeNpdItemsNotes(cleanItems, editingNpd.notes);
                setSavingEdit(true);
                try {
                  const ok = await updateNpdTransaction({
                    tx: editingNpd.tx,
                    txDate: editingNpd.txDate,
                    txNumber: editingNpd.txNumber,
                    budgetAccountId: cleanItems.length === 1 ? cleanItems[0].budgetAccountId : '',
                    paymentMethod: editingNpd.paymentMethod,
                    description: editingNpd.description,
                    recipientName: editingNpd.tx.recipientName || '-',
                    grossAmount: totalAmount,
                    notes: encodedNotes,
                    supportingDocName: editingNpd.supportingDocName,
                  });
                  if (ok) setEditingNpd(null);
                } finally {
                  setSavingEdit(false);
                }
              }}
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal NPD</label>
                  <input
                    type="date"
                    required
                    value={editingNpd.txDate}
                    onChange={(e) => setEditingNpd({ ...editingNpd, txDate: e.target.value })}
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nomor NPD</label>
                  <input
                    type="text"
                    required
                    value={editingNpd.txNumber}
                    onChange={(e) => setEditingNpd({ ...editingNpd, txNumber: e.target.value })}
                    className="w-full text-xs font-mono border border-slate-300 rounded-lg px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jenis Pencairan</label>
                  <SearchableSelect
                    value={editingNpd.paymentMethod}
                    onChange={(e) =>
                      setEditingNpd({ ...editingNpd, paymentMethod: e.target.value as PaymentMethod })
                    }
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
                  >
                    <option value="GU">GU (Ganti Uang)</option>
                    <option value="UP">UP (Uang Persediaan)</option>
                    <option value="TU">TU (Tambah Uang)</option>
                    <option value="LS_BARANG_JASA">LS Barang dan Jasa</option>
                    <option value="LS_GAJI">LS Gaji</option>
                  </SearchableSelect>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Keperluan / Uraian</label>
                  <input
                    type="text"
                    required
                    value={editingNpd.description}
                    onChange={(e) => setEditingNpd({ ...editingNpd, description: e.target.value })}
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Catatan</label>
                  <input
                    type="text"
                    value={editingNpd.notes}
                    onChange={(e) => setEditingNpd({ ...editingNpd, notes: e.target.value })}
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                  />
                </div>
              </div>

              <div className="border border-slate-200 rounded-xl p-3 bg-slate-50 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-700">Rincian Rekening NPD</span>
                  <span className="font-mono font-bold text-[#288C54]">
                    Total: {formatRupiah(editingNpd.items.reduce((s, i) => s + (Number(i.amount) || 0), 0))}
                  </span>
                </div>
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {editingNpd.items.map((it, idx) => {
                    const acc = scopedBudgetAccounts.find((a) => a.id === it.budgetAccountId);
                    return (
                      <div key={it.budgetAccountId} className="flex items-center gap-2 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs">
                        <div className="flex-1 min-w-0">
                          <span className="font-mono font-semibold text-[#288C54] block">{acc?.code || it.budgetAccountId}</span>
                          <span className="text-[11px] text-slate-600 line-clamp-1">{acc?.name || '-'}</span>
                        </div>
                        <input
                          type="number"
                          min={1}
                          value={it.amount || ''}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value) || 0);
                            setEditingNpd({
                              ...editingNpd,
                              items: editingNpd.items.map((x, i2) => (i2 === idx ? { ...x, amount: val } : x)),
                            });
                          }}
                          className="w-32 text-right font-mono text-xs border border-slate-300 rounded px-2 py-1"
                        />
                        {editingNpd.items.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setEditingNpd({
                                ...editingNpd,
                                items: editingNpd.items.filter((_, i2) => i2 !== idx),
                              })
                            }
                            className="p-1 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                            title="Hapus item"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <SearchableSelect
                    value={editingNpd.newAccountId}
                    onChange={(e) => setEditingNpd({ ...editingNpd, newAccountId: e.target.value })}
                    className="flex-1 min-w-44 text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                  >
                    <option value="">-- Tambah Rekening ke NPD --</option>
                    {scopedBudgetAccounts
                      .filter(
                        (a) =>
                          a.subActivityId === editingNpd.tx.subActivityId &&
                          !editingNpd.items.some((i) => i.budgetAccountId === a.id),
                      )
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.code} - {a.name}
                        </option>
                      ))}
                  </SearchableSelect>
                  <input
                    type="number"
                    min={0}
                    placeholder="Nominal (Rp)"
                    value={editingNpd.newAmount || ''}
                    onChange={(e) => setEditingNpd({ ...editingNpd, newAmount: Number(e.target.value) || 0 })}
                    className="w-32 text-right font-mono text-xs border border-slate-300 rounded-lg px-2 py-1.5 bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!editingNpd.newAccountId || editingNpd.newAmount <= 0) {
                        pushToast('error', 'Pilih rekening dan nominal > 0.');
                        return;
                      }
                      setEditingNpd({
                        ...editingNpd,
                        items: [
                          ...editingNpd.items,
                          { budgetAccountId: editingNpd.newAccountId, amount: Math.round(editingNpd.newAmount) },
                        ],
                        newAccountId: '',
                        newAmount: 0,
                      });
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-[#288C54] hover:bg-[#1B4D35] text-white text-xs font-semibold cursor-pointer"
                  >
                    + Tambah
                  </button>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  disabled={savingEdit}
                  onClick={() => setEditingNpd(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-5 py-2 rounded-lg bg-[#E8F838] hover:bg-[#dce92f] disabled:opacity-50 text-[#15462E] text-xs font-bold cursor-pointer shadow-xs"
                >
                  {savingEdit ? 'Menyimpan...' : 'Simpan Perubahan NPD'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Edit Pengeluaran */}
      {editingExpense && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-xl max-w-3xl w-full p-5 space-y-4 my-6">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h4 className="text-sm font-bold text-[#15462E]">
                  Edit Pengeluaran Belanja ({editingExpense.tx.bkuNumber || editingExpense.tx.txNumber})
                </h4>
                <p className="text-[11px] text-slate-500">
                  Perbarui data belanja dan rincian potongan pajak terkait.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingExpense(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              className="space-y-4"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!editingExpense.budgetAccountId || editingExpense.grossAmount <= 0) {
                  pushToast('error', 'Rekening belanja dan nilai bruto (> 0) wajib diisi.');
                  return;
                }
                const totalTaxes = editingExpense.taxes.reduce((s, d) => s + (Number(d.taxAmount) || 0), 0);
                if (totalTaxes > editingExpense.grossAmount) {
                  pushToast('error', 'Total potongan pajak tidak boleh melebihi nilai bruto belanja.');
                  return;
                }
                if (editingExpense.npdId) {
                  const npdSum = npdSummaryList.find((x) => x.npd.id === editingExpense.npdId);
                  if (npdSum) {
                    const maxAllowed = npdSum.remainingNpdAmount + editingExpense.tx.grossAmount;
                    if (editingExpense.grossAmount > maxAllowed) {
                      pushToast(
                        'error',
                        `Nilai bruto (${formatRupiah(editingExpense.grossAmount)}) melebihi sisa NPD yang tersedia (${formatRupiah(maxAllowed)}).`,
                      );
                      return;
                    }
                  }
                }
                const encodedNotes = encodeNpdLinkNotes(
                  editingExpense.npdId,
                  editingExpense.npdNumber,
                  editingExpense.notes,
                );
                setSavingEdit(true);
                try {
                  const ok = await updateExpenseTransactionWithTaxes({
                    tx: editingExpense.tx,
                    txDate: editingExpense.txDate,
                    txNumber: editingExpense.txNumber,
                    proofNumber: editingExpense.proofNumber,
                    spjNumber: editingExpense.spjNumber,
                    budgetAccountId: editingExpense.budgetAccountId,
                    paymentMethod: editingExpense.paymentMethod,
                    expenseCategory: editingExpense.expenseCategory,
                    recipientName: editingExpense.recipientName,
                    description: editingExpense.description,
                    grossAmount: Number(editingExpense.grossAmount),
                    notes: encodedNotes,
                    supportingDocName: editingExpense.supportingDocName,
                    taxes: editingExpense.taxes.map((d) => {
                      const tt = taxTypes.find((t) => t.id === d.taxTypeId);
                      return {
                        id: d.id,
                        taxTypeId: d.taxTypeId,
                        taxCode: tt?.taxCode || 'C00000000099',
                        taxName: tt?.taxName || 'Pajak Lainnya',
                        taxBaseAmount: Number(d.taxBaseAmount) || 0,
                        rate: Number(d.rate) || 0,
                        taxAmount: Number(d.taxAmount) || 0,
                        withholdingDate: d.withholdingDate || editingExpense.txDate,
                        withholdingReference: d.withholdingReference || editingExpense.proofNumber || editingExpense.txNumber,
                        description: d.description || `${tt?.taxName || 'Pajak'} ${editingExpense.description}`,
                      };
                    }),
                  });
                  if (ok) {
                    if (editingExpense.recipientName.trim()) {
                      registerVendorName(editingExpense.recipientName);
                    }
                    setEditingExpense(null);
                  }
                } finally {
                  setSavingEdit(false);
                }
              }}
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal Transaksi</label>
                  <input
                    type="date"
                    required
                    value={editingExpense.txDate}
                    onChange={(e) => setEditingExpense({ ...editingExpense, txDate: e.target.value })}
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nomor Bukti / Kuitansi</label>
                  <input
                    type="text"
                    value={editingExpense.proofNumber}
                    onChange={(e) => setEditingExpense({ ...editingExpense, proofNumber: e.target.value })}
                    className="w-full text-xs font-mono border border-slate-300 rounded-lg px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Metode Pembayaran {editingExpense.lockedPaymentMethod && '(Ikut NPD)'}
                  </label>
                  <SearchableSelect
                    disabled={editingExpense.lockedPaymentMethod}
                    value={editingExpense.paymentMethod}
                    onChange={(e) =>
                      setEditingExpense({
                        ...editingExpense,
                        paymentMethod: e.target.value as PaymentMethod,
                      })
                    }
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white disabled:bg-slate-100"
                  >
                    <option value="GU">GU (Ganti Uang)</option>
                    <option value="UP">UP (Uang Persediaan)</option>
                    <option value="TU">TU (Tambah Uang)</option>
                    <option value="LS_BARANG_JASA">LS Barang dan Jasa</option>
                    <option value="LS_GAJI">LS Gaji</option>
                  </SearchableSelect>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-8">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Rekening Belanja</label>
                  <SearchableSelect
                    required
                    value={editingExpense.budgetAccountId}
                    onChange={(e) => setEditingExpense({ ...editingExpense, budgetAccountId: e.target.value })}
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
                  >
                    <option value="">-- Pilih Rekening --</option>
                    {scopedBudgetAccounts
                      .filter((a) => a.subActivityId === editingExpense.tx.subActivityId)
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.code} - {a.name}
                        </option>
                      ))}
                  </SearchableSelect>
                </div>
                <div className="sm:col-span-4">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nilai Bruto (Rp)</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={editingExpense.grossAmount || ''}
                    onChange={(e) =>
                      setEditingExpense({ ...editingExpense, grossAmount: Number(e.target.value) || 0 })
                    }
                    className="w-full text-xs font-mono font-bold border border-slate-300 rounded-lg px-3 py-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Penerima / Penyedia</label>
                  <input
                    type="text"
                    list="sipanda-edit-vendor-list"
                    value={editingExpense.recipientName}
                    onChange={(e) => setEditingExpense({ ...editingExpense, recipientName: e.target.value })}
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                  />
                  <datalist id="sipanda-edit-vendor-list">
                    {savedVendorOptions.map((v) => (
                      <option key={v} value={v} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Catatan</label>
                  <input
                    type="text"
                    value={editingExpense.notes}
                    onChange={(e) => setEditingExpense({ ...editingExpense, notes: e.target.value })}
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Uraian Pengeluaran</label>
                <input
                  type="text"
                  required
                  value={editingExpense.description}
                  onChange={(e) => setEditingExpense({ ...editingExpense, description: e.target.value })}
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>

              {/* Potongan Pajak Terkait */}
              <div className="border border-slate-200 rounded-xl p-3 bg-slate-50 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-slate-700">
                    Potongan Pajak ({editingExpense.taxes.length})
                  </span>
                  <div className="flex items-center gap-3 font-mono">
                    <span>
                      Pajak:{' '}
                      <strong className="text-amber-700">
                        {formatRupiah(editingExpense.taxes.reduce((s, x) => s + (Number(x.taxAmount) || 0), 0))}
                      </strong>
                    </span>
                    <span>
                      Bersih:{' '}
                      <strong className="text-[#288C54]">
                        {formatRupiah(
                          Math.max(
                            0,
                            editingExpense.grossAmount -
                              editingExpense.taxes.reduce((s, x) => s + (Number(x.taxAmount) || 0), 0),
                          ),
                        )}
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const first = taxTypes.find((t) => t.status === 'AKTIF');
                        if (!first) return;
                        const calc = computeTaxAmount(first, editingExpense.grossAmount, editingExpense.txDate);
                        setEditingExpense({
                          ...editingExpense,
                          taxes: [
                            ...editingExpense.taxes,
                            {
                              localId: `new_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                              taxTypeId: first.id,
                              taxBaseAmount: calc.base,
                              rate: calc.rate,
                              taxAmount: calc.amount,
                              manualOverride: false,
                              withholdingDate: editingExpense.txDate,
                              withholdingReference: editingExpense.proofNumber || editingExpense.txNumber,
                              description: `${first.taxName} ${editingExpense.description}`,
                              paidAmount: 0,
                            },
                          ],
                        });
                      }}
                      className="px-2.5 py-1 rounded bg-[#288C54] hover:bg-[#1B4D35] text-white text-[11px] font-semibold cursor-pointer"
                    >
                      + Tambah Pajak
                    </button>
                  </div>
                </div>

                {editingExpense.taxes.length > 0 && (
                  <div className="space-y-2 max-h-44 overflow-y-auto">
                    {editingExpense.taxes.map((txItem, idx) => (
                      <div key={txItem.localId} className="grid grid-cols-12 gap-2 items-center bg-white border border-slate-200 rounded-lg p-2 text-xs">
                        <div className="col-span-5">
                          <select
                            value={txItem.taxTypeId}
                            onChange={(e) => {
                              const tt = taxTypes.find((t) => t.id === e.target.value);
                              if (!tt) return;
                              const calc = computeTaxAmount(tt, editingExpense.grossAmount, editingExpense.txDate);
                              setEditingExpense({
                                ...editingExpense,
                                taxes: editingExpense.taxes.map((x, i2) =>
                                  i2 === idx
                                    ? {
                                        ...x,
                                        taxTypeId: tt.id,
                                        taxBaseAmount: calc.base,
                                        rate: calc.rate,
                                        taxAmount: Math.max(x.paidAmount, calc.amount),
                                        description: `${tt.taxName} ${editingExpense.description}`,
                                      }
                                    : x,
                                ),
                              });
                            }}
                            className="w-full text-xs border border-slate-300 rounded px-2 py-1 bg-white"
                          >
                            {taxTypes
                              .filter((t) => t.status === 'AKTIF')
                              .map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.taxName}
                                </option>
                              ))}
                          </select>
                          {txItem.paidAmount > 0 && (
                            <span className="text-[10px] text-amber-700 block mt-0.5">
                              Sudah disetor: {formatRupiah(txItem.paidAmount)}
                            </span>
                          )}
                        </div>
                        <div className="col-span-3">
                          <input
                            type="number"
                            min={0}
                            placeholder="DPP"
                            value={txItem.taxBaseAmount || 0}
                            onChange={(e) =>
                              setEditingExpense({
                                ...editingExpense,
                                taxes: editingExpense.taxes.map((x, i2) =>
                                  i2 === idx ? { ...x, taxBaseAmount: Number(e.target.value) || 0 } : x,
                                ),
                              })
                            }
                            className="w-full text-right font-mono text-xs border border-slate-300 rounded px-2 py-1"
                          />
                        </div>
                        <div className="col-span-3">
                          <input
                            type="number"
                            min={txItem.paidAmount}
                            placeholder="Nominal Pajak"
                            value={txItem.taxAmount || 0}
                            onChange={(e) =>
                              setEditingExpense({
                                ...editingExpense,
                                taxes: editingExpense.taxes.map((x, i2) =>
                                  i2 === idx ? { ...x, taxAmount: Number(e.target.value) || 0 } : x,
                                ),
                              })
                            }
                            className="w-full text-right font-mono font-semibold text-xs border border-slate-300 rounded px-2 py-1"
                          />
                        </div>
                        <div className="col-span-1 text-right">
                          <button
                            type="button"
                            disabled={txItem.paidAmount > 0}
                            onClick={() =>
                              setEditingExpense({
                                ...editingExpense,
                                taxes: editingExpense.taxes.filter((_, i2) => i2 !== idx),
                              })
                            }
                            className="p-1 text-red-600 hover:bg-red-50 disabled:opacity-30 rounded cursor-pointer"
                            title={
                              txItem.paidAmount > 0
                                ? 'Sudah ada setoran pajak — hapus setoran terlebih dahulu'
                                : 'Hapus potongan'
                            }
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  disabled={savingEdit}
                  onClick={() => setEditingExpense(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-5 py-2 rounded-lg bg-[#E8F838] hover:bg-[#dce92f] disabled:opacity-50 text-[#15462E] text-xs font-bold cursor-pointer shadow-xs"
                >
                  {savingEdit ? 'Menyimpan...' : 'Simpan Perubahan Pengeluaran'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Edit Potongan Pajak */}
      {editingTaxWh && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-xl max-w-lg w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h4 className="text-sm font-bold text-[#15462E]">Edit Potongan Pajak</h4>
                <p className="text-[11px] text-slate-500">
                  Perubahan nominal akan otomatis menyesuaikan total pajak &amp; bersih pada belanja induk.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingTaxWh(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              className="space-y-3"
              onSubmit={async (e) => {
                e.preventDefault();
                const tt = taxTypes.find((t) => t.id === editingTaxWh.taxTypeId);
                if (!tt) return;
                setSavingEdit(true);
                try {
                  const ok = await updateTransactionTax({
                    tax: editingTaxWh.tax,
                    taxTypeId: tt.id,
                    taxCode: tt.taxCode,
                    taxName: tt.taxName,
                    taxBaseAmount: editingTaxWh.taxBaseAmount,
                    rate: editingTaxWh.rate,
                    taxAmount: editingTaxWh.taxAmount,
                    withholdingDate: editingTaxWh.withholdingDate,
                    withholdingReference: editingTaxWh.withholdingReference,
                    description: editingTaxWh.description,
                  });
                  if (ok) setEditingTaxWh(null);
                } finally {
                  setSavingEdit(false);
                }
              }}
            >
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jenis Pajak</label>
                  <select
                    value={editingTaxWh.taxTypeId}
                    onChange={(e) => {
                      const tt = taxTypes.find((t) => t.id === e.target.value);
                      if (!tt) return;
                      const calc = computeTaxAmount(tt, editingTaxWh.taxBaseAmount, editingTaxWh.withholdingDate);
                      setEditingTaxWh({
                        ...editingTaxWh,
                        taxTypeId: tt.id,
                        rate: calc.rate,
                      });
                    }}
                    className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
                  >
                    {taxTypes
                      .filter((t) => t.status === 'AKTIF')
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.taxName} ({t.taxCode})
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal Potong</label>
                  <input
                    type="date"
                    required
                    value={editingTaxWh.withholdingDate}
                    onChange={(e) => setEditingTaxWh({ ...editingTaxWh, withholdingDate: e.target.value })}
                    className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">DPP (Rp)</label>
                  <input
                    type="number"
                    min={0}
                    value={editingTaxWh.taxBaseAmount}
                    onChange={(e) =>
                      setEditingTaxWh({ ...editingTaxWh, taxBaseAmount: Number(e.target.value) || 0 })
                    }
                    className="w-full text-xs font-mono border border-slate-300 rounded-lg px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tarif (%)</label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={editingTaxWh.rate}
                    onChange={(e) => setEditingTaxWh({ ...editingTaxWh, rate: Number(e.target.value) || 0 })}
                    className="w-full text-xs font-mono border border-slate-300 rounded-lg px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nilai Pajak (Rp)</label>
                  <input
                    type="number"
                    min={editingTaxWh.tax.paidAmount}
                    required
                    value={editingTaxWh.taxAmount}
                    onChange={(e) =>
                      setEditingTaxWh({ ...editingTaxWh, taxAmount: Number(e.target.value) || 0 })
                    }
                    className="w-full text-xs font-mono font-bold border border-slate-300 rounded-lg px-2.5 py-2"
                  />
                </div>
              </div>

              {editingTaxWh.tax.paidAmount > 0 && (
                <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5">
                  Sudah disetor: {formatRupiah(editingTaxWh.tax.paidAmount)} (nominal tidak dapat lebih kecil dari jumlah setor).
                </p>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nomor Bukti Pungut</label>
                <input
                  type="text"
                  value={editingTaxWh.withholdingReference}
                  onChange={(e) =>
                    setEditingTaxWh({ ...editingTaxWh, withholdingReference: e.target.value })
                  }
                  className="w-full text-xs font-mono border border-slate-300 rounded-lg px-2.5 py-2"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Uraian</label>
                <input
                  type="text"
                  required
                  value={editingTaxWh.description}
                  onChange={(e) => setEditingTaxWh({ ...editingTaxWh, description: e.target.value })}
                  className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  disabled={savingEdit}
                  onClick={() => setEditingTaxWh(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-5 py-2 rounded-lg bg-[#E8F838] hover:bg-[#dce92f] disabled:opacity-50 text-[#15462E] text-xs font-bold cursor-pointer shadow-xs"
                >
                  {savingEdit ? 'Menyimpan...' : 'Simpan Potongan Pajak'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Edit Penyetoran Pajak */}
      {editingTaxPay && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-xl max-w-lg w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h4 className="text-sm font-bold text-[#15462E]">
                  Edit Penyetoran Pajak ({editingTaxPay.payment.taxName})
                </h4>
                <p className="text-[11px] text-slate-500">
                  Nilai setor: {formatRupiah(editingTaxPay.payment.amount)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingTaxPay(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              className="space-y-3"
              onSubmit={async (e) => {
                e.preventDefault();
                setSavingEdit(true);
                try {
                  const ok = await updateTaxPayment({
                    payment: editingTaxPay.payment,
                    paymentDate: editingTaxPay.paymentDate,
                    paymentReference: editingTaxPay.paymentReference,
                    ntpn: editingTaxPay.ntpn,
                    description: editingTaxPay.description,
                    proofFileName: editingTaxPay.proofFileName,
                  });
                  if (ok) setEditingTaxPay(null);
                } finally {
                  setSavingEdit(false);
                }
              }}
            >
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal Setor</label>
                  <input
                    type="date"
                    required
                    value={editingTaxPay.paymentDate}
                    onChange={(e) => setEditingTaxPay({ ...editingTaxPay, paymentDate: e.target.value })}
                    className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">NTPN / Kode Billing</label>
                  <input
                    type="text"
                    required
                    value={editingTaxPay.ntpn}
                    onChange={(e) => setEditingTaxPay({ ...editingTaxPay, ntpn: e.target.value })}
                    className="w-full text-xs font-mono border border-slate-300 rounded-lg px-2.5 py-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Referensi Setoran</label>
                  <input
                    type="text"
                    value={editingTaxPay.paymentReference}
                    onChange={(e) =>
                      setEditingTaxPay({ ...editingTaxPay, paymentReference: e.target.value })
                    }
                    className="w-full text-xs font-mono border border-slate-300 rounded-lg px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nama File Bukti</label>
                  <input
                    type="text"
                    value={editingTaxPay.proofFileName}
                    onChange={(e) =>
                      setEditingTaxPay({ ...editingTaxPay, proofFileName: e.target.value })
                    }
                    className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Keterangan Penyetoran</label>
                <input
                  type="text"
                  required
                  value={editingTaxPay.description}
                  onChange={(e) => setEditingTaxPay({ ...editingTaxPay, description: e.target.value })}
                  className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  disabled={savingEdit}
                  onClick={() => setEditingTaxPay(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-5 py-2 rounded-lg bg-[#E8F838] hover:bg-[#dce92f] disabled:opacity-50 text-[#15462E] text-xs font-bold cursor-pointer shadow-xs"
                >
                  {savingEdit ? 'Menyimpan...' : 'Simpan Perubahan Setoran'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );

  if (effectiveRole === 'PBPP' && scopedSubActivities.length === 0) {
    return (
      <div className="bg-white border border-amber-200 rounded-xl p-8 text-center max-w-xl mx-auto my-8 space-y-2">
        <div className="w-11 h-11 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
          <AlertTriangle className="w-5 h-5" />
        </div>
        <h3 className="text-sm font-bold text-slate-900">Belum Ada Sub Kegiatan yang Ditugaskan</h3>
        <p className="text-xs text-slate-600 leading-relaxed">
          Akun Pembantu Bendahara Pengeluaran Pembantu (PBPP) Anda belum ditugaskan mengampu Sub Kegiatan mana pun pada Tahun Anggaran ini. Silakan hubungi Administrator untuk memilih Sub Kegiatan yang Anda ampu pada menu <strong>Penugasan Kegiatan</strong>.
        </p>
      </div>
    );
  }

  // --- 1. Penerimaan NPD (Multi-Rekening Cart + Cetak PDF) ---
  if (section === 'tx-npd') {
    const npdList = scopedTransactions
      .filter((t) => t.txKind === 'NPD_PENERIMAAN')
      .sort((a, b) => b.txDate.localeCompare(a.txDate) || b.txNumber.localeCompare(a.txNumber));

    const npdBudgetStats = computeRealtimeBudgetStats(npdForm.subActivityId, npdForm.budgetAccountId);
    const activeDisplayPagu = npdBudgetStats.acc ? npdBudgetStats.accPagu : npdBudgetStats.subPagu;
    const activeDisplayReal = npdBudgetStats.acc
      ? npdBudgetStats.accRealization
      : npdBudgetStats.subRealization;
    const activeDisplayRemaining = npdBudgetStats.acc
      ? npdBudgetStats.accRemaining
      : npdBudgetStats.subRemaining;

    const npdCartTotal = npdCart.reduce((s, item) => s + (Number(item.amount) || 0), 0);
    const subBudgetAccounts = [...scopedBudgetAccounts]
      .filter((a) => a.subActivityId === npdForm.subActivityId)
      .sort((a, b) => a.code.localeCompare(b.code));

    const handleAddToNpdCart = () => {
      if (!npdForm.subActivityId) {
        pushToast('error', 'Pilih Sub Kegiatan terlebih dahulu.');
        return;
      }
      if (!npdForm.budgetAccountId) {
        pushToast('error', 'Pilih Rekening Belanja yang akan ditambahkan.');
        return;
      }
      const addAmt = Math.round(Number(npdForm.grossAmount) || 0);
      if (addAmt <= 0) {
        pushToast('error', 'Masukkan jumlah pengajuan rekening lebih dari Rp 0.');
        return;
      }

      const existingIdx = npdCart.findIndex((i) => i.budgetAccountId === npdForm.budgetAccountId);
      const nextCart: NpdCartItem[] =
        existingIdx >= 0
          ? npdCart.map((item, idx) =>
              idx === existingIdx ? { ...item, amount: item.amount + addAmt } : item,
            )
          : [...npdCart, { budgetAccountId: npdForm.budgetAccountId, amount: addAmt }];

      // Capacity check against 500-char Firestore notes rule before slicing
      const serializedItems = nextCart.map((i) => `${i.budgetAccountId}=${i.amount}`).join(';');
      const rawTagLen = `[NPD_ITEMS:${serializedItems}]`.length + (npdForm.notes.trim() ? npdForm.notes.trim().length + 1 : 0);
      if (rawTagLen > 495) {
        pushToast(
          'error',
          'Kapasitas rincian rekening dalam 1 NPD sudah maksimal. Simpan NPD ini terlebih dahulu atau ringkas catatan.',
        );
        return;
      }

      const addedAcc = subBudgetAccounts.find((a) => a.id === npdForm.budgetAccountId);
      setNpdCart(nextCart);
      setNpdForm((p) => ({ ...p, budgetAccountId: '', grossAmount: 0 }));
      pushToast(
        'success',
        `${addedAcc?.code || 'Rekening'} (${formatRupiah(addAmt)}) ditambahkan ke NPD.`,
      );
    };

    const handleUpdateCartAmount = (budgetAccountId: string, newAmount: number) => {
      const cleanAmt = Math.max(0, Math.round(newAmount || 0));
      setNpdCart((prev) =>
        prev.map((item) =>
          item.budgetAccountId === budgetAccountId ? { ...item, amount: cleanAmt } : item,
        ),
      );
    };

    const handleRemoveCartItem = (budgetAccountId: string) => {
      setNpdCart((prev) => prev.filter((item) => item.budgetAccountId !== budgetAccountId));
    };

    return (
      <div className="space-y-6">
        {canOperateTx && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Input Pengajuan &amp; Penerimaan NPD (Multi-Rekening dalam 1 Sub Kegiatan)
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Pilih rekening dan masukkan jumlah lalu klik <strong>+ Tambahkan</strong> untuk menggabungkan beberapa rekening menjadi <strong>1 NPD</strong>. Penerimaan NPD <strong>belum mengurangi pagu anggaran</strong> sampai pengeluaran belanja disimpan.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-200 text-blue-700 text-xs font-semibold">
                  <ShoppingCart className="w-3.5 h-3.5" />
                  Keranjang NPD: {npdCart.length} Rekening ({formatRupiah(npdCartTotal)})
                </span>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('tx-npd-list')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#288C54]/30 bg-emerald-50 hover:bg-emerald-100 text-[#15462E] text-xs font-semibold cursor-pointer"
                  >
                    <ClipboardList className="w-3.5 h-3.5" />
                    Daftar Riwayat NPD ({npdList.length})
                  </button>
                )}
              </div>
            </div>

            {/* Real-Time Sisa Anggaran Panel */}
            {npdForm.subActivityId && (
              <div className="rounded-xl border border-blue-200 bg-sky-50/70 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-blue-700">
                    Sisa Anggaran Real-Time ({npdBudgetStats.acc ? `Rekening ${npdBudgetStats.acc.code}` : 'Sub Kegiatan Terpilih'})
                  </span>
                  <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded bg-white border border-blue-200 text-blue-700">
                    Versi Pagu: {activeFiscalYear?.activeBudgetVersion === 'PERUBAHAN' ? 'Perubahan' : 'Definitif'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="bg-white rounded-lg border border-blue-100 p-3">
                    <p className="text-[11px] text-slate-500">Pagu Anggaran Aktif</p>
                    <p className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                      {formatRupiah(activeDisplayPagu)}
                    </p>
                  </div>
                  <div className="bg-white rounded-lg border border-blue-100 p-3">
                    <p className="text-[11px] text-slate-500">Realisasi Belanja Saat Ini</p>
                    <p className="text-sm font-bold font-mono tabular-nums text-amber-700 mt-0.5">
                      {formatRupiah(activeDisplayReal)}
                    </p>
                    <p className="text-[10px] text-slate-400 mt-0.5">Hanya dari transaksi Belanja tersimpan</p>
                  </div>
                  <div className="bg-white rounded-lg border border-emerald-200 p-3">
                    <p className="text-[11px] text-emerald-700 font-semibold">Sisa Anggaran Real-Time</p>
                    <p
                      className={`text-sm font-bold font-mono tabular-nums mt-0.5 ${
                        activeDisplayRemaining < 0 ? 'text-red-600' : 'text-emerald-700'
                      }`}
                    >
                      {formatRupiah(activeDisplayRemaining)}
                    </p>
                    <p className="text-[10px] text-slate-500 mt-0.5">
                      Tetap {formatRupiah(activeDisplayRemaining)} saat terima NPD
                    </p>
                  </div>
                  <div className="bg-white rounded-lg border border-blue-100 p-3">
                    <p className="text-[11px] text-slate-500">Total Keranjang NPD Ini</p>
                    <p className="text-sm font-bold font-mono tabular-nums text-blue-600 mt-0.5">
                      {formatRupiah(npdCartTotal > 0 ? npdCartTotal : Number(npdForm.grossAmount || 0))}
                    </p>
                    <p className="text-[10px] text-slate-500 mt-0.5">
                      Total NPD Sub Keg: {formatRupiah(npdBudgetStats.activeNpdTotal)}
                    </p>
                  </div>
                </div>

                {npdBudgetStats.acc && (
                  <p className="text-[11px] text-slate-600">
                    Ringkasan Sub Kegiatan: Pagu {formatRupiah(npdBudgetStats.subPagu)} · Realisasi Belanja{' '}
                    {formatRupiah(npdBudgetStats.subRealization)} · Sisa Anggaran Sub Kegiatan{' '}
                    <strong className="text-emerald-700">{formatRupiah(npdBudgetStats.subRemaining)}</strong>
                  </p>
                )}
              </div>
            )}

            <form
              className="space-y-4"
              onSubmit={async (e) => {
                e.preventDefault();
                const sub = scopedSubActivities.find((s) => s.id === npdForm.subActivityId);
                if (!sub) {
                  pushToast('error', 'Pilih Sub Kegiatan terlebih dahulu.');
                  return;
                }

                // Gabungkan item keranjang; jika keranjang kosong tapi input rekening + jumlah diisi, izinkan langsung simpan 1 item
                let itemsToSave: NpdCartItem[] = npdCart.filter(
                  (item) => item.budgetAccountId && Number(item.amount) > 0,
                );
                if (itemsToSave.length === 0 && npdForm.budgetAccountId && Number(npdForm.grossAmount) > 0) {
                  itemsToSave = [
                    {
                      budgetAccountId: npdForm.budgetAccountId,
                      amount: Math.round(Number(npdForm.grossAmount)),
                    },
                  ];
                }

                if (itemsToSave.length === 0) {
                  pushToast(
                    'error',
                    'Tambahkan minimal 1 Rekening Belanja beserta nominalnya sebelum menyimpan NPD.',
                  );
                  return;
                }

                const totalNpdAmount = itemsToSave.reduce((s, i) => s + i.amount, 0);
                if (totalNpdAmount <= 0) {
                  pushToast('error', 'Total nominal NPD harus lebih dari Rp 0.');
                  return;
                }

                const serialized = itemsToSave.map((i) => `${i.budgetAccountId}=${i.amount}`).join(';');
                const rawLen =
                  `[NPD_ITEMS:${serialized}]`.length +
                  (npdForm.notes.trim() ? npdForm.notes.trim().length + 1 : 0);
                if (rawLen > 500) {
                  pushToast(
                    'error',
                    'Jumlah rekening atau catatan melebihi batas penyimpanan. Kurangi item atau ringkas catatan.',
                  );
                  return;
                }

                const encodedNotes = encodeNpdItemsNotes(itemsToSave, npdForm.notes);

                setSavingNpd(true);
                try {
                  const month = parseInt(npdForm.txDate.split('-')[1] || '8', 10);
                  await saveTransactionWithTaxes({
                    tx: {
                      fiscalYearId: selectedFiscalYearId,
                      txKind: 'NPD_PENERIMAAN',
                      txDate: npdForm.txDate,
                      month,
                      txNumber: npdForm.txNumber,
                      bkuNumber: '',
                      proofNumber: npdForm.txNumber,
                      spjNumber: '',
                      activityId: sub.activityId,
                      subActivityId: sub.id,
                      budgetAccountId: itemsToSave.length === 1 ? itemsToSave[0].budgetAccountId : '',
                      treasurerOfficialId: sub.treasurerOfficialId,
                      description:
                        npdForm.description.trim() ||
                        `Pengajuan NPD ${sub.name} (${itemsToSave.length} Rekening)`,
                      recipientName: formatOfficialName(
                        officials.find((o) => o.id === sub.treasurerOfficialId),
                      ),
                      paymentMethod: npdForm.paymentMethod,
                      expenseCategory: 'Penerimaan NPD',
                      grossAmount: totalNpdAmount,
                      totalTaxAmount: 0,
                      netAmount: totalNpdAmount,
                      notes: encodedNotes,
                      supportingDocName: '',
                      status: 'AKTIF',
                      reversedFromId: '',
                      correctionReason: '',
                    },
                    taxes: [],
                  });
                  setNpdCart([]);
                  setExpForm((p) => ({
                    ...p,
                    paymentMethod: npdForm.paymentMethod,
                  }));
                  setNpdNumberManual(false);
                  setNpdForm((p) => ({
                    ...p,
                    budgetAccountId: '',
                    grossAmount: 0,
                    description: '',
                    notes: '',
                  }));
                  pushToast(
                    'success',
                    `1 NPD (${itemsToSave.length} rekening) berhasil disimpan. Klik tombol Cetak PDF pada tabel riwayat untuk pratinjau & unduh lampiran.`,
                  );
                } finally {
                  setSavingNpd(false);
                }
              }}
            >
              {/* Header Identitas NPD (1 Sub Kegiatan) */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal</label>
                  <input
                    type="date"
                    required
                    value={npdForm.txDate}
                    onChange={(e) => setNpdForm({ ...npdForm, txDate: e.target.value })}
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                  />
                </div>
                <div className="md:col-span-3">
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-slate-700">Nomor NPD</label>
                    {npdNumberManual && (
                      <button
                        type="button"
                        onClick={() => {
                          setNpdNumberManual(false);
                          setNpdForm((p) => ({ ...p, txNumber: suggestedNpdNumber }));
                        }}
                        className="text-[10px] font-semibold text-[#288C54] hover:underline cursor-pointer"
                      >
                        Reset Otomatis
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    required
                    value={npdForm.txNumber}
                    onChange={(e) => {
                      setNpdNumberManual(true);
                      setNpdForm({ ...npdForm, txNumber: e.target.value });
                    }}
                    className="w-full text-xs font-mono border border-slate-300 rounded-lg px-3 py-2"
                  />
                </div>
                <div className="md:col-span-4">
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-slate-700">
                      Sub Kegiatan {npdCart.length > 0 && <span className="text-blue-600">(Terkunci 1 Sub Keg)</span>}
                    </label>
                    {npdCart.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setNpdCart([])}
                        className="text-[10px] font-semibold text-red-600 hover:underline cursor-pointer"
                      >
                        Kosongkan Daftar
                      </button>
                    )}
                  </div>
                  <SearchableSelect
                    required
                    disabled={npdCart.length > 0}
                    value={npdForm.subActivityId}
                    onChange={(e) =>
                      setNpdForm({ ...npdForm, subActivityId: e.target.value, budgetAccountId: '' })
                    }
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white disabled:bg-slate-100"
                  >
                    <option value="">-- Pilih Sub Kegiatan --</option>
                    {sortedScopedSubs.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} - {s.name}
                      </option>
                    ))}
                  </SearchableSelect>
                </div>
                <div className="md:col-span-3">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jenis Pencairan</label>
                  <SearchableSelect
                    value={npdForm.paymentMethod}
                    onChange={(e) => setNpdForm({ ...npdForm, paymentMethod: e.target.value as PaymentMethod })}
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
                  >
                    <option value="GU">GU (Ganti Uang)</option>
                    <option value="UP">UP (Uang Persediaan)</option>
                    <option value="TU">TU (Tambah Uang)</option>
                    <option value="LS_BARANG_JASA">LS Barang dan Jasa</option>
                    <option value="LS_GAJI">LS Gaji</option>
                  </SearchableSelect>
                </div>
              </div>

              {/* Input Tambah Rekening NPD */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    Tambah Rekening Belanja ke NPD
                  </h4>
                  <span className="text-[11px] text-slate-500">
                    Pilih rekening, masukkan nominal, lalu klik <strong>+ Tambahkan</strong>
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                  <div className="md:col-span-6">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Pilih Rekening Belanja
                    </label>
                    <SearchableSelect
                      value={npdForm.budgetAccountId}
                      onChange={(e) => setNpdForm({ ...npdForm, budgetAccountId: e.target.value })}
                      searchPlaceholder="Cari kode atau nama rekening..."
                      className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
                    >
                      <option value="">-- Pilih Rekening Belanja --</option>
                      {subBudgetAccounts.map((a) => {
                        const st = computeRealtimeBudgetStats(npdForm.subActivityId, a.id);
                        return (
                          <option key={a.id} value={a.id}>
                            {a.code} - {a.name} (Sisa: {formatRupiah(st.accRemaining)})
                          </option>
                        );
                      })}
                    </SearchableSelect>
                  </div>
                  <div className="md:col-span-3">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Jumlah Pengajuan (Rp)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={npdForm.grossAmount || ''}
                      onChange={(e) => setNpdForm({ ...npdForm, grossAmount: Number(e.target.value) })}
                      placeholder="0"
                      className="w-full text-xs font-mono border border-slate-300 rounded-lg px-3 py-2 bg-white"
                    />
                  </div>
                  <div className="md:col-span-3">
                    <button
                      type="button"
                      onClick={handleAddToNpdCart}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#288C54] hover:bg-[#1B4D35] text-white font-semibold text-xs cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      Tambahkan
                    </button>
                  </div>
                </div>

                {/* Daftar Rincian Rekening NPD */}
                {npdCart.length > 0 ? (
                  <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                    <div className="px-3 py-2 bg-slate-100 border-b border-slate-200 flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-800">
                        Daftar Rekening NPD ({npdCart.length} rekening dalam 1 NPD)
                      </span>
                      <span className="text-xs font-mono font-bold text-blue-700">
                        Total 1 NPD: {formatRupiah(npdCartTotal)}
                      </span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500 bg-slate-50">
                            <th className="text-center py-2 px-2 font-semibold w-10">No</th>
                            <th className="text-left py-2 px-2 font-semibold">Kode &amp; Nama Rekening</th>
                            <th className="text-right py-2 px-2 font-semibold">Sisa Pagu Saat Ini</th>
                            <th className="text-right py-2 px-2 font-semibold w-44">Jumlah Pengajuan (Rp)</th>
                            <th className="text-center py-2 px-2 font-semibold w-16">Hapus</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {npdCart.map((item, idx) => {
                            const acc = subBudgetAccounts.find((a) => a.id === item.budgetAccountId);
                            const st = computeRealtimeBudgetStats(npdForm.subActivityId, item.budgetAccountId);
                            return (
                              <tr key={item.budgetAccountId}>
                                <td className="py-2 px-2 text-center font-mono text-slate-500">{idx + 1}</td>
                                <td className="py-2 px-2">
                                  <span className="font-mono font-semibold text-slate-800 block">
                                    {acc?.code || item.budgetAccountId}
                                  </span>
                                  <span className="text-slate-600">{acc?.name || '-'}</span>
                                </td>
                                <td
                                  className={`py-2 px-2 text-right font-mono tabular-nums ${
                                    st.accRemaining < item.amount ? 'text-amber-700 font-semibold' : 'text-emerald-700'
                                  }`}
                                >
                                  {formatRupiah(st.accRemaining)}
                                </td>
                                <td className="py-2 px-2 text-right">
                                  <input
                                    type="number"
                                    min={1}
                                    value={item.amount || ''}
                                    onChange={(e) =>
                                      handleUpdateCartAmount(item.budgetAccountId, Number(e.target.value))
                                    }
                                    className="w-full text-right text-xs font-mono font-semibold border border-slate-300 rounded px-2 py-1"
                                  />
                                </td>
                                <td className="py-2 px-2 text-center">
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveCartItem(item.budgetAccountId)}
                                    className="p-1.5 rounded text-red-600 hover:bg-red-50 cursor-pointer"
                                    title="Hapus dari keranjang"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        <tfoot>
                          <tr className="border-t border-slate-300 bg-slate-50 font-bold">
                            <td colSpan={3} className="py-2 px-3 text-right text-slate-700">
                              TOTAL PENGAJUAN 1 NPD ({npdCart.length} REKENING)
                            </td>
                            <td className="py-2 px-2 text-right font-mono tabular-nums text-blue-700">
                              {formatRupiah(npdCartTotal)}
                            </td>
                            <td />
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-500 bg-white border border-dashed border-slate-300 rounded-lg px-3 py-2.5">
                    Belum ada rekening ditambahkan. Anda dapat menambahkan beberapa rekening belanja dengan nominal berbeda-beda untuk digabungkan menjadi <strong>1 NPD</strong> dalam sub kegiatan yang sama.
                  </p>
                )}
              </div>

              {/* Uraian & Tombol Simpan 1 NPD */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                <div className="md:col-span-7">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Keperluan / Uraian NPD
                  </label>
                  <input
                    type="text"
                    value={npdForm.description}
                    onChange={(e) => setNpdForm({ ...npdForm, description: e.target.value })}
                    placeholder="Pengajuan NPD Pemeliharaan & Operasional..."
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                  />
                </div>
                <div className="md:col-span-5">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Catatan Tambahan (Opsional)
                  </label>
                  <input
                    type="text"
                    value={npdForm.notes}
                    onChange={(e) => setNpdForm({ ...npdForm, notes: e.target.value })}
                    placeholder="Keterangan singkat lampiran NPD..."
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-slate-500">
                  Catatan: Menyimpan NPD hanya mencatat pengajuan/penerimaan dana NPD. Realisasi anggaran baru dihitung saat transaksi disimpan di menu <strong>Pengeluaran Belanja</strong>.
                </span>
                <button
                  type="submit"
                  disabled={
                    savingNpd ||
                    (npdCart.length === 0 && (!npdForm.budgetAccountId || Number(npdForm.grossAmount) <= 0))
                  }
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#E8F838] hover:bg-[#dce92f] disabled:opacity-50 text-[#15462E] font-bold text-xs cursor-pointer shadow-xs"
                >
                  <Plus className="w-4 h-4" />
                  {savingNpd
                    ? 'Menyimpan...'
                    : npdCart.length > 0
                      ? `Simpan Menjadi 1 NPD (${npdCart.length} Rekening · ${formatRupiah(npdCartTotal)})`
                      : 'Simpan Penerimaan NPD'}
                </button>
              </div>
            </form>
          </div>
        )}

        {!canOperateTx && (
          <div className="bg-white border border-slate-200 rounded-xl p-6 text-center space-y-3">
            <p className="text-xs text-slate-600">
              Peran Anda tidak memiliki akses untuk menginput penerimaan NPD baru.
            </p>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('tx-npd-list')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#288C54] text-white text-xs font-semibold cursor-pointer"
              >
                <ClipboardList className="w-3.5 h-3.5" />
                Buka Daftar Riwayat NPD
              </button>
            )}
          </div>
        )}

        {renderEditModals()}
        {renderDeleteConfirmModal()}
      </div>
    );
  }

  // --- 1B. Daftar Riwayat NPD & Cetak PDF (Submenu Tersendiri) ---
  if (section === 'tx-npd-list') {
    const filteredNpdList = scopedTransactions
      .filter((t) => t.txKind === 'NPD_PENERIMAAN')
      .filter((t) => {
        const summary = npdSummaryList.find((s) => s.npd.id === t.id);
        const remaining = summary ? summary.remainingNpdAmount : t.grossAmount;
        if (npdStatusFilter === 'WITH_BALANCE' && remaining <= 0) return false;
        if (npdStatusFilter === 'EXHAUSTED' && remaining > 0) return false;
        if (!npdSearch.trim()) return true;
        const q = npdSearch.toLowerCase();
        const sub = scopedSubActivities.find((s) => s.id === t.subActivityId);
        return (
          t.txNumber.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q) ||
          (sub?.code || '').toLowerCase().includes(q) ||
          (sub?.name || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.txDate.localeCompare(a.txDate) || b.txNumber.localeCompare(a.txNumber));

    const totalNpdNominal = filteredNpdList.reduce(
      (s, t) => s + (t.status !== 'DIBATALKAN' ? t.grossAmount : 0),
      0,
    );

    return (
      <div className="space-y-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="sticky-filter-bar bg-white/95 backdrop-blur-xs -mx-5 px-5 py-3 -mt-2 border-b border-slate-200 space-y-3">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-[#15462E]">
                  Daftar Riwayat Penerimaan NPD &amp; Status Pemakaian Belanja ({filteredNpdList.length})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Total Nilai NPD: <span className="font-mono font-semibold text-slate-800">{formatRupiah(totalNpdNominal)}</span>
                  {' · '}Klik <strong>Cetak PDF</strong> untuk pratinjau format NPD resmi atau <strong>Edit</strong> untuk mengubah rincian.
                </p>
              </div>
              {canOperateTx && onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('tx-npd')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#E8F838] hover:bg-[#ddf026] text-[#15462E] text-xs font-bold cursor-pointer shadow-xs shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Input Penerimaan NPD
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <SearchableSelect
                value={npdStatusFilter}
                onChange={(e) => setNpdStatusFilter(e.target.value as 'ALL' | 'WITH_BALANCE' | 'EXHAUSTED')}
                className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
              >
                <option value="ALL">Semua Status Sisa Dana</option>
                <option value="WITH_BALANCE">Masih Memiliki Sisa NPD</option>
                <option value="EXHAUSTED">Sudah Habis Dibelanjakan (Rp 0)</option>
              </SearchableSelect>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={npdSearch}
                  onChange={(e) => setNpdSearch(e.target.value)}
                  placeholder="Cari nomor NPD, sub kegiatan, uraian..."
                  className="text-xs border border-slate-300 rounded-lg pl-8 pr-3 py-1.5 w-64"
                />
              </div>
              {(npdStatusFilter !== 'ALL' || npdSearch) && (
                <button
                  type="button"
                  onClick={() => {
                    setNpdStatusFilter('ALL');
                    setNpdSearch('');
                  }}
                  className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" /> Reset
                </button>
              )}
            </div>
          </div>

          {filteredNpdList.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              Belum ada data penerimaan NPD yang sesuai filter.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="text-left py-2.5 font-semibold">Tanggal</th>
                    <th className="text-left py-2.5 font-semibold">Nomor NPD</th>
                    <th className="text-left py-2.5 font-semibold">Jenis</th>
                    <th className="text-left py-2.5 font-semibold">Sub Kegiatan / Rincian Rekening</th>
                    <th className="text-right py-2.5 font-semibold">Nilai NPD</th>
                    <th className="text-right py-2.5 font-semibold">Sudah Dibelanjakan</th>
                    <th className="text-right py-2.5 font-semibold">Sisa Dana NPD</th>
                    <th className="text-left py-2.5 font-semibold pl-3">Status</th>
                    <th className="text-center py-2.5 font-semibold">Lampiran &amp; Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredNpdList.map((t) => {
                    const summary = npdSummaryList.find((s) => s.npd.id === t.id);
                    const sub = scopedSubActivities.find((s) => s.id === t.subActivityId);
                    const parsedItems = parseNpdItemsNotes(t.notes).items;
                    const displayItems =
                      parsedItems.length > 0
                        ? parsedItems
                        : t.budgetAccountId
                          ? [{ budgetAccountId: t.budgetAccountId, amount: t.grossAmount }]
                          : [];
                    const canDeleteNpd = canOperateTx && (t.status !== 'DIKUNCI' || effectiveRole === 'ADMIN');
                    return (
                      <tr key={t.id} className={t.status === 'DIBATALKAN' ? 'opacity-60' : 'hover:bg-slate-50'}>
                        <td className="py-2.5 font-mono whitespace-nowrap align-top">{formatDateId(t.txDate)}</td>
                        <td className="py-2.5 font-mono font-semibold text-blue-600 whitespace-nowrap align-top">
                          {t.txNumber}
                        </td>
                        <td className="py-2.5 whitespace-nowrap align-top">{formatPaymentMethodLabel(t.paymentMethod)}</td>
                        <td className="py-2.5 max-w-md align-top space-y-1">
                          {sub && (
                            <span className="text-[11px] font-mono text-slate-500 block">
                              {sub.code} · {sub.name}
                            </span>
                          )}
                          <span className="text-slate-800 block">{t.description}</span>
                          {displayItems.length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {displayItems.map((it) => {
                                const acc = scopedBudgetAccounts.find((a) => a.id === it.budgetAccountId);
                                return (
                                  <span
                                    key={it.budgetAccountId}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-mono text-slate-700"
                                  >
                                    <span>{acc?.code || it.budgetAccountId}</span>
                                    <span className="font-semibold text-blue-700">{formatRupiah(it.amount)}</span>
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums font-semibold align-top">
                          {formatRupiah(t.grossAmount)}
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums text-amber-700 align-top">
                          {summary ? formatRupiah(summary.spentAmount) : '-'}
                        </td>
                        <td
                          className={`py-2.5 text-right font-mono tabular-nums font-bold align-top ${
                            summary && summary.remainingNpdAmount > 0
                              ? 'text-blue-600'
                              : 'text-emerald-700'
                          }`}
                        >
                          {summary ? formatRupiah(summary.remainingNpdAmount) : '-'}
                        </td>
                        <td className="py-2.5 pl-3 font-medium align-top">{t.status}</td>
                        <td className="py-2.5 text-center align-top whitespace-nowrap">
                          <div className="inline-flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openNpdPdfPreview(t)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#E8F838] hover:bg-[#dce92f] text-[#15462E] text-[11px] font-bold cursor-pointer shadow-xs"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              Cetak PDF
                            </button>
                            {canDeleteNpd && (
                              <button
                                type="button"
                                onClick={() => openEditNpdModal(t)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#288C54]/30 bg-emerald-50 hover:bg-emerald-100 text-[#15462E] text-[11px] font-semibold cursor-pointer"
                                title="Edit Transaksi NPD"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                Edit
                              </button>
                            )}
                            {canDeleteNpd && (
                              <button
                                type="button"
                                onClick={() => setPendingDelete({ kind: 'TX', item: t })}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-[#E05252] text-[11px] font-semibold cursor-pointer"
                                title="Hapus Transaksi NPD"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Hapus
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <PdfPreviewModal
          isOpen={Boolean(npdPdfPreview)}
          title={npdPdfPreview?.title || 'Lampiran NPD'}
          fileName={npdPdfPreview?.fileName || 'NPD.pdf'}
          buildPdf={npdPdfPreview?.buildPdf}
          defaultMargins={npdPdfPreview?.defaultMargins}
          onClose={() => setNpdPdfPreview(null)}
          onDownloaded={() => pushToast('success', 'File PDF NPD berhasil diunduh.')}
        />

        {renderEditModals()}
        {renderDeleteConfirmModal()}
      </div>
    );
  }

  // --- 2. Input Pengeluaran Belanja (Integrated with NPD Picker & Multi-Tax Withholding) ---
  if (section === 'tx-expense') {
    const isDirectLs = expForm.selectedNpdId === '__LS_DIRECT__';
    const selectedNpdEntry = npdSummaryList.find((item) => item.npd.id === expForm.selectedNpdId);
    const selectedNpd = selectedNpdEntry?.npd;
    const hasChosenFundingSource = Boolean(selectedNpd) || isDirectLs;

    const displayedNpdOptions =
      npdPickerFilter === 'WITH_BALANCE'
        ? npdSummaryList.filter((item) => item.remainingNpdAmount > 0)
        : npdSummaryList;

    const expSub = scopedSubActivities.find((s) => s.id === expForm.subActivityId);
    const [expYearPart, expMonthPart] = (expForm.txDate || todayIso).split('-');
    const expMonth = parseInt(expMonthPart || todayMonthStr, 10) || new Date().getMonth() + 1;
    const expYear = parseInt(expYearPart || todayYearStr, 10) || activeFiscalYear?.year || new Date().getFullYear();
    const bkuSeq = computeNextBkuSequence({
      transactions: scopedTransactions,
      fiscalYearId: selectedFiscalYearId,
      month: expMonth,
      pattern: organization.bkuFormatPattern,
      resetMode: organization.bkuResetMode || 'YEARLY',
      startSeq: organization.bkuStartSeq || 1,
    });
    const autoBku = generateBkuNumber(
      organization.bkuFormatPattern,
      bkuSeq,
      expMonth,
      expYear,
      organization.bkuPrefixCode,
    );
    const filteredAccounts = [...scopedBudgetAccounts]
      .filter((a) => a.subActivityId === expForm.subActivityId)
      .sort((a, b) => a.code.localeCompare(b.code));

    const expBudgetStats = computeRealtimeBudgetStats(
      expForm.subActivityId,
      expForm.budgetAccountId,
    );
    const currentPagu = expBudgetStats.acc ? expBudgetStats.accPagu : expBudgetStats.subPagu;
    const currentRealization = expBudgetStats.acc
      ? expBudgetStats.accRealization
      : expBudgetStats.subRealization;
    const currentRemaining = expBudgetStats.acc
      ? expBudgetStats.accRemaining
      : expBudgetStats.subRemaining;
    const draftGross = Number(expForm.grossAmount || 0);
    const estimatedRemainingAfterSave = currentRemaining - draftGross;
    const estimatedNpdRemainingAfterSave = selectedNpdEntry
      ? selectedNpdEntry.remainingNpdAmount - draftGross
      : 0;

    // Hitung sisa alokasi NPD per rekening (jika NPD memilih rekening spesifik)
    const selectedNpdAccountItem = selectedNpdEntry?.npdItems.find(
      (it) => it.budgetAccountId === expForm.budgetAccountId,
    );
    const selectedNpdAccountSpent =
      selectedNpdEntry && selectedNpdAccountItem
        ? selectedNpdEntry.linkedBelanja
            .filter((b) => b.budgetAccountId === selectedNpdAccountItem.budgetAccountId)
            .reduce((s, b) => s + b.grossAmount, 0)
        : 0;
    const selectedNpdAccountRemaining = selectedNpdAccountItem
      ? Math.max(0, selectedNpdAccountItem.amount - selectedNpdAccountSpent)
      : null;

    const npdBalanceError: string | null = (() => {
      if (!selectedNpdEntry) return null;
      if (selectedNpdEntry.remainingNpdAmount <= 0) {
        return `NPD ${selectedNpdEntry.npd.txNumber} sudah habis (sisa Rp 0) dan tidak dapat digunakan lagi.`;
      }
      if (draftGross > selectedNpdEntry.remainingNpdAmount) {
        return `Nilai bruto (${formatRupiah(draftGross)}) melebihi sisa dana NPD ${selectedNpdEntry.npd.txNumber} (${formatRupiah(selectedNpdEntry.remainingNpdAmount)}).`;
      }
      if (selectedNpdEntry.npdItems.length > 0 && expForm.budgetAccountId) {
        if (!selectedNpdAccountItem) {
          return `Rekening terpilih tidak termasuk dalam rincian NPD ${selectedNpdEntry.npd.txNumber}.`;
        }
        if (selectedNpdAccountRemaining !== null && selectedNpdAccountRemaining <= 0) {
          return `Alokasi NPD untuk rekening ini sudah habis (sisa Rp 0). Pilih rekening lain yang masih bersisa.`;
        }
        if (selectedNpdAccountRemaining !== null && draftGross > selectedNpdAccountRemaining) {
          return `Nilai bruto (${formatRupiah(draftGross)}) melebihi sisa alokasi rekening ini pada NPD (${formatRupiah(selectedNpdAccountRemaining)}).`;
        }
      }
      return null;
    })();

    const handleSelectNpd = (npdId: string) => {
      if (npdId === '__LS_DIRECT__') {
        setExpForm((p) => ({
          ...p,
          selectedNpdId: '__LS_DIRECT__',
          paymentMethod:
            p.paymentMethod === 'LS_GAJI' || p.paymentMethod === 'LS_BARANG_JASA'
              ? p.paymentMethod
              : 'LS_BARANG_JASA',
        }));
        return;
      }
      if (!npdId) {
        setExpForm((p) => ({ ...p, selectedNpdId: '', grossAmount: 0 }));
        return;
      }
      const found = npdSummaryList.find((x) => x.npd.id === npdId);
      if (!found) return;
      if (found.remainingNpdAmount <= 0) {
        pushToast(
          'error',
          `NPD ${found.npd.txNumber} sudah habis dibelanjakan (sisa Rp 0) dan tidak dapat dipilih lagi.`,
        );
        return;
      }

      let chosenAccountId = found.npd.budgetAccountId || '';
      let generatedGross = Math.max(0, Number(found.remainingNpdAmount) || 0);

      if (found.npdItems.length === 1) {
        const only = found.npdItems[0];
        const spent = found.linkedBelanja
          .filter((b) => b.budgetAccountId === only.budgetAccountId)
          .reduce((s, b) => s + b.grossAmount, 0);
        chosenAccountId = only.budgetAccountId;
        generatedGross = Math.max(0, Math.min(found.remainingNpdAmount, only.amount - spent));
      } else if (found.npdItems.length > 1) {
        const itemWithRem = found.npdItems.map((it) => {
          const spent = found.linkedBelanja
            .filter((b) => b.budgetAccountId === it.budgetAccountId)
            .reduce((s, b) => s + b.grossAmount, 0);
          return { ...it, remaining: Math.max(0, it.amount - spent) };
        });
        const firstOpen = itemWithRem.find((i) => i.remaining > 0);
        if (!firstOpen) {
          pushToast('error', `Seluruh rekening pada NPD ${found.npd.txNumber} sudah habis.`);
          return;
        }
        chosenAccountId = firstOpen.budgetAccountId;
        generatedGross = Math.min(found.remainingNpdAmount, firstOpen.remaining);
      }

      setExpForm((p) => ({
        ...p,
        selectedNpdId: found.npd.id,
        subActivityId: found.npd.subActivityId,
        budgetAccountId: chosenAccountId,
        paymentMethod: found.npd.paymentMethod,
        grossAmount: generatedGross,
      }));
      if (taxDrafts.length > 0) {
        setTaxDrafts((prev) =>
          prev.map((d) => {
            const tt = taxTypes.find((t) => t.id === d.taxTypeId);
            if (!tt) return d;
            const calc = computeTaxAmount(tt, generatedGross, expForm.txDate);
            return {
              ...d,
              taxBaseAmount: calc.base,
              rate: calc.rate,
              taxAmount: d.manualOverride ? d.taxAmount : calc.amount,
            };
          }),
        );
      }
    };

    return (
      <div className="space-y-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-4 border-b border-slate-200">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Input Pengeluaran Belanja &amp; Potongan Pajak
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Pilih data NPD yang sudah diinput terlebih dahulu, lalu isi pengeluaran.{' '}
                <strong>Realisasi anggaran baru terhitung saat transaksi ini disimpan</strong> (menggunakan Nilai Bruto).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div className="text-xs font-mono text-blue-600 font-semibold">
                No. BKU Otomatis: {autoBku}
              </div>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('tx-expense-list')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#288C54]/30 bg-emerald-50 hover:bg-emerald-100 text-[#15462E] text-xs font-semibold cursor-pointer"
                >
                  <ClipboardList className="w-3.5 h-3.5" />
                  Daftar Pengeluaran Belanja ({scopedTransactions.filter((t) => t.txKind === 'BELANJA').length})
                </button>
              )}
            </div>
          </div>

          <form
            className="mt-5 space-y-6"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!canOperateTx) {
                pushToast('error', 'Peran Anda tidak memiliki kewenangan menginput belanja.');
                return;
              }
              if (!hasChosenFundingSource) {
                pushToast('error', 'Pilih data NPD yang sudah diinput terlebih dahulu sebelum menyimpan pengeluaran.');
                return;
              }
              if (!expSub || !expForm.budgetAccountId) {
                pushToast('error', 'Pilih Sub Kegiatan dan Rekening Belanja.');
                return;
              }
              if (expForm.grossAmount <= 0) {
                pushToast('error', 'Nilai bruto belanja harus lebih dari Rp 0.');
                return;
              }
              if (npdBalanceError) {
                pushToast('error', npdBalanceError);
                return;
              }
              if (totalTaxDraft > expForm.grossAmount) {
                pushToast('error', 'Total potongan pajak tidak boleh melebihi nilai bruto belanja.');
                return;
              }

              setSavingExp(true);
              try {
                const txNumber = `TX-${expYear}-${String(expMonth).padStart(2, '0')}-${String(scopedTransactions.length + 1).padStart(3, '0')}`;
                const encodedNotes = encodeNpdLinkNotes(
                  selectedNpd ? selectedNpd.id : '',
                  selectedNpd ? selectedNpd.txNumber : '',
                  expForm.notes,
                );

                await saveTransactionWithTaxes({
                  tx: {
                    fiscalYearId: selectedFiscalYearId,
                    txKind: 'BELANJA',
                    txDate: expForm.txDate,
                    month: expMonth,
                    txNumber,
                    bkuNumber: autoBku,
                    proofNumber: expForm.proofNumber || txNumber,
                    spjNumber: expForm.spjNumber,
                    activityId: expSub.activityId,
                    subActivityId: expSub.id,
                    budgetAccountId: expForm.budgetAccountId,
                    treasurerOfficialId: expSub.treasurerOfficialId,
                    description: expForm.description,
                    recipientName: expForm.recipientName,
                    paymentMethod:
                      selectedNpd && selectedNpd.paymentMethod !== 'NON_BELANJA'
                        ? selectedNpd.paymentMethod
                        : expForm.paymentMethod,
                    expenseCategory: expForm.expenseCategory,
                    grossAmount: Number(expForm.grossAmount),
                    totalTaxAmount: expForm.hasTax ? totalTaxDraft : 0,
                    netAmount: expForm.hasTax ? netPaymentDraft : Number(expForm.grossAmount),
                    notes: encodedNotes,
                    supportingDocName: expForm.supportingDocName,
                    status: 'AKTIF',
                    reversedFromId: '',
                    correctionReason: '',
                  },
                  taxes: expForm.hasTax
                    ? taxDrafts.map((d) => {
                        const tt = taxTypes.find((t) => t.id === d.taxTypeId);
                        return {
                          taxTypeId: d.taxTypeId,
                          taxCode: tt?.taxCode || 'C00000000099',
                          taxName: tt?.taxName || 'Pajak Lainnya',
                          taxBaseAmount: Number(d.taxBaseAmount),
                          rate: Number(d.rate),
                          taxAmount: Number(d.taxAmount),
                          withholdingDate: d.withholdingDate || expForm.txDate,
                          withholdingReference: d.withholdingReference || expForm.proofNumber || txNumber,
                          description: d.description || `${tt?.taxName} ${expForm.description}`,
                        };
                      })
                    : [],
                });

                if (expForm.recipientName.trim()) {
                  registerVendorName(expForm.recipientName);
                }

                const remainingAfterSave = selectedNpdEntry
                  ? selectedNpdEntry.remainingNpdAmount - Number(expForm.grossAmount)
                  : 0;
                const spentMoreThanNpd = selectedNpdEntry && remainingAfterSave <= 0;

                setExpForm((p) => ({
                  ...p,
                  selectedNpdId: spentMoreThanNpd ? '' : p.selectedNpdId,
                  proofNumber: '',
                  description: '',
                  recipientName: '',
                  grossAmount: spentMoreThanNpd || !selectedNpdEntry ? 0 : Math.max(0, remainingAfterSave),
                  notes: '',
                  supportingDocName: '',
                  hasTax: false,
                }));
                setTaxDrafts([]);
              } finally {
                setSavingExp(false);
              }
            }}
          >
            {/* Section 1: Panggil & Pilih Data NPD */}
            <div className="rounded-xl border border-blue-200 bg-sky-50/60 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-blue-700">
                  1. Panggil &amp; Pilih Data NPD yang Sudah Diinput
                </h4>
                <div className="flex items-center gap-1 bg-white p-0.5 rounded-lg border border-blue-200 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => setNpdPickerFilter('WITH_BALANCE')}
                    className={`px-2.5 py-1 rounded cursor-pointer ${
                      npdPickerFilter === 'WITH_BALANCE'
                        ? 'bg-[#288C54] text-white'
                        : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    NPD Ada Sisa ({npdSummaryList.filter((i) => i.remainingNpdAmount > 0).length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setNpdPickerFilter('ALL')}
                    className={`px-2.5 py-1 rounded cursor-pointer ${
                      npdPickerFilter === 'ALL'
                        ? 'bg-[#288C54] text-white'
                        : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    Semua NPD ({npdSummaryList.length})
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
                <div className="lg:col-span-9">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Pilih Nomor NPD Penerimaan
                  </label>
                  <SearchableSelect
                    value={expForm.selectedNpdId}
                    onChange={(e) => handleSelectNpd(e.target.value)}
                    searchPlaceholder="Cari nomor NPD, sub kegiatan, nominal..."
                    className="w-full text-xs border border-blue-300 rounded-lg px-3 py-2.5 bg-white font-medium"
                  >
                    <option value="">-- Pilih Data NPD yang Masih Memiliki Sisa --</option>
                    {displayedNpdOptions.map(({ npd, remainingNpdAmount }) => {
                      const sub = scopedSubActivities.find((s) => s.id === npd.subActivityId);
                      const isExhausted = remainingNpdAmount <= 0;
                      return (
                        <option key={npd.id} value={npd.id} disabled={isExhausted}>
                          {npd.txNumber} ({formatDateId(npd.txDate)} · {formatPaymentMethodLabel(npd.paymentMethod)}) — {sub?.code || ''} {sub?.name || ''} | Nilai: {formatRupiah(npd.grossAmount)} | Sisa NPD: {formatRupiah(remainingNpdAmount)}{isExhausted ? ' [HABIS - Tidak dapat dipilih]' : ''}
                        </option>
                      );
                    })}
                    <option value="__LS_DIRECT__">
                      Belanja LS Langsung (Tanpa NPD)
                    </option>
                  </SearchableSelect>
                  {npdSummaryList.filter((i) => i.remainingNpdAmount > 0).length === 0 && (
                    <p className="text-[11px] text-amber-700 mt-1.5 font-medium">
                      Semua NPD yang sudah diinput telah habis dibelanjakan (sisa Rp 0) sehingga tidak dapat dipilih lagi. Input NPD baru di menu <strong>Penerimaan NPD</strong> atau pilih <strong>Belanja LS Langsung</strong>.
                    </p>
                  )}
                </div>
                <div className="lg:col-span-3">
                  {expForm.selectedNpdId && (
                    <button
                      type="button"
                      onClick={() => handleSelectNpd('')}
                      className="w-full px-3 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      Ganti Pilihan NPD
                    </button>
                  )}
                </div>
              </div>

              {/* Ringkasan NPD & Sisa Anggaran Real-Time */}
              {selectedNpdEntry ? (
                <div className="space-y-3 pt-1">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="bg-white rounded-lg border border-blue-100 p-3">
                      <p className="text-[11px] text-slate-500">NPD Terpilih ({selectedNpd?.txNumber})</p>
                      <p className="text-sm font-bold font-mono text-blue-600 mt-0.5">
                        {formatRupiah(selectedNpdEntry.npd.grossAmount)}
                      </p>
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        Sisa NPD: <strong className={estimatedNpdRemainingAfterSave < 0 ? 'text-red-600' : 'text-slate-800'}>{formatRupiah(selectedNpdEntry.remainingNpdAmount)}</strong>
                        {draftGross > 0 && ` → ${formatRupiah(estimatedNpdRemainingAfterSave)}`}
                      </p>
                    </div>
                    <div className="bg-white rounded-lg border border-blue-100 p-3">
                      <p className="text-[11px] text-slate-500">
                        Pagu Aktif ({expBudgetStats.acc ? expBudgetStats.acc.code : 'Sub Keg'})
                      </p>
                      <p className="text-sm font-bold font-mono text-slate-900 mt-0.5">
                        {formatRupiah(currentPagu)}
                      </p>
                    </div>
                    <div className="bg-white rounded-lg border border-blue-100 p-3">
                      <p className="text-[11px] text-slate-500">Realisasi Anggaran Saat Ini</p>
                      <p className="text-sm font-bold font-mono text-amber-700 mt-0.5">
                        {formatRupiah(currentRealization)}
                      </p>
                      {draftGross > 0 && (
                        <p className="text-[10px] text-blue-600 font-mono mt-0.5">
                          Setelah simpan: {formatRupiah(currentRealization + draftGross)}
                        </p>
                      )}
                    </div>
                    <div className="bg-white rounded-lg border border-emerald-200 p-3">
                      <p className="text-[11px] text-emerald-700 font-semibold">Sisa Anggaran Real-Time</p>
                      <p
                        className={`text-sm font-bold font-mono mt-0.5 ${
                          currentRemaining < 0 ? 'text-red-600' : 'text-emerald-700'
                        }`}
                      >
                        {formatRupiah(currentRemaining)}
                      </p>
                      {draftGross > 0 && (
                        <p
                          className={`text-[10px] font-mono mt-0.5 ${
                            estimatedRemainingAfterSave < 0 ? 'text-red-600 font-semibold' : 'text-slate-600'
                          }`}
                        >
                          Setelah simpan: {formatRupiah(estimatedRemainingAfterSave)}
                        </p>
                      )}
                    </div>
                  </div>

                  {selectedNpdEntry.npdItems.length > 0 && (
                    <div className="bg-white rounded-lg border border-blue-200 p-3 space-y-2">
                      <p className="text-[11px] font-bold text-slate-700">
                        Rincian Rekening dalam NPD Ini (klik untuk memilih rekening &amp; mengisi Nilai Bruto):
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {selectedNpdEntry.npdItems.map((it) => {
                          const acc = scopedBudgetAccounts.find((a) => a.id === it.budgetAccountId);
                          const spentForAcc = selectedNpdEntry.linkedBelanja
                            .filter((b) => b.budgetAccountId === it.budgetAccountId)
                            .reduce((s, b) => s + b.grossAmount, 0);
                          const remForAcc = Math.max(0, it.amount - spentForAcc);
                          const isSelected = expForm.budgetAccountId === it.budgetAccountId;
                          const isAccExhausted = remForAcc <= 0;
                          return (
                            <button
                              key={it.budgetAccountId}
                              type="button"
                              disabled={isAccExhausted}
                              onClick={() => {
                                if (isAccExhausted) return;
                                setExpForm((p) => ({
                                  ...p,
                                  budgetAccountId: it.budgetAccountId,
                                  grossAmount: Math.min(selectedNpdEntry.remainingNpdAmount, remForAcc),
                                }));
                              }}
                              className={`text-left p-2.5 rounded-lg border transition ${
                                isAccExhausted
                                  ? 'border-slate-200 bg-slate-100 opacity-60 cursor-not-allowed'
                                  : isSelected
                                    ? 'border-blue-600 bg-blue-50 ring-1 ring-blue-500 cursor-pointer'
                                    : 'border-slate-200 hover:bg-slate-50 cursor-pointer'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-mono font-bold text-slate-800">
                                  {acc?.code || it.budgetAccountId}
                                </span>
                                <span className="text-[11px] font-mono font-bold text-blue-700">
                                  {formatRupiah(it.amount)}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-600 truncate mt-0.5">{acc?.name || '-'}</p>
                              <p className="text-[10px] text-slate-500 mt-1">
                                Terpakai: {formatRupiah(spentForAcc)} · Sisa:{' '}
                                <strong className={remForAcc > 0 ? 'text-emerald-700' : 'text-red-600'}>
                                  {isAccExhausted ? 'HABIS (Rp 0)' : formatRupiah(remForAcc)}
                                </strong>
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ) : isDirectLs ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                  <div className="bg-white rounded-lg border border-blue-100 p-3">
                    <p className="text-[11px] text-slate-500">
                      Pagu Aktif ({expBudgetStats.acc ? expBudgetStats.acc.code : 'Sub Keg'})
                    </p>
                    <p className="text-sm font-bold font-mono text-slate-900 mt-0.5">
                      {formatRupiah(currentPagu)}
                    </p>
                  </div>
                  <div className="bg-white rounded-lg border border-blue-100 p-3">
                    <p className="text-[11px] text-slate-500">Realisasi Saat Ini</p>
                    <p className="text-sm font-bold font-mono text-amber-700 mt-0.5">
                      {formatRupiah(currentRealization)}
                    </p>
                  </div>
                  <div className="bg-white rounded-lg border border-emerald-200 p-3">
                    <p className="text-[11px] text-emerald-700 font-semibold">Sisa Anggaran Real-Time</p>
                    <p className="text-sm font-bold font-mono text-emerald-700 mt-0.5">
                      {formatRupiah(currentRemaining)}
                    </p>
                    {draftGross > 0 && (
                      <p className="text-[10px] font-mono text-slate-600 mt-0.5">
                        Setelah simpan: {formatRupiah(estimatedRemainingAfterSave)}
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-blue-700 bg-white border border-blue-200 rounded-lg px-3 py-2">
                  Pilih salah satu data NPD di atas untuk memanggil Sub Kegiatan &amp; sumber dana, lalu lanjutkan mengisi rincian pengeluaran belanja di bawah ini.
                </p>
              )}
            </div>

            {/* Section 2: Informasi Belanja */}
            <div className={!hasChosenFundingSource ? 'opacity-60 pointer-events-none select-none' : ''}>
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
                2. Rincian Pengeluaran Belanja
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal Transaksi</label>
                  <input
                    type="date"
                    required
                    value={expForm.txDate}
                    onChange={(e) => setExpForm({ ...expForm, txDate: e.target.value })}
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                  />
                </div>
                <div className="md:col-span-3">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nomor Bukti / Kuitansi</label>
                  <input
                    type="text"
                    value={expForm.proofNumber}
                    onChange={(e) => setExpForm({ ...expForm, proofNumber: e.target.value })}
                    placeholder="KW-001/08/2026"
                    className="w-full text-xs font-mono border border-slate-300 rounded-lg px-3 py-2"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nomor SPJ</label>
                  <input
                    type="text"
                    value={expForm.spjNumber}
                    onChange={(e) => setExpForm({ ...expForm, spjNumber: e.target.value })}
                    className="w-full text-xs font-mono border border-slate-300 rounded-lg px-3 py-2"
                  />
                </div>
                <div className="md:col-span-5">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Sub Kegiatan {selectedNpd && <span className="text-blue-600">(Sesuai NPD Terpilih)</span>}
                  </label>
                  <SearchableSelect
                    required
                    disabled={Boolean(selectedNpd)}
                    value={expForm.subActivityId}
                    onChange={(e) => setExpForm({ ...expForm, subActivityId: e.target.value, budgetAccountId: '' })}
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white disabled:bg-slate-100 disabled:text-slate-700"
                  >
                    <option value="">-- Pilih Sub Kegiatan --</option>
                    {sortedScopedSubs.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} - {s.name}
                      </option>
                    ))}
                  </SearchableSelect>
                </div>

                <div className="md:col-span-6">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Rekening Belanja</label>
                  <SearchableSelect
                    required
                    value={expForm.budgetAccountId}
                    onChange={(e) => setExpForm({ ...expForm, budgetAccountId: e.target.value })}
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
                  >
                    <option value="">-- Pilih Rekening Belanja --</option>
                    {filteredAccounts.map((a) => {
                      const npdItem = selectedNpdEntry?.npdItems.find((it) => it.budgetAccountId === a.id);
                      const hasRestrictedNpdItems = Boolean(selectedNpdEntry && selectedNpdEntry.npdItems.length > 0);
                      const spentForAcc =
                        selectedNpdEntry && npdItem
                          ? selectedNpdEntry.linkedBelanja
                              .filter((b) => b.budgetAccountId === a.id)
                              .reduce((s, b) => s + b.grossAmount, 0)
                          : 0;
                      const remForAcc = npdItem ? Math.max(0, npdItem.amount - spentForAcc) : 0;
                      const isDisabledAcc =
                        hasRestrictedNpdItems && (!npdItem || remForAcc <= 0);
                      const suffix = hasRestrictedNpdItems
                        ? !npdItem
                          ? ' [Tidak ada di NPD]'
                          : remForAcc <= 0
                            ? ' [NPD HABIS]'
                            : ` (Sisa NPD: ${formatRupiah(remForAcc)})`
                        : '';
                      return (
                        <option key={a.id} value={a.id} disabled={isDisabledAcc}>
                          {a.code} - {a.name}
                          {suffix}
                        </option>
                      );
                    })}
                  </SearchableSelect>
                </div>
                <div className="md:col-span-3">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Metode Pembayaran{' '}
                    {selectedNpd && <span className="text-blue-600">(Sesuai NPD Terpilih)</span>}
                  </label>
                  <SearchableSelect
                    disabled={Boolean(selectedNpd && selectedNpd.paymentMethod !== 'NON_BELANJA')}
                    value={
                      selectedNpd && selectedNpd.paymentMethod !== 'NON_BELANJA'
                        ? selectedNpd.paymentMethod
                        : expForm.paymentMethod
                    }
                    onChange={(e) => setExpForm({ ...expForm, paymentMethod: e.target.value as PaymentMethod })}
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white disabled:bg-slate-100 disabled:text-slate-700"
                  >
                    <option value="GU">GU (Ganti Uang)</option>
                    <option value="UP">UP (Uang Persediaan)</option>
                    <option value="TU">TU (Tambah Uang)</option>
                    <option value="LS_BARANG_JASA">LS Barang dan Jasa</option>
                    <option value="LS_GAJI">LS Gaji</option>
                  </SearchableSelect>
                </div>
                <div className="md:col-span-3">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nilai Bruto Belanja (Rp)</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={expForm.grossAmount || ''}
                    onChange={(e) => setExpForm({ ...expForm, grossAmount: Number(e.target.value) })}
                    className="w-full text-xs font-mono font-bold border border-slate-300 rounded-lg px-3 py-2"
                  />
                  {selectedNpd && (
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-500">
                      <span>Otomatis dari NPD (tetap dapat diedit).</span>
                      {selectedNpdEntry &&
                        selectedNpdEntry.remainingNpdAmount > 0 &&
                        selectedNpdEntry.remainingNpdAmount !== selectedNpd.grossAmount && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpForm((p) => ({
                                ...p,
                                grossAmount: selectedNpdEntry.remainingNpdAmount,
                              }))
                            }
                            className="text-blue-600 hover:underline font-semibold cursor-pointer"
                          >
                            Gunakan sisa NPD ({formatRupiah(selectedNpdEntry.remainingNpdAmount)})
                          </button>
                        )}
                    </div>
                  )}
                </div>

                <div className="md:col-span-6">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Uraian Belanja</label>
                  <input
                    type="text"
                    required
                    value={expForm.description}
                    onChange={(e) => setExpForm({ ...expForm, description: e.target.value })}
                    placeholder="Pembayaran Belanja Jasa Service / Pengadaan..."
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                  />
                </div>
                <div className="md:col-span-3">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Penyedia / Penerima
                  </label>
                  <SearchableSelect
                    required
                    allowCreate
                    value={expForm.recipientName}
                    onChange={(e) => setExpForm({ ...expForm, recipientName: e.target.value })}
                    onCreateOption={(newVendor) => registerVendorName(newVendor)}
                    placeholder="-- Pilih atau ketik penyedia baru --"
                    searchPlaceholder="Cari atau ketik nama penyedia baru..."
                    createLabelPrefix="Simpan & pilih penyedia baru:"
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
                  >
                    <option value="">-- Pilih / Tambah Penyedia --</option>
                    {savedVendorOptions.map((vendor) => (
                      <option key={vendor} value={vendor}>
                        {vendor}
                      </option>
                    ))}
                  </SearchableSelect>
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    Ketik nama baru lalu pilih &ldquo;Simpan &amp; pilih penyedia baru&rdquo; agar tersimpan di daftar.
                  </p>
                </div>
                <div className="md:col-span-3">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Dokumen Pendukung (Nama File)</label>
                  <input
                    type="file"
                    onChange={(e) =>
                      setExpForm({
                        ...expForm,
                        supportingDocName: e.target.files?.[0]?.name || '',
                      })
                    }
                    className="w-full text-xs border border-slate-300 rounded-lg px-2 py-1.5 bg-slate-50"
                  />
                </div>
              </div>
            </div>

            {/* Section B: Informasi Pajak */}
            <div className={`pt-4 border-t border-slate-200 ${!hasChosenFundingSource ? 'opacity-60 pointer-events-none select-none' : ''}`}>
              <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                <div className="flex items-center gap-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    3. Informasi Potongan Pajak
                  </h4>
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={expForm.hasTax}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setExpForm({ ...expForm, hasTax: checked });
                        if (checked && taxDrafts.length === 0) addTaxDraft();
                      }}
                      className="rounded border-slate-300"
                    />
                    Transaksi dikenakan pajak (Ya)
                  </label>
                </div>

                {expForm.hasTax && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={addTaxDraft}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Tambah Pajak
                    </button>
                    <button
                      type="button"
                      onClick={recalcAllDrafts}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#288C54] text-white hover:bg-[#1B4D35] text-xs font-semibold cursor-pointer"
                    >
                      <Calculator className="w-3.5 h-3.5" /> Hitung Otomatis
                    </button>
                  </div>
                )}
              </div>

              {expForm.hasTax && (
                <div className="space-y-3">
                  {taxDrafts.map((draft) => (
                    <div
                      key={draft.localId}
                      className="grid grid-cols-1 md:grid-cols-12 gap-2.5 p-3 rounded-lg bg-slate-50 border border-slate-200 items-end"
                    >
                      <div className="md:col-span-2">
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">Jenis Pajak</label>
                        <SearchableSelect
                          value={draft.taxTypeId}
                          onChange={(e) => {
                            const tt = taxTypes.find((t) => t.id === e.target.value);
                            if (!tt) return;
                            const calc = computeTaxAmount(tt, expForm.grossAmount, expForm.txDate);
                            setTaxDrafts((prev) =>
                              prev.map((x) =>
                                x.localId === draft.localId
                                  ? {
                                      ...x,
                                      taxTypeId: tt.id,
                                      taxBaseAmount: calc.base,
                                      rate: calc.rate,
                                      taxAmount: calc.amount,
                                      description: `${tt.taxName} ${expForm.description || ''}`.trim(),
                                    }
                                  : x,
                              ),
                            );
                          }}
                          className="w-full text-xs border border-slate-300 rounded-lg px-2 py-1.5 bg-white"
                        >
                          {taxTypes
                            .filter((t) => t.status === 'AKTIF')
                            .map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.taxName} ({t.defaultRate}%)
                              </option>
                            ))}
                        </SearchableSelect>
                      </div>
                      <div className="md:col-span-2">
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">DPP (Rp)</label>
                        <input
                          type="number"
                          min={0}
                          value={draft.taxBaseAmount}
                          onChange={(e) => {
                            const base = Number(e.target.value);
                            setTaxDrafts((prev) =>
                              prev.map((x) =>
                                x.localId === draft.localId
                                  ? {
                                      ...x,
                                      taxBaseAmount: base,
                                      taxAmount: x.manualOverride ? x.taxAmount : Math.round((base * x.rate) / 100),
                                    }
                                  : x,
                              ),
                            );
                          }}
                          className="w-full text-xs font-mono border border-slate-300 rounded-lg px-2 py-1.5 bg-white"
                        />
                      </div>
                      <div className="md:col-span-1">
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">Tarif %</label>
                        <input
                          type="number"
                          step="0.1"
                          min={0}
                          value={draft.rate}
                          onChange={(e) => {
                            const rate = Number(e.target.value);
                            setTaxDrafts((prev) =>
                              prev.map((x) =>
                                x.localId === draft.localId
                                  ? {
                                      ...x,
                                      rate,
                                      taxAmount: x.manualOverride ? x.taxAmount : Math.round((x.taxBaseAmount * rate) / 100),
                                    }
                                  : x,
                              ),
                            );
                          }}
                          className="w-full text-xs font-mono border border-slate-300 rounded-lg px-2 py-1.5 bg-white"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          Nilai Pajak (Manual/Oto)
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={draft.taxAmount}
                          onChange={(e) =>
                            setTaxDrafts((prev) =>
                              prev.map((x) =>
                                x.localId === draft.localId
                                  ? { ...x, taxAmount: Number(e.target.value), manualOverride: true }
                                  : x,
                              ),
                            )
                          }
                          className="w-full text-xs font-mono font-bold border border-slate-300 rounded-lg px-2 py-1.5 bg-white"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">No. Bukti Pungut</label>
                        <input
                          type="text"
                          value={draft.withholdingReference}
                          onChange={(e) =>
                            setTaxDrafts((prev) =>
                              prev.map((x) =>
                                x.localId === draft.localId ? { ...x, withholdingReference: e.target.value } : x,
                              ),
                            )
                          }
                          placeholder="BKT-PGT-01"
                          className="w-full text-xs font-mono border border-slate-300 rounded-lg px-2 py-1.5 bg-white"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">Keterangan Pajak</label>
                        <input
                          type="text"
                          value={draft.description}
                          onChange={(e) =>
                            setTaxDrafts((prev) =>
                              prev.map((x) =>
                                x.localId === draft.localId ? { ...x, description: e.target.value } : x,
                              ),
                            )
                          }
                          className="w-full text-xs border border-slate-300 rounded-lg px-2 py-1.5 bg-white"
                        />
                      </div>
                      <div className="md:col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() =>
                            setTaxDrafts((prev) => prev.filter((x) => x.localId !== draft.localId))
                          }
                          className="p-2 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                          title="Hapus Pajak"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Section C: Summary before save */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 rounded-xl bg-gradient-to-r from-blue-600 to-sky-500 text-white">
              <div>
                <p className="text-[11px] text-blue-100">Nilai Bruto Belanja</p>
                <p className="text-sm font-bold font-mono tabular-nums mt-0.5">
                  {formatRupiah(Number(expForm.grossAmount || 0))}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-blue-100">Total Potongan Pajak</p>
                <p className="text-sm font-bold font-mono tabular-nums text-amber-300 mt-0.5">
                  {formatRupiah(expForm.hasTax ? totalTaxDraft : 0)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-blue-100">Nilai Bersih Dibayar ke Penyedia</p>
                <p className="text-sm font-bold font-mono tabular-nums text-emerald-200 mt-0.5">
                  {formatRupiah(expForm.hasTax ? netPaymentDraft : Number(expForm.grossAmount || 0))}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-blue-100">Nilai Realisasi Anggaran (Pagu)</p>
                <p className="text-sm font-bold font-mono tabular-nums text-white mt-0.5">
                  {formatRupiah(Number(expForm.grossAmount || 0))}
                </p>
              </div>
            </div>

            {npdBalanceError && (
              <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
                {npdBalanceError}
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingExp || !canOperateTx || !hasChosenFundingSource || Boolean(npdBalanceError)}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-[#E8F838] hover:bg-[#dce92f] disabled:opacity-50 disabled:cursor-not-allowed text-[#15462E] font-bold text-xs cursor-pointer shadow-xs"
              >
                <CheckCircle2 className="w-4 h-4" />
                {savingExp ? 'Menyimpan...' : 'Simpan Transaksi Belanja (Hitung Realisasi)'}
              </button>
            </div>
          </form>
        </div>

        {renderEditModals()}
        {renderDeleteConfirmModal()}
      </div>
    );
  }

  // --- 2B. Daftar Transaksi Pengeluaran Belanja (Submenu Tersendiri) ---
  if (section === 'tx-expense-list') {
    const expenseList = scopedTransactions
      .filter((t) => t.txKind === 'BELANJA')
      .filter((t) => {
        if (!expSearch.trim()) return true;
        const q = expSearch.toLowerCase();
        const sub = scopedSubActivities.find((s) => s.id === t.subActivityId);
        const acc = scopedBudgetAccounts.find((a) => a.id === t.budgetAccountId);
        return (
          t.description.toLowerCase().includes(q) ||
          t.bkuNumber.toLowerCase().includes(q) ||
          t.txNumber.toLowerCase().includes(q) ||
          t.proofNumber.toLowerCase().includes(q) ||
          t.recipientName.toLowerCase().includes(q) ||
          (sub?.code || '').toLowerCase().includes(q) ||
          (sub?.name || '').toLowerCase().includes(q) ||
          (acc?.code || '').toLowerCase().includes(q) ||
          (acc?.name || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.txDate.localeCompare(a.txDate) || b.bkuNumber.localeCompare(a.bkuNumber));

    return (
      <div className="space-y-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="sticky-filter-bar bg-white/95 backdrop-blur-xs -mx-5 px-5 py-3 -mt-2 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#15462E]">
                Daftar Transaksi Pengeluaran Belanja ({expenseList.length})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Total Belanja Bruto:{' '}
                <span className="font-mono font-semibold text-slate-800">
                  {formatRupiah(expenseList.reduce((s, t) => s + (t.status !== 'DIBATALKAN' ? t.grossAmount : 0), 0))}
                </span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={expSearch}
                  onChange={(e) => setExpSearch(e.target.value)}
                  placeholder="Cari BKU, bukti, rekening, penyedia..."
                  className="text-xs border border-slate-300 rounded-lg pl-8 pr-3 py-1.5 w-64"
                />
              </div>
              {expSearch && (
                <button
                  type="button"
                  onClick={() => setExpSearch('')}
                  className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" /> Reset
                </button>
              )}
              {canOperateTx && onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('tx-expense')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#E8F838] hover:bg-[#ddf026] text-[#15462E] text-xs font-bold cursor-pointer shadow-xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Input Pengeluaran
                </button>
              )}
            </div>
          </div>

          {expenseList.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              Belum ada transaksi pengeluaran belanja yang sesuai filter.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="text-left py-2.5 font-semibold">Tanggal / BKU</th>
                    <th className="text-left py-2.5 font-semibold">Sub Kegiatan &amp; Rekening</th>
                    <th className="text-left py-2.5 font-semibold">Penyedia &amp; Uraian</th>
                    <th className="text-right py-2.5 font-semibold">Bruto</th>
                    <th className="text-right py-2.5 font-semibold">Pajak</th>
                    <th className="text-right py-2.5 font-semibold">Bersih</th>
                    <th className="text-left py-2.5 font-semibold pl-3">Status</th>
                    <th className="text-right py-2.5 font-semibold">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {expenseList.map((t) => {
                    const sub = scopedSubActivities.find((s) => s.id === t.subActivityId);
                    const acc = scopedBudgetAccounts.find((a) => a.id === t.budgetAccountId);
                    const npdLink = parseNpdLinkNotes(t.notes);
                    const canDeleteTx = canOperateTx && (t.status !== 'DIKUNCI' || effectiveRole === 'ADMIN');
                    return (
                      <tr key={t.id} className={t.status === 'DIBATALKAN' ? 'opacity-60 bg-red-50/40' : 'hover:bg-slate-50'}>
                        <td className="py-2.5 pr-2 whitespace-nowrap align-top">
                          <span className="font-mono font-semibold text-slate-900 block">{formatDateId(t.txDate)}</span>
                          <span className="text-[10px] font-mono text-blue-600 block">{t.bkuNumber || t.txNumber}</span>
                          {t.proofNumber && (
                            <span className="text-[10px] font-mono text-slate-400 block">Bukti: {t.proofNumber}</span>
                          )}
                        </td>
                        <td className="py-2.5 pr-2 max-w-xs align-top space-y-0.5">
                          {sub && (
                            <span className="text-[10px] font-mono text-slate-500 block">
                              {sub.code} · {sub.name}
                            </span>
                          )}
                          {acc && (
                            <span className="text-[10px] font-mono font-semibold text-blue-700 block">
                              {acc.code} · {acc.name}
                            </span>
                          )}
                          <div className="flex flex-wrap items-center gap-1 pt-0.5">
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                              {formatPaymentMethodLabel(t.paymentMethod)}
                            </span>
                            {npdLink.npdNumber && (
                              <span className="text-[10px] font-mono font-semibold text-blue-700 bg-sky-50 border border-blue-200 rounded px-1.5 py-0.5">
                                NPD: {npdLink.npdNumber}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 pr-2 max-w-sm align-top">
                          <span className="font-semibold text-slate-800 block">{t.recipientName || '-'}</span>
                          <p className="text-slate-600">{t.description}</p>
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums font-semibold align-top">
                          {formatRupiah(t.grossAmount)}
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums text-amber-700 align-top">
                          {formatRupiah(t.totalTaxAmount)}
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums font-semibold text-emerald-700 align-top">
                          {formatRupiah(t.netAmount)}
                        </td>
                        <td className="py-2.5 pl-3 font-semibold align-top">
                          <span
                            className={
                              t.status === 'DIBATALKAN'
                                ? 'text-red-600'
                                : t.status === 'DIKUNCI'
                                  ? 'text-slate-600'
                                  : 'text-emerald-700'
                            }
                          >
                            {t.status}
                          </span>
                        </td>
                        <td className="py-2.5 text-right whitespace-nowrap align-top">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {t.status !== 'DIBATALKAN' && (
                              <button
                                type="button"
                                onClick={() => openKuitansiPdfPreview(t)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#E8F838] hover:bg-[#dce92f] text-[#15462E] text-[11px] font-bold cursor-pointer shadow-xs"
                                title="Cetak Kuitansi Pengeluaran Belanja"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                Cetak Kuitansi
                              </button>
                            )}
                            {canDeleteTx && (
                              <button
                                type="button"
                                onClick={() => openEditExpenseModal(t)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#288C54]/30 bg-emerald-50 hover:bg-emerald-100 text-[#15462E] text-[11px] font-semibold cursor-pointer"
                                title="Edit Transaksi Pengeluaran"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                Edit
                              </button>
                            )}
                            {canDeleteTx && (
                              <button
                                type="button"
                                onClick={() => setPendingDelete({ kind: 'TX', item: t })}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-[#E05252] text-[11px] font-semibold cursor-pointer"
                                title="Hapus Transaksi Pengeluaran"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Hapus
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <PdfPreviewModal
          isOpen={Boolean(kuitansiPdfPreview)}
          title={kuitansiPdfPreview?.title || 'Kuitansi Pengeluaran'}
          fileName={kuitansiPdfPreview?.fileName || 'Kuitansi.pdf'}
          buildPdf={kuitansiPdfPreview?.buildPdf}
          defaultMargins={kuitansiPdfPreview?.defaultMargins}
          defaultFont={kuitansiPdfPreview?.defaultFont}
          showFontControls={true}
          onClose={() => setKuitansiPdfPreview(null)}
          onDownloaded={() => pushToast('success', 'File PDF Kuitansi berhasil diunduh.')}
        />

        {renderEditModals()}
        {renderDeleteConfirmModal()}
      </div>
    );
  }

  // --- 3. Potongan Pajak List ---
  if (section === 'tx-tax-withholding') {
    const activeWithholdings = scopedTransactionTaxes
      .filter((t) => t.status === 'AKTIF')
      .filter((t) => {
        if (whStatusFilter !== 'ALL' && t.paymentStatus !== whStatusFilter) return false;
        if (whSearch.trim()) {
          const q = whSearch.toLowerCase();
          return (
            t.taxName.toLowerCase().includes(q) ||
            t.description.toLowerCase().includes(q) ||
            t.withholdingReference.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => b.withholdingDate.localeCompare(a.withholdingDate));

    return (
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="sticky-filter-bar bg-white/95 backdrop-blur-xs -mx-5 px-5 py-3 -mt-2 border-b border-slate-200 space-y-3">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#15462E]">Daftar Pemotongan Pajak (Terhubung ke Transaksi Belanja)</h3>
              <p className="text-xs text-slate-500">
                Setiap pemotongan pajak berasal dari transaksi belanja dan dapat dilunasi sekaligus atau sebagian pada modul Penyetoran Pajak.
              </p>
            </div>
            <div className="text-xs font-mono font-bold text-amber-700">
              Belum Disetor: {formatRupiah(activeWithholdings.reduce((s, w) => s + w.remainingAmount, 0))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SearchableSelect
              value={whStatusFilter}
              onChange={(e) => setWhStatusFilter(e.target.value)}
              className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
            >
              <option value="ALL">Semua Status Setoran</option>
              <option value="BELUM_DISETOR">Belum Disetor</option>
              <option value="SEBAGIAN_DISETOR">Sebagian Disetor</option>
              <option value="SUDAH_DISETOR">Sudah Disetor</option>
            </SearchableSelect>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={whSearch}
                onChange={(e) => setWhSearch(e.target.value)}
                placeholder="Cari jenis pajak, uraian, bukti..."
                className="text-xs border border-slate-300 rounded-lg pl-8 pr-3 py-1.5 w-60"
              />
            </div>
            {(whStatusFilter !== 'ALL' || whSearch) && (
              <button
                type="button"
                onClick={() => {
                  setWhStatusFilter('ALL');
                  setWhSearch('');
                }}
                className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" /> Reset
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="text-left py-2.5 font-semibold">Tanggal</th>
                <th className="text-left py-2.5 font-semibold">Jenis Pajak</th>
                <th className="text-left py-2.5 font-semibold">Uraian & No. Bukti Pungut</th>
                <th className="text-right py-2.5 font-semibold">DPP / Tarif</th>
                <th className="text-right py-2.5 font-semibold">Nilai Pajak</th>
                <th className="text-right py-2.5 font-semibold">Sudah Disetor</th>
                <th className="text-right py-2.5 font-semibold">Sisa Kewajiban</th>
                <th className="text-left py-2.5 font-semibold pl-3">Status</th>
                {canOperateTx && <th className="text-right py-2.5 font-semibold">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {activeWithholdings.map((w) => (
                <tr key={w.id} className="hover:bg-slate-50">
                  <td className="py-2.5 font-mono">{formatDateId(w.withholdingDate)}</td>
                  <td className="py-2.5">
                    <span className="font-semibold text-blue-600">{w.taxName}</span>
                    <span className="block text-[10px] font-mono text-slate-400">{w.taxCode}</span>
                  </td>
                  <td className="py-2.5 max-w-sm">
                    <p className="text-slate-800">{w.description}</p>
                    <p className="text-[10px] font-mono text-slate-500">Bukti: {w.withholdingReference}</p>
                  </td>
                  <td className="py-2.5 text-right font-mono tabular-nums text-slate-600">
                    {formatRupiah(w.taxBaseAmount)} ({w.rate}%)
                  </td>
                  <td className="py-2.5 text-right font-mono tabular-nums font-semibold">
                    {formatRupiah(w.taxAmount)}
                  </td>
                  <td className="py-2.5 text-right font-mono tabular-nums text-emerald-700">
                    {formatRupiah(w.paidAmount)}
                  </td>
                  <td className="py-2.5 text-right font-mono tabular-nums font-bold text-slate-900">
                    {formatRupiah(w.remainingAmount)}
                  </td>
                  <td className="py-2.5 pl-3 font-semibold">
                    <span
                      className={
                        w.paymentStatus === 'SUDAH_DISETOR'
                          ? 'text-emerald-700'
                          : w.paymentStatus === 'SEBAGIAN_DISETOR'
                            ? 'text-amber-600'
                            : 'text-red-600'
                      }
                    >
                      {w.paymentStatus.replace(/_/g, ' ')}
                    </span>
                  </td>
                  {canOperateTx && (
                    <td className="py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditTaxWhModal(w)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#288C54]/30 bg-emerald-50 hover:bg-emerald-100 text-[#15462E] text-[11px] font-semibold cursor-pointer"
                          title="Edit Potongan Pajak"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDelete({ kind: 'TAX_WH', item: w })}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-[#E05252] text-[11px] font-semibold cursor-pointer"
                          title="Hapus Potongan Pajak"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Hapus
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {renderEditModals()}
        {renderDeleteConfirmModal()}
      </div>
    );
  }

  // --- 4. Penyetoran Pajak ---
  if (section === 'tx-tax-payment') {
    const unpaidItems = scopedTransactionTaxes.filter(
      (tt) => tt.status === 'AKTIF' && tt.taxTypeId === payTaxTypeId && tt.remainingAmount > 0,
    );
    const selectedAllocTotal = unpaidItems.reduce(
      (s, item) => s + (Number(allocInputs[item.id]) || 0),
      0,
    );

    return (
      <div className="space-y-6">
        {canOperateTx && (
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <h3 className="text-sm font-bold text-slate-900">Penyetoran Pajak ke Kas Negara</h3>
            <p className="text-xs text-slate-500 mt-1">
              Penyetoran pajak mengurangi saldo utang pajak dan dicatat pada BKU serta Buku Pajak/PPh tanpa mengurangi pagu anggaran untuk kedua kalinya.
            </p>

            <form
              className="mt-4 space-y-4"
              onSubmit={async (e) => {
                e.preventDefault();
                const taxType = taxTypes.find((t) => t.id === payTaxTypeId);
                if (!taxType) {
                  pushToast('error', 'Pilih jenis pajak terlebih dahulu.');
                  return;
                }
                const allocations = unpaidItems
                  .map((item) => ({
                    transactionTax: item,
                    allocatedAmount: Number(allocInputs[item.id] || 0),
                  }))
                  .filter((a) => a.allocatedAmount > 0);

                if (allocations.length === 0) {
                  pushToast('error', 'Masukkan nominal penyetoran pada minimal satu kewajiban pajak.');
                  return;
                }

                for (const a of allocations) {
                  if (a.allocatedAmount > a.transactionTax.remainingAmount) {
                    pushToast(
                      'error',
                      `Nominal setor melebihi sisa kewajiban pajak (${formatRupiah(a.transactionTax.remainingAmount)}).`,
                    );
                    return;
                  }
                }

                setSavingPay(true);
                try {
                  const subId = allocations[0].transactionTax.subActivityId;
                  await saveTaxPaymentWithAllocations({
                    paymentDate: payDate,
                    taxType,
                    subActivityId: subId,
                    paymentReference: payRef || `SETOR-${Date.now().toString().slice(-6)}`,
                    ntpn: payNtpn,
                    description: payDesc || `${taxType.taxName} - ${allocations[0].transactionTax.description}`,
                    proofFileName: payProofFile,
                    allocations,
                  });
                  setAllocInputs({});
                  setPayNtpn('');
                  setPayRef('');
                  setPayDesc('');
                } finally {
                  setSavingPay(false);
                }
              }}
            >
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                <div className="md:col-span-3">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jenis Pajak</label>
                  <SearchableSelect
                    required
                    value={payTaxTypeId}
                    onChange={(e) => {
                      setPayTaxTypeId(e.target.value);
                      setAllocInputs({});
                    }}
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
                  >
                    <option value="">-- Pilih Jenis Pajak --</option>
                    {taxTypes
                      .filter((t) => t.status === 'AKTIF')
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.taxName} ({t.taxCode})
                        </option>
                      ))}
                  </SearchableSelect>
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal Setor</label>
                  <input
                    type="date"
                    required
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                  />
                </div>
                <div className="md:col-span-3">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nomor Bukti Setor / NTPN</label>
                  <input
                    type="text"
                    required
                    value={payNtpn}
                    onChange={(e) => setPayNtpn(e.target.value)}
                    placeholder="NTPN / Billing Code"
                    className="w-full text-xs font-mono border border-slate-300 rounded-lg px-3 py-2"
                  />
                </div>
                <div className="md:col-span-4">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Upload Bukti Penyetoran</label>
                  <input
                    type="file"
                    onChange={(e) => setPayProofFile(e.target.files?.[0]?.name || '')}
                    className="w-full text-xs border border-slate-300 rounded-lg px-2 py-1.5 bg-slate-50"
                  />
                </div>
                <div className="md:col-span-6">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Referensi Setoran</label>
                  <input
                    type="text"
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    placeholder="Otomatis jika dikosongkan"
                    className="w-full text-xs font-mono border border-slate-300 rounded-lg px-3 py-2"
                  />
                </div>
                <div className="md:col-span-6">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Keterangan Penyetoran</label>
                  <input
                    type="text"
                    value={payDesc}
                    onChange={(e) => setPayDesc(e.target.value)}
                    placeholder="Disetor PPN / PPh Belanja..."
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                  />
                </div>
              </div>

              {/* Unpaid Withholdings Selection */}
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <div className="bg-slate-50 px-3 py-2 border-b border-slate-200 flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800">
                    Pilih Kewajiban Pajak Belum Lunas ({unpaidItems.length} item)
                  </span>
                  <span className="font-mono font-bold text-blue-600">
                    Total Akan Disetor: {formatRupiah(selectedAllocTotal)}
                  </span>
                </div>
                {unpaidItems.length === 0 ? (
                  <p className="p-4 text-xs text-slate-500 text-center">
                    Tidak ada saldo kewajiban belum disetor untuk jenis pajak ini.
                  </p>
                ) : (
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="text-left p-2.5 font-semibold">Tgl Pungut</th>
                        <th className="text-left p-2.5 font-semibold">Uraian Pemotongan</th>
                        <th className="text-right p-2.5 font-semibold">Total Pajak</th>
                        <th className="text-right p-2.5 font-semibold">Sisa Kewajiban</th>
                        <th className="text-right p-2.5 font-semibold">Nominal Disetor (Rp)</th>
                        <th className="text-right p-2.5 font-semibold">Lunas</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {unpaidItems.map((item) => (
                        <tr key={item.id}>
                          <td className="p-2.5 font-mono">{formatDateId(item.withholdingDate)}</td>
                          <td className="p-2.5">{item.description}</td>
                          <td className="p-2.5 text-right font-mono tabular-nums">{formatRupiah(item.taxAmount)}</td>
                          <td className="p-2.5 text-right font-mono tabular-nums font-bold text-red-600">
                            {formatRupiah(item.remainingAmount)}
                          </td>
                          <td className="p-2.5 text-right">
                            <input
                              type="number"
                              min={0}
                              max={item.remainingAmount}
                              value={allocInputs[item.id] ?? ''}
                              onChange={(e) =>
                                setAllocInputs((prev) => ({
                                  ...prev,
                                  [item.id]: Number(e.target.value),
                                }))
                              }
                              className="w-32 text-right font-mono text-xs border border-slate-300 rounded px-2 py-1"
                            />
                          </td>
                          <td className="p-2.5 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                setAllocInputs((prev) => ({
                                  ...prev,
                                  [item.id]: item.remainingAmount,
                                }))
                              }
                              className="px-2 py-1 rounded border border-blue-200 bg-blue-50 text-blue-600 font-semibold cursor-pointer"
                            >
                              Penuh
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingPay || selectedAllocTotal <= 0}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#E8F838] hover:bg-[#dce92f] disabled:opacity-50 text-[#15462E] font-bold text-xs cursor-pointer shadow-xs"
                >
                  <Send className="w-4 h-4" />
                  {savingPay ? 'Menyimpan...' : 'Simpan Penyetoran Pajak'}
                </button>
              </div>
            </form>
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-bold text-[#15462E] mb-3">Riwayat Penyetoran Pajak</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="text-left py-2 font-semibold">Tanggal</th>
                  <th className="text-left py-2 font-semibold">Jenis Pajak</th>
                  <th className="text-left py-2 font-semibold">NTPN / Referensi</th>
                  <th className="text-left py-2 font-semibold">Uraian</th>
                  <th className="text-right py-2 font-semibold">Jumlah Setor</th>
                  {canOperateTx && <th className="text-right py-2 font-semibold">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[...scopedTaxPayments]
                  .sort((a, b) => b.paymentDate.localeCompare(a.paymentDate))
                  .map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="py-2 font-mono">{formatDateId(p.paymentDate)}</td>
                      <td className="py-2 font-semibold text-[#288C54]">{p.taxName}</td>
                      <td className="py-2 font-mono">{p.ntpn || p.paymentReference}</td>
                      <td className="py-2 max-w-md">{p.description}</td>
                      <td className="py-2 text-right font-mono tabular-nums font-bold text-[#288C54]">
                        {formatRupiah(p.amount)}
                      </td>
                      {canOperateTx && (
                        <td className="py-2 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditTaxPayModal(p)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#288C54]/30 bg-emerald-50 hover:bg-emerald-100 text-[#15462E] text-[11px] font-semibold cursor-pointer"
                              title="Edit Penyetoran Pajak"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingDelete({ kind: 'TAX_PAY', item: p })}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-[#E05252] text-[11px] font-semibold cursor-pointer"
                              title="Hapus Penyetoran Pajak"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Hapus
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>

        {renderEditModals()}
        {renderDeleteConfirmModal()}
      </div>
    );
  }

  // --- 5. Transaksi Lainnya ---
  if (section === 'tx-other') {
    const otherTxs = scopedTransactions.filter(
      (t) => t.txKind === 'PENERIMAAN_LAIN' || t.txKind === 'PENGELUARAN_LAIN',
    );
    return (
      <div className="space-y-6">
        {canOperateTx && (
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <h3 className="text-sm font-bold text-slate-900 mb-3">Input Transaksi Kas Lainnya</h3>
            <form
              className="grid grid-cols-1 md:grid-cols-12 gap-3"
              onSubmit={async (e) => {
                e.preventDefault();
                const sub = scopedSubActivities.find((s) => s.id === otherForm.subActivityId);
                if (!sub) {
                  pushToast('error', 'Pilih Sub Kegiatan terlebih dahulu.');
                  return;
                }
                setSavingOther(true);
                try {
                  const month = parseInt(otherForm.txDate.split('-')[1] || '8', 10);
                  const txNo = `OTH-${Date.now().toString().slice(-6)}`;
                  await saveTransactionWithTaxes({
                    tx: {
                      fiscalYearId: selectedFiscalYearId,
                      txKind: otherForm.txKind,
                      txDate: otherForm.txDate,
                      month,
                      txNumber: txNo,
                      bkuNumber: '',
                      proofNumber: otherForm.proofNumber || txNo,
                      spjNumber: '',
                      activityId: sub.activityId,
                      subActivityId: sub.id,
                      budgetAccountId: '',
                      treasurerOfficialId: sub.treasurerOfficialId,
                      description: otherForm.description,
                      recipientName: '-',
                      paymentMethod: 'NON_BELANJA',
                      expenseCategory: 'Non Belanja',
                      grossAmount: Number(otherForm.grossAmount),
                      totalTaxAmount: 0,
                      netAmount: Number(otherForm.grossAmount),
                      notes: otherForm.notes,
                      supportingDocName: '',
                      status: 'AKTIF',
                      reversedFromId: '',
                      correctionReason: '',
                    },
                    taxes: [],
                  });
                  setOtherForm((p) => ({ ...p, proofNumber: '', description: '', grossAmount: 0, notes: '' }));
                } finally {
                  setSavingOther(false);
                }
              }}
            >
              <div className="md:col-span-3">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Jenis Transaksi</label>
                <SearchableSelect
                  value={otherForm.txKind}
                  onChange={(e) => setOtherForm({ ...otherForm, txKind: e.target.value as TxKind })}
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
                >
                  <option value="PENERIMAAN_LAIN">Penerimaan Lainnya</option>
                  <option value="PENGELUARAN_LAIN">Pengeluaran Lainnya</option>
                </SearchableSelect>
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal</label>
                <input
                  type="date"
                  required
                  value={otherForm.txDate}
                  onChange={(e) => setOtherForm({ ...otherForm, txDate: e.target.value })}
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nomor Bukti</label>
                <input
                  type="text"
                  value={otherForm.proofNumber}
                  onChange={(e) => setOtherForm({ ...otherForm, proofNumber: e.target.value })}
                  placeholder="Opsional"
                  className="w-full text-xs font-mono border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div className="md:col-span-3">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Sub Kegiatan</label>
                <SearchableSelect
                  required
                  value={otherForm.subActivityId}
                  onChange={(e) => setOtherForm({ ...otherForm, subActivityId: e.target.value })}
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
                >
                  <option value="">-- Pilih Sub Kegiatan --</option>
                  {sortedScopedSubs.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} - {s.name}
                    </option>
                  ))}
                </SearchableSelect>
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nominal (Rp)</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={otherForm.grossAmount || ''}
                  onChange={(e) => setOtherForm({ ...otherForm, grossAmount: Number(e.target.value) })}
                  className="w-full text-xs font-mono border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div className="md:col-span-9">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Uraian Transaksi</label>
                <input
                  type="text"
                  required
                  value={otherForm.description}
                  onChange={(e) => setOtherForm({ ...otherForm, description: e.target.value })}
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div className="md:col-span-3 flex items-end">
                <button
                  type="submit"
                  disabled={savingOther}
                  className="w-full px-4 py-2 rounded-lg bg-[#E8F838] hover:bg-[#dce92f] disabled:opacity-50 text-[#15462E] font-bold text-xs cursor-pointer shadow-xs"
                >
                  {savingOther ? 'Menyimpan...' : 'Simpan Transaksi'}
                </button>
              </div>
            </form>
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-bold text-[#15462E] mb-3">Daftar Transaksi Lainnya</h3>
          {otherTxs.length === 0 ? (
            <p className="text-xs text-slate-500">Belum ada transaksi lainnya.</p>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="text-left py-2 font-semibold">Tanggal</th>
                  <th className="text-left py-2 font-semibold">Jenis</th>
                  <th className="text-left py-2 font-semibold">Uraian</th>
                  <th className="text-right py-2 font-semibold">Nominal</th>
                  {canOperateTx && <th className="text-right py-2 font-semibold">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {otherTxs.map((t) => {
                  const canDeleteOther = canOperateTx && (t.status !== 'DIKUNCI' || effectiveRole === 'ADMIN');
                  return (
                    <tr key={t.id}>
                      <td className="py-2 font-mono">{formatDateId(t.txDate)}</td>
                      <td className="py-2">{formatTxKindLabel(t.txKind)}</td>
                      <td className="py-2">{t.description}</td>
                      <td className="py-2 text-right font-mono tabular-nums font-semibold">
                        {formatRupiah(t.grossAmount)}
                      </td>
                      {canOperateTx && (
                        <td className="py-2 text-right whitespace-nowrap">
                          {canDeleteOther && (
                            <button
                              type="button"
                              onClick={() => setPendingDelete({ kind: 'TX', item: t })}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-red-200 bg-red-50 hover:bg-red-100 text-[#E05252] text-[11px] font-semibold cursor-pointer"
                              title="Hapus Transaksi"
                            >
                              <Trash2 className="w-3 h-3" /> Hapus
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {renderDeleteConfirmModal()}
      </div>
    );
  }

  // --- 6 & 7. Daftar Transaksi & Koreksi Transaksi ---
  const filteredTxList = scopedTransactions
    .filter((t) => {
      if (txFilterKind && t.txKind !== txFilterKind) return false;
      if (txSearch.trim()) {
        const q = txSearch.toLowerCase();
        return (
          t.description.toLowerCase().includes(q) ||
          t.txNumber.toLowerCase().includes(q) ||
          t.bkuNumber.toLowerCase().includes(q)
        );
      }
      return true;
    })
    .sort((a, b) => b.txDate.localeCompare(a.txDate) || b.txNumber.localeCompare(a.txNumber));

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="sticky-filter-bar bg-white/95 backdrop-blur-xs -mx-5 px-5 py-3 -mt-2 mb-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#15462E]">
              {section === 'tx-correction'
                ? 'Koreksi, Pembatalan & Penguncian Transaksi'
                : 'Daftar Seluruh Transaksi Terintegrasi'}
            </h3>
            <p className="text-xs text-slate-500">
              Transaksi berstatus DIKUNCI atau DIBATALKAN tidak dapat diubah sembarangan dan seluruh perubahan tercatat di Audit Trail.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <SearchableSelect
              value={txFilterKind}
              onChange={(e) => setTxFilterKind(e.target.value)}
              className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
            >
              <option value="">Semua Jenis</option>
              <option value="NPD_PENERIMAAN">Penerimaan NPD</option>
              <option value="BELANJA">Pengeluaran Belanja</option>
              <option value="PENERIMAAN_LAIN">Penerimaan Lainnya</option>
              <option value="PENGELUARAN_LAIN">Pengeluaran Lainnya</option>
            </SearchableSelect>
            <input
              type="text"
              value={txSearch}
              onChange={(e) => setTxSearch(e.target.value)}
              placeholder="Cari BKU / uraian..."
              className="text-xs border border-slate-300 rounded-lg px-3 py-1.5"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="text-left py-2.5 font-semibold">Tanggal / BKU</th>
                <th className="text-left py-2.5 font-semibold">Jenis & Metode</th>
                <th className="text-left py-2.5 font-semibold">Rekening & Uraian</th>
                <th className="text-right py-2.5 font-semibold">Bruto</th>
                <th className="text-right py-2.5 font-semibold">Pajak</th>
                <th className="text-right py-2.5 font-semibold">Bersih</th>
                <th className="text-left py-2.5 font-semibold pl-3">Status</th>
                {canOperateTx && <th className="text-right py-2.5 font-semibold">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredTxList.map((t) => {
                const acc = scopedBudgetAccounts.find((a) => a.id === t.budgetAccountId);
                const npdLink = parseNpdLinkNotes(t.notes);
                return (
                  <tr key={t.id} className={t.status === 'DIBATALKAN' ? 'opacity-60 bg-red-50/40' : 'hover:bg-slate-50'}>
                    <td className="py-2.5 pr-2">
                      <span className="font-mono font-semibold">{formatDateId(t.txDate)}</span>
                      <p className="text-[10px] font-mono text-slate-500">{t.bkuNumber || t.txNumber}</p>
                    </td>
                    <td className="py-2.5 pr-2">
                      <span className="font-semibold text-slate-800">{formatTxKindLabel(t.txKind)}</span>
                      <p className="text-[11px] text-slate-500">{formatPaymentMethodLabel(t.paymentMethod)}</p>
                      {npdLink.npdNumber && (
                        <span className="inline-block mt-0.5 text-[10px] font-mono font-semibold text-blue-600 bg-sky-50 border border-blue-200 rounded px-1.5 py-0.5">
                          NPD: {npdLink.npdNumber}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-2 max-w-sm">
                      {acc && <span className="font-mono text-[10px] text-blue-600 font-semibold block">{acc.code}</span>}
                      <p className="text-slate-800">{t.description}</p>
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums font-semibold">
                      {formatRupiah(t.grossAmount)}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-amber-700">
                      {formatRupiah(t.totalTaxAmount)}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-emerald-700">
                      {formatRupiah(t.netAmount)}
                    </td>
                    <td className="py-2.5 pl-3 font-semibold">
                      <span
                        className={
                          t.status === 'DIBATALKAN'
                            ? 'text-red-600'
                            : t.status === 'DIKUNCI'
                              ? 'text-slate-600'
                              : 'text-emerald-700'
                        }
                      >
                        {t.status}
                      </span>
                    </td>
                    {canOperateTx && (
                      <td className="py-2.5 text-right space-x-1.5 whitespace-nowrap">
                        {(t.status === 'AKTIF' || t.status === 'DIKOREKSI') && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTx(t);
                              setCorrAmount(t.grossAmount);
                              setCorrDesc(t.description);
                              setCorrReason('');
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 hover:bg-slate-100 text-slate-700 cursor-pointer"
                          >
                            <FileEdit className="w-3 h-3" /> Koreksi
                          </button>
                        )}
                        {t.status === 'AKTIF' && (
                          <button
                            type="button"
                            disabled={savingCorr}
                            onClick={async () => {
                              setSavingCorr(true);
                              try {
                                await correctOrCancelTransaction({
                                  tx: t,
                                  action: 'LOCK',
                                  reason: 'Penutupan/penguncian buku bulanan',
                                });
                              } finally {
                                setSavingCorr(false);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 hover:bg-slate-100 disabled:opacity-50 text-slate-700 cursor-pointer"
                          >
                            <Lock className="w-3 h-3" /> Kunci
                          </button>
                        )}
                        {t.status === 'DIKUNCI' && effectiveRole === 'ADMIN' && (
                          <button
                            type="button"
                            disabled={savingCorr}
                            onClick={async () => {
                              setSavingCorr(true);
                              try {
                                await correctOrCancelTransaction({
                                  tx: t,
                                  action: 'UNLOCK',
                                  reason: 'Dibuka oleh Administrator untuk peninjauan',
                                });
                              } finally {
                                setSavingCorr(false);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-amber-300 bg-amber-50 disabled:opacity-50 text-amber-900 cursor-pointer"
                          >
                            <Unlock className="w-3 h-3" /> Buka
                          </button>
                        )}
                        {(t.status !== 'DIKUNCI' || effectiveRole === 'ADMIN') && (
                          <button
                            type="button"
                            onClick={() => setPendingDelete({ kind: 'TX', item: t })}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 cursor-pointer"
                            title="Hapus Transaksi"
                          >
                            <Trash2 className="w-3 h-3" /> Hapus
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal/Panel Koreksi & Pembatalan */}
      {editingTx && (
        <div className="bg-white border border-blue-200 rounded-xl p-5">
          <h4 className="text-sm font-bold text-slate-900 mb-3">
            Koreksi / Pembatalan / Pembalikan Transaksi ({editingTx.txNumber})
          </h4>
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-6">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Uraian Baru</label>
              <input
                type="text"
                value={corrDesc}
                onChange={(e) => setCorrDesc(e.target.value)}
                className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
              />
            </div>
            <div className="md:col-span-3">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nominal Bruto Baru (Rp)</label>
              <input
                type="number"
                min={0}
                value={corrAmount}
                onChange={(e) => setCorrAmount(Number(e.target.value))}
                className="w-full text-xs font-mono border border-slate-300 rounded-lg px-3 py-2"
              />
            </div>
            <div className="md:col-span-3">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Alasan Perubahan (Wajib)</label>
              <input
                type="text"
                value={corrReason}
                onChange={(e) => setCorrReason(e.target.value)}
                placeholder="Alasan koreksi/pembatalan..."
                className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
              />
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2 justify-end">
            <button
              type="button"
              disabled={savingCorr}
              onClick={() => setEditingTx(null)}
              className="px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-700 cursor-pointer"
            >
              Tutup
            </button>
              <button
                type="button"
                disabled={savingCorr}
                onClick={async () => {
                  if (!corrReason.trim()) {
                    pushToast('error', 'Alasan wajib diisi untuk Audit Trail.');
                    return;
                  }
                  setSavingCorr(true);
                  try {
                    await correctOrCancelTransaction({
                      tx: editingTx,
                      action: 'EDIT',
                      updatedFields: {
                        description: corrDesc,
                        grossAmount: corrAmount,
                        netAmount: Math.max(0, corrAmount - editingTx.totalTaxAmount),
                      },
                      reason: corrReason.trim(),
                    });
                    setEditingTx(null);
                  } finally {
                    setSavingCorr(false);
                  }
                }}
                className="px-4 py-2 rounded-lg bg-[#288C54] hover:bg-[#1B4D35] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {savingCorr ? 'Memproses...' : 'Simpan Edit / Koreksi'}
              </button>
              <button
                type="button"
                disabled={savingCorr}
                onClick={async () => {
                  if (!corrReason.trim()) {
                    pushToast('error', 'Alasan wajib diisi untuk Audit Trail.');
                    return;
                  }
                  setSavingCorr(true);
                  try {
                    await correctOrCancelTransaction({
                      tx: editingTx,
                      action: 'REVERSE',
                      updatedFields: {
                        description: corrDesc,
                        grossAmount: corrAmount,
                        netAmount: Math.max(0, corrAmount - editingTx.totalTaxAmount),
                      },
                      reason: corrReason.trim(),
                    });
                    setEditingTx(null);
                  } finally {
                    setSavingCorr(false);
                  }
                }}
                className="px-4 py-2 rounded-lg bg-[#E8F838] hover:bg-[#dce92f] disabled:opacity-50 text-[#15462E] text-xs font-bold cursor-pointer"
              >
                Pembalikan (Reversal)
              </button>
            <button
              type="button"
              disabled={savingCorr}
              onClick={async () => {
                if (!corrReason.trim()) {
                  pushToast('error', 'Alasan wajib diisi untuk pembatalan.');
                  return;
                }
                setSavingCorr(true);
                try {
                  await correctOrCancelTransaction({
                    tx: editingTx,
                    action: 'CANCEL',
                    reason: corrReason.trim(),
                  });
                  setEditingTx(null);
                } finally {
                  setSavingCorr(false);
                }
              }}
              className="inline-flex items-center gap-1 px-4 py-2 rounded-lg bg-red-600 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              <XCircle className="w-3.5 h-3.5" /> Batalkan Transaksi
            </button>
          </div>
        </div>
      )}

      {renderDeleteConfirmModal()}
    </div>
  );
};
