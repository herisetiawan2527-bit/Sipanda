import {
  Activity,
  BudgetAccount,
  BudgetChange,
  FiscalYear,
  Official,
  Organization,
  PaymentMethod,
  ReportFilter,
  SubActivity,
  TaxPayment,
  TaxPaymentAllocation,
  TaxType,
  Transaction,
  TransactionTax,
} from '../types';
import { formatDateId, formatOfficialName, MONTH_NAMES_ID, parseNpdLinkNotes } from './formatters';

export interface RincianObjekRow {
  no: number;
  txId: string;
  txDate: string;
  bkuNumber: string;
  description: string;
  lsAmount: number;
  tuAmount: number;
  upGuAmount: number;
  totalAmount: number;
}

export interface RincianObjekAccountReport {
  account: BudgetAccount;
  subActivity?: SubActivity;
  activity?: Activity;
  pagu: number;
  rows: RincianObjekRow[];
  bulanIni: { ls: number; tu: number; upGu: number; total: number };
  sdBulanLalu: { ls: number; tu: number; upGu: number; total: number };
  sdBulanIni: { ls: number; tu: number; upGu: number; total: number };
  saldoAnggaran: number;
}

export interface BkuRow {
  no: number;
  sortKey: string;
  txDate: string;
  showDate: boolean;
  bkuNumber: string;
  kodeRekening: string;
  description: string;
  penerimaan: number;
  pengeluaran: number;
  kind: 'NPD' | 'BELANJA' | 'PUNGUT_PAJAK' | 'SETOR_PAJAK' | 'LAIN_MASUK' | 'LAIN_KELUAR';
}

export interface BkuReportResult {
  rows: BkuRow[];
  bulanIni: { penerimaan: number; pengeluaran: number };
  sdBulanLalu: { penerimaan: number; pengeluaran: number };
  sdBulanIni: { penerimaan: number; pengeluaran: number };
  sisaKas: number;
  tunai: number;
  saldoBank: number;
}

export interface SpjAmountTriple {
  sdBulanLalu: number;
  bulanIni: number;
  sdBulanIni: number;
}

export interface SpjRow {
  level: 'SKPD' | 'SUB_ACTIVITY' | 'ACCOUNT' | 'TOTAL';
  code: string;
  name: string;
  jumlahAnggaran: number;
  lsGaji: SpjAmountTriple;
  lsBarangJasa: SpjAmountTriple;
  upGuTu: SpjAmountTriple;
  jumlahSpjBulanIni: number;
  jumlahSpjKumulatif: number;
  sisaPagu: number;
}

export interface SpjPenerimaanPengeluaranRow {
  label: string;
  isBold?: boolean;
  isIndent?: boolean;
  lsGaji: SpjAmountTriple;
  lsBarangJasa: SpjAmountTriple;
  upGuTu: SpjAmountTriple;
  jumlahBulanIni: number;
  jumlahKumulatif: number;
}

export interface SpjFungsionalResult {
  budgetRows: SpjRow[];
  penerimaanRows: SpjPenerimaanPengeluaranRow[];
  pengeluaranRows: SpjPenerimaanPengeluaranRow[];
  saldo: {
    lsGaji: SpjAmountTriple;
    lsBarangJasa: SpjAmountTriple;
    upGuTu: SpjAmountTriple;
    sdBulanLalu: number;
    bulanIni: number;
    sdBulanIni: number;
    jumlah: number;
  };
}

export interface BukuPajakRow {
  no: number;
  date: string;
  description: string;
  pemotongan: number;
  penyetoran: number;
}

export interface BukuPajakGroup {
  taxType: TaxType;
  rows: BukuPajakRow[];
  bulanIni: { pemotongan: number; penyetoran: number; saldo: number };
  sdBulanLalu: { pemotongan: number; penyetoran: number; saldo: number };
  sdBulanIni: { pemotongan: number; penyetoran: number; saldo: number };
}

export interface BukuPajakResult {
  groups: BukuPajakGroup[];
  grandTotal: {
    bulanIni: { pemotongan: number; penyetoran: number; saldo: number };
    sdBulanLalu: { pemotongan: number; penyetoran: number; saldo: number };
    sdBulanIni: { pemotongan: number; penyetoran: number; saldo: number };
  };
}

export interface LraRekeningRow {
  accountId: string;
  code: string;
  name: string;
  pagu: number;
  realisasi: number;
  sisa: number;
  pct: number;
}

export interface LraSubActivityNode {
  no: number;
  subActivityId: string;
  code: string;
  name: string;
  pagu: number;
  realisasi: number;
  sisa: number;
  pct: number;
  rekeningRows: LraRekeningRow[];
}

export interface LraActivityNode {
  activityId: string;
  code: string;
  name: string;
  pagu: number;
  realisasi: number;
  sisa: number;
  pct: number;
  subActivities: LraSubActivityNode[];
}

export interface LraProgramNode {
  code: string;
  name: string;
  pagu: number;
  realisasi: number;
  sisa: number;
  pct: number;
  activities: LraActivityNode[];
}

export interface LraReportResult {
  programs: LraProgramNode[];
  totalPagu: number;
  totalRealisasi: number;
  totalSisa: number;
  totalPct: number;
  skpdLine: string;
  skpdUpper: string;
  regencyUpper: string;
  periodRangeLabel: string;
}

export function getActivePagu(account: BudgetAccount, fiscalYear?: FiscalYear): number {
  if (fiscalYear?.activeBudgetVersion === 'PERUBAHAN') {
    return account.revisedAmount;
  }
  return account.activeAmount ?? account.definitiveAmount;
}

export function isValidBudgetRealizationTx(tx: Transaction): boolean {
  return tx.txKind === 'BELANJA' && tx.status !== 'DIBATALKAN';
}

export function isValidActiveTx(tx: Transaction): boolean {
  return tx.status !== 'DIBATALKAN';
}

export function filterTransactionsByScope(
  transactions: Transaction[],
  filter: Partial<ReportFilter>,
): Transaction[] {
  return transactions.filter((t) => {
    if (filter.fiscalYearId && t.fiscalYearId !== filter.fiscalYearId) return false;
    if (filter.activityId && t.activityId !== filter.activityId) return false;
    if (filter.subActivityId && t.subActivityId !== filter.subActivityId) return false;
    if (filter.treasurerOfficialId && t.treasurerOfficialId !== filter.treasurerOfficialId) return false;
    if (filter.budgetAccountId && t.budgetAccountId && t.budgetAccountId !== filter.budgetAccountId) return false;
    return true;
  });
}

export function buildRincianObjekReports(params: {
  filter: ReportFilter;
  fiscalYear?: FiscalYear;
  activities: Activity[];
  subActivities: SubActivity[];
  budgetAccounts: BudgetAccount[];
  transactions: Transaction[];
}): RincianObjekAccountReport[] {
  const { filter, fiscalYear, activities, subActivities, budgetAccounts, transactions } = params;

  const targetAccounts = budgetAccounts.filter((acc) => {
    if (filter.fiscalYearId && acc.fiscalYearId !== filter.fiscalYearId) return false;
    if (filter.activityId && acc.activityId !== filter.activityId) return false;
    if (filter.subActivityId && acc.subActivityId !== filter.subActivityId) return false;
    if (filter.budgetAccountId && acc.id !== filter.budgetAccountId) return false;
    if (filter.treasurerOfficialId) {
      const sub = subActivities.find((s) => s.id === acc.subActivityId);
      if (sub && sub.treasurerOfficialId !== filter.treasurerOfficialId) return false;
    }
    return true;
  });

  const activeSpendTxs = filterTransactionsByScope(transactions, {
    fiscalYearId: filter.fiscalYearId,
    activityId: filter.activityId,
    subActivityId: filter.subActivityId,
    treasurerOfficialId: filter.treasurerOfficialId,
  }).filter(isValidBudgetRealizationTx);

  return targetAccounts
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((account) => {
      const subActivity = subActivities.find((s) => s.id === account.subActivityId);
      const activity = activities.find((a) => a.id === account.activityId);
      const pagu = getActivePagu(account, fiscalYear);

      const accTxs = activeSpendTxs
        .filter((t) => t.budgetAccountId === account.id)
        .sort((a, b) => a.txDate.localeCompare(b.txDate) || a.txNumber.localeCompare(b.txNumber));

      const monthTxs = accTxs.filter((t) => t.month === filter.month);
      const prevTxs = accTxs.filter((t) => t.month < filter.month);

      const classify = (t: Transaction) => {
        const ls = t.paymentMethod === 'LS_GAJI' || t.paymentMethod === 'LS_BARANG_JASA' ? t.grossAmount : 0;
        const tu = t.paymentMethod === 'TU' ? t.grossAmount : 0;
        const upGu = t.paymentMethod === 'UP' || t.paymentMethod === 'GU' ? t.grossAmount : 0;
        return { ls, tu, upGu, total: t.grossAmount };
      };

      const rows: RincianObjekRow[] = monthTxs.map((t, idx) => {
        const c = classify(t);
        return {
          no: idx + 1,
          txId: t.id,
          txDate: t.txDate,
          bkuNumber: t.bkuNumber || t.txNumber,
          description: t.description,
          lsAmount: c.ls,
          tuAmount: c.tu,
          upGuAmount: c.upGu,
          totalAmount: c.total,
        };
      });

      const sumList = (list: Transaction[]) =>
        list.reduce(
          (acc, t) => {
            const c = classify(t);
            acc.ls += c.ls;
            acc.tu += c.tu;
            acc.upGu += c.upGu;
            acc.total += c.total;
            return acc;
          },
          { ls: 0, tu: 0, upGu: 0, total: 0 },
        );

      const bulanIni = sumList(monthTxs);
      const sdBulanLalu = sumList(prevTxs);
      const sdBulanIni = {
        ls: sdBulanLalu.ls + bulanIni.ls,
        tu: sdBulanLalu.tu + bulanIni.tu,
        upGu: sdBulanLalu.upGu + bulanIni.upGu,
        total: sdBulanLalu.total + bulanIni.total,
      };

      return {
        account,
        subActivity,
        activity,
        pagu,
        rows,
        bulanIni,
        sdBulanLalu,
        sdBulanIni,
        saldoAnggaran: pagu - sdBulanIni.total,
      };
    });
}

export function buildBkuReport(params: {
  filter: ReportFilter;
  subActivities: SubActivity[];
  budgetAccounts: BudgetAccount[];
  transactions: Transaction[];
  transactionTaxes: TransactionTax[];
  taxPayments: TaxPayment[];
  taxPaymentAllocations?: TaxPaymentAllocation[];
}): BkuReportResult {
  const {
    filter,
    subActivities,
    budgetAccounts,
    transactions,
    transactionTaxes,
    taxPayments,
    taxPaymentAllocations = [],
  } = params;

  const scopedTxs = filterTransactionsByScope(transactions, {
    fiscalYearId: filter.fiscalYearId,
    activityId: filter.activityId,
    subActivityId: filter.subActivityId,
    treasurerOfficialId: filter.treasurerOfficialId,
  }).filter(isValidActiveTx);

  const allowedSubIds = new Set(
    subActivities
      .filter((s) => {
        if (filter.fiscalYearId && s.fiscalYearId !== filter.fiscalYearId) return false;
        if (filter.activityId && s.activityId !== filter.activityId) return false;
        if (filter.subActivityId && s.id !== filter.subActivityId) return false;
        if (filter.treasurerOfficialId && s.treasurerOfficialId !== filter.treasurerOfficialId) return false;
        return true;
      })
      .map((s) => s.id),
  );

  const scopedTaxes = transactionTaxes.filter(
    (tt) =>
      tt.status === 'AKTIF' &&
      (!filter.fiscalYearId || tt.fiscalYearId === filter.fiscalYearId) &&
      allowedSubIds.has(tt.subActivityId) &&
      (!filter.treasurerOfficialId || tt.treasurerOfficialId === filter.treasurerOfficialId),
  );

  const scopedPayments = taxPayments.filter(
    (tp) =>
      tp.status === 'AKTIF' &&
      (!filter.fiscalYearId || tp.fiscalYearId === filter.fiscalYearId) &&
      allowedSubIds.has(tp.subActivityId) &&
      (!filter.treasurerOfficialId || tp.treasurerOfficialId === filter.treasurerOfficialId),
  );

  interface RawBkuEntry {
    month: number;
    txDate: string;
    sortKey: string;
    bkuNumber: string;
    kodeRekening: string;
    description: string;
    penerimaan: number;
    pengeluaran: number;
    kind: BkuRow['kind'];
  }

  const pad3 = (n: number) => String(n).padStart(3, '0');
  const getTaxDateAndMonth = (tt: TransactionTax, fallbackTx?: Transaction) => {
    const whDate = tt.withholdingDate || fallbackTx?.txDate || '';
    const whMonth =
      Number(tt.month) ||
      parseInt((whDate || '').split('-')[1] || '0', 10) ||
      Number(fallbackTx?.month || 0);
    return { whDate, whMonth };
  };
  const getPayDateAndMonth = (tp: TaxPayment) => {
    const payDate = tp.paymentDate || '';
    const payMonth = Number(tp.month) || parseInt((payDate || '').split('-')[1] || '0', 10);
    return { payDate, payMonth };
  };

  // Pre-sort BELANJA transactions by NPD cycle + date + number so batch TaxPayments target the last matching withholding
  const txById = new Map(scopedTxs.map((t) => [t.id, t]));
  const scopedTaxById = new Map(scopedTaxes.map((tt) => [tt.id, tt]));
  const npdList = scopedTxs.filter((t) => t.txKind === 'NPD_PENERIMAAN');
  const npdById = new Map(npdList.map((n) => [n.id, n]));

  const resolveLinkedNpdForBelanja = (belanjaTx: Transaction): Transaction | undefined => {
    const link = parseNpdLinkNotes(belanjaTx.notes);
    if (link.npdId && npdById.has(link.npdId)) {
      return npdById.get(link.npdId);
    }
    if (link.npdNumber) {
      const byNum = npdList.find(
        (n) => n.txNumber === link.npdNumber && n.subActivityId === belanjaTx.subActivityId,
      );
      if (byNum) return byNum;
    }
    // Fallback for initial seed records without [NPD_ID:...] tag
    if (belanjaTx.id.startsWith('tx_2026_')) {
      return npdList.find(
        (n) =>
          n.id.startsWith('tx_2026_') &&
          n.subActivityId === belanjaTx.subActivityId &&
          Number(n.month) === Number(belanjaTx.month) &&
          (!n.budgetAccountId || n.budgetAccountId === belanjaTx.budgetAccountId),
      );
    }
    return undefined;
  };

  const getNpdGroupAnchor = (npd: Transaction): string => {
    const npdToken = npd.txNumber || npd.proofNumber || npd.bkuNumber || npd.id;
    return `${npd.txDate}_1_${npdToken}_${npd.id}`;
  };

  const getBelanjaSortPrefix = (belanjaTx: Transaction): string => {
    const txEntryMonth =
      Number(belanjaTx.month) || parseInt((belanjaTx.txDate || '').split('-')[1] || '0', 10);
    const txSortToken = belanjaTx.bkuNumber || belanjaTx.txNumber || belanjaTx.id;
    const linkedNpd = resolveLinkedNpdForBelanja(belanjaTx);
    if (linkedNpd) {
      const npdMonth =
        Number(linkedNpd.month) || parseInt((linkedNpd.txDate || '').split('-')[1] || '0', 10);
      if (npdMonth === txEntryMonth) {
        return `${getNpdGroupAnchor(linkedNpd)}_100_${belanjaTx.txDate}_${txSortToken}_${belanjaTx.id}`;
      }
    }
    return `${belanjaTx.txDate}_3_${txSortToken}_${belanjaTx.id}`;
  };

  // Map each TaxPayment to the TransactionTax rows it pays (using taxPaymentAllocations first, with smart fallback)
  const allocsByPaymentId = new Map<string, string[]>();
  taxPaymentAllocations.forEach((al) => {
    if (!scopedTaxById.has(al.transactionTaxId)) return;
    const list = allocsByPaymentId.get(al.taxPaymentId) || [];
    list.push(al.transactionTaxId);
    allocsByPaymentId.set(al.taxPaymentId, list);
  });

  // Determine ordered list of TransactionTax IDs matching exact display order (NPD cycle -> BELANJA -> grouped taxTypeId)
  const sortedBelanja = scopedTxs
    .filter((t) => t.txKind === 'BELANJA')
    .sort((a, b) => getBelanjaSortPrefix(a).localeCompare(getBelanjaSortPrefix(b)));

  const orderedTaxIds: string[] = [];
  const groupTaxesByType = (list: TransactionTax[]) => {
    const groups: { taxTypeId: string; items: TransactionTax[] }[] = [];
    const groupMap = new Map<string, TransactionTax[]>();
    list.forEach((tt) => {
      const key = tt.taxTypeId || tt.taxCode || tt.id;
      let arr = groupMap.get(key);
      if (!arr) {
        arr = [];
        groupMap.set(key, arr);
        groups.push({ taxTypeId: key, items: arr });
      }
      arr.push(tt);
    });
    return groups;
  };

  sortedBelanja.forEach((tx) => {
    const txTaxes = scopedTaxes.filter((tt) => tt.transactionId === tx.id);
    groupTaxesByType(txTaxes).forEach((grp) => {
      grp.items.forEach((tt) => orderedTaxIds.push(tt.id));
    });
  });
  scopedTaxes
    .filter((tt) => !txById.has(tt.transactionId))
    .forEach((tt) => orderedTaxIds.push(tt.id));

  const taxOrderRank = new Map<string, number>(orderedTaxIds.map((id, i) => [id, i]));
  const attachedPaymentsByTaxId = new Map<string, TaxPayment[]>();
  const emittedPaymentIds = new Set<string>();
  const claimedTaxIdsForFallback = new Set<string>();

  scopedPayments.forEach((tp) => {
    const { payMonth } = getPayDateAndMonth(tp);
    const allocatedTaxIds = allocsByPaymentId.get(tp.id) || [];

    const sameMonthCandidates = allocatedTaxIds
      .map((id) => scopedTaxById.get(id))
      .filter((tt): tt is TransactionTax => {
        if (!tt) return false;
        const parentTx = txById.get(tt.transactionId) || transactions.find((t) => t.id === tt.transactionId);
        const { whMonth } = getTaxDateAndMonth(tt, parentTx);
        return whMonth === payMonth;
      });

    let anchorTax: TransactionTax | undefined;
    if (sameMonthCandidates.length > 0) {
      sameMonthCandidates.sort(
        (a, b) => (taxOrderRank.get(a.id) ?? 0) - (taxOrderRank.get(b.id) ?? 0),
      );
      anchorTax = sameMonthCandidates[sameMonthCandidates.length - 1];
    } else if (allocatedTaxIds.length === 0) {
      // Fallback when taxPaymentAllocations records are not present
      const { payDate } = getPayDateAndMonth(tp);
      const fallbackCandidates = scopedTaxes.filter((tt) => {
        if (claimedTaxIdsForFallback.has(tt.id)) return false;
        if (tt.subActivityId !== tp.subActivityId || tt.taxTypeId !== tp.taxTypeId) return false;
        const parentTx = txById.get(tt.transactionId) || transactions.find((t) => t.id === tt.transactionId);
        const { whMonth } = getTaxDateAndMonth(tt, parentTx);
        return whMonth === payMonth;
      });
      anchorTax =
        fallbackCandidates.find((tt) => {
          const parentTx = txById.get(tt.transactionId);
          return Boolean(parentTx && tp.paymentReference && parentTx.txNumber === tp.paymentReference);
        }) ||
        fallbackCandidates.find((tt) => {
          const parentTx = txById.get(tt.transactionId);
          const { whDate } = getTaxDateAndMonth(tt, parentTx);
          return whDate === payDate && tt.taxAmount === tp.amount;
        }) ||
        fallbackCandidates.find((tt) => tt.taxAmount === tp.amount) ||
        fallbackCandidates[0];
      if (anchorTax) claimedTaxIdsForFallback.add(anchorTax.id);
    }

    if (anchorTax) {
      const list = attachedPaymentsByTaxId.get(anchorTax.id) || [];
      list.push(tp);
      attachedPaymentsByTaxId.set(anchorTax.id, list);
      emittedPaymentIds.add(tp.id);
    }
  });

  const emitPaymentEntry = (tp: TaxPayment, sortKey: string) => {
    const sub = subActivities.find((s) => s.id === tp.subActivityId);
    const subCode = sub?.code || '';
    const taxRek = subCode ? `${subCode}-${tp.taxCode}` : tp.taxCode;
    const { payDate, payMonth } = getPayDateAndMonth(tp);
    const payNumber = tp.ntpn || tp.paymentReference || '';
    allEntries.push({
      month: payMonth,
      txDate: payDate,
      sortKey,
      bkuNumber: payNumber,
      kodeRekening: taxRek,
      description: `Disetor ${tp.description}`,
      penerimaan: 0,
      pengeluaran: tp.amount,
      kind: 'SETOR_PAJAK',
    });
  };

  const allEntries: RawBkuEntry[] = [];

  for (const tx of scopedTxs) {
    const sub = subActivities.find((s) => s.id === tx.subActivityId);
    const acc = budgetAccounts.find((a) => a.id === tx.budgetAccountId);
    const subCode = sub?.code || '';
    const fullRek = subCode && acc?.code ? `${subCode}-${acc.code}` : acc?.code || '';
    const txEntryMonth = Number(tx.month) || parseInt((tx.txDate || '').split('-')[1] || '0', 10);

    if (tx.txKind === 'NPD_PENERIMAAN') {
      const npdNumber = tx.txNumber || tx.proofNumber || tx.bkuNumber || '';
      allEntries.push({
        month: txEntryMonth,
        txDate: tx.txDate,
        sortKey: `${getNpdGroupAnchor(tx)}_000`,
        bkuNumber: npdNumber,
        kodeRekening: '',
        description: tx.description,
        penerimaan: tx.grossAmount,
        pengeluaran: 0,
        kind: 'NPD',
      });
    } else if (tx.txKind === 'PENERIMAAN_LAIN') {
      const docNumber = tx.bkuNumber || tx.proofNumber || tx.txNumber || '';
      allEntries.push({
        month: txEntryMonth,
        txDate: tx.txDate,
        sortKey: `${tx.txDate}_2_${tx.txNumber || tx.id}_0`,
        bkuNumber: docNumber,
        kodeRekening: fullRek,
        description: tx.description,
        penerimaan: tx.grossAmount,
        pengeluaran: 0,
        kind: 'LAIN_MASUK',
      });
    } else if (tx.txKind === 'PENGELUARAN_LAIN') {
      const docNumber = tx.bkuNumber || tx.proofNumber || tx.txNumber || '';
      allEntries.push({
        month: txEntryMonth,
        txDate: tx.txDate,
        sortKey: `${tx.txDate}_4_${tx.txNumber || tx.id}_0`,
        bkuNumber: docNumber,
        kodeRekening: fullRek,
        description: tx.description,
        penerimaan: 0,
        pengeluaran: tx.grossAmount,
        kind: 'LAIN_KELUAR',
      });
    } else if (tx.txKind === 'BELANJA') {
      const expNumber = tx.bkuNumber || tx.proofNumber || tx.txNumber || '';
      const belanjaPrefix = getBelanjaSortPrefix(tx);
      allEntries.push({
        month: txEntryMonth,
        txDate: tx.txDate,
        sortKey: `${belanjaPrefix}_000`,
        bkuNumber: expNumber,
        kodeRekening: fullRek,
        description: tx.description,
        penerimaan: 0,
        pengeluaran: tx.grossAmount,
        kind: 'BELANJA',
      });

      const txTaxes = scopedTaxes.filter((tt) => tt.transactionId === tx.id);
      const groupedTaxes = groupTaxesByType(txTaxes);

      groupedTaxes.forEach((grp, gIdx) => {
        grp.items.forEach((tt, tIdx) => {
          const { whDate, whMonth } = getTaxDateAndMonth(tt, tx);
          const whNumber =
            tt.withholdingReference || tx.proofNumber || tx.bkuNumber || tx.txNumber || '';
          const sameMonthAsExpense = whMonth === txEntryMonth;
          const baseTaxKey = sameMonthAsExpense
            ? `${belanjaPrefix}_100_${pad3(gIdx)}_${pad3(tIdx)}`
            : `${whDate}_5_${grp.taxTypeId}_${pad3(tIdx)}_${tt.id}`;

          allEntries.push({
            month: whMonth,
            txDate: whDate,
            sortKey: `${baseTaxKey}_0`,
            bkuNumber: whNumber,
            kodeRekening: '',
            description: `Dipungut ${tt.description}`,
            penerimaan: tt.taxAmount,
            pengeluaran: 0,
            kind: 'PUNGUT_PAJAK',
          });

          const pairedPayments = attachedPaymentsByTaxId.get(tt.id) || [];
          pairedPayments.forEach((tp, pIdx) => {
            emitPaymentEntry(tp, `${baseTaxKey}_1_${pad3(pIdx)}`);
          });
        });
      });
    }
  }

  // Add standalone tax withholdings whose parent tx was not already appended
  const txIdSet = new Set(scopedTxs.map((t) => t.id));
  const standaloneTaxes = scopedTaxes.filter((tt) => !txIdSet.has(tt.transactionId));
  groupTaxesByType(standaloneTaxes).forEach((grp, gIdx) => {
    grp.items.forEach((tt, tIdx) => {
      const parentTx = transactions.find((t) => t.id === tt.transactionId);
      const { whDate, whMonth } = getTaxDateAndMonth(tt, parentTx);
      const whNumber =
        tt.withholdingReference ||
        parentTx?.proofNumber ||
        parentTx?.bkuNumber ||
        parentTx?.txNumber ||
        '';
      const baseKey = `${whDate}_5_EXTRA_${pad3(gIdx)}_${pad3(tIdx)}_${tt.id}`;
      allEntries.push({
        month: whMonth,
        txDate: whDate,
        sortKey: `${baseKey}_0`,
        bkuNumber: whNumber,
        kodeRekening: '',
        description: `Dipungut ${tt.description}`,
        penerimaan: tt.taxAmount,
        pengeluaran: 0,
        kind: 'PUNGUT_PAJAK',
      });

      const pairedPayments = attachedPaymentsByTaxId.get(tt.id) || [];
      pairedPayments.forEach((tp, pIdx) => {
        emitPaymentEntry(tp, `${baseKey}_1_${pad3(pIdx)}`);
      });
    });
  });

  // Add remaining tax payments (penyetoran pada tanggal berbeda / tanpa pasangan tanggal sama)
  scopedPayments
    .filter((tp) => !emittedPaymentIds.has(tp.id))
    .forEach((tp, idx) => {
      const { payDate } = getPayDateAndMonth(tp);
      const taxKey = tp.taxTypeId || tp.taxCode || 'OTHER';
      emitPaymentEntry(
        tp,
        `${payDate}_6_${taxKey}_${tp.paymentReference || tp.ntpn || pad3(idx)}_${pad3(idx)}`,
      );
    });

  const prevEntries = allEntries.filter((e) => e.month < filter.month);
  const monthEntries = allEntries
    .filter((e) => e.month === filter.month)
    .sort((a, b) => a.sortKey.localeCompare(b.sortKey));

  const rows: BkuRow[] = monthEntries.map((e, idx) => {
    const showDate = Boolean(e.txDate);
    return {
      no: idx + 1,
      sortKey: e.sortKey,
      txDate: e.txDate,
      showDate,
      bkuNumber: e.bkuNumber,
      kodeRekening: e.kodeRekening,
      description: e.description,
      penerimaan: e.penerimaan,
      pengeluaran: e.pengeluaran,
      kind: e.kind,
    };
  });

  const sumEntries = (list: RawBkuEntry[]) =>
    list.reduce(
      (acc, e) => {
        acc.penerimaan += e.penerimaan;
        acc.pengeluaran += e.pengeluaran;
        return acc;
      },
      { penerimaan: 0, pengeluaran: 0 },
    );

  const bulanIni = sumEntries(monthEntries);
  const sdBulanLalu = sumEntries(prevEntries);
  const sdBulanIni = {
    penerimaan: sdBulanLalu.penerimaan + bulanIni.penerimaan,
    pengeluaran: sdBulanLalu.pengeluaran + bulanIni.pengeluaran,
  };
  const sisaKas = sdBulanIni.penerimaan - sdBulanIni.pengeluaran;

  return {
    rows,
    bulanIni,
    sdBulanLalu,
    sdBulanIni,
    sisaKas,
    tunai: sisaKas > 0 ? sisaKas : 0,
    saldoBank: 0,
  };
}

export type SpjTaxBucketKey = 'lsGaji' | 'lsBarangJasa' | 'upGuTu';

export function mapPaymentMethodToSpjBucket(method?: PaymentMethod | string): SpjTaxBucketKey {
  if (method === 'LS_GAJI') return 'lsGaji';
  if (method === 'LS_BARANG_JASA') return 'lsBarangJasa';
  return 'upGuTu';
}

export function resolveTaxWithholdingPaymentMethod(
  tax: TransactionTax,
  txById: Map<string, Transaction>,
): PaymentMethod {
  const parentTx = txById.get(tax.transactionId);
  const pm = parentTx?.paymentMethod;
  if (!pm || pm === 'NON_BELANJA') return 'GU';
  return pm;
}

export function resolveTaxPaymentMethodSplits(params: {
  payment: TaxPayment;
  allocationsByPaymentId: Map<string, TaxPaymentAllocation[]>;
  taxById: Map<string, TransactionTax>;
  txById: Map<string, Transaction>;
  allTaxes: TransactionTax[];
  claimedFallbackTaxIds?: Set<string>;
}): { method: PaymentMethod; amount: number }[] {
  const { payment, allocationsByPaymentId, taxById, txById, allTaxes, claimedFallbackTaxIds } = params;
  const allocs = allocationsByPaymentId.get(payment.id) || [];

  if (allocs.length > 0) {
    const byMethod = new Map<PaymentMethod, number>();
    let allocatedTotal = 0;
    let firstMethod: PaymentMethod | undefined;

    for (const al of allocs) {
      const tt = taxById.get(al.transactionTaxId);
      const method = tt ? resolveTaxWithholdingPaymentMethod(tt, txById) : 'GU';
      if (!firstMethod) firstMethod = method;
      const amt = Math.max(0, Number(al.allocatedAmount) || 0);
      if (amt > 0) {
        byMethod.set(method, (byMethod.get(method) || 0) + amt);
        allocatedTotal += amt;
      }
    }

    if (allocatedTotal > 0) {
      if (allocatedTotal < payment.amount && firstMethod) {
        byMethod.set(firstMethod, (byMethod.get(firstMethod) || 0) + (payment.amount - allocatedTotal));
      } else if (allocatedTotal > payment.amount) {
        const ratio = payment.amount / allocatedTotal;
        const scaled = new Map<PaymentMethod, number>();
        let running = 0;
        const entries = Array.from(byMethod.entries());
        entries.forEach(([m, amt], idx) => {
          const val = idx === entries.length - 1 ? Math.max(0, payment.amount - running) : Math.round(amt * ratio);
          running += val;
          if (val > 0) scaled.set(m, val);
        });
        return Array.from(scaled.entries()).map(([method, amount]) => ({ method, amount }));
      }
      return Array.from(byMethod.entries()).map(([method, amount]) => ({ method, amount }));
    }
  }

  // Fallback when allocations are absent
  const payMonth = Number(payment.month) || parseInt((payment.paymentDate || '').split('-')[1] || '0', 10) || 1;
  const candidates = allTaxes.filter((tt) => {
    if (tt.status !== 'AKTIF') return false;
    if (claimedFallbackTaxIds?.has(tt.id)) return false;
    if (tt.subActivityId !== payment.subActivityId) return false;
    const typeMatches = tt.taxTypeId ? tt.taxTypeId === payment.taxTypeId : tt.taxCode === payment.taxCode;
    if (!typeMatches) return false;
    const whMonth = Number(tt.month) || parseInt((tt.withholdingDate || '').split('-')[1] || '0', 10) || 1;
    return whMonth <= payMonth;
  });

  const matched =
    candidates.find((tt) => {
      const parentTx = txById.get(tt.transactionId);
      return Boolean(parentTx && payment.paymentReference && parentTx.txNumber === payment.paymentReference);
    }) ||
    candidates.find((tt) => tt.withholdingDate === payment.paymentDate && tt.taxAmount === payment.amount) ||
    candidates.find((tt) => tt.taxAmount === payment.amount) ||
    candidates[0];

  if (matched && claimedFallbackTaxIds) {
    claimedFallbackTaxIds.add(matched.id);
  }

  const fallbackMethod = matched ? resolveTaxWithholdingPaymentMethod(matched, txById) : 'GU';
  return [{ method: fallbackMethod, amount: payment.amount }];
}

export function buildSpjFungsionalReport(params: {
  filter: ReportFilter;
  organization: Organization;
  fiscalYear?: FiscalYear;
  subActivities: SubActivity[];
  budgetAccounts: BudgetAccount[];
  transactions: Transaction[];
  transactionTaxes: TransactionTax[];
  taxPayments: TaxPayment[];
  taxPaymentAllocations?: TaxPaymentAllocation[];
  taxTypes: TaxType[];
}): SpjFungsionalResult {
  const {
    filter,
    organization,
    fiscalYear,
    subActivities,
    budgetAccounts,
    transactions,
    transactionTaxes,
    taxPayments,
    taxPaymentAllocations = [],
    taxTypes,
  } = params;

  const targetSubs = subActivities.filter((s) => {
    if (filter.fiscalYearId && s.fiscalYearId !== filter.fiscalYearId) return false;
    if (filter.activityId && s.activityId !== filter.activityId) return false;
    if (filter.subActivityId && s.id !== filter.subActivityId) return false;
    if (filter.treasurerOfficialId && s.treasurerOfficialId !== filter.treasurerOfficialId) return false;
    return true;
  });

  const targetSubIds = new Set(targetSubs.map((s) => s.id));

  const targetAccounts = budgetAccounts
    .filter((a) => {
      if (filter.fiscalYearId && a.fiscalYearId !== filter.fiscalYearId) return false;
      if (!targetSubIds.has(a.subActivityId)) return false;
      if (filter.budgetAccountId && a.id !== filter.budgetAccountId) return false;
      return true;
    })
    .sort((a, b) => a.code.localeCompare(b.code));

  const scopedTxs = filterTransactionsByScope(transactions, {
    fiscalYearId: filter.fiscalYearId,
    activityId: filter.activityId,
    subActivityId: filter.subActivityId,
    treasurerOfficialId: filter.treasurerOfficialId,
  }).filter(isValidActiveTx);

  const spendTxs = scopedTxs.filter(isValidBudgetRealizationTx);

  const emptyTriple = (): SpjAmountTriple => ({ sdBulanLalu: 0, bulanIni: 0, sdBulanIni: 0 });

  const calcTxTriples = (txList: Transaction[]) => {
    const lsGaji = emptyTriple();
    const lsBarangJasa = emptyTriple();
    const upGuTu = emptyTriple();

    for (const tx of txList) {
      if (tx.month > filter.month) continue;
      const target =
        tx.paymentMethod === 'LS_GAJI'
          ? lsGaji
          : tx.paymentMethod === 'LS_BARANG_JASA'
            ? lsBarangJasa
            : upGuTu;
      if (tx.month < filter.month) target.sdBulanLalu += tx.grossAmount;
      if (tx.month === filter.month) target.bulanIni += tx.grossAmount;
      target.sdBulanIni += tx.grossAmount;
    }

    const jumlahSpjBulanIni = lsGaji.bulanIni + lsBarangJasa.bulanIni + upGuTu.bulanIni;
    const jumlahSpjKumulatif = lsGaji.sdBulanIni + lsBarangJasa.sdBulanIni + upGuTu.sdBulanIni;
    return { lsGaji, lsBarangJasa, upGuTu, jumlahSpjBulanIni, jumlahSpjKumulatif };
  };

  const budgetRows: SpjRow[] = [];

  const totalPagu = targetAccounts.reduce((s, a) => s + getActivePagu(a, fiscalYear), 0);
  const allSpendCalc = calcTxTriples(spendTxs);

  budgetRows.push({
    level: 'SKPD',
    code: organization.skpdCode,
    name: organization.skpdName.replace(/ KABUPATEN CILACAP$/i, ''),
    jumlahAnggaran: totalPagu,
    lsGaji: allSpendCalc.lsGaji,
    lsBarangJasa: allSpendCalc.lsBarangJasa,
    upGuTu: allSpendCalc.upGuTu,
    jumlahSpjBulanIni: allSpendCalc.jumlahSpjBulanIni,
    jumlahSpjKumulatif: allSpendCalc.jumlahSpjKumulatif,
    sisaPagu: totalPagu - allSpendCalc.jumlahSpjKumulatif,
  });

  for (const sub of targetSubs) {
    const subAccounts = targetAccounts.filter((a) => a.subActivityId === sub.id);
    const subPagu = subAccounts.reduce((s, a) => s + getActivePagu(a, fiscalYear), 0);
    const subTxs = spendTxs.filter((t) => t.subActivityId === sub.id);
    const subCalc = calcTxTriples(subTxs);

    budgetRows.push({
      level: 'SUB_ACTIVITY',
      code: sub.code,
      name: sub.name,
      jumlahAnggaran: subPagu,
      lsGaji: subCalc.lsGaji,
      lsBarangJasa: subCalc.lsBarangJasa,
      upGuTu: subCalc.upGuTu,
      jumlahSpjBulanIni: subCalc.jumlahSpjBulanIni,
      jumlahSpjKumulatif: subCalc.jumlahSpjKumulatif,
      sisaPagu: subPagu - subCalc.jumlahSpjKumulatif,
    });

    for (const acc of subAccounts) {
      const accPagu = getActivePagu(acc, fiscalYear);
      const accTxs = subTxs.filter((t) => t.budgetAccountId === acc.id);
      const accCalc = calcTxTriples(accTxs);

      budgetRows.push({
        level: 'ACCOUNT',
        code: acc.code,
        name: acc.name,
        jumlahAnggaran: accPagu,
        lsGaji: accCalc.lsGaji,
        lsBarangJasa: accCalc.lsBarangJasa,
        upGuTu: accCalc.upGuTu,
        jumlahSpjBulanIni: accCalc.jumlahSpjBulanIni,
        jumlahSpjKumulatif: accCalc.jumlahSpjKumulatif,
        sisaPagu: accPagu - accCalc.jumlahSpjKumulatif,
      });
    }
  }

  budgetRows.push({
    level: 'TOTAL',
    code: '',
    name: 'Jumlah',
    jumlahAnggaran: totalPagu,
    lsGaji: allSpendCalc.lsGaji,
    lsBarangJasa: allSpendCalc.lsBarangJasa,
    upGuTu: allSpendCalc.upGuTu,
    jumlahSpjBulanIni: allSpendCalc.jumlahSpjBulanIni,
    jumlahSpjKumulatif: allSpendCalc.jumlahSpjKumulatif,
    sisaPagu: totalPagu - allSpendCalc.jumlahSpjKumulatif,
  });

  // Page 2: Penerimaan & Pengeluaran
  const npdTxs = scopedTxs.filter((t) => t.txKind === 'NPD_PENERIMAAN');
  const otherInTxs = scopedTxs.filter((t) => t.txKind === 'PENERIMAAN_LAIN');
  const otherOutTxs = scopedTxs.filter((t) => t.txKind === 'PENGELUARAN_LAIN');

  const npdCalc = calcTxTriples(npdTxs);
  const otherInCalc = calcTxTriples(otherInTxs);
  const otherOutCalc = calcTxTriples(otherOutTxs);

  const scopedTaxes = transactionTaxes.filter(
    (tt) =>
      tt.status === 'AKTIF' &&
      (!filter.fiscalYearId || tt.fiscalYearId === filter.fiscalYearId) &&
      targetSubIds.has(tt.subActivityId) &&
      (!filter.treasurerOfficialId || tt.treasurerOfficialId === filter.treasurerOfficialId),
  );

  const scopedPayments = taxPayments.filter(
    (tp) =>
      tp.status === 'AKTIF' &&
      (!filter.fiscalYearId || tp.fiscalYearId === filter.fiscalYearId) &&
      targetSubIds.has(tp.subActivityId) &&
      (!filter.treasurerOfficialId || tp.treasurerOfficialId === filter.treasurerOfficialId),
  );

  const txById = new Map(transactions.map((t) => [t.id, t]));
  const taxById = new Map(transactionTaxes.map((tt) => [tt.id, tt]));
  const allocationsByPaymentId = new Map<string, TaxPaymentAllocation[]>();
  taxPaymentAllocations.forEach((al) => {
    const list = allocationsByPaymentId.get(al.taxPaymentId) || [];
    list.push(al);
    allocationsByPaymentId.set(al.taxPaymentId, list);
  });

  const addAmountToTriple = (triple: SpjAmountTriple, itemMonth: number, amount: number) => {
    if (itemMonth > filter.month) return;
    if (itemMonth < filter.month) triple.sdBulanLalu += amount;
    if (itemMonth === filter.month) triple.bulanIni += amount;
    triple.sdBulanIni += amount;
  };

  const buildTaxRows = (isPayment: boolean): { total: SpjPenerimaanPengeluaranRow; children: SpjPenerimaanPengeluaranRow[] } => {
    const activeTypes = taxTypes.filter((tt) => tt.status === 'AKTIF');
    const children: SpjPenerimaanPengeluaranRow[] = [];
    const totalLsGaji = emptyTriple();
    const totalLsBj = emptyTriple();
    const totalUpGuTu = emptyTriple();
    const claimedFallbackTaxIds = new Set<string>();

    for (const taxType of activeTypes) {
      const lsGaji = emptyTriple();
      const lsBarangJasa = emptyTriple();
      const upGuTu = emptyTriple();
      const buckets = { lsGaji, lsBarangJasa, upGuTu };

      if (isPayment) {
        const matchedPayments = scopedPayments.filter((x) =>
          x.taxTypeId ? x.taxTypeId === taxType.id : x.taxCode === taxType.taxCode,
        );
        for (const p of matchedPayments) {
          const payMonth = Number(p.month) || parseInt((p.paymentDate || '').split('-')[1] || '0', 10) || 1;
          if (payMonth > filter.month) continue;
          const splits = resolveTaxPaymentMethodSplits({
            payment: p,
            allocationsByPaymentId,
            taxById,
            txById,
            allTaxes: transactionTaxes,
            claimedFallbackTaxIds,
          });
          for (const split of splits) {
            const key = mapPaymentMethodToSpjBucket(split.method);
            addAmountToTriple(buckets[key], payMonth, split.amount);
          }
        }
      } else {
        const matchedTaxes = scopedTaxes.filter((x) =>
          x.taxTypeId ? x.taxTypeId === taxType.id : x.taxCode === taxType.taxCode,
        );
        for (const w of matchedTaxes) {
          const whMonth = Number(w.month) || parseInt((w.withholdingDate || '').split('-')[1] || '0', 10) || 1;
          if (whMonth > filter.month) continue;
          const method = resolveTaxWithholdingPaymentMethod(w, txById);
          const key = mapPaymentMethodToSpjBucket(method);
          addAmountToTriple(buckets[key], whMonth, w.taxAmount);
        }
      }

      const rowBulanIni = lsGaji.bulanIni + lsBarangJasa.bulanIni + upGuTu.bulanIni;
      const rowKumulatif = lsGaji.sdBulanIni + lsBarangJasa.sdBulanIni + upGuTu.sdBulanIni;

      if (rowKumulatif > 0 || ['PPN', 'PPh Pasal 21', 'PPh Pasal 22', 'PPh Pasal 23'].includes(taxType.taxName)) {
        totalLsGaji.sdBulanLalu += lsGaji.sdBulanLalu;
        totalLsGaji.bulanIni += lsGaji.bulanIni;
        totalLsGaji.sdBulanIni += lsGaji.sdBulanIni;

        totalLsBj.sdBulanLalu += lsBarangJasa.sdBulanLalu;
        totalLsBj.bulanIni += lsBarangJasa.bulanIni;
        totalLsBj.sdBulanIni += lsBarangJasa.sdBulanIni;

        totalUpGuTu.sdBulanLalu += upGuTu.sdBulanLalu;
        totalUpGuTu.bulanIni += upGuTu.bulanIni;
        totalUpGuTu.sdBulanIni += upGuTu.sdBulanIni;

        children.push({
          label: taxType.taxName,
          isIndent: true,
          lsGaji,
          lsBarangJasa,
          upGuTu,
          jumlahBulanIni: rowBulanIni,
          jumlahKumulatif: rowKumulatif,
        });
      }
    }

    const totalBulanIni = totalLsGaji.bulanIni + totalLsBj.bulanIni + totalUpGuTu.bulanIni;
    const totalKumulatif = totalLsGaji.sdBulanIni + totalLsBj.sdBulanIni + totalUpGuTu.sdBulanIni;

    return {
      total: {
        label: '- Potongan Pajak',
        isBold: true,
        lsGaji: totalLsGaji,
        lsBarangJasa: totalLsBj,
        upGuTu: totalUpGuTu,
        jumlahBulanIni: totalBulanIni,
        jumlahKumulatif: totalKumulatif,
      },
      children,
    };
  };

  const taxIn = buildTaxRows(false);
  const taxOut = buildTaxRows(true);

  const addTriples = (...list: SpjAmountTriple[]): SpjAmountTriple =>
    list.reduce(
      (acc, cur) => ({
        sdBulanLalu: acc.sdBulanLalu + cur.sdBulanLalu,
        bulanIni: acc.bulanIni + cur.bulanIni,
        sdBulanIni: acc.sdBulanIni + cur.sdBulanIni,
      }),
      emptyTriple(),
    );

  const totalInLsGaji = addTriples(npdCalc.lsGaji, taxIn.total.lsGaji, otherInCalc.lsGaji);
  const totalInLsBj = addTriples(npdCalc.lsBarangJasa, taxIn.total.lsBarangJasa, otherInCalc.lsBarangJasa);
  const totalInUpGuTu = addTriples(npdCalc.upGuTu, taxIn.total.upGuTu, otherInCalc.upGuTu);

  const penerimaanRows: SpjPenerimaanPengeluaranRow[] = [
    {
      label: '- SP2D',
      isBold: true,
      lsGaji: npdCalc.lsGaji,
      lsBarangJasa: npdCalc.lsBarangJasa,
      upGuTu: npdCalc.upGuTu,
      jumlahBulanIni: npdCalc.jumlahSpjBulanIni,
      jumlahKumulatif: npdCalc.jumlahSpjKumulatif,
    },
    taxIn.total,
    ...taxIn.children,
    {
      label: '- Lain Lain Penerimaan',
      isBold: true,
      lsGaji: otherInCalc.lsGaji,
      lsBarangJasa: otherInCalc.lsBarangJasa,
      upGuTu: otherInCalc.upGuTu,
      jumlahBulanIni: otherInCalc.jumlahSpjBulanIni,
      jumlahKumulatif: otherInCalc.jumlahSpjKumulatif,
    },
    {
      label: 'Jumlah Penerimaan',
      isBold: true,
      lsGaji: totalInLsGaji,
      lsBarangJasa: totalInLsBj,
      upGuTu: totalInUpGuTu,
      jumlahBulanIni: totalInLsGaji.bulanIni + totalInLsBj.bulanIni + totalInUpGuTu.bulanIni,
      jumlahKumulatif: totalInLsGaji.sdBulanIni + totalInLsBj.sdBulanIni + totalInUpGuTu.sdBulanIni,
    },
  ];

  const totalOutLsGaji = addTriples(allSpendCalc.lsGaji, taxOut.total.lsGaji, otherOutCalc.lsGaji);
  const totalOutLsBj = addTriples(allSpendCalc.lsBarangJasa, taxOut.total.lsBarangJasa, otherOutCalc.lsBarangJasa);
  const totalOutUpGuTu = addTriples(allSpendCalc.upGuTu, taxOut.total.upGuTu, otherOutCalc.upGuTu);

  const pengeluaranRows: SpjPenerimaanPengeluaranRow[] = [
    {
      label: '-SPJ (LS+UP/GU/TU)',
      isBold: true,
      lsGaji: allSpendCalc.lsGaji,
      lsBarangJasa: allSpendCalc.lsBarangJasa,
      upGuTu: allSpendCalc.upGuTu,
      jumlahBulanIni: allSpendCalc.jumlahSpjBulanIni,
      jumlahKumulatif: allSpendCalc.jumlahSpjKumulatif,
    },
    taxOut.total,
    ...taxOut.children,
    {
      label: '- Lain Lain Pengeluaran',
      isBold: true,
      lsGaji: otherOutCalc.lsGaji,
      lsBarangJasa: otherOutCalc.lsBarangJasa,
      upGuTu: otherOutCalc.upGuTu,
      jumlahBulanIni: otherOutCalc.jumlahSpjBulanIni,
      jumlahKumulatif: otherOutCalc.jumlahSpjKumulatif,
    },
    {
      label: 'Jumlah Pengeluaran',
      isBold: true,
      lsGaji: totalOutLsGaji,
      lsBarangJasa: totalOutLsBj,
      upGuTu: totalOutUpGuTu,
      jumlahBulanIni: totalOutLsGaji.bulanIni + totalOutLsBj.bulanIni + totalOutUpGuTu.bulanIni,
      jumlahKumulatif: totalOutLsGaji.sdBulanIni + totalOutLsBj.sdBulanIni + totalOutUpGuTu.sdBulanIni,
    },
  ];

  const inTotal = penerimaanRows[penerimaanRows.length - 1];
  const outTotal = pengeluaranRows[pengeluaranRows.length - 1];

  const saldoLsGaji: SpjAmountTriple = {
    sdBulanLalu: inTotal.lsGaji.sdBulanLalu - outTotal.lsGaji.sdBulanLalu,
    bulanIni: inTotal.lsGaji.bulanIni - outTotal.lsGaji.bulanIni,
    sdBulanIni: inTotal.lsGaji.sdBulanIni - outTotal.lsGaji.sdBulanIni,
  };
  const saldoLsBj: SpjAmountTriple = {
    sdBulanLalu: inTotal.lsBarangJasa.sdBulanLalu - outTotal.lsBarangJasa.sdBulanLalu,
    bulanIni: inTotal.lsBarangJasa.bulanIni - outTotal.lsBarangJasa.bulanIni,
    sdBulanIni: inTotal.lsBarangJasa.sdBulanIni - outTotal.lsBarangJasa.sdBulanIni,
  };
  const saldoUpGuTu: SpjAmountTriple = {
    sdBulanLalu: inTotal.upGuTu.sdBulanLalu - outTotal.upGuTu.sdBulanLalu,
    bulanIni: inTotal.upGuTu.bulanIni - outTotal.upGuTu.bulanIni,
    sdBulanIni: inTotal.upGuTu.sdBulanIni - outTotal.upGuTu.sdBulanIni,
  };

  return {
    budgetRows,
    penerimaanRows,
    pengeluaranRows,
    saldo: {
      lsGaji: saldoLsGaji,
      lsBarangJasa: saldoLsBj,
      upGuTu: saldoUpGuTu,
      sdBulanLalu: saldoUpGuTu.sdBulanLalu,
      bulanIni: saldoUpGuTu.bulanIni,
      sdBulanIni: saldoUpGuTu.sdBulanIni,
      jumlah: inTotal.jumlahKumulatif - outTotal.jumlahKumulatif,
    },
  };
}

export function buildBukuPajakReport(params: {
  filter: ReportFilter;
  subActivities: SubActivity[];
  taxTypes: TaxType[];
  transactionTaxes: TransactionTax[];
  taxPayments: TaxPayment[];
}): BukuPajakResult {
  const { filter, subActivities, taxTypes, transactionTaxes, taxPayments } = params;

  const allowedSubIds = new Set(
    subActivities
      .filter((s) => {
        if (filter.fiscalYearId && s.fiscalYearId !== filter.fiscalYearId) return false;
        if (filter.activityId && s.activityId !== filter.activityId) return false;
        if (filter.subActivityId && s.id !== filter.subActivityId) return false;
        if (filter.treasurerOfficialId && s.treasurerOfficialId !== filter.treasurerOfficialId) return false;
        return true;
      })
      .map((s) => s.id),
  );

  const scopedTaxes = transactionTaxes.filter(
    (tt) =>
      tt.status === 'AKTIF' &&
      (!filter.fiscalYearId || tt.fiscalYearId === filter.fiscalYearId) &&
      allowedSubIds.has(tt.subActivityId) &&
      (!filter.treasurerOfficialId || tt.treasurerOfficialId === filter.treasurerOfficialId),
  );

  const scopedPayments = taxPayments.filter(
    (tp) =>
      tp.status === 'AKTIF' &&
      (!filter.fiscalYearId || tp.fiscalYearId === filter.fiscalYearId) &&
      allowedSubIds.has(tp.subActivityId) &&
      (!filter.treasurerOfficialId || tp.treasurerOfficialId === filter.treasurerOfficialId),
  );

  let runningNo = 1;
  const groups: BukuPajakGroup[] = [];

  for (const taxType of taxTypes.filter((t) => t.status === 'AKTIF')) {
    const typeWithholdings = scopedTaxes.filter(
      (w) => w.taxTypeId === taxType.id || w.taxCode === taxType.taxCode,
    );
    const typePayments = scopedPayments.filter(
      (p) => p.taxTypeId === taxType.id || p.taxCode === taxType.taxCode,
    );

    const monthWithholdings = typeWithholdings
      .filter((w) => w.month === filter.month)
      .sort((a, b) => a.withholdingDate.localeCompare(b.withholdingDate) || a.id.localeCompare(b.id));
    const monthPayments = typePayments
      .filter((p) => p.month === filter.month)
      .sort((a, b) => a.paymentDate.localeCompare(b.paymentDate) || a.id.localeCompare(b.id));

    const monthItems: { date: string; kindOrder: number; description: string; pemotongan: number; penyetoran: number }[] = [
      ...monthWithholdings.map((w) => ({
        date: w.withholdingDate,
        kindOrder: 1,
        description: `${taxType.taxName} - Dipungut ${w.description}`,
        pemotongan: w.taxAmount,
        penyetoran: 0,
      })),
      ...monthPayments.map((p) => ({
        date: p.paymentDate,
        kindOrder: 2,
        description: `${taxType.taxName} - Disetor ${p.description}`,
        pemotongan: 0,
        penyetoran: p.amount,
      })),
    ].sort((a, b) => a.date.localeCompare(b.date) || a.kindOrder - b.kindOrder);

    const rows: BukuPajakRow[] = monthItems.map((item) => ({
      no: runningNo++,
      date: item.date,
      description: item.description,
      pemotongan: item.pemotongan,
      penyetoran: item.penyetoran,
    }));

    const wBulanIni = typeWithholdings.filter((w) => w.month === filter.month).reduce((s, w) => s + w.taxAmount, 0);
    const pBulanIni = typePayments.filter((p) => p.month === filter.month).reduce((s, p) => s + p.amount, 0);
    const wLalu = typeWithholdings.filter((w) => w.month < filter.month).reduce((s, w) => s + w.taxAmount, 0);
    const pLalu = typePayments.filter((p) => p.month < filter.month).reduce((s, p) => s + p.amount, 0);
    const wSdIni = wLalu + wBulanIni;
    const pSdIni = pLalu + pBulanIni;

    const isCoreTax = ['PPN', 'PPh Pasal 21', 'PPh Pasal 22', 'PPh Pasal 23'].includes(taxType.taxName);
    if (!isCoreTax && wSdIni === 0 && pSdIni === 0) {
      continue;
    }

    groups.push({
      taxType,
      rows,
      bulanIni: { pemotongan: wBulanIni, penyetoran: pBulanIni, saldo: wBulanIni - pBulanIni },
      sdBulanLalu: { pemotongan: wLalu, penyetoran: pLalu, saldo: wLalu - pLalu },
      sdBulanIni: { pemotongan: wSdIni, penyetoran: pSdIni, saldo: wSdIni - pSdIni },
    });
  }

  const grandTotal = groups.reduce(
    (acc, g) => {
      acc.bulanIni.pemotongan += g.bulanIni.pemotongan;
      acc.bulanIni.penyetoran += g.bulanIni.penyetoran;
      acc.bulanIni.saldo += g.bulanIni.saldo;
      acc.sdBulanLalu.pemotongan += g.sdBulanLalu.pemotongan;
      acc.sdBulanLalu.penyetoran += g.sdBulanLalu.penyetoran;
      acc.sdBulanLalu.saldo += g.sdBulanLalu.saldo;
      acc.sdBulanIni.pemotongan += g.sdBulanIni.pemotongan;
      acc.sdBulanIni.penyetoran += g.sdBulanIni.penyetoran;
      acc.sdBulanIni.saldo += g.sdBulanIni.saldo;
      return acc;
    },
    {
      bulanIni: { pemotongan: 0, penyetoran: 0, saldo: 0 },
      sdBulanLalu: { pemotongan: 0, penyetoran: 0, saldo: 0 },
      sdBulanIni: { pemotongan: 0, penyetoran: 0, saldo: 0 },
    },
  );

  return { groups, grandTotal };
}

export interface DashboardSummary {
  totalDefinitive: number;
  totalRevised: number;
  totalActiveBudget: number;
  totalRealization: number;
  remainingBudget: number;
  absorptionPct: number;
  totalNpdReceipts: number;
  totalOtherExpenditures: number;
  totalTaxWithheld: number;
  totalTaxPaid: number;
  taxBalanceDue: number;
  activityCount: number;
  subActivityCount: number;
  accountCount: number;
  monthlySeries: { month: number; label: string; realization: number; taxWithheld: number; taxPaid: number }[];
  warnings: { level: 'danger' | 'warning' | 'info'; title: string; detail: string }[];
}

export function computeDashboardSummary(params: {
  fiscalYear?: FiscalYear;
  monthLimit: number;
  activities: Activity[];
  subActivities: SubActivity[];
  budgetAccounts: BudgetAccount[];
  budgetChanges: BudgetChange[];
  transactions: Transaction[];
  transactionTaxes: TransactionTax[];
  taxPayments: TaxPayment[];
  filters: {
    activityId?: string;
    subActivityId?: string;
    paKpaOfficialId?: string;
    pptkOfficialId?: string;
    treasurerOfficialId?: string;
  };
}): DashboardSummary {
  const {
    fiscalYear,
    monthLimit,
    activities,
    subActivities,
    budgetAccounts,
    budgetChanges,
    transactions,
    transactionTaxes,
    taxPayments,
    filters,
  } = params;

  const fyId = fiscalYear?.id || '';

  const filteredSubs = subActivities.filter((s) => {
    if (fyId && s.fiscalYearId !== fyId) return false;
    if (filters.activityId && s.activityId !== filters.activityId) return false;
    if (filters.subActivityId && s.id !== filters.subActivityId) return false;
    if (filters.paKpaOfficialId && s.paKpaOfficialId !== filters.paKpaOfficialId) return false;
    if (filters.pptkOfficialId && s.pptkOfficialId !== filters.pptkOfficialId) return false;
    if (filters.treasurerOfficialId && s.treasurerOfficialId !== filters.treasurerOfficialId) return false;
    return true;
  });

  const subIds = new Set(filteredSubs.map((s) => s.id));
  const actIds = new Set(filteredSubs.map((s) => s.activityId));

  const filteredAccounts = budgetAccounts.filter(
    (a) => (!fyId || a.fiscalYearId === fyId) && subIds.has(a.subActivityId),
  );

  const filteredTxs = transactions.filter(
    (t) =>
      (!fyId || t.fiscalYearId === fyId) &&
      subIds.has(t.subActivityId) &&
      t.status !== 'DIBATALKAN' &&
      t.month <= monthLimit,
  );

  const filteredTaxes = transactionTaxes.filter(
    (tt) =>
      (!fyId || tt.fiscalYearId === fyId) &&
      subIds.has(tt.subActivityId) &&
      tt.status === 'AKTIF' &&
      tt.month <= monthLimit,
  );

  const filteredPayments = taxPayments.filter(
    (tp) =>
      (!fyId || tp.fiscalYearId === fyId) &&
      subIds.has(tp.subActivityId) &&
      tp.status === 'AKTIF' &&
      tp.month <= monthLimit,
  );

  const totalDefinitive = filteredAccounts.reduce((s, a) => s + a.definitiveAmount, 0);
  const totalRevised = filteredAccounts.reduce((s, a) => s + a.revisedAmount, 0);
  const totalActiveBudget = filteredAccounts.reduce((s, a) => s + getActivePagu(a, fiscalYear), 0);
  const totalRealization = filteredTxs
    .filter((t) => t.txKind === 'BELANJA')
    .reduce((s, t) => s + t.grossAmount, 0);
  const remainingBudget = totalActiveBudget - totalRealization;
  const absorptionPct = totalActiveBudget > 0 ? (totalRealization / totalActiveBudget) * 100 : 0;
  const totalNpdReceipts = filteredTxs
    .filter((t) => t.txKind === 'NPD_PENERIMAAN')
    .reduce((s, t) => s + t.grossAmount, 0);
  const totalOtherExpenditures = filteredTxs
    .filter((t) => t.txKind === 'PENGELUARAN_LAIN')
    .reduce((s, t) => s + t.grossAmount, 0);

  const totalTaxWithheld = filteredTaxes.reduce((s, tt) => s + tt.taxAmount, 0);
  const totalTaxPaid = filteredPayments.reduce((s, tp) => s + tp.amount, 0);
  const taxBalanceDue = totalTaxWithheld - totalTaxPaid;

  const monthlySeries = MONTH_NAMES_ID.map((name, idx) => {
    const m = idx + 1;
    const realization = filteredTxs
      .filter((t) => t.txKind === 'BELANJA' && t.month === m)
      .reduce((s, t) => s + t.grossAmount, 0);
    const taxWithheld = filteredTaxes
      .filter((tt) => tt.month === m)
      .reduce((s, tt) => s + tt.taxAmount, 0);
    const taxPaid = filteredPayments
      .filter((tp) => tp.month === m)
      .reduce((s, tp) => s + tp.amount, 0);
    return { month: m, label: name.slice(0, 3), realization, taxWithheld, taxPaid };
  });

  const warnings: DashboardSummary['warnings'] = [];
  for (const acc of filteredAccounts) {
    const pagu = getActivePagu(acc, fiscalYear);
    const real = filteredTxs
      .filter((t) => t.txKind === 'BELANJA' && t.budgetAccountId === acc.id)
      .reduce((s, t) => s + t.grossAmount, 0);
    if (pagu === 0) {
      warnings.push({
        level: 'warning',
        title: `Pagu belum diinput (${acc.code})`,
        detail: `${acc.name} memiliki pagu aktif Rp 0.`,
      });
    } else if (real > pagu) {
      warnings.push({
        level: 'danger',
        title: `Realisasi melebihi anggaran (${acc.code})`,
        detail: `${acc.name} terpakai ${((real / pagu) * 100).toFixed(1)}% dari pagu.`,
      });
    } else if (real / pagu >= 0.85) {
      warnings.push({
        level: 'warning',
        title: `Anggaran hampir habis (${acc.code})`,
        detail: `${acc.name} sudah terserap ${((real / pagu) * 100).toFixed(1)}%.`,
      });
    } else if (real === 0) {
      warnings.push({
        level: 'info',
        title: `Belum ada realisasi (${acc.code})`,
        detail: `${acc.name} belum memiliki transaksi belanja.`,
      });
    }
  }

  const pendingChanges = budgetChanges.filter(
    (c) => (!fyId || c.fiscalYearId === fyId) && c.status !== 'BERLAKU',
  );
  if (pendingChanges.length > 0) {
    warnings.push({
      level: 'warning',
      title: 'Perubahan anggaran belum disahkan',
      detail: `Terdapat ${pendingChanges.length} usulan perubahan pagu berstatus Draft/Disetujui.`,
    });
  }

  if (taxBalanceDue > 0) {
    warnings.push({
      level: 'warning',
      title: 'Saldo pajak belum disetor',
      detail: `Terdapat kewajiban penyetoran pajak sebesar Rp ${taxBalanceDue.toLocaleString('id-ID')}.`,
    });
  }

  return {
    totalDefinitive,
    totalRevised,
    totalActiveBudget,
    totalRealization,
    remainingBudget,
    absorptionPct,
    totalNpdReceipts,
    totalOtherExpenditures,
    totalTaxWithheld,
    totalTaxPaid,
    taxBalanceDue,
    activityCount: activities.filter((a) => (!fyId || a.fiscalYearId === fyId) && actIds.has(a.id)).length,
    subActivityCount: filteredSubs.length,
    accountCount: filteredAccounts.length,
    monthlySeries,
    warnings,
  };
}

export function resolveReportSignatories(params: {
  subActivity?: SubActivity;
  officials: Official[];
}) {
  const { subActivity, officials } = params;
  const kpa =
    officials.find((o) => o.id === subActivity?.paKpaOfficialId) ||
    officials.find((o) => o.officialType === 'KPA' || o.officialType === 'PA');
  const pptk =
    officials.find((o) => o.id === subActivity?.pptkOfficialId) ||
    officials.find((o) => o.officialType === 'PPTK');
  const treasurer =
    officials.find((o) => o.id === subActivity?.treasurerOfficialId && o.officialType !== 'PBPP') ||
    officials.find((o) => o.officialType === 'BPP' || o.officialType === 'BP');

  return {
    kpaName: formatOfficialName(kpa),
    kpaNip: kpa?.nip || '-',
    kpaLabel: kpa?.officialType === 'PA' ? 'Pengguna Anggaran' : 'Kuasa Pengguna Anggaran',
    pptkName: formatOfficialName(pptk),
    pptkNip: pptk?.nip || '-',
    treasurerName: formatOfficialName(treasurer),
    treasurerNip: treasurer?.nip || '-',
    treasurerLabel:
      treasurer?.officialType === 'BP'
        ? 'Bendahara Pengeluaran'
        : 'Bendahara Pengeluaran Pembantu',
  };
}

const KNOWN_PROGRAM_NAMES: Record<string, string> = {
  '5.03.01': 'PROGRAM PENUNJANG URUSAN PEMERINTAHAN DAERAH KABUPATEN/KOTA',
  '5.03.02': 'PROGRAM KEPEGAWAIAN DAERAH',
  '5.04.02': 'PROGRAM PENGEMBANGAN SUMBER DAYA MANUSIA',
};

export function buildLraReport(params: {
  filter: ReportFilter;
  organization: Organization;
  fiscalYear?: FiscalYear;
  activities: Activity[];
  subActivities: SubActivity[];
  budgetAccounts: BudgetAccount[];
  transactions: Transaction[];
}): LraReportResult {
  const { filter, organization, fiscalYear, activities, subActivities, budgetAccounts, transactions } = params;
  const fyId = filter.fiscalYearId || fiscalYear?.id || '';
  const year = fiscalYear?.year || new Date().getFullYear();

  const targetSubs = subActivities
    .filter((s) => {
      if (fyId && s.fiscalYearId !== fyId) return false;
      if (filter.activityId && s.activityId !== filter.activityId) return false;
      if (filter.subActivityId && s.id !== filter.subActivityId) return false;
      if (filter.treasurerOfficialId && s.treasurerOfficialId !== filter.treasurerOfficialId) return false;
      return true;
    })
    .sort((a, b) => a.code.localeCompare(b.code));

  const targetSubIds = new Set(targetSubs.map((s) => s.id));

  const targetAccounts = budgetAccounts
    .filter((a) => {
      if (fyId && a.fiscalYearId !== fyId) return false;
      if (!targetSubIds.has(a.subActivityId)) return false;
      if (filter.budgetAccountId && a.id !== filter.budgetAccountId) return false;
      return true;
    })
    .sort((a, b) => a.code.localeCompare(b.code));

  const spendTxs = filterTransactionsByScope(transactions, {
    fiscalYearId: fyId,
    activityId: filter.activityId,
    subActivityId: filter.subActivityId,
    treasurerOfficialId: filter.treasurerOfficialId,
  })
    .filter(isValidBudgetRealizationTx)
    .filter((t) => t.month <= filter.month);

  // Map realization by budgetAccountId
  const realByAccId = new Map<string, number>();
  for (const tx of spendTxs) {
    realByAccId.set(tx.budgetAccountId, (realByAccId.get(tx.budgetAccountId) || 0) + tx.grossAmount);
  }

  // Group into Program -> Activity -> SubActivity -> Rekening
  const progMap = new Map<
    string,
    {
      code: string;
      name: string;
      actMap: Map<
        string,
        {
          activityId: string;
          code: string;
          name: string;
          subNodes: LraSubActivityNode[];
        }
      >;
    }
  >();

  let subNo = 1;
  for (const sub of targetSubs) {
    const act = activities.find((a) => a.id === sub.activityId);
    const actCode = act?.code || sub.code.split('.').slice(0, 5).join('.');
    const actName = act?.name || `Kegiatan ${actCode}`;
    const progCode = actCode.split('.').slice(0, 3).join('.');
    const progName = KNOWN_PROGRAM_NAMES[progCode] || `PROGRAM ${progCode}`;

    const accList = targetAccounts.filter((a) => a.subActivityId === sub.id);
    if (filter.budgetAccountId && accList.length === 0) continue;

    const rekeningRows: LraRekeningRow[] = accList.map((acc) => {
      const pagu = getActivePagu(acc, fiscalYear);
      const realisasi = realByAccId.get(acc.id) || 0;
      const sisa = pagu - realisasi;
      const pct = pagu > 0 ? (realisasi / pagu) * 100 : 0;
      return {
        accountId: acc.id,
        code: acc.code,
        name: acc.name,
        pagu,
        realisasi,
        sisa,
        pct,
      };
    });

    const subPagu = rekeningRows.reduce((s, r) => s + r.pagu, 0);
    const subReal = rekeningRows.reduce((s, r) => s + r.realisasi, 0);
    const subSisa = subPagu - subReal;
    const subPct = subPagu > 0 ? (subReal / subPagu) * 100 : 0;

    const subNode: LraSubActivityNode = {
      no: subNo++,
      subActivityId: sub.id,
      code: sub.code,
      name: sub.name,
      pagu: subPagu,
      realisasi: subReal,
      sisa: subSisa,
      pct: subPct,
      rekeningRows,
    };

    if (!progMap.has(progCode)) {
      progMap.set(progCode, {
        code: progCode,
        name: progName,
        actMap: new Map(),
      });
    }
    const progEntry = progMap.get(progCode)!;
    const actKey = act?.id || actCode;
    if (!progEntry.actMap.has(actKey)) {
      progEntry.actMap.set(actKey, {
        activityId: act?.id || actCode,
        code: actCode,
        name: actName,
        subNodes: [],
      });
    }
    progEntry.actMap.get(actKey)!.subNodes.push(subNode);
  }

  const programs: LraProgramNode[] = Array.from(progMap.values())
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((p) => {
      const activityNodes: LraActivityNode[] = Array.from(p.actMap.values())
        .sort((a, b) => a.code.localeCompare(b.code))
        .map((act) => {
          const actPagu = act.subNodes.reduce((s, sub) => s + sub.pagu, 0);
          const actReal = act.subNodes.reduce((s, sub) => s + sub.realisasi, 0);
          const actSisa = actPagu - actReal;
          const actPct = actPagu > 0 ? (actReal / actPagu) * 100 : 0;
          return {
            activityId: act.activityId,
            code: act.code,
            name: act.name,
            pagu: actPagu,
            realisasi: actReal,
            sisa: actSisa,
            pct: actPct,
            subActivities: act.subNodes,
          };
        });

      const progPagu = activityNodes.reduce((s, a) => s + a.pagu, 0);
      const progReal = activityNodes.reduce((s, a) => s + a.realisasi, 0);
      const progSisa = progPagu - progReal;
      const progPct = progPagu > 0 ? (progReal / progPagu) * 100 : 0;

      return {
        code: p.code,
        name: p.name,
        pagu: progPagu,
        realisasi: progReal,
        sisa: progSisa,
        pct: progPct,
        activities: activityNodes,
      };
    });

  const totalPagu = programs.reduce((s, p) => s + p.pagu, 0);
  const totalRealisasi = programs.reduce((s, p) => s + p.realisasi, 0);
  const totalSisa = totalPagu - totalRealisasi;
  const totalPct = totalPagu > 0 ? (totalRealisasi / totalPagu) * 100 : 0;

  const skpdClean = organization.skpdName.replace(/ KABUPATEN CILACAP$/i, '').trim();
  const skpdCode = (organization.skpdCode || '5.03.5.04.0.00.01.0000').trim();
  const regencyUpper = (organization.regencyName || 'KAB. CILACAP')
    .replace(/^PEMERINTAH\s+/i, '')
    .replace(/KABUPATEN\s+/i, 'KAB. ')
    .toUpperCase();

  const monthIdx = Math.max(1, Math.min(12, filter.month || 1));
  const lastDay = new Date(year, monthIdx, 0).getDate();
  const monthName = MONTH_NAMES_ID[monthIdx - 1] || 'Desember';

  return {
    programs,
    totalPagu,
    totalRealisasi,
    totalSisa,
    totalPct,
    skpdLine: `${skpdCode} - ${skpdClean}`,
    skpdUpper: skpdClean.toUpperCase(),
    regencyUpper,
    periodRangeLabel: `periode 1 Januari ${year} - ${lastDay} ${monthName} ${year}`,
  };
}

export function formatReportPeriodTitle(month: number, year: number): string {
  return `${MONTH_NAMES_ID[month - 1] || 'Agustus'} ${year}`;
}

export function formatShortDateForReport(date: string): string {
  return formatDateId(date);
}
