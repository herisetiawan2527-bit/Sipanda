export type UserRole = 'ADMIN' | 'PA_KPA' | 'PPTK' | 'BP' | 'BPP' | 'PBPP';

export type OfficialType = 'PA' | 'KPA' | 'PPTK' | 'BP' | 'BPP' | 'PBPP';

export type BudgetVersionType = 'DEFINITIF' | 'PERUBAHAN';
export type BudgetChangeStatus = 'DRAFT' | 'DISETUJUI' | 'BERLAKU';

export type TxKind = 'NPD_PENERIMAAN' | 'BELANJA' | 'PENERIMAAN_LAIN' | 'PENGELUARAN_LAIN';
export type PaymentMethod = 'LS_GAJI' | 'LS_BARANG_JASA' | 'UP' | 'GU' | 'TU' | 'NON_BELANJA';
export type TxStatus = 'AKTIF' | 'DIKOREKSI' | 'DIBATALKAN' | 'DIKUNCI';

export type TaxCalculationMethod = 'PERCENT_BRUTO' | 'PERCENT_DPP' | 'FIXED' | 'MANUAL';
export type TaxPaymentStatus = 'BELUM_DISETOR' | 'SEBAGIAN_DISETOR' | 'SUDAH_DISETOR';

export interface PdfMarginConfig {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export type PdfFontFamily = 'helvetica' | 'times' | 'courier';

export interface PdfFontConfig {
  fontFamily: PdfFontFamily;
  fontSize: number;
  receiptWidthMm?: number;
  receiptHeightMm?: number;
  showGoodsReceiverSignature?: boolean;
  showRecipientSignature?: boolean;
}

export type NpdResetMode = 'MONTHLY' | 'YEARLY';

export interface Organization {
  id: string;
  regencyName: string;
  skpdCode: string;
  skpdName: string;
  skpdShortName: string;
  currency: string;
  citySignature: string;
  bkuFormatPattern: string;
  bkuPrefixCode: string;
  bkuResetMode?: NpdResetMode;
  bkuStartSeq?: number;
  npdFormatPattern?: string;
  npdPrefixCode?: string;
  npdResetMode?: NpdResetMode;
  npdStartSeq?: number;
  kopShowLogo?: boolean;
  kopLogoDataUrl?: string;
  kopLine1?: string;
  kopLine2?: string;
  kopAddress?: string;
  kopContact?: string;
  reportFooterNote: string;
  updatedAt: string;
}

export interface FiscalYear {
  id: string;
  year: number;
  label: string;
  isActive: boolean;
  activeBudgetVersion: BudgetVersionType;
  isClosed: boolean;
}

export interface Activity {
  id: string;
  fiscalYearId: string;
  code: string;
  name: string;
  paKpaOfficialId: string;
  paKpaUid: string;
  isActive: boolean;
}

export interface SubActivity {
  id: string;
  fiscalYearId: string;
  activityId: string;
  code: string;
  name: string;
  paKpaOfficialId: string;
  pptkOfficialId: string;
  treasurerOfficialId: string;
  pbppOfficialIds?: string[];
  paKpaUid: string;
  pptkUid: string;
  treasurerUid: string;
  pbppUids?: string[];
  isActive: boolean;
}

export interface BudgetAccount {
  id: string;
  fiscalYearId: string;
  activityId: string;
  subActivityId: string;
  code: string;
  name: string;
  expenseType: string;
  fundingSource: string;
  definitiveAmount: number;
  revisedAmount: number;
  activeAmount: number;
  paKpaUid: string;
  pptkUid: string;
  treasurerUid: string;
  isActive: boolean;
}

export interface BudgetVersion {
  id: string;
  fiscalYearId: string;
  versionType: BudgetVersionType;
  name: string;
  effectiveDate: string;
  docNumber: string;
  status: BudgetChangeStatus;
}

export interface BudgetChange {
  id: string;
  fiscalYearId: string;
  subActivityId: string;
  budgetAccountId: string;
  versionId: string;
  previousAmount: number;
  newAmount: number;
  difference: number;
  reason: string;
  effectiveDate: string;
  docNumber: string;
  status: BudgetChangeStatus;
  changedByUid: string;
  changedByName: string;
  createdAt: string;
}

export interface Official {
  id: string;
  fiscalYearId: string;
  fullName: string;
  frontTitle: string;
  backTitle: string;
  nip: string;
  skpd: string;
  position: string;
  officialType: OfficialType;
  isActive: boolean;
}

export interface Assignment {
  id: string;
  fiscalYearId: string;
  activityId: string;
  subActivityId: string;
  paKpaOfficialId: string;
  pptkOfficialId: string;
  treasurerOfficialId: string;
  pbppOfficialIds?: string[];
  effectiveDate: string;
  isActive: boolean;
  notes: string;
}

export interface UserAccount {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  officialId: string;
  isActive: boolean;
}

export interface UserInvite {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  officialId: string;
  isActive: boolean;
}

export interface RolePermissionConfig {
  id: UserRole;
  label: string;
  description: string;
  allowedMenus: NavSectionId[];
  updatedAt: string;
}

export interface TaxType {
  id: string;
  taxCode: string;
  taxName: string;
  status: 'AKTIF' | 'NONAKTIF';
  defaultRate: number;
  calculationMethod: TaxCalculationMethod;
  taxBase: string;
  effectiveStartDate: string;
  effectiveEndDate: string;
  description: string;
}

export interface TaxRate {
  id: string;
  taxTypeId: string;
  rate: number;
  calculationMethod: TaxCalculationMethod;
  taxBase: string;
  effectiveStartDate: string;
  effectiveEndDate: string;
  isActive: boolean;
  notes: string;
}

export interface Transaction {
  id: string;
  fiscalYearId: string;
  txKind: TxKind;
  txDate: string;
  month: number;
  txNumber: string;
  bkuNumber: string;
  proofNumber: string;
  spjNumber: string;
  activityId: string;
  subActivityId: string;
  budgetAccountId: string;
  treasurerOfficialId: string;
  paKpaUid: string;
  pptkUid: string;
  treasurerUid: string;
  viewerUids: string[];
  description: string;
  recipientName: string;
  paymentMethod: PaymentMethod;
  expenseCategory: string;
  grossAmount: number;
  totalTaxAmount: number;
  netAmount: number;
  notes: string;
  supportingDocName: string;
  status: TxStatus;
  reversedFromId: string;
  correctionReason: string;
  createdByUid: string;
}

export interface TransactionTax {
  id: string;
  fiscalYearId: string;
  transactionId: string;
  subActivityId: string;
  treasurerOfficialId: string;
  paKpaUid: string;
  pptkUid: string;
  treasurerUid: string;
  viewerUids: string[];
  taxTypeId: string;
  taxCode: string;
  taxName: string;
  taxBaseAmount: number;
  rate: number;
  taxAmount: number;
  withholdingDate: string;
  month: number;
  withholdingReference: string;
  paidAmount: number;
  remainingAmount: number;
  paymentStatus: TaxPaymentStatus;
  description: string;
  status: 'AKTIF' | 'DIBATALKAN';
}

export interface TaxPayment {
  id: string;
  fiscalYearId: string;
  subActivityId: string;
  treasurerOfficialId: string;
  paKpaUid: string;
  pptkUid: string;
  treasurerUid: string;
  viewerUids: string[];
  paymentDate: string;
  month: number;
  paymentReference: string;
  taxTypeId: string;
  taxCode: string;
  taxName: string;
  amount: number;
  ntpn: string;
  description: string;
  proofFileName: string;
  status: 'AKTIF' | 'DIBATALKAN';
}

export interface TaxPaymentAllocation {
  id: string;
  fiscalYearId: string;
  taxPaymentId: string;
  transactionTaxId: string;
  allocatedAmount: number;
  treasurerUid: string;
  viewerUids: string[];
}

export interface CashAccount {
  id: string;
  fiscalYearId: string;
  subActivityId: string;
  treasurerOfficialId: string;
  treasurerUid: string;
  cashOnHand: number;
  bankBalance: number;
  openingBalance: number;
  notes: string;
}

export interface AuditLog {
  id: string;
  fiscalYearId: string;
  entityType: string;
  entityId: string;
  action: string;
  actorUid: string;
  actorName: string;
  actorRole: string;
  reason: string;
  beforeSummary: string;
  afterSummary: string;
  timestamp: string;
}

export interface ReportFilter {
  fiscalYearId: string;
  month: number;
  activityId: string;
  subActivityId: string;
  treasurerOfficialId: string;
  budgetAccountId: string;
}

export type NavSectionId =
  | 'dashboard'
  | 'skpd-identity'
  | 'fiscal-years'
  | 'activities'
  | 'sub-activities'
  | 'budget-accounts'
  | 'budget-import'
  | 'budget-definitive'
  | 'budget-changes'
  | 'officials'
  | 'officials-pakpa'
  | 'officials-pptk'
  | 'officials-bp'
  | 'officials-bpp'
  | 'officials-pbpp'
  | 'users-management'
  | 'assignments'
  | 'tx-npd'
  | 'tx-npd-list'
  | 'tx-expense'
  | 'tx-expense-list'
  | 'tx-tax-withholding'
  | 'tx-tax-payment'
  | 'tx-other'
  | 'tx-list'
  | 'tx-correction'
  | 'report-bku'
  | 'report-rincian-objek'
  | 'report-spj-fungsional'
  | 'report-buku-pajak'
  | 'report-lra'
  | 'report-rekap-anggaran'
  | 'report-rekap-kegiatan'
  | 'report-rekap-sub-kegiatan'
  | 'monitoring-anggaran'
  | 'monitoring-realisasi'
  | 'monitoring-sisa-pagu'
  | 'monitoring-bendahara'
  | 'monitoring-pajak'
  | 'settings-tax'
  | 'settings-rbac'
  | 'settings-bku'
  | 'settings-npd'
  | 'settings-report'
  | 'settings-audit'
  | 'settings-backup';
