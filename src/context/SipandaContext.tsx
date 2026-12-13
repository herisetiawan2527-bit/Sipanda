import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { deleteApp, initializeApp } from 'firebase/app';
import {
  User,
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth, db, googleProvider, handleFirestoreError, OperationType, testConnection } from '../firebase';
import {
  Activity,
  Assignment,
  AuditLog,
  BudgetAccount,
  BudgetChange,
  BudgetVersion,
  CashAccount,
  FiscalYear,
  NavSectionId,
  Official,
  Organization,
  RolePermissionConfig,
  SubActivity,
  TaxPayment,
  TaxPaymentAllocation,
  TaxRate,
  TaxType,
  Transaction,
  TransactionTax,
  UserAccount,
  UserInvite,
  UserRole,
} from '../types';
import { buildSeedDataset } from '../data/seedData';
import { getAllowedMenusForRole } from '../data/rolePermissions';
import {
  budgetCodesMatch,
  canonicalizeBudgetCode,
  canonicalizeBudgetName,
  formatOfficialName,
  makeDocId,
  parseNpdLinkNotes,
  stripBudgetCodePunctuation,
} from '../utils/formatters';
import { ImportedBudgetRow, ImportBudgetType } from '../utils/excelUtils';
import {
  DEFAULT_NIP_PASSWORD,
  extractNipFromAuthEmail,
  nipToAuthEmail,
  normalizeNip,
  toFirebaseNipPassword,
} from '../utils/nipAuth';

const BOOTSTRAP_ADMIN_EMAIL = 'herisetiawan2527@gmail.com';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
}

export interface ResetDataOptions {
  scope: 'TX_ONLY' | 'ALL_DATA';
  fiscalYearScope: 'SELECTED' | 'ALL';
  includeOfficials?: boolean;
}

export interface DuplicateBudgetStats {
  duplicateActivities: number;
  duplicateSubActivities: number;
  duplicateBudgetAccounts: number;
  totalDuplicateDocs: number;
}

const normalizeBudgetCode = (code: string): string => canonicalizeBudgetCode(code);

function resolveBudgetDeduplication(params: {
  fyActs: Activity[];
  fySubs: SubActivity[];
  fyAccs: BudgetAccount[];
  fyTxs: Transaction[];
}) {
  const { fyActs, fySubs, fyAccs, fyTxs } = params;

  const subCountByAct = new Map<string, number>();
  fySubs.forEach((s) => subCountByAct.set(s.activityId, (subCountByAct.get(s.activityId) || 0) + 1));

  const accCountBySub = new Map<string, number>();
  fyAccs.forEach((b) => accCountBySub.set(b.subActivityId, (accCountBySub.get(b.subActivityId) || 0) + 1));

  const txCountByAct = new Map<string, number>();
  const txCountBySub = new Map<string, number>();
  const txCountByAcc = new Map<string, number>();
  fyTxs.forEach((t) => {
    if (t.activityId) txCountByAct.set(t.activityId, (txCountByAct.get(t.activityId) || 0) + 1);
    if (t.subActivityId) txCountBySub.set(t.subActivityId, (txCountBySub.get(t.subActivityId) || 0) + 1);
    if (t.budgetAccountId) txCountByAcc.set(t.budgetAccountId, (txCountByAcc.get(t.budgetAccountId) || 0) + 1);
  });

  // 1. Activities: deduplicate by canonical code, stripped code, or canonical name
  const sortedActs = [...fyActs].sort((a, b) => {
    const aTx = txCountByAct.get(a.id) || 0;
    const bTx = txCountByAct.get(b.id) || 0;
    if (bTx !== aTx) return bTx - aTx;
    const aSubs = subCountByAct.get(a.id) || 0;
    const bSubs = subCountByAct.get(b.id) || 0;
    if (bSubs !== aSubs) return bSubs - aSubs;
    const aSeed = a.id.startsWith('act_5_') ? 0 : 1;
    const bSeed = b.id.startsWith('act_5_') ? 0 : 1;
    return aSeed - bSeed || a.id.localeCompare(b.id);
  });

  const actByLookup = new Map<string, Activity>();
  const actMap = new Map<string, Activity>();
  const actAliasMap = new Map<string, string>();
  const dupActIds: string[] = [];

  for (const act of sortedActs) {
    const codeKey = canonicalizeBudgetCode(act.code);
    const stripKey = stripBudgetCodePunctuation(act.code);
    const nameKey = canonicalizeBudgetName(act.name);

    const canonical =
      (codeKey && actByLookup.get(`CODE:${codeKey}`)) ||
      (stripKey.length >= 5 && actByLookup.get(`STRIP:${stripKey}`)) ||
      (nameKey && actByLookup.get(`NAME:${nameKey}`)) ||
      undefined;

    if (!canonical) {
      actMap.set(act.id, act);
      actAliasMap.set(act.id, act.id);
      if (codeKey) actByLookup.set(`CODE:${codeKey}`, act);
      if (stripKey.length >= 5) actByLookup.set(`STRIP:${stripKey}`, act);
      if (nameKey) actByLookup.set(`NAME:${nameKey}`, act);
    } else {
      const currentCanonical = actMap.get(canonical.id) || canonical;
      actAliasMap.set(act.id, currentCanonical.id);
      dupActIds.push(act.id);
      const merged: Activity = {
        ...currentCanonical,
        paKpaOfficialId: currentCanonical.paKpaOfficialId || act.paKpaOfficialId,
        paKpaUid: currentCanonical.paKpaUid || act.paKpaUid,
      };
      actMap.set(currentCanonical.id, merged);
      if (codeKey && !actByLookup.has(`CODE:${codeKey}`)) actByLookup.set(`CODE:${codeKey}`, merged);
      if (stripKey.length >= 5 && !actByLookup.has(`STRIP:${stripKey}`)) actByLookup.set(`STRIP:${stripKey}`, merged);
      if (nameKey && !actByLookup.has(`NAME:${nameKey}`)) actByLookup.set(`NAME:${nameKey}`, merged);
    }
  }

  // 2. SubActivities: deduplicate by canonical code, stripped code, or canonical name
  const sortedSubs = [...fySubs].sort((a, b) => {
    const aTx = txCountBySub.get(a.id) || 0;
    const bTx = txCountBySub.get(b.id) || 0;
    if (bTx !== aTx) return bTx - aTx;
    const aAcc = accCountBySub.get(a.id) || 0;
    const bAcc = accCountBySub.get(b.id) || 0;
    if (bAcc !== aAcc) return bAcc - aAcc;
    const aAssigned = (a.treasurerOfficialId ? 1 : 0) + (a.pptkOfficialId ? 1 : 0) + (a.paKpaOfficialId ? 1 : 0);
    const bAssigned = (b.treasurerOfficialId ? 1 : 0) + (b.pptkOfficialId ? 1 : 0) + (b.paKpaOfficialId ? 1 : 0);
    if (bAssigned !== aAssigned) return bAssigned - aAssigned;
    const aSeed = a.id.startsWith('sub_') ? 0 : 1;
    const bSeed = b.id.startsWith('sub_') ? 0 : 1;
    return aSeed - bSeed || a.id.localeCompare(b.id);
  });

  const subByLookup = new Map<string, SubActivity>();
  const subMap = new Map<string, SubActivity>();
  const subAliasMap = new Map<string, string>();
  const dupSubIds: string[] = [];

  for (const sub of sortedSubs) {
    const canonicalActId = actAliasMap.get(sub.activityId) || sub.activityId;
    const codeKey = canonicalizeBudgetCode(sub.code);
    const stripKey = stripBudgetCodePunctuation(sub.code);
    const nameKey = canonicalizeBudgetName(sub.name);

    const canonical =
      (codeKey && subByLookup.get(`CODE:${codeKey}`)) ||
      (stripKey.length >= 5 && subByLookup.get(`STRIP:${stripKey}`)) ||
      (nameKey && subByLookup.get(`ACTNAME:${canonicalActId}||${nameKey}`)) ||
      (nameKey && subByLookup.get(`NAME:${nameKey}`)) ||
      undefined;

    if (!canonical) {
      const cleanSub = canonicalActId !== sub.activityId ? { ...sub, activityId: canonicalActId } : sub;
      subMap.set(sub.id, cleanSub);
      subAliasMap.set(sub.id, sub.id);
      if (codeKey) subByLookup.set(`CODE:${codeKey}`, cleanSub);
      if (stripKey.length >= 5) subByLookup.set(`STRIP:${stripKey}`, cleanSub);
      if (nameKey) {
        subByLookup.set(`ACTNAME:${canonicalActId}||${nameKey}`, cleanSub);
        if (!subByLookup.has(`NAME:${nameKey}`)) subByLookup.set(`NAME:${nameKey}`, cleanSub);
      }
    } else {
      const currentCanonical = subMap.get(canonical.id) || canonical;
      subAliasMap.set(sub.id, currentCanonical.id);
      dupSubIds.push(sub.id);
      const merged: SubActivity = {
        ...currentCanonical,
        paKpaOfficialId: currentCanonical.paKpaOfficialId || sub.paKpaOfficialId,
        pptkOfficialId: currentCanonical.pptkOfficialId || sub.pptkOfficialId,
        treasurerOfficialId: currentCanonical.treasurerOfficialId || sub.treasurerOfficialId,
        paKpaUid: currentCanonical.paKpaUid || sub.paKpaUid,
        pptkUid: currentCanonical.pptkUid || sub.pptkUid,
        treasurerUid: currentCanonical.treasurerUid || sub.treasurerUid,
        pbppOfficialIds: Array.from(
          new Set([
            ...(currentCanonical.pbppOfficialIds || []),
            ...(sub.pbppOfficialIds || []),
          ]),
        ).slice(0, 20),
        pbppUids: Array.from(
          new Set([
            ...(currentCanonical.pbppUids || []),
            ...(sub.pbppUids || []),
          ]),
        ).slice(0, 20),
      };
      subMap.set(currentCanonical.id, merged);
      if (codeKey && !subByLookup.has(`CODE:${codeKey}`)) subByLookup.set(`CODE:${codeKey}`, merged);
      if (stripKey.length >= 5 && !subByLookup.has(`STRIP:${stripKey}`)) subByLookup.set(`STRIP:${stripKey}`, merged);
      if (nameKey && !subByLookup.has(`ACTNAME:${canonicalActId}||${nameKey}`)) {
        subByLookup.set(`ACTNAME:${canonicalActId}||${nameKey}`, merged);
      }
    }
  }

  // 3. BudgetAccounts: deduplicate within canonicalSubId by canonical code, stripped code, or canonical name
  const sortedAccs = [...fyAccs].sort((a, b) => {
    const aTx = txCountByAcc.get(a.id) || 0;
    const bTx = txCountByAcc.get(b.id) || 0;
    if (bTx !== aTx) return bTx - aTx;
    const aHasPagu = a.activeAmount > 0 || a.definitiveAmount > 0 || a.revisedAmount > 0 ? 0 : 2;
    const bHasPagu = b.activeAmount > 0 || b.definitiveAmount > 0 || b.revisedAmount > 0 ? 0 : 2;
    if (aHasPagu !== bHasPagu) return aHasPagu - bHasPagu;
    const aSeed = a.id.startsWith('acc_') ? 0 : 1;
    const bSeed = b.id.startsWith('acc_') ? 0 : 1;
    return aSeed - bSeed || a.id.localeCompare(b.id);
  });

  const accByLookup = new Map<string, BudgetAccount>();
  const accMap = new Map<string, BudgetAccount>();
  const accAliasMap = new Map<string, string>();
  const dupAccIds: string[] = [];

  for (const acc of sortedAccs) {
    const canonicalSubId = subAliasMap.get(acc.subActivityId) || acc.subActivityId;
    const canonicalSub = subMap.get(canonicalSubId);
    const canonicalActId = canonicalSub?.activityId || actAliasMap.get(acc.activityId) || acc.activityId;
    const codeKey = canonicalizeBudgetCode(acc.code);
    const stripKey = stripBudgetCodePunctuation(acc.code);
    const nameKey = canonicalizeBudgetName(acc.name);

    const canonical =
      (codeKey && accByLookup.get(`${canonicalSubId}||CODE:${codeKey}`)) ||
      (stripKey.length >= 5 && accByLookup.get(`${canonicalSubId}||STRIP:${stripKey}`)) ||
      (nameKey && accByLookup.get(`${canonicalSubId}||NAME:${nameKey}`)) ||
      undefined;

    if (!canonical) {
      const cleanAcc: BudgetAccount = {
        ...acc,
        activityId: canonicalActId,
        subActivityId: canonicalSubId,
      };
      accMap.set(acc.id, cleanAcc);
      accAliasMap.set(acc.id, acc.id);
      if (codeKey) accByLookup.set(`${canonicalSubId}||CODE:${codeKey}`, cleanAcc);
      if (stripKey.length >= 5) accByLookup.set(`${canonicalSubId}||STRIP:${stripKey}`, cleanAcc);
      if (nameKey) accByLookup.set(`${canonicalSubId}||NAME:${nameKey}`, cleanAcc);
    } else {
      const currentCanonical = accMap.get(canonical.id) || canonical;
      accAliasMap.set(acc.id, currentCanonical.id);
      dupAccIds.push(acc.id);
      const merged: BudgetAccount = {
        ...currentCanonical,
        definitiveAmount: currentCanonical.definitiveAmount || acc.definitiveAmount,
        revisedAmount: currentCanonical.revisedAmount || acc.revisedAmount,
        activeAmount: currentCanonical.activeAmount || acc.activeAmount,
        paKpaUid: currentCanonical.paKpaUid || acc.paKpaUid,
        pptkUid: currentCanonical.pptkUid || acc.pptkUid,
        treasurerUid: currentCanonical.treasurerUid || acc.treasurerUid,
      };
      accMap.set(currentCanonical.id, merged);
      if (codeKey && !accByLookup.has(`${canonicalSubId}||CODE:${codeKey}`)) {
        accByLookup.set(`${canonicalSubId}||CODE:${codeKey}`, merged);
      }
      if (stripKey.length >= 5 && !accByLookup.has(`${canonicalSubId}||STRIP:${stripKey}`)) {
        accByLookup.set(`${canonicalSubId}||STRIP:${stripKey}`, merged);
      }
      if (nameKey && !accByLookup.has(`${canonicalSubId}||NAME:${nameKey}`)) {
        accByLookup.set(`${canonicalSubId}||NAME:${nameKey}`, merged);
      }
    }
  }

  return {
    dedupedActivities: Array.from(actMap.values()),
    dedupedSubActivities: Array.from(subMap.values()),
    dedupedBudgetAccounts: Array.from(accMap.values()),
    actAliasMap,
    subAliasMap,
    accAliasMap,
    dupActIds,
    dupSubIds,
    dupAccIds,
  };
}

interface SipandaContextValue {
  firebaseUser: User | null;
  userAccount: UserAccount | null;
  effectiveRole: UserRole;
  previewRole: UserRole | null;
  setPreviewRole: (role: UserRole | null) => void;
  previewOfficialId: string | null;
  setPreviewOfficialId: (id: string | null) => void;
  authLoading: boolean;
  dataLoading: boolean;
  loginWithGoogle: () => Promise<void>;
  loginWithNip: (nip: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;

  // Data collections
  organizations: Organization[];
  organization: Organization;
  fiscalYears: FiscalYear[];
  selectedFiscalYearId: string;
  setSelectedFiscalYearId: (id: string) => void;
  activeFiscalYear?: FiscalYear;
  activities: Activity[];
  subActivities: SubActivity[];
  budgetAccounts: BudgetAccount[];
  budgetVersions: BudgetVersion[];
  budgetChanges: BudgetChange[];
  officials: Official[];
  assignments: Assignment[];
  users: UserAccount[];
  userInvites: UserInvite[];
  rolePermissions: RolePermissionConfig[];
  allowedMenusForEffectiveRole: NavSectionId[];
  taxTypes: TaxType[];
  taxRates: TaxRate[];
  transactions: Transaction[];
  transactionTaxes: TransactionTax[];
  taxPayments: TaxPayment[];
  taxPaymentAllocations: TaxPaymentAllocation[];
  cashAccounts: CashAccount[];
  auditLogs: AuditLog[];

  // Scoped datasets based on effectiveRole & assignments
  scopedActivities: Activity[];
  scopedSubActivities: SubActivity[];
  scopedBudgetAccounts: BudgetAccount[];
  scopedTransactions: Transaction[];
  scopedTransactionTaxes: TransactionTax[];
  scopedTaxPayments: TaxPayment[];
  duplicateBudgetStats: DuplicateBudgetStats;

  // Toast notifications
  toasts: ToastMessage[];
  pushToast: (type: ToastMessage['type'], text: string) => void;
  dismissToast: (id: string) => void;

  // Mutations
  saveOrganization: (org: Organization) => Promise<void>;
  saveFiscalYear: (fy: FiscalYear, isNew?: boolean) => Promise<void>;
  setActiveFiscalYear: (fyId: string) => Promise<void>;
  saveActivity: (act: Activity, isNew?: boolean) => Promise<void>;
  saveSubActivity: (sub: SubActivity, isNew?: boolean) => Promise<void>;
  saveBudgetAccount: (acc: BudgetAccount, isNew?: boolean) => Promise<void>;
  cleanupDuplicateBudgetData: () => Promise<number>;
  importBudgetRows: (
    rows: ImportedBudgetRow[],
    mode: 'ADD_ONLY' | 'UPSERT',
    fiscalYearId: string,
    budgetType?: ImportBudgetType,
    changeMeta?: {
      docNumber?: string;
      effectiveDate?: string;
      reason?: string;
      status?: 'DRAFT' | 'DISETUJUI' | 'BERLAKU';
    },
  ) => Promise<number>;
  saveBudgetChange: (params: {
    budgetAccount: BudgetAccount;
    newAmount: number;
    reason: string;
    effectiveDate: string;
    docNumber: string;
    status: 'DRAFT' | 'DISETUJUI' | 'BERLAKU';
  }) => Promise<void>;
  updateBudgetChangeStatus: (change: BudgetChange, nextStatus: 'DRAFT' | 'DISETUJUI' | 'BERLAKU') => Promise<void>;
  saveOfficial: (official: Official, isNew?: boolean) => Promise<void>;
  saveAssignment: (assignment: Assignment) => Promise<void>;
  saveActivityPbppAssignment: (params: {
    activityId: string;
    fiscalYearId: string;
    pbppOfficialIds: string[];
    effectiveDate: string;
    notes: string;
    excludeSubActivityId?: string;
  }) => Promise<number>;
  saveUserAccount: (user: UserAccount) => Promise<void>;
  saveUserInvite: (invite: UserInvite, isNew?: boolean) => Promise<void>;
  deleteUserInvite: (id: string) => Promise<void>;
  provisionNipUserAccount: (params: {
    nip: string;
    displayName: string;
    role: UserRole;
    officialId?: string;
    password?: string;
  }) => Promise<boolean>;
  bulkProvisionBpBppNipAccounts: (password?: string) => Promise<number>;
  saveRolePermission: (config: RolePermissionConfig) => Promise<void>;
  saveTaxType: (taxType: TaxType, isNew?: boolean) => Promise<void>;
  saveTaxRate: (rate: TaxRate, isNew?: boolean) => Promise<void>;
  saveTransactionWithTaxes: (params: {
    tx: Omit<Transaction, 'id' | 'paKpaUid' | 'pptkUid' | 'treasurerUid' | 'viewerUids' | 'createdByUid'> & { id?: string };
    taxes: {
      taxTypeId: string;
      taxCode: string;
      taxName: string;
      taxBaseAmount: number;
      rate: number;
      taxAmount: number;
      withholdingDate: string;
      withholdingReference: string;
      description: string;
    }[];
  }) => Promise<string>;
  updateNpdTransaction: (params: {
    tx: Transaction;
    txDate: string;
    txNumber: string;
    budgetAccountId: string;
    paymentMethod: Transaction['paymentMethod'];
    description: string;
    recipientName: string;
    grossAmount: number;
    notes: string;
    supportingDocName: string;
  }) => Promise<boolean>;
  updateExpenseTransactionWithTaxes: (params: {
    tx: Transaction;
    txDate: string;
    txNumber: string;
    proofNumber: string;
    spjNumber: string;
    budgetAccountId: string;
    paymentMethod: Transaction['paymentMethod'];
    expenseCategory: string;
    recipientName: string;
    description: string;
    grossAmount: number;
    notes: string;
    supportingDocName: string;
    taxes: {
      id?: string;
      taxTypeId: string;
      taxCode: string;
      taxName: string;
      taxBaseAmount: number;
      rate: number;
      taxAmount: number;
      withholdingDate: string;
      withholdingReference: string;
      description: string;
    }[];
  }) => Promise<boolean>;
  updateTransactionTax: (params: {
    tax: TransactionTax;
    taxTypeId: string;
    taxCode: string;
    taxName: string;
    taxBaseAmount: number;
    rate: number;
    taxAmount: number;
    withholdingDate: string;
    withholdingReference: string;
    description: string;
  }) => Promise<boolean>;
  updateTaxPayment: (params: {
    payment: TaxPayment;
    paymentDate: string;
    paymentReference: string;
    ntpn: string;
    description: string;
    proofFileName: string;
  }) => Promise<boolean>;
  correctOrCancelTransaction: (params: {
    tx: Transaction;
    action: 'EDIT' | 'CANCEL' | 'REVERSE' | 'LOCK' | 'UNLOCK';
    updatedFields?: Partial<Transaction>;
    reason: string;
  }) => Promise<void>;
  saveTaxPaymentWithAllocations: (params: {
    paymentDate: string;
    taxType: TaxType;
    subActivityId: string;
    paymentReference: string;
    ntpn: string;
    description: string;
    proofFileName: string;
    allocations: { transactionTax: TransactionTax; allocatedAmount: number }[];
  }) => Promise<void>;
  deleteTransaction: (tx: Transaction) => Promise<boolean>;
  deleteTransactionTax: (tt: TransactionTax) => Promise<boolean>;
  deleteTaxPayment: (payment: TaxPayment) => Promise<boolean>;
  saveCashAccount: (cash: CashAccount) => Promise<void>;
  syncInitialDatabase: () => Promise<void>;
  resetDemoData: () => Promise<void>;
  resetApplicationData: (options: ResetDataOptions) => Promise<number>;
  restoreBackupData: (payload: Record<string, any[]>) => Promise<void>;
}

const SipandaContext = createContext<SipandaContextValue | null>(null);

const DEFAULT_ORG: Organization = {
  id: 'org_bkpsdm_cilacap',
  regencyName: 'KABUPATEN CILACAP',
  skpdCode: '503504000010000',
  skpdName: 'BADAN KEPEGAWAIAN DAN PENGEMBANGAN SUMBER DAYA MANUSIA KABUPATEN CILACAP',
  skpdShortName: 'BKPSDM',
  currency: 'IDR',
  citySignature: 'Cilacap',
  bkuFormatPattern: '{seq}/{prefix}/BP-GU/{month}/{year}',
  bkuPrefixCode: '4.05.1.1',
  bkuResetMode: 'YEARLY',
  bkuStartSeq: 1,
  npdFormatPattern: 'NPD/{month}/{year}/{seq}',
  npdPrefixCode: '4.05.1.1',
  npdResetMode: 'MONTHLY',
  npdStartSeq: 1,
  kopShowLogo: true,
  kopLogoDataUrl: '',
  kopLine1: 'PEMERINTAH KABUPATEN CILACAP',
  kopLine2: 'BADAN KEPEGAWAIAN DAN PENGEMBANGAN SUMBER DAYA MANUSIA',
  kopAddress: 'Jalan Jenderal Sudirman Nomor 123 Cilacap',
  kopContact: '',
  reportFooterNote: 'Dokumen dicetak melalui SIPANDA BKPSDM Kabupaten Cilacap',
  updatedAt: new Date().toISOString(),
};

export const SipandaProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userAccount, setUserAccount] = useState<UserAccount | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [dataLoading, setDataLoading] = useState(false);

  const [previewRole, setPreviewRole] = useState<UserRole | null>(null);
  const [previewOfficialId, setPreviewOfficialId] = useState<string | null>(null);

  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [fiscalYears, setFiscalYears] = useState<FiscalYear[]>([]);
  const [selectedFiscalYearId, setSelectedFiscalYearIdState] = useState<string>(() => {
    try {
      return localStorage.getItem('sipanda_selected_fy_id') || '';
    } catch {
      return '';
    }
  });
  const setSelectedFiscalYearId = useCallback((fyId: string) => {
    setSelectedFiscalYearIdState(fyId);
    try {
      if (fyId) localStorage.setItem('sipanda_selected_fy_id', fyId);
    } catch {
      // ignore storage errors
    }
  }, []);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [subActivities, setSubActivities] = useState<SubActivity[]>([]);
  const [budgetAccounts, setBudgetAccounts] = useState<BudgetAccount[]>([]);
  const [budgetVersions, setBudgetVersions] = useState<BudgetVersion[]>([]);
  const [budgetChanges, setBudgetChanges] = useState<BudgetChange[]>([]);
  const [officials, setOfficials] = useState<Official[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [userInvites, setUserInvites] = useState<UserInvite[]>([]);
  const [rolePermissions, setRolePermissions] = useState<RolePermissionConfig[]>([]);
  const [taxTypes, setTaxTypes] = useState<TaxType[]>([]);
  const [taxRates, setTaxRates] = useState<TaxRate[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [transactionTaxes, setTransactionTaxes] = useState<TransactionTax[]>([]);
  const [taxPayments, setTaxPayments] = useState<TaxPayment[]>([]);
  const [taxPaymentAllocations, setTaxPaymentAllocations] = useState<TaxPaymentAllocation[]>([]);
  const [cashAccounts, setCashAccounts] = useState<CashAccount[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [allSnapshotsReady, setAllSnapshotsReady] = useState(false);
  const usersRef = useRef<UserAccount[]>([]);
  const autoSyncedAdminUidRef = useRef<string>('');

  useEffect(() => {
    usersRef.current = users;
  }, [users]);

  const pushToast = useCallback((type: ToastMessage['type'], text: string) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    testConnection();
  }, []);

  const commitStageOperations = useCallback(
    async (stages: { type?: 'set' | 'update'; colName: string; id: string; data: any }[][]) => {
      const getBatchRuleReadRefs = (op: {
        type?: 'set' | 'update';
        colName: string;
        id: string;
        data: any;
      }): string[] => {
        const refs: string[] = [];
        const d = op.data || {};
        if (op.colName === 'sub_activities' && op.type !== 'update' && d.activityId) {
          refs.push(`activities/${d.activityId}`);
        } else if (op.colName === 'tax_rates' && op.type !== 'update' && d.taxTypeId) {
          refs.push(`tax_types/${d.taxTypeId}`);
        } else if (op.colName === 'budget_accounts' && op.type !== 'update' && d.subActivityId) {
          refs.push(`sub_activities/${d.subActivityId}`);
        } else if (op.colName === 'budget_changes') {
          if (d.subActivityId) refs.push(`sub_activities/${d.subActivityId}`);
          if (op.type !== 'update' && d.budgetAccountId) {
            refs.push(`budget_accounts/${d.budgetAccountId}`);
          }
        } else if (
          (op.colName === 'transactions' ||
            op.colName === 'transaction_taxes' ||
            op.colName === 'tax_payments') &&
          d.subActivityId
        ) {
          refs.push(`sub_activities/${d.subActivityId}`);
        }
        return refs;
      };

      for (let stageIdx = 0; stageIdx < stages.length; stageIdx++) {
        const ops = stages[stageIdx];
        if (ops.length === 0) continue;

        let cursor = 0;
        while (cursor < ops.length) {
          const chunk: typeof ops = [];
          const batchRefs = new Set<string>();

          while (cursor < ops.length && chunk.length < 200) {
            const nextOp = ops[cursor];
            const opRefs = getBatchRuleReadRefs(nextOp);
            let newRefCount = 0;
            for (const r of opRefs) {
              if (!batchRefs.has(r)) newRefCount++;
            }
            // Firestore allows max 20 exists()/get() calls across an entire writeBatch.
            // Cap distinct parent refs per batch at 12 (leaving headroom for userDoc/isAdmin).
            if (chunk.length > 0 && batchRefs.size + newRefCount > 12) {
              break;
            }
            chunk.push(nextOp);
            opRefs.forEach((r) => batchRefs.add(r));
            cursor++;
          }

          const batch = writeBatch(db);
          chunk.forEach((op) => {
            const ref = doc(db, op.colName, op.id);
            if (op.type === 'update') batch.update(ref, op.data);
            else batch.set(ref, op.data);
          });

          try {
            await batch.commit();
          } catch (err: any) {
            const cols = Array.from(new Set(chunk.map((c) => c.colName))).join(', ');
            const sample = chunk[0] ? `${chunk[0].colName}/${chunk[0].id}` : `stage_${stageIdx + 1}`;
            const wrapped = new Error(
              `${err?.message || 'Missing or insufficient permissions'} (Tahap ${stageIdx + 1} [${cols}], contoh: ${sample})`,
            );
            (wrapped as any).code = err?.code;
            (wrapped as any).failedPath = sample;
            throw wrapped;
          }
        }
      }
    },
    [],
  );

  const writeSeedToFirestore = useCallback(
    async (uid: string, displayName: string, forceReset = false) => {
      const safeDisplayName = (displayName || '').trim().slice(0, 200) || 'Administrator';
      const seed = buildSeedDataset(uid, safeDisplayName);
      const masterCols = [
        'organizations',
        'fiscal_years',
        'officials',
        'activities',
        'budget_versions',
        'tax_types',
        'sub_activities',
        'tax_rates',
        'assignments',
        'budget_accounts',
      ] as const;

      const scopedSeedIds: Record<string, string[]> = {
        cash_accounts: seed.cashAccounts.map((d) => d.id),
        transactions: seed.transactions.map((d) => d.id),
        tax_payments: seed.taxPayments.map((d) => d.id),
        transaction_taxes: seed.transactionTaxes.map((d) => d.id),
        tax_payment_allocations: seed.taxPaymentAllocations.map((d) => d.id),
        audit_logs: seed.auditLogs.map((d) => d.id),
      };

      const isBootstrapAdmin =
        auth.currentUser?.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();

      const existingMap: Record<string, Set<string>> = {};
      const existingActByCode = new Map<string, string>();
      const existingSubByCode = new Map<string, string>();
      const existingAccByCode = new Map<string, string>();

      const masterSnaps = await Promise.all(
        masterCols.map(async (c) => ({ col: c, snap: await getDocs(collection(db, c)) })),
      );
      masterSnaps.forEach(({ col, snap }) => {
        existingMap[col] = new Set(snap.docs.map((d) => d.id));
        if (col === 'activities') {
          snap.docs.forEach((d) => {
            const data = d.data() as Activity;
            const key = `${data.fiscalYearId}||${normalizeBudgetCode(data.code)}`;
            if (!existingActByCode.has(key)) existingActByCode.set(key, d.id);
          });
        } else if (col === 'sub_activities') {
          snap.docs.forEach((d) => {
            const data = d.data() as SubActivity;
            const key = `${data.fiscalYearId}||${normalizeBudgetCode(data.code)}`;
            if (!existingSubByCode.has(key)) existingSubByCode.set(key, d.id);
          });
        } else if (col === 'budget_accounts') {
          snap.docs.forEach((d) => {
            const data = d.data() as BudgetAccount;
            const key = `${data.fiscalYearId}||${data.subActivityId}||${normalizeBudgetCode(data.code)}`;
            if (!existingAccByCode.has(key)) existingAccByCode.set(key, d.id);
          });
        }
      });

      // Map seed budget IDs onto existing canonical IDs matched by normalized code to prevent duplicate budget rows
      const actIdRemap = new Map<string, string>();
      seed.activities.forEach((a) => {
        const matched = existingActByCode.get(`${a.fiscalYearId}||${normalizeBudgetCode(a.code)}`);
        if (matched) actIdRemap.set(a.id, matched);
      });
      const subIdRemap = new Map<string, string>();
      seed.subActivities.forEach((s) => {
        const matched = existingSubByCode.get(`${s.fiscalYearId}||${normalizeBudgetCode(s.code)}`);
        if (matched) subIdRemap.set(s.id, matched);
      });
      const accIdRemap = new Map<string, string>();
      seed.budgetAccounts.forEach((acc) => {
        const targetSubId = subIdRemap.get(acc.subActivityId) || acc.subActivityId;
        const matched = existingAccByCode.get(
          `${acc.fiscalYearId}||${targetSubId}||${normalizeBudgetCode(acc.code)}`,
        );
        if (matched) accIdRemap.set(acc.id, matched);
      });

      const currentUsers = usersRef.current;
      const activeUidByOfficialId = new Map<string, string>();
      currentUsers.forEach((u) => {
        if (u.isActive && u.officialId) activeUidByOfficialId.set(u.officialId, u.id);
      });
      const adminBpUids = currentUsers
        .filter((u) => u.isActive && (u.role === 'ADMIN' || u.role === 'BP'))
        .map((u) => u.id);
      const findActiveUid = (officialId?: string) =>
        officialId ? activeUidByOfficialId.get(officialId) || '' : '';

      seed.activities = seed.activities.map((a) => ({
        ...a,
        id: actIdRemap.get(a.id) || a.id,
        paKpaUid: findActiveUid(a.paKpaOfficialId) || a.paKpaUid,
      }));
      seed.subActivities = seed.subActivities.map((s) => ({
        ...s,
        id: subIdRemap.get(s.id) || s.id,
        activityId: actIdRemap.get(s.activityId) || s.activityId,
        paKpaUid: findActiveUid(s.paKpaOfficialId) || s.paKpaUid,
        pptkUid: findActiveUid(s.pptkOfficialId) || s.pptkUid,
        treasurerUid: findActiveUid(s.treasurerOfficialId) || s.treasurerUid,
        pbppUids: (s.pbppOfficialIds || []).map((oid) => findActiveUid(oid)).filter(Boolean).slice(0, 20),
      }));
      const seedSubById = new Map(seed.subActivities.map((s) => [s.id, s]));
      seed.budgetAccounts = seed.budgetAccounts.map((acc) => {
        const mappedSubId = subIdRemap.get(acc.subActivityId) || acc.subActivityId;
        const sub = seedSubById.get(mappedSubId);
        return {
          ...acc,
          id: accIdRemap.get(acc.id) || acc.id,
          activityId: actIdRemap.get(acc.activityId) || acc.activityId,
          subActivityId: mappedSubId,
          paKpaUid: sub?.paKpaUid || acc.paKpaUid,
          pptkUid: sub?.pptkUid || acc.pptkUid,
          treasurerUid: sub?.treasurerUid || acc.treasurerUid,
        };
      });
      seed.assignments = seed.assignments.map((asg) => ({
        ...asg,
        activityId: actIdRemap.get(asg.activityId) || asg.activityId,
        subActivityId: subIdRemap.get(asg.subActivityId) || asg.subActivityId,
      }));
      seed.cashAccounts = seed.cashAccounts.map((c) => {
        const mappedSubId = subIdRemap.get(c.subActivityId) || c.subActivityId;
        const sub = seedSubById.get(mappedSubId);
        return {
          ...c,
          subActivityId: mappedSubId,
          treasurerUid: sub?.treasurerUid || findActiveUid(c.treasurerOfficialId) || c.treasurerUid,
        };
      });
      seed.transactions = seed.transactions.map((tx) => {
        const mappedSubId = subIdRemap.get(tx.subActivityId) || tx.subActivityId;
        const sub = seedSubById.get(mappedSubId);
        const paKpaUid = sub?.paKpaUid || tx.paKpaUid;
        const pptkUid = sub?.pptkUid || tx.pptkUid;
        const treasurerUid = sub?.treasurerUid || findActiveUid(tx.treasurerOfficialId) || tx.treasurerUid;
        const viewers = Array.from(
          new Set([uid, ...(tx.viewerUids || []), paKpaUid, pptkUid, treasurerUid, ...(sub?.pbppUids || []), ...adminBpUids].filter(Boolean)),
        ).slice(0, 20);
        return {
          ...tx,
          activityId: actIdRemap.get(tx.activityId) || tx.activityId,
          subActivityId: mappedSubId,
          budgetAccountId: tx.budgetAccountId ? accIdRemap.get(tx.budgetAccountId) || tx.budgetAccountId : '',
          paKpaUid,
          pptkUid,
          treasurerUid,
          viewerUids: viewers,
        };
      });
      const seedTxById = new Map(seed.transactions.map((t) => [t.id, t]));
      seed.transactionTaxes = seed.transactionTaxes.map((tt) => {
        const mappedSubId = subIdRemap.get(tt.subActivityId) || tt.subActivityId;
        const sub = seedSubById.get(mappedSubId);
        const tx = seedTxById.get(tt.transactionId);
        const paKpaUid = tx?.paKpaUid || sub?.paKpaUid || tt.paKpaUid;
        const pptkUid = tx?.pptkUid || sub?.pptkUid || tt.pptkUid;
        const treasurerUid = tx?.treasurerUid || sub?.treasurerUid || findActiveUid(tt.treasurerOfficialId) || tt.treasurerUid;
        const viewers = Array.from(
          new Set([uid, ...(tt.viewerUids || []), paKpaUid, pptkUid, treasurerUid, ...(sub?.pbppUids || []), ...adminBpUids].filter(Boolean)),
        ).slice(0, 20);
        return {
          ...tt,
          subActivityId: mappedSubId,
          paKpaUid,
          pptkUid,
          treasurerUid,
          viewerUids: viewers,
        };
      });
      seed.taxPayments = seed.taxPayments.map((tp) => {
        const mappedSubId = subIdRemap.get(tp.subActivityId) || tp.subActivityId;
        const sub = seedSubById.get(mappedSubId);
        const paKpaUid = sub?.paKpaUid || tp.paKpaUid;
        const pptkUid = sub?.pptkUid || tp.pptkUid;
        const treasurerUid = sub?.treasurerUid || findActiveUid(tp.treasurerOfficialId) || tp.treasurerUid;
        const viewers = Array.from(
          new Set([uid, ...(tp.viewerUids || []), paKpaUid, pptkUid, treasurerUid, ...(sub?.pbppUids || []), ...adminBpUids].filter(Boolean)),
        ).slice(0, 20);
        return {
          ...tp,
          subActivityId: mappedSubId,
          paKpaUid,
          pptkUid,
          treasurerUid,
          viewerUids: viewers,
        };
      });
      const seedTpById = new Map(seed.taxPayments.map((p) => [p.id, p]));
      seed.taxPaymentAllocations = seed.taxPaymentAllocations.map((al) => {
        const tp = seedTpById.get(al.taxPaymentId);
        const treasurerUid = tp?.treasurerUid || al.treasurerUid;
        const viewers = Array.from(
          new Set([uid, ...(al.viewerUids || []), ...(tp?.viewerUids || []), treasurerUid, ...adminBpUids].filter(Boolean)),
        ).slice(0, 20);
        return {
          ...al,
          treasurerUid,
          viewerUids: viewers,
        };
      });

      if (isBootstrapAdmin) {
        const scopedSnaps = await Promise.all(
          Object.keys(scopedSeedIds).map(async (c) => ({
            col: c,
            snap: await getDocs(collection(db, c)),
          })),
        );
        scopedSnaps.forEach(({ col, snap }) => {
          existingMap[col] = new Set(snap.docs.map((d) => d.id));
        });
      } else {
        await Promise.all(
          Object.entries(scopedSeedIds).map(async ([col, ids]) => {
            const found = new Set<string>();
            await Promise.all(
              ids.map(async (id) => {
                const s = await getDoc(doc(db, col, id));
                if (s.exists()) found.add(id);
              }),
            );
            existingMap[col] = found;
          }),
        );
      }

      const pick = <T extends Record<string, any>>(obj: T, keys: string[]) => {
        const out: Record<string, any> = {};
        for (const k of keys) {
          if (k in obj) out[k] = obj[k];
        }
        return out;
      };

      const makeOp = <T extends Record<string, any>>(
        colName: string,
        id: string,
        data: T,
        mutableKeys: string[] | null,
      ): { type: 'set' | 'update'; colName: string; id: string; data: any } | null => {
        const exists = existingMap[colName]?.has(id);
        if (!exists) {
          return { type: 'set', colName, id, data };
        }
        if (!forceReset || !mutableKeys) {
          return null;
        }
        return { type: 'update', colName, id, data: pick(data, mutableKeys) };
      };

      const compact = <T,>(arr: (T | null)[]): T[] => arr.filter((x): x is T => x !== null);

      const stages = [
        // Stage 1: Root entities & activities
        compact([
          makeOp('organizations', seed.organization.id, seed.organization, [
            'regencyName',
            'skpdCode',
            'skpdName',
            'skpdShortName',
            'currency',
            'citySignature',
            'bkuFormatPattern',
            'bkuPrefixCode',
            'bkuResetMode',
            'bkuStartSeq',
            'npdFormatPattern',
            'npdPrefixCode',
            'npdResetMode',
            'npdStartSeq',
            'kopShowLogo',
            'kopLogoDataUrl',
            'kopLine1',
            'kopLine2',
            'kopAddress',
            'kopContact',
            'reportFooterNote',
            'updatedAt',
          ]),
          ...seed.fiscalYears.map((fy) =>
            makeOp('fiscal_years', fy.id, fy, ['label', 'isActive', 'activeBudgetVersion', 'isClosed']),
          ),
          ...seed.officials.map((o) =>
            makeOp('officials', o.id, o, [
              'fullName',
              'frontTitle',
              'backTitle',
              'nip',
              'skpd',
              'position',
              'officialType',
              'isActive',
            ]),
          ),
          ...seed.activities.map((a) =>
            makeOp('activities', a.id, a, ['code', 'name', 'paKpaOfficialId', 'paKpaUid', 'isActive']),
          ),
          ...seed.budgetVersions.map((bv) =>
            makeOp('budget_versions', bv.id, bv, ['name', 'effectiveDate', 'docNumber', 'status']),
          ),
          ...seed.taxTypes.map((tt) =>
            makeOp('tax_types', tt.id, tt, [
              'taxCode',
              'taxName',
              'status',
              'defaultRate',
              'calculationMethod',
              'taxBase',
              'effectiveStartDate',
              'effectiveEndDate',
              'description',
            ]),
          ),
        ]),
        // Stage 2: Sub-activities & tax rates (depend on Stage 1)
        compact([
          ...seed.subActivities.map((s) =>
            makeOp('sub_activities', s.id, s, [
              'activityId',
              'code',
              'name',
              'paKpaOfficialId',
              'pptkOfficialId',
              'treasurerOfficialId',
              'paKpaUid',
              'pptkUid',
              'treasurerUid',
              'isActive',
            ]),
          ),
          ...seed.taxRates.map((tr) =>
            makeOp('tax_rates', tr.id, tr, [
              'rate',
              'calculationMethod',
              'taxBase',
              'effectiveStartDate',
              'effectiveEndDate',
              'isActive',
              'notes',
            ]),
          ),
        ]),
        // Stage 3: Assignments, budget accounts, cash accounts (depend on Stage 2)
        compact([
          ...seed.assignments.map((asg) =>
            makeOp('assignments', asg.id, asg, [
              'paKpaOfficialId',
              'pptkOfficialId',
              'treasurerOfficialId',
              'effectiveDate',
              'isActive',
              'notes',
            ]),
          ),
          ...seed.budgetAccounts.map((acc) =>
            makeOp('budget_accounts', acc.id, acc, [
              'code',
              'name',
              'expenseType',
              'fundingSource',
              'definitiveAmount',
              'revisedAmount',
              'activeAmount',
              'paKpaUid',
              'pptkUid',
              'treasurerUid',
              'isActive',
            ]),
          ),
          ...seed.cashAccounts.map((c) =>
            makeOp('cash_accounts', c.id, c, [
              'cashOnHand',
              'bankBalance',
              'openingBalance',
              'notes',
              'treasurerUid',
            ]),
          ),
        ]),
        // Stage 4: Transactions & tax payments
        compact([
          ...seed.transactions.map((tx) =>
            makeOp('transactions', tx.id, tx, [
              'txDate',
              'month',
              'bkuNumber',
              'proofNumber',
              'spjNumber',
              'budgetAccountId',
              'description',
              'recipientName',
              'paymentMethod',
              'expenseCategory',
              'grossAmount',
              'totalTaxAmount',
              'netAmount',
              'notes',
              'supportingDocName',
              'status',
              'correctionReason',
              'paKpaUid',
              'pptkUid',
              'treasurerUid',
              'viewerUids',
            ]),
          ),
          ...seed.taxPayments.map((tp) =>
            makeOp('tax_payments', tp.id, tp, [
              'paymentDate',
              'month',
              'paymentReference',
              'ntpn',
              'description',
              'proofFileName',
              'status',
              'paKpaUid',
              'pptkUid',
              'treasurerUid',
              'viewerUids',
            ]),
          ),
        ]),
        // Stage 5: Tax withholdings, allocations (create-only), audit logs (create-only)
        compact([
          ...seed.transactionTaxes.map((tt) =>
            makeOp('transaction_taxes', tt.id, tt, [
              'taxBaseAmount',
              'rate',
              'taxAmount',
              'withholdingReference',
              'paidAmount',
              'remainingAmount',
              'paymentStatus',
              'description',
              'status',
              'paKpaUid',
              'pptkUid',
              'treasurerUid',
              'viewerUids',
            ]),
          ),
          ...seed.taxPaymentAllocations.map((al) =>
            makeOp('tax_payment_allocations', al.id, al, null),
          ),
          ...seed.auditLogs.map((l) => makeOp('audit_logs', l.id, l, null)),
          ...(forceReset
            ? (() => {
                const resetAuditId = makeDocId('audit');
                return [
                  {
                    type: 'set' as const,
                    colName: 'audit_logs',
                    id: resetAuditId,
                    data: {
                      ...seed.auditLogs[0],
                      id: resetAuditId,
                      action: 'RESET_SEED',
                      reason: 'Sinkronisasi & pemulihan data referensi BKPSDM TA 2026',
                      timestamp: new Date().toISOString(),
                    },
                  },
                ];
              })()
            : []),
        ]),
      ];

      await commitStageOperations(stages);
    },
    [commitStageOperations],
  );

  // Auth listener & user profile bootstrap
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setFirebaseUser(null);
        setUserAccount(null);
        setAuthLoading(false);
        return;
      }
      setAuthLoading(true);
      setFirebaseUser(fbUser);

      try {
        const userRef = doc(db, 'users', fbUser.uid);
        const snap = await getDoc(userRef);
        const isBootstrapAdmin = fbUser.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();

        let activeDisplayName = fbUser.displayName || fbUser.email || 'Pengguna';

        if (!snap.exists()) {
          let role: UserRole = isBootstrapAdmin ? 'ADMIN' : 'BPP';
          let officialId = '';

          if (!isBootstrapAdmin && fbUser.email) {
            try {
              const invQ = query(collection(db, 'user_invites'), where('email', '==', fbUser.email));
              const invSnap = await getDocs(invQ);
              if (!invSnap.empty) {
                const inv = invSnap.docs[0].data() as UserInvite;
                role = inv.role;
                officialId = inv.officialId || '';
                activeDisplayName = inv.displayName || activeDisplayName;
              }
            } catch {
              // ignore invite lookup error
            }
          }

          const newProfile: UserAccount = {
            id: fbUser.uid,
            email: fbUser.email || '',
            displayName: activeDisplayName,
            role,
            officialId,
            isActive: isBootstrapAdmin ? true : false,
          };
          await setDoc(userRef, newProfile);
          setUserAccount(newProfile);
        } else {
          let existingProfile = snap.data() as UserAccount;
          activeDisplayName = existingProfile.displayName || activeDisplayName;
          if (isBootstrapAdmin && (existingProfile.role !== 'ADMIN' || !existingProfile.isActive)) {
            await updateDoc(userRef, { role: 'ADMIN', isActive: true });
            existingProfile = { ...existingProfile, role: 'ADMIN', isActive: true };
          }
          setUserAccount(existingProfile);
        }

        if (isBootstrapAdmin) {
          const orgSnap = await getDocs(collection(db, 'organizations'));
          if (orgSnap.empty) {
            await writeSeedToFirestore(fbUser.uid, activeDisplayName, false);
          }
        }
      } catch (err: any) {
        console.error('Auth bootstrap error:', err);
        pushToast('error', `Gagal sinkronisasi awal database: ${err?.message || 'Periksa izin akses'}`);
      } finally {
        setAuthLoading(false);
      }
    });

    return () => unsub();
  }, [writeSeedToFirestore, pushToast]);

  // Firestore real-time subscriptions when signed in & active
  useEffect(() => {
    if (!firebaseUser || !userAccount || !userAccount.isActive) {
      setAllSnapshotsReady(false);
      return;
    }

    setDataLoading(true);
    setAllSnapshotsReady(false);
    const isBootstrapAdmin =
      firebaseUser.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();
    const uid = firebaseUser.uid;
    const role = userAccount.role;
    const hasFullAdminRead = isBootstrapAdmin || role === 'ADMIN';
    const hasFullSkpdTxRead = hasFullAdminRead || role === 'BP' || role === 'PBPP';

    const unsubs: (() => void)[] = [];
    const pendingCore = new Set([
      'organizations',
      'fiscal_years',
      'activities',
      'sub_activities',
      'budget_accounts',
    ]);
    const pendingAll = new Set([
      'organizations',
      'fiscal_years',
      'activities',
      'sub_activities',
      'budget_accounts',
      'budget_versions',
      'budget_changes',
      'officials',
      'assignments',
      'tax_types',
      'tax_rates',
      'role_permissions',
      'audit_logs',
      'cash_accounts',
      'transactions',
      'transaction_taxes',
      'tax_payments',
      'tax_payment_allocations',
      ...(hasFullAdminRead ? ['users', 'user_invites'] : []),
    ]);
    let notifiedPermissionError = false;

    const markLoaded = (colName: string) => {
      if (pendingCore.delete(colName) && pendingCore.size === 0) {
        setDataLoading(false);
      }
      if (pendingAll.delete(colName) && pendingAll.size === 0) {
        setAllSnapshotsReady(true);
      }
    };

    const subscribe = <T,>(
      colName: string,
      setter: React.Dispatch<React.SetStateAction<T[]>>,
      scopedQuery?: ReturnType<typeof query>,
    ) => {
      const target = scopedQuery || collection(db, colName);
      const u = onSnapshot(
        target,
        (snap) => {
          setter(snap.docs.map((d) => d.data() as T));
          markLoaded(colName);
        },
        (err) => {
          markLoaded(colName);
          if (!notifiedPermissionError) {
            notifiedPermissionError = true;
            pushToast(
              'error',
              `Gagal memuat data dari database (${colName}): ${err?.message || 'Periksa izin akses atau muat ulang halaman'}`,
            );
          }
          handleFirestoreError(err, OperationType.LIST, colName);
        },
      );
      unsubs.push(u);
    };

    subscribe<Organization>('organizations', setOrganizations);
    subscribe<FiscalYear>('fiscal_years', setFiscalYears);
    subscribe<Activity>('activities', setActivities);
    subscribe<SubActivity>('sub_activities', setSubActivities);
    subscribe<BudgetAccount>('budget_accounts', setBudgetAccounts);
    subscribe<BudgetVersion>('budget_versions', setBudgetVersions);
    subscribe<BudgetChange>('budget_changes', setBudgetChanges);
    subscribe<Official>('officials', setOfficials);
    subscribe<Assignment>('assignments', setAssignments);
    subscribe<TaxType>('tax_types', setTaxTypes);
    subscribe<TaxRate>('tax_rates', setTaxRates);
    subscribe<RolePermissionConfig>('role_permissions', setRolePermissions);

    if (hasFullAdminRead) {
      subscribe<UserAccount>('users', setUsers);
      subscribe<UserInvite>('user_invites', setUserInvites);
    }

    if (hasFullAdminRead || role === 'PA_KPA') {
      subscribe<AuditLog>('audit_logs', setAuditLogs);
    } else {
      subscribe<AuditLog>(
        'audit_logs',
        setAuditLogs,
        query(collection(db, 'audit_logs'), where('actorUid', '==', uid)),
      );
    }

    if (hasFullSkpdTxRead) {
      subscribe<CashAccount>('cash_accounts', setCashAccounts);
    } else {
      subscribe<CashAccount>(
        'cash_accounts',
        setCashAccounts,
        query(collection(db, 'cash_accounts'), where('treasurerUid', '==', uid)),
      );
    }

    const buildScopedCol = (colName: string) => {
      if (hasFullSkpdTxRead) return undefined;
      if (role === 'BPP') return query(collection(db, colName), where('treasurerUid', '==', uid));
      if (role === 'PPTK') return query(collection(db, colName), where('pptkUid', '==', uid));
      if (role === 'PA_KPA') return query(collection(db, colName), where('paKpaUid', '==', uid));
      return query(collection(db, colName), where('viewerUids', 'array-contains', uid));
    };

    subscribe<Transaction>('transactions', setTransactions, buildScopedCol('transactions'));
    subscribe<TransactionTax>('transaction_taxes', setTransactionTaxes, buildScopedCol('transaction_taxes'));
    subscribe<TaxPayment>('tax_payments', setTaxPayments, buildScopedCol('tax_payments'));
    subscribe<TaxPaymentAllocation>(
      'tax_payment_allocations',
      setTaxPaymentAllocations,
      hasFullSkpdTxRead
        ? undefined
        : role === 'BPP'
          ? query(collection(db, 'tax_payment_allocations'), where('treasurerUid', '==', uid))
          : query(collection(db, 'tax_payment_allocations'), where('viewerUids', 'array-contains', uid)),
    );

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [firebaseUser, userAccount, pushToast]);

  // Keep selectedFiscalYearId synced with active fiscal year if available
  useEffect(() => {
    if (fiscalYears.length > 0 && (!selectedFiscalYearId || !fiscalYears.some((f) => f.id === selectedFiscalYearId))) {
      const active = fiscalYears.find((f) => f.isActive) || fiscalYears[0];
      if (active) setSelectedFiscalYearId(active.id);
    }
  }, [fiscalYears, selectedFiscalYearId, setSelectedFiscalYearId]);

  const organization = useMemo<Organization>(
    () => ({
      ...DEFAULT_ORG,
      ...(organizations[0] || {}),
      bkuResetMode: organizations[0]?.bkuResetMode || DEFAULT_ORG.bkuResetMode,
      bkuStartSeq: Number(organizations[0]?.bkuStartSeq || DEFAULT_ORG.bkuStartSeq || 1),
      npdFormatPattern: organizations[0]?.npdFormatPattern || DEFAULT_ORG.npdFormatPattern,
      npdPrefixCode: organizations[0]?.npdPrefixCode ?? DEFAULT_ORG.npdPrefixCode,
      npdResetMode: organizations[0]?.npdResetMode || DEFAULT_ORG.npdResetMode,
      npdStartSeq: Number(organizations[0]?.npdStartSeq || DEFAULT_ORG.npdStartSeq || 1),
      kopShowLogo: organizations[0]?.kopShowLogo ?? DEFAULT_ORG.kopShowLogo,
      kopLogoDataUrl: organizations[0]?.kopLogoDataUrl ?? DEFAULT_ORG.kopLogoDataUrl,
      kopLine1:
        organizations[0]?.kopLine1 ??
        `PEMERINTAH ${(organizations[0]?.regencyName || DEFAULT_ORG.regencyName).toUpperCase()}`,
      kopLine2:
        organizations[0]?.kopLine2 ??
        (organizations[0]?.skpdName || DEFAULT_ORG.kopLine2 || DEFAULT_ORG.skpdName),
      kopAddress: organizations[0]?.kopAddress ?? DEFAULT_ORG.kopAddress,
      kopContact: organizations[0]?.kopContact ?? DEFAULT_ORG.kopContact,
    }),
    [organizations],
  );
  const activeFiscalYear = useMemo(
    () => fiscalYears.find((f) => f.id === selectedFiscalYearId) || fiscalYears.find((f) => f.isActive),
    [fiscalYears, selectedFiscalYearId],
  );

  const actualRole: UserRole = userAccount?.role || 'BPP';
  const effectiveRole: UserRole = actualRole === 'ADMIN' && previewRole ? previewRole : actualRole;
  const nipMatchedOfficialId = useMemo(() => {
    const authNip = normalizeNip(extractNipFromAuthEmail(firebaseUser?.email));
    if (!authNip) return '';
    return officials.find((o) => o.isActive && normalizeNip(o.nip) === authNip)?.id || '';
  }, [firebaseUser?.email, officials]);
  const effectiveOfficialId =
    actualRole === 'ADMIN' && previewRole
      ? previewOfficialId || ''
      : userAccount?.officialId || nipMatchedOfficialId || '';

  const allowedMenusForEffectiveRole = useMemo(
    () => getAllowedMenusForRole(effectiveRole, rolePermissions),
    [effectiveRole, rolePermissions],
  );

  const effectiveFyId = useMemo(() => {
    if (selectedFiscalYearId && fiscalYears.some((f) => f.id === selectedFiscalYearId)) {
      return selectedFiscalYearId;
    }
    return activeFiscalYear?.id || selectedFiscalYearId || '';
  }, [selectedFiscalYearId, fiscalYears, activeFiscalYear?.id]);

  // Role-based filtering & deduplication (especially for BPP / PBPP / PPTK / PA_KPA and Admin Role Preview)
  const {
    dedupedActivities,
    dedupedSubActivities,
    dedupedBudgetAccounts,
    actAliasToCanonical,
    subAliasToCanonical,
    accAliasToCanonical,
    duplicateBudgetStats,
  } = useMemo(() => {
    const fyActs = activities.filter((a) => !effectiveFyId || a.fiscalYearId === effectiveFyId);
    const fySubs = subActivities.filter((s) => !effectiveFyId || s.fiscalYearId === effectiveFyId);
    const fyAccs = budgetAccounts.filter((b) => !effectiveFyId || b.fiscalYearId === effectiveFyId);
    const fyTxs = transactions.filter((t) => !effectiveFyId || t.fiscalYearId === effectiveFyId);

    const res = resolveBudgetDeduplication({ fyActs, fySubs, fyAccs, fyTxs });

    return {
      dedupedActivities: res.dedupedActivities,
      dedupedSubActivities: res.dedupedSubActivities,
      dedupedBudgetAccounts: res.dedupedBudgetAccounts,
      actAliasToCanonical: res.actAliasMap,
      subAliasToCanonical: res.subAliasMap,
      accAliasToCanonical: res.accAliasMap,
      duplicateBudgetStats: {
        duplicateActivities: res.dupActIds.length,
        duplicateSubActivities: res.dupSubIds.length,
        duplicateBudgetAccounts: res.dupAccIds.length,
        totalDuplicateDocs: res.dupActIds.length + res.dupSubIds.length + res.dupAccIds.length,
      },
    };
  }, [activities, subActivities, budgetAccounts, transactions, effectiveFyId]);

  const scopedSubActivities = useMemo(() => {
    const byYear = dedupedSubActivities;
    if (effectiveRole === 'ADMIN' || effectiveRole === 'BP') return byYear;

    const isPreviewing = actualRole === 'ADMIN' && Boolean(previewRole);
    const uid = isPreviewing ? '' : firebaseUser?.uid || '';
    const activeAsgs = assignments.filter(
      (a) => a.isActive && (!effectiveFyId || a.fiscalYearId === effectiveFyId),
    );
    const canonicalAsgSubIdsForRole = new Set<string>();
    if (effectiveOfficialId) {
      activeAsgs.forEach((a) => {
        const mappedSubId = subAliasToCanonical.get(a.subActivityId) || a.subActivityId;
        if (effectiveRole === 'PBPP' && (a.pbppOfficialIds || []).includes(effectiveOfficialId)) {
          canonicalAsgSubIdsForRole.add(mappedSubId);
        } else if (effectiveRole === 'BPP' && a.treasurerOfficialId === effectiveOfficialId) {
          canonicalAsgSubIdsForRole.add(mappedSubId);
        } else if (effectiveRole === 'PPTK' && a.pptkOfficialId === effectiveOfficialId) {
          canonicalAsgSubIdsForRole.add(mappedSubId);
        } else if (effectiveRole === 'PA_KPA' && a.paKpaOfficialId === effectiveOfficialId) {
          canonicalAsgSubIdsForRole.add(mappedSubId);
        }
      });
    }

    if (effectiveRole === 'PBPP') {
      return byYear.filter(
        (s) =>
          (Boolean(effectiveOfficialId) && (s.pbppOfficialIds || []).includes(effectiveOfficialId)) ||
          (Boolean(uid) && (s.pbppUids || []).includes(uid)) ||
          canonicalAsgSubIdsForRole.has(s.id),
      );
    }
    if (effectiveRole === 'BPP') {
      return byYear.filter(
        (s) =>
          (Boolean(effectiveOfficialId) && s.treasurerOfficialId === effectiveOfficialId) ||
          (Boolean(uid) && s.treasurerUid === uid) ||
          canonicalAsgSubIdsForRole.has(s.id),
      );
    }
    if (effectiveRole === 'PPTK') {
      return byYear.filter(
        (s) =>
          (Boolean(effectiveOfficialId) && s.pptkOfficialId === effectiveOfficialId) ||
          (Boolean(uid) && s.pptkUid === uid) ||
          canonicalAsgSubIdsForRole.has(s.id),
      );
    }
    if (effectiveRole === 'PA_KPA') {
      return byYear.filter(
        (s) =>
          (Boolean(effectiveOfficialId) && s.paKpaOfficialId === effectiveOfficialId) ||
          (Boolean(uid) && s.paKpaUid === uid) ||
          canonicalAsgSubIdsForRole.has(s.id),
      );
    }
    return byYear;
  }, [
    dedupedSubActivities,
    assignments,
    effectiveFyId,
    subAliasToCanonical,
    actualRole,
    previewRole,
    effectiveRole,
    effectiveOfficialId,
    firebaseUser?.uid,
  ]);

  const scopedSubIds = useMemo(() => new Set(scopedSubActivities.map((s) => s.id)), [scopedSubActivities]);

  const scopedActivities = useMemo(() => {
    const byYear = dedupedActivities;
    if (effectiveRole === 'ADMIN' || effectiveRole === 'BP') return byYear;
    const actIds = new Set(scopedSubActivities.map((s) => s.activityId));
    return byYear.filter((a) => actIds.has(a.id));
  }, [dedupedActivities, effectiveRole, scopedSubActivities]);

  const scopedBudgetAccounts = useMemo(() => {
    const byYear = dedupedBudgetAccounts;
    if (effectiveRole === 'ADMIN' || effectiveRole === 'BP') return byYear;
    return byYear.filter((a) => scopedSubIds.has(a.subActivityId));
  }, [dedupedBudgetAccounts, effectiveRole, scopedSubIds]);

  const scopedTransactions = useMemo(() => {
    const subById = new Map(dedupedSubActivities.map((s) => [s.id, s]));
    const accById = new Map(dedupedBudgetAccounts.map((a) => [a.id, a]));
    const byYear = transactions
      .filter((t) => !effectiveFyId || t.fiscalYearId === effectiveFyId)
      .map((t) => {
        const mappedAccId = t.budgetAccountId
          ? accAliasToCanonical.get(t.budgetAccountId) || t.budgetAccountId
          : t.budgetAccountId;
        const canonicalAcc = mappedAccId ? accById.get(mappedAccId) : undefined;
        let mappedSubId = subAliasToCanonical.get(t.subActivityId) || t.subActivityId;
        if (!subById.has(mappedSubId) && canonicalAcc?.subActivityId) {
          mappedSubId = canonicalAcc.subActivityId;
        }
        const canonicalSub = subById.get(mappedSubId);
        let mappedActId = actAliasToCanonical.get(t.activityId) || t.activityId;
        if (canonicalSub?.activityId) {
          mappedActId = canonicalSub.activityId;
        }
        const normalizedMonth =
          Number(t.month) || parseInt(String(t.txDate || '').split('-')[1] || '1', 10) || 1;
        if (
          mappedActId === t.activityId &&
          mappedSubId === t.subActivityId &&
          mappedAccId === t.budgetAccountId &&
          normalizedMonth === t.month
        ) {
          return t;
        }
        return {
          ...t,
          activityId: mappedActId,
          subActivityId: mappedSubId,
          budgetAccountId: mappedAccId,
          month: normalizedMonth,
        };
      });
    if (effectiveRole === 'ADMIN' || effectiveRole === 'BP') return byYear;
    return byYear.filter((t) => scopedSubIds.has(t.subActivityId));
  }, [
    transactions,
    dedupedSubActivities,
    dedupedBudgetAccounts,
    effectiveFyId,
    effectiveRole,
    scopedSubIds,
    actAliasToCanonical,
    subAliasToCanonical,
    accAliasToCanonical,
  ]);

  const scopedTransactionTaxes = useMemo(() => {
    const byYear = transactionTaxes
      .filter((t) => !effectiveFyId || t.fiscalYearId === effectiveFyId)
      .map((t) => {
        const mappedSubId = subAliasToCanonical.get(t.subActivityId) || t.subActivityId;
        const normalizedMonth =
          Number(t.month) || parseInt(String(t.withholdingDate || '').split('-')[1] || '1', 10) || 1;
        if (mappedSubId === t.subActivityId && normalizedMonth === t.month) return t;
        return { ...t, subActivityId: mappedSubId, month: normalizedMonth };
      });
    if (effectiveRole === 'ADMIN' || effectiveRole === 'BP') return byYear;
    return byYear.filter((t) => scopedSubIds.has(t.subActivityId));
  }, [transactionTaxes, effectiveFyId, effectiveRole, scopedSubIds, subAliasToCanonical]);

  const scopedTaxPayments = useMemo(() => {
    const byYear = taxPayments
      .filter((p) => !effectiveFyId || p.fiscalYearId === effectiveFyId)
      .map((p) => {
        const mappedSubId = subAliasToCanonical.get(p.subActivityId) || p.subActivityId;
        const normalizedMonth =
          Number(p.month) || parseInt(String(p.paymentDate || '').split('-')[1] || '1', 10) || 1;
        if (mappedSubId === p.subActivityId && normalizedMonth === p.month) return p;
        return { ...p, subActivityId: mappedSubId, month: normalizedMonth };
      });
    if (effectiveRole === 'ADMIN' || effectiveRole === 'BP') return byYear;
    return byYear.filter((p) => scopedSubIds.has(p.subActivityId));
  }, [taxPayments, effectiveFyId, effectiveRole, scopedSubIds, subAliasToCanonical]);

  // Helper: write audit log
  const logAudit = useCallback(
    async (params: {
      fiscalYearId?: string;
      entityType: string;
      entityId: string;
      action: string;
      reason: string;
      beforeSummary: string;
      afterSummary: string;
    }) => {
      if (!firebaseUser || !userAccount) return;
      const id = makeDocId('audit');
      const log: AuditLog = {
        id,
        fiscalYearId: params.fiscalYearId || selectedFiscalYearId || 'fy_2026',
        entityType: params.entityType,
        entityId: params.entityId,
        action: params.action,
        actorUid: firebaseUser.uid,
        actorName: userAccount.displayName,
        actorRole: userAccount.role,
        reason: params.reason || '-',
        beforeSummary: params.beforeSummary.slice(0, 990),
        afterSummary: params.afterSummary.slice(0, 990),
        timestamp: new Date().toISOString(),
      };
      try {
        await setDoc(doc(db, 'audit_logs', id), log);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `audit_logs/${id}`);
      }
    },
    [firebaseUser, userAccount, selectedFiscalYearId],
  );

  // Resolve UIDs linked to a SubActivity's officials (including PBPP helpers as viewerUids)
  const resolveRoleUids = useCallback(
    (sub?: SubActivity) => {
      const findUid = (officialId?: string) =>
        users.find((u) => u.officialId === officialId && u.isActive)?.id || '';
      const paKpaUid = sub?.paKpaUid || findUid(sub?.paKpaOfficialId);
      const pptkUid = sub?.pptkUid || findUid(sub?.pptkOfficialId);
      const treasurerUid = sub?.treasurerUid || findUid(sub?.treasurerOfficialId);
      const pbppUids = (sub?.pbppOfficialIds || [])
        .map((oid) => findUid(oid))
        .concat(sub?.pbppUids || [])
        .filter(Boolean);
      const adminAndBpUids = users
        .filter((u) => u.isActive && (u.role === 'ADMIN' || u.role === 'BP'))
        .map((u) => u.id);
      const viewerSet = new Set<string>(
        [firebaseUser?.uid || '', paKpaUid, pptkUid, treasurerUid, ...pbppUids, ...adminAndBpUids].filter(Boolean),
      );
      return {
        paKpaUid,
        pptkUid,
        treasurerUid,
        viewerUids: Array.from(viewerSet).slice(0, 20),
      };
    },
    [users, firebaseUser?.uid],
  );

  const loginWithGoogle = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: any) {
      pushToast('error', `Gagal login Google: ${err?.message || 'Unknown error'}`);
    }
  };

  const loginWithNip = async (
    nip: string,
    password: string,
  ): Promise<{ ok: boolean; error?: string }> => {
    const digits = normalizeNip(nip);
    if (digits.length < 6) {
      return { ok: false, error: 'Masukkan NIP yang valid (minimal 6 digit angka).' };
    }
    if (!password.trim()) {
      return { ok: false, error: 'Masukkan password untuk login.' };
    }
    try {
      await signInWithEmailAndPassword(
        auth,
        nipToAuthEmail(digits),
        toFirebaseNipPassword(password),
      );
      return { ok: true };
    } catch (err: any) {
      const code = String(err?.code || '');
      if (code === 'auth/operation-not-allowed') {
        return {
          ok: false,
          error:
            'Metode login Email/Password belum diaktifkan di Firebase Console. Minta Administrator mengaktifkan Email/Password di Authentication -> Sign-in method.',
        };
      }
      if (code === 'auth/too-many-requests') {
        return {
          ok: false,
          error: 'Terlalu banyak percobaan login. Silakan tunggu beberapa saat lalu coba lagi.',
        };
      }
      return {
        ok: false,
        error:
          'NIP belum diaktifkan untuk login atau password salah. Silakan hubungi Administrator SKPD.',
      };
    }
  };

  const logout = async () => {
    setPreviewRole(null);
    setPreviewOfficialId(null);
    await signOut(auth);
  };

  const saveOrganization = async (org: Organization) => {
    const cleanBkuStartSeq = Math.max(1, Math.min(999999, Math.round(Number(org.bkuStartSeq || 1))));
    const cleanNpdStartSeq = Math.max(1, Math.min(999999, Math.round(Number(org.npdStartSeq || 1))));
    const updated: Organization = {
      ...org,
      regencyName: org.regencyName.trim().slice(0, 200),
      skpdCode: org.skpdCode.trim().slice(0, 64),
      skpdName: org.skpdName.trim().slice(0, 250),
      skpdShortName: org.skpdShortName.trim().slice(0, 64),
      currency: org.currency.trim().slice(0, 16) || 'IDR',
      citySignature: (org.citySignature || '').trim().slice(0, 100),
      bkuFormatPattern: (org.bkuFormatPattern || '').trim().slice(0, 128),
      bkuPrefixCode: (org.bkuPrefixCode || '').trim().slice(0, 64),
      bkuResetMode: org.bkuResetMode === 'MONTHLY' ? 'MONTHLY' : 'YEARLY',
      bkuStartSeq: cleanBkuStartSeq,
      npdFormatPattern: (org.npdFormatPattern || DEFAULT_ORG.npdFormatPattern || 'NPD/{month}/{year}/{seq}').trim().slice(0, 128),
      npdPrefixCode: (org.npdPrefixCode ?? DEFAULT_ORG.npdPrefixCode ?? '').trim().slice(0, 64),
      npdResetMode: org.npdResetMode === 'YEARLY' ? 'YEARLY' : 'MONTHLY',
      npdStartSeq: cleanNpdStartSeq,
      kopShowLogo: org.kopShowLogo !== false,
      kopLogoDataUrl: (org.kopLogoDataUrl || '').slice(0, 150000),
      kopLine1: (org.kopLine1 ?? `PEMERINTAH ${org.regencyName.trim()}`).trim().slice(0, 200),
      kopLine2: (org.kopLine2 ?? org.skpdName.trim()).trim().slice(0, 250),
      kopAddress: (org.kopAddress ?? '').trim().slice(0, 250),
      kopContact: (org.kopContact ?? '').trim().slice(0, 200),
      reportFooterNote: (org.reportFooterNote || '').trim().slice(0, 300),
      updatedAt: new Date().toISOString(),
    };
    try {
      const exists = organizations.some((o) => o.id === updated.id);
      if (exists) {
        await updateDoc(doc(db, 'organizations', updated.id), {
          regencyName: updated.regencyName,
          skpdCode: updated.skpdCode,
          skpdName: updated.skpdName,
          skpdShortName: updated.skpdShortName,
          currency: updated.currency,
          citySignature: updated.citySignature,
          bkuFormatPattern: updated.bkuFormatPattern,
          bkuPrefixCode: updated.bkuPrefixCode,
          bkuResetMode: updated.bkuResetMode,
          bkuStartSeq: updated.bkuStartSeq,
          npdFormatPattern: updated.npdFormatPattern,
          npdPrefixCode: updated.npdPrefixCode,
          npdResetMode: updated.npdResetMode,
          npdStartSeq: updated.npdStartSeq,
          kopShowLogo: updated.kopShowLogo,
          kopLogoDataUrl: updated.kopLogoDataUrl,
          kopLine1: updated.kopLine1,
          kopLine2: updated.kopLine2,
          kopAddress: updated.kopAddress,
          kopContact: updated.kopContact,
          reportFooterNote: updated.reportFooterNote,
          updatedAt: updated.updatedAt,
        });
      } else {
        await setDoc(doc(db, 'organizations', updated.id), updated);
      }
      await logAudit({
        entityType: 'ORGANIZATION',
        entityId: updated.id,
        action: 'UPDATE',
        reason: 'Pembaruan identitas/pengaturan SKPD',
        beforeSummary: organization.skpdName,
        afterSummary: `${updated.skpdName} | BKU: ${updated.bkuFormatPattern} | NPD: ${updated.npdFormatPattern}`,
      });
      pushToast('success', 'Pengaturan SKPD berhasil disimpan.');
    } catch (err: any) {
      pushToast('error', `Gagal menyimpan pengaturan SKPD: ${err?.message || 'Periksa izin akses'}`);
      handleFirestoreError(err, OperationType.WRITE, `organizations/${updated.id}`);
    }
  };

  const saveFiscalYear = async (fy: FiscalYear, isNew = false) => {
    const cleanFy: FiscalYear = {
      ...fy,
      label: fy.label.trim().slice(0, 64),
    };
    try {
      if (isNew) {
        await setDoc(doc(db, 'fiscal_years', cleanFy.id), cleanFy);
      } else {
        await updateDoc(doc(db, 'fiscal_years', cleanFy.id), {
          label: cleanFy.label,
          isActive: cleanFy.isActive,
          activeBudgetVersion: cleanFy.activeBudgetVersion,
          isClosed: cleanFy.isClosed,
        });
      }
      await logAudit({
        fiscalYearId: cleanFy.id,
        entityType: 'FISCAL_YEAR',
        entityId: cleanFy.id,
        action: isNew ? 'CREATE' : 'UPDATE',
        reason: `Pengaturan Tahun Anggaran ${cleanFy.year}`,
        beforeSummary: '-',
        afterSummary: `${cleanFy.label} (${cleanFy.activeBudgetVersion})`,
      });
      pushToast('success', `${cleanFy.label} berhasil disimpan.`);
    } catch (err: any) {
      pushToast('error', `Gagal menyimpan Tahun Anggaran: ${err?.message || 'Periksa izin akses'}`);
      handleFirestoreError(err, OperationType.WRITE, `fiscal_years/${cleanFy.id}`);
    }
  };

  const setActiveFiscalYear = async (fyId: string) => {
    try {
      const batch = writeBatch(db);
      fiscalYears.forEach((f) => {
        batch.update(doc(db, 'fiscal_years', f.id), { isActive: f.id === fyId });
      });
      await batch.commit();
      setSelectedFiscalYearId(fyId);
      pushToast('success', 'Tahun anggaran aktif berhasil diperbarui.');
    } catch (err: any) {
      pushToast('error', `Gagal mengaktifkan tahun anggaran: ${err?.message || 'Periksa izin akses'}`);
      handleFirestoreError(err, OperationType.UPDATE, 'fiscal_years');
    }
  };

  const saveActivity = async (act: Activity, isNew = false) => {
    const cleanAct: Activity = {
      ...act,
      code: act.code.trim().slice(0, 64),
      name: act.name.trim().slice(0, 400),
      paKpaOfficialId: (act.paKpaOfficialId || '').slice(0, 128),
      paKpaUid:
        act.paKpaUid ||
        users.find((u) => u.officialId === act.paKpaOfficialId && u.isActive)?.id ||
        '',
    };
    if (isNew) {
      const dupExists = activities.some(
        (a) =>
          a.fiscalYearId === cleanAct.fiscalYearId &&
          (budgetCodesMatch(a.code, cleanAct.code) ||
            (cleanAct.name && canonicalizeBudgetName(a.name) === canonicalizeBudgetName(cleanAct.name))),
      );
      if (dupExists) {
        pushToast('error', `Kegiatan "${cleanAct.code}" sudah terdaftar pada tahun anggaran ini.`);
        return;
      }
    }
    try {
      if (isNew) {
        await setDoc(doc(db, 'activities', cleanAct.id), cleanAct);
      } else {
        await updateDoc(doc(db, 'activities', cleanAct.id), {
          code: cleanAct.code,
          name: cleanAct.name,
          paKpaOfficialId: cleanAct.paKpaOfficialId,
          paKpaUid: cleanAct.paKpaUid,
          isActive: cleanAct.isActive,
        });
      }
      await logAudit({
        fiscalYearId: cleanAct.fiscalYearId,
        entityType: 'ACTIVITY',
        entityId: cleanAct.id,
        action: isNew ? 'CREATE' : 'UPDATE',
        reason: 'Pengelolaan Master Kegiatan',
        beforeSummary: '-',
        afterSummary: `${cleanAct.code} - ${cleanAct.name}`,
      });
      pushToast('success', 'Data kegiatan berhasil disimpan.');
    } catch (err: any) {
      pushToast('error', `Gagal menyimpan kegiatan: ${err?.message || 'Periksa izin akses'}`);
      handleFirestoreError(err, OperationType.WRITE, `activities/${cleanAct.id}`);
    }
  };

  const saveSubActivity = async (sub: SubActivity, isNew = false) => {
    const findUid = (officialId?: string) =>
      users.find((u) => u.officialId === officialId && u.isActive)?.id || '';
    const hasUsersList = users.length > 0;
    const cleanSub: SubActivity = {
      ...sub,
      code: sub.code.trim().slice(0, 64),
      name: sub.name.trim().slice(0, 500),
      paKpaUid: hasUsersList ? findUid(sub.paKpaOfficialId) : sub.paKpaUid,
      pptkUid: hasUsersList ? findUid(sub.pptkOfficialId) : sub.pptkUid,
      treasurerUid: hasUsersList ? findUid(sub.treasurerOfficialId) : sub.treasurerUid,
    };
    if (isNew) {
      const dupExists = subActivities.some(
        (s) =>
          s.fiscalYearId === cleanSub.fiscalYearId &&
          (budgetCodesMatch(s.code, cleanSub.code) ||
            (cleanSub.name && canonicalizeBudgetName(s.name) === canonicalizeBudgetName(cleanSub.name))),
      );
      if (dupExists) {
        pushToast('error', `Sub Kegiatan "${cleanSub.code}" sudah terdaftar pada tahun anggaran ini.`);
        return;
      }
    }
    try {
      if (isNew) {
        await setDoc(doc(db, 'sub_activities', cleanSub.id), cleanSub);
      } else {
        await updateDoc(doc(db, 'sub_activities', cleanSub.id), {
          activityId: cleanSub.activityId,
          code: cleanSub.code,
          name: cleanSub.name,
          paKpaOfficialId: cleanSub.paKpaOfficialId,
          pptkOfficialId: cleanSub.pptkOfficialId,
          treasurerOfficialId: cleanSub.treasurerOfficialId,
          paKpaUid: cleanSub.paKpaUid,
          pptkUid: cleanSub.pptkUid,
          treasurerUid: cleanSub.treasurerUid,
          isActive: cleanSub.isActive,
        });
      }
      await logAudit({
        fiscalYearId: cleanSub.fiscalYearId,
        entityType: 'SUB_ACTIVITY',
        entityId: cleanSub.id,
        action: isNew ? 'CREATE' : 'UPDATE',
        reason: 'Pengelolaan Master Sub Kegiatan',
        beforeSummary: '-',
        afterSummary: `${cleanSub.code} - ${cleanSub.name}`,
      });
      pushToast('success', 'Data sub kegiatan berhasil disimpan.');
    } catch (err: any) {
      pushToast('error', `Gagal menyimpan sub kegiatan: ${err?.message || 'Periksa izin akses'}`);
      handleFirestoreError(err, OperationType.WRITE, `sub_activities/${cleanSub.id}`);
    }
  };

  const saveBudgetAccount = async (acc: BudgetAccount, isNew = false) => {
    const cleanAcc: BudgetAccount = {
      ...acc,
      code: acc.code.trim().slice(0, 64),
      name: acc.name.trim().slice(0, 400),
      expenseType: (acc.expenseType || 'Belanja Barang dan Jasa').trim().slice(0, 100),
      fundingSource: (acc.fundingSource || 'PAD / DAU').trim().slice(0, 100),
      definitiveAmount: Math.max(0, Number(acc.definitiveAmount) || 0),
      revisedAmount: Math.max(0, Number(acc.revisedAmount) || 0),
      activeAmount: Math.max(0, Number(acc.activeAmount) || 0),
    };
    if (isNew) {
      const targetSubId = subAliasToCanonical.get(cleanAcc.subActivityId) || cleanAcc.subActivityId;
      const dupExists = budgetAccounts.some((b) => {
        if (b.fiscalYearId !== cleanAcc.fiscalYearId) return false;
        const bSubId = subAliasToCanonical.get(b.subActivityId) || b.subActivityId;
        if (bSubId !== targetSubId) return false;
        return (
          budgetCodesMatch(b.code, cleanAcc.code) ||
          (cleanAcc.name && canonicalizeBudgetName(b.name) === canonicalizeBudgetName(cleanAcc.name))
        );
      });
      if (dupExists) {
        pushToast('error', `Rekening "${cleanAcc.code}" sudah terdaftar pada Sub Kegiatan ini.`);
        return;
      }
    }
    try {
      if (isNew) {
        await setDoc(doc(db, 'budget_accounts', cleanAcc.id), cleanAcc);
      } else {
        await updateDoc(doc(db, 'budget_accounts', cleanAcc.id), {
          code: cleanAcc.code,
          name: cleanAcc.name,
          expenseType: cleanAcc.expenseType,
          fundingSource: cleanAcc.fundingSource,
          definitiveAmount: cleanAcc.definitiveAmount,
          revisedAmount: cleanAcc.revisedAmount,
          activeAmount: cleanAcc.activeAmount,
          paKpaUid: cleanAcc.paKpaUid,
          pptkUid: cleanAcc.pptkUid,
          treasurerUid: cleanAcc.treasurerUid,
          isActive: cleanAcc.isActive,
        });
      }
      await logAudit({
        fiscalYearId: cleanAcc.fiscalYearId,
        entityType: 'BUDGET_ACCOUNT',
        entityId: cleanAcc.id,
        action: isNew ? 'CREATE' : 'UPDATE',
        reason: 'Pengelolaan Rekening Belanja',
        beforeSummary: '-',
        afterSummary: `${cleanAcc.code} - ${cleanAcc.name} (Pagu Definitif: Rp ${cleanAcc.definitiveAmount.toLocaleString('id-ID')})`,
      });
      pushToast('success', 'Rekening belanja berhasil disimpan.');
    } catch (err: any) {
      pushToast('error', `Gagal menyimpan rekening belanja: ${err?.message || 'Periksa izin akses'}`);
      handleFirestoreError(err, OperationType.WRITE, `budget_accounts/${cleanAcc.id}`);
    }
  };

  const cleanupDuplicateBudgetData = async (): Promise<number> => {
    if (!firebaseUser || !userAccount) return 0;
    if (userAccount.role !== 'ADMIN') {
      pushToast('error', 'Hanya Administrator yang memiliki izin untuk menghapus data anggaran ganda.');
      return 0;
    }
    const fyId = selectedFiscalYearId || activeFiscalYear?.id || 'fy_2026';
    const fyActs = activities.filter((a) => a.fiscalYearId === fyId);
    const fySubs = subActivities.filter((s) => s.fiscalYearId === fyId);
    const fyAccs = budgetAccounts.filter((b) => b.fiscalYearId === fyId);
    const fyTxs = transactions.filter((t) => t.fiscalYearId === fyId);

    const {
      dedupedSubActivities: canonicalSubs,
      dedupedBudgetAccounts: canonicalAccs,
      actAliasMap: actAlias,
      subAliasMap: subAlias,
      accAliasMap: accAlias,
      dupActIds,
      dupSubIds,
      dupAccIds,
    } = resolveBudgetDeduplication({ fyActs, fySubs, fyAccs, fyTxs });

    if (dupActIds.length === 0 && dupSubIds.length === 0 && dupAccIds.length === 0) {
      pushToast('info', 'Tidak ditemukan data anggaran ganda pada tahun anggaran aktif.');
      return 0;
    }

    const dupActSet = new Set(dupActIds);
    const dupSubSet = new Set(dupSubIds);
    const dupAccSet = new Set(dupAccIds);
    const canonicalSubById = new Map(canonicalSubs.map((s) => [s.id, s]));
    const canonicalAccById = new Map(canonicalAccs.map((b) => [b.id, b]));

    const sameArray = (a?: string[], b?: string[]) => {
      const aa = a || [];
      const bb = b || [];
      return aa.length === bb.length && aa.every((v, idx) => v === bb[idx]);
    };

    try {
      const updateOps: { colName: string; id: string; data: Record<string, any> }[] = [];

      // Repoint & merge surviving sub_activities (activityId & missing official assignments)
      fySubs
        .filter((s) => !dupSubSet.has(s.id))
        .forEach((s) => {
          const merged = canonicalSubById.get(s.id);
          if (!merged) return;
          const patch: Record<string, any> = {};
          if (merged.activityId !== s.activityId) patch.activityId = merged.activityId;
          if (merged.paKpaOfficialId && merged.paKpaOfficialId !== s.paKpaOfficialId) {
            patch.paKpaOfficialId = merged.paKpaOfficialId;
          }
          if (merged.pptkOfficialId && merged.pptkOfficialId !== s.pptkOfficialId) {
            patch.pptkOfficialId = merged.pptkOfficialId;
          }
          if (merged.treasurerOfficialId && merged.treasurerOfficialId !== s.treasurerOfficialId) {
            patch.treasurerOfficialId = merged.treasurerOfficialId;
          }
          if (merged.paKpaUid && merged.paKpaUid !== s.paKpaUid) patch.paKpaUid = merged.paKpaUid;
          if (merged.pptkUid && merged.pptkUid !== s.pptkUid) patch.pptkUid = merged.pptkUid;
          if (merged.treasurerUid && merged.treasurerUid !== s.treasurerUid) {
            patch.treasurerUid = merged.treasurerUid;
          }
          if (!sameArray(merged.pbppOfficialIds, s.pbppOfficialIds) && (merged.pbppOfficialIds || []).length > 0) {
            patch.pbppOfficialIds = merged.pbppOfficialIds;
          }
          if (!sameArray(merged.pbppUids, s.pbppUids) && (merged.pbppUids || []).length > 0) {
            patch.pbppUids = merged.pbppUids;
          }
          if (Object.keys(patch).length > 0) {
            updateOps.push({ colName: 'sub_activities', id: s.id, data: patch });
          }
        });

      // Repoint & merge surviving budget_accounts BEFORE deleting duplicate sub_activities/budget_accounts
      fyAccs
        .filter((b) => !dupAccSet.has(b.id))
        .forEach((b) => {
          const merged = canonicalAccById.get(b.id);
          if (!merged) return;
          const patch: Record<string, any> = {};
          if (merged.activityId !== b.activityId) patch.activityId = merged.activityId;
          if (merged.subActivityId !== b.subActivityId) patch.subActivityId = merged.subActivityId;
          if (merged.definitiveAmount !== b.definitiveAmount) patch.definitiveAmount = merged.definitiveAmount;
          if (merged.revisedAmount !== b.revisedAmount) patch.revisedAmount = merged.revisedAmount;
          if (merged.activeAmount !== b.activeAmount) patch.activeAmount = merged.activeAmount;
          if (Object.keys(patch).length > 0) {
            updateOps.push({ colName: 'budget_accounts', id: b.id, data: patch });
          }
        });

      // Repoint budget_changes
      budgetChanges
        .filter((c) => {
          if (c.fiscalYearId !== fyId) return false;
          const mappedSub = subAlias.get(c.subActivityId);
          const mappedAcc = accAlias.get(c.budgetAccountId);
          return (mappedSub && mappedSub !== c.subActivityId) || (mappedAcc && mappedAcc !== c.budgetAccountId);
        })
        .forEach((c) => {
          const patch: Record<string, any> = {};
          const mappedSub = subAlias.get(c.subActivityId);
          const mappedAcc = accAlias.get(c.budgetAccountId);
          if (mappedSub && mappedSub !== c.subActivityId) patch.subActivityId = mappedSub;
          if (mappedAcc && mappedAcc !== c.budgetAccountId) patch.budgetAccountId = mappedAcc;
          if (Object.keys(patch).length > 0) {
            updateOps.push({ colName: 'budget_changes', id: c.id, data: patch });
          }
        });

      // Repoint surviving assignments that belong to surviving sub_activities but pointed to duplicate activityId
      assignments
        .filter((asg) => asg.fiscalYearId === fyId && !dupSubSet.has(asg.subActivityId))
        .forEach((asg) => {
          const mappedAct = actAlias.get(asg.activityId);
          if (mappedAct && mappedAct !== asg.activityId) {
            updateOps.push({ colName: 'assignments', id: asg.id, data: { activityId: mappedAct } });
          }
        });

      // Repoint surviving transactions (activityId, subActivityId, budgetAccountId)
      transactions
        .filter((t) => t.fiscalYearId === fyId)
        .forEach((t) => {
          const mappedAct = actAlias.get(t.activityId);
          const mappedSub = subAlias.get(t.subActivityId);
          const mappedAcc = t.budgetAccountId ? accAlias.get(t.budgetAccountId) : undefined;
          const patch: Record<string, any> = {};
          if (mappedAct && mappedAct !== t.activityId) patch.activityId = mappedAct;
          if (mappedSub && mappedSub !== t.subActivityId) patch.subActivityId = mappedSub;
          if (mappedAcc && mappedAcc !== t.budgetAccountId) patch.budgetAccountId = mappedAcc;
          if (Object.keys(patch).length > 0) {
            updateOps.push({ colName: 'transactions', id: t.id, data: patch });
          }
        });

      // Repoint transaction_taxes, tax_payments & cash_accounts
      transactionTaxes
        .filter((tt) => tt.fiscalYearId === fyId)
        .forEach((tt) => {
          const mappedSub = subAlias.get(tt.subActivityId);
          if (mappedSub && mappedSub !== tt.subActivityId) {
            updateOps.push({
              colName: 'transaction_taxes',
              id: tt.id,
              data: { subActivityId: mappedSub },
            });
          }
        });
      taxPayments
        .filter((tp) => tp.fiscalYearId === fyId)
        .forEach((tp) => {
          const mappedSub = subAlias.get(tp.subActivityId);
          if (mappedSub && mappedSub !== tp.subActivityId) {
            updateOps.push({
              colName: 'tax_payments',
              id: tp.id,
              data: { subActivityId: mappedSub },
            });
          }
        });
      cashAccounts
        .filter((ca) => ca.fiscalYearId === fyId)
        .forEach((ca) => {
          const mappedSub = subAlias.get(ca.subActivityId);
          if (mappedSub && mappedSub !== ca.subActivityId) {
            updateOps.push({
              colName: 'cash_accounts',
              id: ca.id,
              data: { subActivityId: mappedSub },
            });
          }
        });

      // Commit updates in chunks of 200
      for (let i = 0; i < updateOps.length; i += 200) {
        const chunk = updateOps.slice(i, i + 200);
        const batch = writeBatch(db);
        chunk.forEach((op) => batch.update(doc(db, op.colName, op.id), op.data));
        await batch.commit();
      }

      // Delete duplicate records (accounts -> orphaned assignments -> sub_activities -> activities)
      const deleteTargets: { colName: string; id: string }[] = [];
      dupAccIds.forEach((id) => deleteTargets.push({ colName: 'budget_accounts', id }));
      assignments
        .filter((asg) => asg.fiscalYearId === fyId && dupSubSet.has(asg.subActivityId))
        .forEach((asg) => deleteTargets.push({ colName: 'assignments', id: asg.id }));
      dupSubIds.forEach((id) => deleteTargets.push({ colName: 'sub_activities', id }));
      dupActIds.forEach((id) => deleteTargets.push({ colName: 'activities', id }));

      for (let i = 0; i < deleteTargets.length; i += 200) {
        const chunk = deleteTargets.slice(i, i + 200);
        const batch = writeBatch(db);
        chunk.forEach((op) => batch.delete(doc(db, op.colName, op.id)));
        await batch.commit();
      }

      const removedTotal = dupActIds.length + dupSubIds.length + dupAccIds.length;
      await logAudit({
        fiscalYearId: fyId,
        entityType: 'BUDGET_CLEANUP',
        entityId: fyId,
        action: 'DEDUPLICATE',
        reason: 'Pembersihan data anggaran ganda (Kegiatan, Sub Kegiatan, Rekening)',
        beforeSummary: `${dupActIds.length} kegiatan, ${dupSubIds.length} sub kegiatan, ${dupAccIds.length} rekening ganda`,
        afterSummary: `${removedTotal} dokumen ganda dihapus permanen`,
      });
      pushToast(
        'success',
        `Berhasil membersihkan ${removedTotal} data ganda (${dupActIds.length} kegiatan, ${dupSubIds.length} sub kegiatan, ${dupAccIds.length} rekening).`,
      );
      return removedTotal;
    } catch (err: any) {
      pushToast('error', `Gagal membersihkan data ganda: ${err?.message || 'Periksa izin akses'}`);
      handleFirestoreError(err, OperationType.DELETE, 'budget_cleanup');
      return 0;
    }
  };

  const importBudgetRows = async (
    rows: ImportedBudgetRow[],
    mode: 'ADD_ONLY' | 'UPSERT',
    fiscalYearId: string,
    budgetType: ImportBudgetType = 'DEFINITIF',
    changeMeta?: {
      docNumber?: string;
      effectiveDate?: string;
      reason?: string;
      status?: 'DRAFT' | 'DISETUJUI' | 'BERLAKU';
    },
  ): Promise<number> => {
    const validRows = rows.filter((r) => r.isValid);
    if (validRows.length === 0) return 0;

    // Resolve canonical entities for this fiscal year so import NEVER creates duplicates even if legacy docs exist
    const {
      dedupedActivities: canonicalActs,
      dedupedSubActivities: canonicalSubs,
      dedupedBudgetAccounts: canonicalAccs,
      subAliasMap,
    } = resolveBudgetDeduplication({
      fyActs: activities.filter((a) => a.fiscalYearId === fiscalYearId),
      fySubs: subActivities.filter((s) => s.fiscalYearId === fiscalYearId),
      fyAccs: budgetAccounts.filter((b) => b.fiscalYearId === fiscalYearId),
      fyTxs: transactions.filter((t) => t.fiscalYearId === fiscalYearId),
    });

    const localActs = [...canonicalActs];
    const localSubs = [...canonicalSubs];
    const localAccs = [...canonicalAccs];

    const fyObj = fiscalYears.find((f) => f.id === fiscalYearId);
    const defaultKpa = officials.find((o) => o.officialType === 'KPA' || o.officialType === 'PA')?.id || '';
    const defaultPptk = officials.find((o) => o.officialType === 'PPTK')?.id || '';
    const defaultTreas = officials.find((o) => o.officialType === 'BPP' || o.officialType === 'BP')?.id || '';
    const findActiveUidByOfficialId = (officialId?: string) =>
      (officialId ? users.find((u) => u.officialId === officialId && u.isActive)?.id : '') || '';

    const changeStatus = changeMeta?.status || 'BERLAKU';
    const changeDocNo = changeMeta?.docNumber?.trim() || `DPPA/IMPORT/${new Date().toISOString().slice(0, 10)}`;
    const changeEffDate = changeMeta?.effectiveDate || new Date().toISOString().slice(0, 10);
    const changeReason = changeMeta?.reason?.trim() || 'Import Anggaran Perubahan melalui Excel/CSV';

    const stageActs: { type: 'set' | 'update'; colName: string; id: string; data: any }[] = [];
    const stageSubs: { type: 'set' | 'update'; colName: string; id: string; data: any }[] = [];
    const stageAccs: { type: 'set' | 'update'; colName: string; id: string; data: any }[] = [];
    const stageChanges: { type: 'set' | 'update'; colName: string; id: string; data: any }[] = [];
    const processedKeys = new Set<string>();
    let savedCount = 0;

    for (const row of validRows) {
      const actCode = row.activityCode.trim().replace(/\s+/g, ' ').slice(0, 64);
      const actName = row.activityName.trim().slice(0, 400);
      const subCode = row.subActivityCode.trim().replace(/\s+/g, ' ').slice(0, 64);
      const subName = row.subActivityName.trim().slice(0, 500);
      const accCode = row.accountCode.trim().replace(/\s+/g, ' ').slice(0, 64);
      const accName = row.accountName.trim().slice(0, 400);

      let act = localActs.find(
        (a) =>
          budgetCodesMatch(a.code, actCode) ||
          (actName && canonicalizeBudgetName(a.name) === canonicalizeBudgetName(actName)),
      );
      if (!act) {
        act = {
          id: makeDocId('act'),
          fiscalYearId,
          code: actCode,
          name: actName,
          paKpaOfficialId: defaultKpa,
          paKpaUid: findActiveUidByOfficialId(defaultKpa),
          isActive: true,
        };
        localActs.push(act);
        stageActs.push({ type: 'set', colName: 'activities', id: act.id, data: act });
      }

      let sub =
        localSubs.find(
          (s) =>
            s.activityId === act!.id &&
            (budgetCodesMatch(s.code, subCode) ||
              (subName && canonicalizeBudgetName(s.name) === canonicalizeBudgetName(subName))),
        ) ||
        localSubs.find(
          (s) =>
            budgetCodesMatch(s.code, subCode) ||
            (subName && canonicalizeBudgetName(s.name) === canonicalizeBudgetName(subName)),
        );
      if (!sub) {
        sub = {
          id: makeDocId('sub'),
          fiscalYearId,
          activityId: act.id,
          code: subCode,
          name: subName,
          paKpaOfficialId: defaultKpa,
          pptkOfficialId: defaultPptk,
          treasurerOfficialId: defaultTreas,
          paKpaUid: findActiveUidByOfficialId(defaultKpa),
          pptkUid: findActiveUidByOfficialId(defaultPptk),
          treasurerUid: findActiveUidByOfficialId(defaultTreas),
          isActive: true,
        };
        localSubs.push(sub);
        stageSubs.push({ type: 'set', colName: 'sub_activities', id: sub.id, data: sub });
      }

      // Guard against duplicate rows within the same import batch
      const batchAccKey = `${sub.id}||${canonicalizeBudgetCode(accCode) || canonicalizeBudgetName(accName)}`;
      if (processedKeys.has(batchAccKey)) {
        continue;
      }
      processedKeys.add(batchAccKey);

      const existingAccIdx = localAccs.findIndex(
        (b) =>
          (b.subActivityId === sub!.id || subAliasMap.get(b.subActivityId) === sub!.id) &&
          (budgetCodesMatch(b.code, accCode) ||
            (accName && canonicalizeBudgetName(b.name) === canonicalizeBudgetName(accName))),
      );
      const existingAcc = existingAccIdx >= 0 ? localAccs[existingAccIdx] : undefined;

      if (existingAcc && mode === 'UPSERT') {
        if (budgetType === 'PERUBAHAN') {
          const prevAmt = existingAcc.revisedAmount || existingAcc.definitiveAmount;
          const applyActive = changeStatus === 'BERLAKU' || fyObj?.activeBudgetVersion === 'PERUBAHAN';
          const nextExpenseType = (row.expenseType || existingAcc.expenseType).slice(0, 100);
          const nextRevised = Math.max(0, row.definitiveAmount);
          const nextActive = applyActive ? nextRevised : existingAcc.activeAmount;
          stageAccs.push({
            type: 'update',
            colName: 'budget_accounts',
            id: existingAcc.id,
            data: {
              name: accName,
              expenseType: nextExpenseType,
              revisedAmount: nextRevised,
              activeAmount: nextActive,
            },
          });
          localAccs[existingAccIdx] = {
            ...existingAcc,
            name: accName,
            expenseType: nextExpenseType,
            revisedAmount: nextRevised,
            activeAmount: nextActive,
          };

          if (prevAmt !== row.definitiveAmount) {
            const chgId = makeDocId('chg');
            const chgDoc: BudgetChange = {
              id: chgId,
              fiscalYearId,
              subActivityId: sub.id,
              budgetAccountId: existingAcc.id,
              versionId: 'bv_2026_perubahan',
              previousAmount: prevAmt,
              newAmount: row.definitiveAmount,
              difference: row.definitiveAmount - existingAcc.definitiveAmount,
              reason: changeReason.slice(0, 500),
              effectiveDate: changeEffDate,
              docNumber: changeDocNo.slice(0, 128),
              status: changeStatus,
              changedByUid: firebaseUser?.uid || 'system',
              changedByName: (userAccount?.displayName || 'Administrator').slice(0, 200),
              createdAt: new Date().toISOString(),
            };
            stageChanges.push({ type: 'set', colName: 'budget_changes', id: chgId, data: chgDoc });
          }
          savedCount++;
        } else {
          const nextExpenseType = (row.expenseType || existingAcc.expenseType).slice(0, 100);
          const nextDef = Math.max(0, row.definitiveAmount);
          const nextActive =
            fyObj?.activeBudgetVersion === 'PERUBAHAN'
              ? existingAcc.revisedAmount > 0
                ? existingAcc.revisedAmount
                : nextDef
              : nextDef;
          stageAccs.push({
            type: 'update',
            colName: 'budget_accounts',
            id: existingAcc.id,
            data: {
              name: accName,
              expenseType: nextExpenseType,
              definitiveAmount: nextDef,
              activeAmount: nextActive,
            },
          });
          localAccs[existingAccIdx] = {
            ...existingAcc,
            name: accName,
            expenseType: nextExpenseType,
            definitiveAmount: nextDef,
            activeAmount: nextActive,
          };
          savedCount++;
        }
      } else if (!existingAcc) {
        const isPerubahan = budgetType === 'PERUBAHAN';
        const applyActive = isPerubahan && (changeStatus === 'BERLAKU' || fyObj?.activeBudgetVersion === 'PERUBAHAN');
        const newAcc: BudgetAccount = {
          id: makeDocId('acc'),
          fiscalYearId,
          activityId: act.id,
          subActivityId: sub.id,
          code: accCode,
          name: accName,
          expenseType: (row.expenseType || 'Belanja Barang dan Jasa').slice(0, 100),
          fundingSource: 'PAD / DAU',
          definitiveAmount: isPerubahan ? 0 : row.definitiveAmount,
          revisedAmount: row.definitiveAmount,
          activeAmount: isPerubahan
            ? applyActive
              ? row.definitiveAmount
              : 0
            : row.definitiveAmount,
          paKpaUid: sub.paKpaUid,
          pptkUid: sub.pptkUid,
          treasurerUid: sub.treasurerUid,
          isActive: true,
        };
        localAccs.push(newAcc);
        stageAccs.push({ type: 'set', colName: 'budget_accounts', id: newAcc.id, data: newAcc });

        if (isPerubahan) {
          const chgId = makeDocId('chg');
          const chgDoc: BudgetChange = {
            id: chgId,
            fiscalYearId,
            subActivityId: sub.id,
            budgetAccountId: newAcc.id,
            versionId: 'bv_2026_perubahan',
            previousAmount: 0,
            newAmount: row.definitiveAmount,
            difference: row.definitiveAmount,
            reason: `${changeReason} (Rekening Baru)`.slice(0, 500),
            effectiveDate: changeEffDate,
            docNumber: changeDocNo.slice(0, 128),
            status: changeStatus,
            changedByUid: firebaseUser?.uid || 'system',
            changedByName: (userAccount?.displayName || 'Administrator').slice(0, 200),
            createdAt: new Date().toISOString(),
          };
          stageChanges.push({ type: 'set', colName: 'budget_changes', id: chgId, data: chgDoc });
        }
        savedCount++;
      }
    }

    if (budgetType === 'PERUBAHAN' && changeStatus === 'BERLAKU' && fyObj) {
      stageChanges.push({
        type: 'update',
        colName: 'fiscal_years',
        id: fiscalYearId,
        data: { activeBudgetVersion: 'PERUBAHAN' },
      });
    }

    try {
      await commitStageOperations([stageActs, stageSubs, stageAccs, stageChanges]);
      await logAudit({
        fiscalYearId,
        entityType: 'BUDGET_IMPORT',
        entityId: fiscalYearId,
        action: budgetType === 'PERUBAHAN' ? 'IMPORT_PERUBAHAN' : 'IMPORT_DEFINITIF',
        reason: `Import ${budgetType} mode ${mode}`,
        beforeSummary: '-',
        afterSummary: `${savedCount} rekening belanja (${budgetType}) berhasil diimpor.`,
      });
      pushToast(
        'success',
        `${savedCount} rekening belanja (Anggaran ${budgetType === 'PERUBAHAN' ? 'Perubahan' : 'Definitif'}) berhasil diimpor.`,
      );
      return savedCount;
    } catch (err: any) {
      pushToast('error', `Gagal mengimpor anggaran: ${err?.message || 'Periksa format & izin akses'}`);
      handleFirestoreError(err, OperationType.WRITE, 'budget_accounts');
    }
  };

  const saveBudgetChange = async (params: {
    budgetAccount: BudgetAccount;
    newAmount: number;
    reason: string;
    effectiveDate: string;
    docNumber: string;
    status: 'DRAFT' | 'DISETUJUI' | 'BERLAKU';
  }) => {
    if (!firebaseUser || !userAccount) return;
    const { budgetAccount, newAmount, reason, effectiveDate, docNumber, status } = params;
    const id = makeDocId('chg');
    const prevAmount = budgetAccount.revisedAmount || budgetAccount.definitiveAmount;
    const cleanReason = reason.trim().slice(0, 500) || 'Perubahan pagu anggaran';
    const cleanDocNumber = docNumber.trim().slice(0, 128);
    const cleanNewAmount = Math.max(0, Number(newAmount) || 0);
    const difference = cleanNewAmount - budgetAccount.definitiveAmount;
    const changeDoc: BudgetChange = {
      id,
      fiscalYearId: budgetAccount.fiscalYearId,
      subActivityId: budgetAccount.subActivityId,
      budgetAccountId: budgetAccount.id,
      versionId: 'bv_2026_perubahan',
      previousAmount: prevAmount,
      newAmount: cleanNewAmount,
      difference,
      reason: cleanReason,
      effectiveDate: effectiveDate.slice(0, 32),
      docNumber: cleanDocNumber,
      status,
      changedByUid: firebaseUser.uid,
      changedByName: userAccount.displayName.slice(0, 200),
      createdAt: new Date().toISOString(),
    };

    try {
      const canToggleFyVersion =
        ['ADMIN', 'PA_KPA', 'BP', 'BPP'].includes(userAccount.role) &&
        fiscalYears.find((f) => f.id === budgetAccount.fiscalYearId)?.activeBudgetVersion !== 'PERUBAHAN';
      const batch = writeBatch(db);
      batch.set(doc(db, 'budget_changes', id), changeDoc);
      if (status === 'BERLAKU') {
        batch.update(doc(db, 'budget_accounts', budgetAccount.id), {
          revisedAmount: cleanNewAmount,
          activeAmount: cleanNewAmount,
        });
        if (canToggleFyVersion) {
          batch.update(doc(db, 'fiscal_years', budgetAccount.fiscalYearId), {
            activeBudgetVersion: 'PERUBAHAN',
          });
        }
      } else {
        batch.update(doc(db, 'budget_accounts', budgetAccount.id), {
          revisedAmount: cleanNewAmount,
        });
      }
      await batch.commit();
      await logAudit({
        fiscalYearId: budgetAccount.fiscalYearId,
        entityType: 'BUDGET_CHANGE',
        entityId: id,
        action: 'CREATE',
        reason: cleanReason,
        beforeSummary: `Definitif: Rp ${budgetAccount.definitiveAmount.toLocaleString('id-ID')} | Sebelumnya: Rp ${prevAmount.toLocaleString('id-ID')}`,
        afterSummary: `Perubahan: Rp ${cleanNewAmount.toLocaleString('id-ID')} (${status})`,
      });
      pushToast('success', 'Perubahan anggaran berhasil disimpan tanpa menimpa anggaran definitif.');
    } catch (err: any) {
      pushToast('error', `Gagal menyimpan perubahan anggaran: ${err?.message || 'Periksa izin akses'}`);
      handleFirestoreError(err, OperationType.WRITE, `budget_changes/${id}`);
    }
  };

  const updateBudgetChangeStatus = async (
    change: BudgetChange,
    nextStatus: 'DRAFT' | 'DISETUJUI' | 'BERLAKU',
  ) => {
    try {
      const canToggleFyVersion =
        userAccount &&
        ['ADMIN', 'PA_KPA', 'BP', 'BPP'].includes(userAccount.role) &&
        fiscalYears.find((f) => f.id === change.fiscalYearId)?.activeBudgetVersion !== 'PERUBAHAN';
      const batch = writeBatch(db);
      batch.update(doc(db, 'budget_changes', change.id), { status: nextStatus });
      if (nextStatus === 'BERLAKU') {
        batch.update(doc(db, 'budget_accounts', change.budgetAccountId), {
          revisedAmount: change.newAmount,
          activeAmount: change.newAmount,
        });
        if (canToggleFyVersion) {
          batch.update(doc(db, 'fiscal_years', change.fiscalYearId), {
            activeBudgetVersion: 'PERUBAHAN',
          });
        }
      }
      await batch.commit();
      await logAudit({
        fiscalYearId: change.fiscalYearId,
        entityType: 'BUDGET_CHANGE',
        entityId: change.id,
        action: 'STATUS_CHANGE',
        reason: `Status perubahan pagu diubah ke ${nextStatus}`,
        beforeSummary: change.status,
        afterSummary: nextStatus,
      });
      pushToast('success', `Status perubahan anggaran diperbarui menjadi ${nextStatus}.`);
    } catch (err: any) {
      pushToast('error', `Gagal memperbarui status perubahan anggaran: ${err?.message || 'Periksa izin akses'}`);
      handleFirestoreError(err, OperationType.UPDATE, `budget_changes/${change.id}`);
    }
  };

  const saveOfficial = async (official: Official, isNew = false) => {
    const cleanOff: Official = {
      ...official,
      fullName: official.fullName.trim().slice(0, 200),
      frontTitle: (official.frontTitle || '').trim().slice(0, 64),
      backTitle: (official.backTitle || '').trim().slice(0, 64),
      nip: official.nip.trim().slice(0, 64),
      skpd: official.skpd.trim().slice(0, 250),
      position: official.position.trim().slice(0, 200),
    };
    try {
      if (isNew) {
        await setDoc(doc(db, 'officials', cleanOff.id), cleanOff);
      } else {
        await updateDoc(doc(db, 'officials', cleanOff.id), {
          fullName: cleanOff.fullName,
          frontTitle: cleanOff.frontTitle,
          backTitle: cleanOff.backTitle,
          nip: cleanOff.nip,
          skpd: cleanOff.skpd,
          position: cleanOff.position,
          officialType: cleanOff.officialType,
          isActive: cleanOff.isActive,
        });
      }
      await logAudit({
        fiscalYearId: cleanOff.fiscalYearId,
        entityType: 'OFFICIAL',
        entityId: cleanOff.id,
        action: isNew ? 'CREATE' : 'UPDATE',
        reason: 'Pembaruan data profil pejabat',
        beforeSummary: '-',
        afterSummary: `${cleanOff.officialType}: ${cleanOff.fullName} (NIP ${cleanOff.nip})`,
      });
      pushToast('success', 'Data pejabat berhasil disimpan.');
    } catch (err: any) {
      pushToast('error', `Gagal menyimpan data pejabat: ${err?.message || 'Periksa izin akses'}`);
      handleFirestoreError(err, OperationType.WRITE, `officials/${cleanOff.id}`);
    }
  };

  const buildSubAssignmentOps = useCallback(
    (cleanAsg: Assignment) => {
      const stageAsgAndSub: { type?: 'set' | 'update'; colName: string; id: string; data: any }[] = [];
      const stageViewers: { type?: 'set' | 'update'; colName: string; id: string; data: any }[] = [];

      assignments
        .filter((a) => a.subActivityId === cleanAsg.subActivityId && a.isActive && a.id !== cleanAsg.id)
        .forEach((old) => {
          stageAsgAndSub.push({ type: 'update', colName: 'assignments', id: old.id, data: { isActive: false } });
        });
      stageAsgAndSub.push({ type: 'set', colName: 'assignments', id: cleanAsg.id, data: cleanAsg });

      const findActiveUid = (oid?: string) =>
        users.find((u) => u.officialId === oid && u.isActive)?.id || '';

      const paKpaUid = findActiveUid(cleanAsg.paKpaOfficialId);
      const pptkUid = findActiveUid(cleanAsg.pptkOfficialId);
      const treasurerUid = findActiveUid(cleanAsg.treasurerOfficialId);
      const cleanPbppIds = cleanAsg.pbppOfficialIds || [];
      const pbppUids = Array.from(
        new Set(cleanPbppIds.map((oid) => findActiveUid(oid)).filter(Boolean)),
      ).slice(0, 20);

      const prevSub = subActivities.find((s) => s.id === cleanAsg.subActivityId);
      const prevPbppSet = new Set<string>([
        ...(prevSub?.pbppUids || []),
        ...((prevSub?.pbppOfficialIds || []).map((oid) => findActiveUid(oid)).filter(Boolean)),
      ]);
      const nextPbppSet = new Set(pbppUids);
      const removedPbppSet = new Set<string>(
        Array.from(prevPbppSet).filter((u) => u && !nextPbppSet.has(u)),
      );
      const adminAndBpUids = users
        .filter((u) => u.isActive && (u.role === 'ADMIN' || u.role === 'BP'))
        .map((u) => u.id);
      const protectedUids = new Set<string>(
        [paKpaUid, pptkUid, treasurerUid, ...pbppUids, ...adminAndBpUids].filter(Boolean),
      );

      stageAsgAndSub.push({
        type: 'update',
        colName: 'sub_activities',
        id: cleanAsg.subActivityId,
        data: {
          paKpaOfficialId: cleanAsg.paKpaOfficialId,
          pptkOfficialId: cleanAsg.pptkOfficialId,
          treasurerOfficialId: cleanAsg.treasurerOfficialId,
          pbppOfficialIds: cleanPbppIds,
          paKpaUid,
          pptkUid,
          treasurerUid,
          pbppUids,
        },
      });

      budgetAccounts
        .filter(
          (b) =>
            b.subActivityId === cleanAsg.subActivityId &&
            (b.paKpaUid !== paKpaUid || b.pptkUid !== pptkUid || b.treasurerUid !== treasurerUid),
        )
        .forEach((b) => {
          stageViewers.push({
            type: 'update',
            colName: 'budget_accounts',
            id: b.id,
            data: { paKpaUid, pptkUid, treasurerUid },
          });
        });

      const computeNextViewers = (existing: string[] = []): string[] => {
        const kept = existing.filter((u) => protectedUids.has(u) || !removedPbppSet.has(u));
        return Array.from(
          new Set([...kept, paKpaUid, pptkUid, treasurerUid, ...pbppUids, ...adminAndBpUids].filter(Boolean)),
        ).slice(0, 20);
      };

      const sameList = (a: string[], b: string[]) =>
        a.length === b.length && a.every((v, idx) => v === b[idx]);

      const subTxList = transactions.filter((t) => t.subActivityId === cleanAsg.subActivityId);
      subTxList.forEach((t) => {
        const nextV = computeNextViewers(t.viewerUids);
        if (
          !sameList(t.viewerUids, nextV) ||
          t.paKpaUid !== paKpaUid ||
          t.pptkUid !== pptkUid ||
          t.treasurerUid !== treasurerUid
        ) {
          stageViewers.push({
            type: 'update',
            colName: 'transactions',
            id: t.id,
            data: { paKpaUid, pptkUid, treasurerUid, viewerUids: nextV },
          });
        }
      });

      const subTaxes = transactionTaxes.filter((tt) => tt.subActivityId === cleanAsg.subActivityId);
      const subTaxIds = new Set(subTaxes.map((tt) => tt.id));
      subTaxes.forEach((tt) => {
        const nextV = computeNextViewers(tt.viewerUids);
        if (
          !sameList(tt.viewerUids, nextV) ||
          tt.paKpaUid !== paKpaUid ||
          tt.pptkUid !== pptkUid ||
          tt.treasurerUid !== treasurerUid
        ) {
          stageViewers.push({
            type: 'update',
            colName: 'transaction_taxes',
            id: tt.id,
            data: { paKpaUid, pptkUid, treasurerUid, viewerUids: nextV },
          });
        }
      });

      const subPayments = taxPayments.filter((tp) => tp.subActivityId === cleanAsg.subActivityId);
      const subPaymentIds = new Set(subPayments.map((tp) => tp.id));
      subPayments.forEach((tp) => {
        const nextV = computeNextViewers(tp.viewerUids);
        if (
          !sameList(tp.viewerUids, nextV) ||
          tp.paKpaUid !== paKpaUid ||
          tp.pptkUid !== pptkUid ||
          tp.treasurerUid !== treasurerUid
        ) {
          stageViewers.push({
            type: 'update',
            colName: 'tax_payments',
            id: tp.id,
            data: { paKpaUid, pptkUid, treasurerUid, viewerUids: nextV },
          });
        }
      });

      taxPaymentAllocations
        .filter((al) => subPaymentIds.has(al.taxPaymentId) || subTaxIds.has(al.transactionTaxId))
        .forEach((al) => {
          const nextV = computeNextViewers(al.viewerUids);
          if (!sameList(al.viewerUids, nextV)) {
            stageViewers.push({
              type: 'update',
              colName: 'tax_payment_allocations',
              id: al.id,
              data: { viewerUids: nextV },
            });
          }
        });

      return { stageAsgAndSub, stageViewers };
    },
    [assignments, users, subActivities, budgetAccounts, transactions, transactionTaxes, taxPayments, taxPaymentAllocations],
  );

  const saveAssignment = async (assignment: Assignment) => {
    const cleanPbppIds = Array.from(new Set((assignment.pbppOfficialIds || []).filter(Boolean))).slice(0, 20);
    const cleanAsg: Assignment = {
      ...assignment,
      pbppOfficialIds: cleanPbppIds,
      notes: (assignment.notes || '').trim().slice(0, 400),
    };
    try {
      const { stageAsgAndSub, stageViewers } = buildSubAssignmentOps(cleanAsg);
      await commitStageOperations([stageAsgAndSub, stageViewers]);
      await logAudit({
        fiscalYearId: cleanAsg.fiscalYearId,
        entityType: 'ASSIGNMENT',
        entityId: cleanAsg.id,
        action: 'ASSIGN',
        reason: cleanAsg.notes || 'Penetapan penugasan pejabat kegiatan',
        beforeSummary: '-',
        afterSummary: `SubKegiatan ${cleanAsg.subActivityId} | PBPP: ${cleanPbppIds.length} orang | Aktif: ${cleanAsg.isActive}`,
      });
      pushToast('success', 'Penugasan penanggung jawab & Pembantu BPP berhasil diperbarui.');
    } catch (err: any) {
      pushToast('error', `Gagal menyimpan penugasan: ${err?.message || 'Periksa izin akses'}`);
      handleFirestoreError(err, OperationType.WRITE, `assignments/${cleanAsg.id}`);
    }
  };

  const saveActivityPbppAssignment = async (params: {
    activityId: string;
    fiscalYearId: string;
    pbppOfficialIds: string[];
    effectiveDate: string;
    notes: string;
    excludeSubActivityId?: string;
  }): Promise<number> => {
    const cleanPbppIds = Array.from(new Set((params.pbppOfficialIds || []).filter(Boolean))).slice(0, 20);
    const targetSubs = subActivities.filter(
      (s) =>
        s.fiscalYearId === params.fiscalYearId &&
        s.activityId === params.activityId &&
        s.id !== params.excludeSubActivityId,
    );
    if (targetSubs.length === 0) {
      pushToast('info', 'Tidak ditemukan Sub Kegiatan pada Kegiatan yang dipilih.');
      return 0;
    }

    const stage1: { type?: 'set' | 'update'; colName: string; id: string; data: any }[] = [];
    const stage2: { type?: 'set' | 'update'; colName: string; id: string; data: any }[] = [];

    targetSubs.forEach((sub) => {
      const asg: Assignment = {
        id: makeDocId('asg'),
        fiscalYearId: sub.fiscalYearId,
        activityId: sub.activityId,
        subActivityId: sub.id,
        paKpaOfficialId: sub.paKpaOfficialId,
        pptkOfficialId: sub.pptkOfficialId,
        treasurerOfficialId: sub.treasurerOfficialId,
        pbppOfficialIds: cleanPbppIds,
        effectiveDate: params.effectiveDate,
        isActive: sub.isActive,
        notes: (params.notes || 'Penetapan Pembantu BPP (PBPP) per Kegiatan').trim().slice(0, 400),
      };
      const { stageAsgAndSub, stageViewers } = buildSubAssignmentOps(asg);
      stage1.push(...stageAsgAndSub);
      stage2.push(...stageViewers);
    });

    try {
      await commitStageOperations([stage1, stage2]);
      await logAudit({
        fiscalYearId: params.fiscalYearId,
        entityType: 'ASSIGNMENT',
        entityId: params.activityId,
        action: 'ASSIGN_BULK_PBPP',
        reason: params.notes || 'Penetapan Pembantu BPP per Kegiatan',
        beforeSummary: '-',
        afterSummary: `Kegiatan ${params.activityId}: ${targetSubs.length} Sub Kegiatan -> ${cleanPbppIds.length} PBPP`,
      });
      pushToast(
        'success',
        `Pembantu BPP berhasil ditetapkan untuk ${targetSubs.length} Sub Kegiatan pada kegiatan ini.`,
      );
      return targetSubs.length;
    } catch (err: any) {
      pushToast('error', `Gagal menetapkan PBPP per kegiatan: ${err?.message || 'Periksa izin akses'}`);
      handleFirestoreError(err, OperationType.WRITE, `assignments/activity_${params.activityId}`);
      return 0;
    }
  };

  const buildUidSyncOpsForUsers = useCallback(
    (targetUsers: UserAccount[]) => {
      const ops: { type?: 'set' | 'update'; colName: string; id: string; data: any }[] = [];
      const activeUsers = targetUsers.filter((u) => u.isActive);
      const userById = new Map(targetUsers.map((u) => [u.id, u]));

      // Track updates per document to merge cleanly when reconciling multiple users
      const patchMap = new Map<string, { colName: string; id: string; data: Record<string, any> }>();
      const queuePatch = (colName: string, id: string, patch: Record<string, any>) => {
        if (Object.keys(patch).length === 0) return;
        const key = `${colName}/${id}`;
        const existing = patchMap.get(key);
        if (existing) {
          Object.assign(existing.data, patch);
        } else {
          patchMap.set(key, { colName, id, data: { ...patch } });
        }
      };

      const targetIdSet = new Set(targetUsers.map((u) => u.id));
      const activeByOfficialId = new Map<string, UserAccount>();
      activeUsers.forEach((u) => {
        if (u.officialId) activeByOfficialId.set(u.officialId, u);
      });

      const treasurerSubIdsByUid = new Map<string, Set<string>>();
      const pptkSubIdsByUid = new Map<string, Set<string>>();
      const paKpaSubIdsByUid = new Map<string, Set<string>>();
      const pbppSubIdsByUid = new Map<string, Set<string>>();
      const addSub = (map: Map<string, Set<string>>, uid: string, subId: string) => {
        let set = map.get(uid);
        if (!set) {
          set = new Set();
          map.set(uid, set);
        }
        set.add(subId);
      };

      subActivities.forEach((s) => {
        const patch: Record<string, any> = {};
        const treasUser = s.treasurerOfficialId ? activeByOfficialId.get(s.treasurerOfficialId) : undefined;
        if (treasUser) {
          addSub(treasurerSubIdsByUid, treasUser.id, s.id);
          if (s.treasurerUid !== treasUser.id) patch.treasurerUid = treasUser.id;
        }
        const pptkUser = s.pptkOfficialId ? activeByOfficialId.get(s.pptkOfficialId) : undefined;
        if (pptkUser) {
          addSub(pptkSubIdsByUid, pptkUser.id, s.id);
          if (s.pptkUid !== pptkUser.id) patch.pptkUid = pptkUser.id;
        }
        const paUser = s.paKpaOfficialId ? activeByOfficialId.get(s.paKpaOfficialId) : undefined;
        if (paUser) {
          addSub(paKpaSubIdsByUid, paUser.id, s.id);
          if (s.paKpaUid !== paUser.id) patch.paKpaUid = paUser.id;
        }

        const expectedPbppForTargets = (s.pbppOfficialIds || [])
          .map((oid) => activeByOfficialId.get(oid)?.id || '')
          .filter(Boolean);
        expectedPbppForTargets.forEach((uid) => addSub(pbppSubIdsByUid, uid, s.id));

        const curPbppUids = s.pbppUids || [];
        let nextPbppUids = curPbppUids.filter((uid) => {
          if (!targetIdSet.has(uid)) return true;
          const tu = userById.get(uid);
          return Boolean(tu?.isActive && tu.officialId && (s.pbppOfficialIds || []).includes(tu.officialId));
        });
        expectedPbppForTargets.forEach((uid) => {
          if (!nextPbppUids.includes(uid)) nextPbppUids.push(uid);
        });
        nextPbppUids = nextPbppUids.slice(0, 20);
        if (
          nextPbppUids.length !== curPbppUids.length ||
          nextPbppUids.some((u, idx) => curPbppUids[idx] !== u)
        ) {
          patch.pbppUids = nextPbppUids;
        }

        queuePatch('sub_activities', s.id, patch);
      });

      activities.forEach((a) => {
        const paUser = a.paKpaOfficialId ? activeByOfficialId.get(a.paKpaOfficialId) : undefined;
        if (paUser && a.paKpaUid !== paUser.id) {
          queuePatch('activities', a.id, { paKpaUid: paUser.id });
        }
      });

      budgetAccounts.forEach((b) => {
        const patch: Record<string, any> = {};
        activeUsers.forEach((u) => {
          if (treasurerSubIdsByUid.get(u.id)?.has(b.subActivityId) && b.treasurerUid !== u.id) {
            patch.treasurerUid = u.id;
          }
          if (pptkSubIdsByUid.get(u.id)?.has(b.subActivityId) && b.pptkUid !== u.id) {
            patch.pptkUid = u.id;
          }
          if (paKpaSubIdsByUid.get(u.id)?.has(b.subActivityId) && b.paKpaUid !== u.id) {
            patch.paKpaUid = u.id;
          }
        });
        queuePatch('budget_accounts', b.id, patch);
      });

      cashAccounts.forEach((c) => {
        const matchedUser =
          (c.treasurerOfficialId ? activeByOfficialId.get(c.treasurerOfficialId) : undefined) ||
          activeUsers.find((u) => treasurerSubIdsByUid.get(u.id)?.has(c.subActivityId));
        if (matchedUser && c.treasurerUid !== matchedUser.id) {
          queuePatch('cash_accounts', c.id, { treasurerUid: matchedUser.id });
        }
      });

      const treasurerMatchedTaxIds = new Map<string, string>();
      const matchedTaxViewerUids = new Map<string, Set<string>>();
      const treasurerMatchedPaymentIds = new Map<string, string>();
      const matchedPaymentViewerUids = new Map<string, Set<string>>();
      const addMatchedViewer = (map: Map<string, Set<string>>, recId: string, uid: string) => {
        let set = map.get(recId);
        if (!set) {
          set = new Set();
          map.set(recId, set);
        }
        set.add(uid);
      };

      const mergeViewers = (existingViewers: string[], additions: string[]) => {
        const merged = Array.from(new Set([...(existingViewers || []), ...additions].filter(Boolean))).slice(0, 20);
        const changed =
          merged.length !== (existingViewers || []).length ||
          merged.some((v, idx) => (existingViewers || [])[idx] !== v);
        return { merged, changed };
      };

      transactions.forEach((tx) => {
        const patch: Record<string, any> = {};
        const addViewers: string[] = [];
        activeUsers.forEach((u) => {
          const isFullViewer = u.role === 'BP' || u.role === 'ADMIN';
          const isTreas =
            (Boolean(u.officialId) && tx.treasurerOfficialId === u.officialId) ||
            Boolean(treasurerSubIdsByUid.get(u.id)?.has(tx.subActivityId));
          const isPptk = Boolean(pptkSubIdsByUid.get(u.id)?.has(tx.subActivityId));
          const isPaKpa = Boolean(paKpaSubIdsByUid.get(u.id)?.has(tx.subActivityId));
          const isPbpp = Boolean(pbppSubIdsByUid.get(u.id)?.has(tx.subActivityId));
          if (isTreas && tx.treasurerUid !== u.id) patch.treasurerUid = u.id;
          if (isPptk && tx.pptkUid !== u.id) patch.pptkUid = u.id;
          if (isPaKpa && tx.paKpaUid !== u.id) patch.paKpaUid = u.id;
          if (isFullViewer || isTreas || isPptk || isPaKpa || isPbpp) {
            addViewers.push(u.id);
          }
        });
        const { merged, changed } = mergeViewers(tx.viewerUids, addViewers);
        if (changed) patch.viewerUids = merged;
        queuePatch('transactions', tx.id, patch);
      });

      transactionTaxes.forEach((tt) => {
        const patch: Record<string, any> = {};
        const addViewers: string[] = [];
        activeUsers.forEach((u) => {
          const isFullViewer = u.role === 'BP' || u.role === 'ADMIN';
          const isTreas =
            (Boolean(u.officialId) && tt.treasurerOfficialId === u.officialId) ||
            Boolean(treasurerSubIdsByUid.get(u.id)?.has(tt.subActivityId));
          const isPptk = Boolean(pptkSubIdsByUid.get(u.id)?.has(tt.subActivityId));
          const isPaKpa = Boolean(paKpaSubIdsByUid.get(u.id)?.has(tt.subActivityId));
          const isPbpp = Boolean(pbppSubIdsByUid.get(u.id)?.has(tt.subActivityId));
          if (isTreas) {
            treasurerMatchedTaxIds.set(tt.id, u.id);
            if (tt.treasurerUid !== u.id) patch.treasurerUid = u.id;
          }
          if (isPptk && tt.pptkUid !== u.id) patch.pptkUid = u.id;
          if (isPaKpa && tt.paKpaUid !== u.id) patch.paKpaUid = u.id;
          if (isFullViewer || isTreas || isPptk || isPaKpa || isPbpp) {
            addViewers.push(u.id);
            addMatchedViewer(matchedTaxViewerUids, tt.id, u.id);
          }
        });
        const { merged, changed } = mergeViewers(tt.viewerUids, addViewers);
        if (changed) patch.viewerUids = merged;
        queuePatch('transaction_taxes', tt.id, patch);
      });

      taxPayments.forEach((tp) => {
        const patch: Record<string, any> = {};
        const addViewers: string[] = [];
        activeUsers.forEach((u) => {
          const isFullViewer = u.role === 'BP' || u.role === 'ADMIN';
          const isTreas =
            (Boolean(u.officialId) && tp.treasurerOfficialId === u.officialId) ||
            Boolean(treasurerSubIdsByUid.get(u.id)?.has(tp.subActivityId));
          const isPptk = Boolean(pptkSubIdsByUid.get(u.id)?.has(tp.subActivityId));
          const isPaKpa = Boolean(paKpaSubIdsByUid.get(u.id)?.has(tp.subActivityId));
          const isPbpp = Boolean(pbppSubIdsByUid.get(u.id)?.has(tp.subActivityId));
          if (isTreas) {
            treasurerMatchedPaymentIds.set(tp.id, u.id);
            if (tp.treasurerUid !== u.id) patch.treasurerUid = u.id;
          }
          if (isPptk && tp.pptkUid !== u.id) patch.pptkUid = u.id;
          if (isPaKpa && tp.paKpaUid !== u.id) patch.paKpaUid = u.id;
          if (isFullViewer || isTreas || isPptk || isPaKpa || isPbpp) {
            addViewers.push(u.id);
            addMatchedViewer(matchedPaymentViewerUids, tp.id, u.id);
          }
        });
        const { merged, changed } = mergeViewers(tp.viewerUids, addViewers);
        if (changed) patch.viewerUids = merged;
        queuePatch('tax_payments', tp.id, patch);
      });

      taxPaymentAllocations.forEach((al) => {
        const patch: Record<string, any> = {};
        const treasUid =
          treasurerMatchedPaymentIds.get(al.taxPaymentId) ||
          treasurerMatchedTaxIds.get(al.transactionTaxId) ||
          '';
        if (treasUid && al.treasurerUid !== treasUid) {
          patch.treasurerUid = treasUid;
        }
        const addViewers = [
          ...Array.from(matchedPaymentViewerUids.get(al.taxPaymentId) || []),
          ...Array.from(matchedTaxViewerUids.get(al.transactionTaxId) || []),
          ...activeUsers.filter((u) => u.role === 'BP' || u.role === 'ADMIN').map((u) => u.id),
        ];
        const { merged, changed } = mergeViewers(al.viewerUids, addViewers);
        if (changed) patch.viewerUids = merged;
        queuePatch('tax_payment_allocations', al.id, patch);
      });

      patchMap.forEach((entry) => {
        ops.push({ type: 'update', colName: entry.colName, id: entry.id, data: entry.data });
      });

      return ops;
    },
    [activities, subActivities, budgetAccounts, cashAccounts, transactions, transactionTaxes, taxPayments, taxPaymentAllocations],
  );

  const syncUserUidsToRecords = useCallback(
    async (targetUser: UserAccount) => {
      const ops = buildUidSyncOpsForUsers([targetUser]);
      if (ops.length > 0) {
        await commitStageOperations([ops]);
      }
    },
    [buildUidSyncOpsForUsers, commitStageOperations],
  );

  // One-time Admin UID reconciliation per session so existing docs missing UIDs for NIP users are healed automatically
  useEffect(() => {
    if (!firebaseUser || !userAccount?.isActive || !allSnapshotsReady) return;
    const isAdminUser =
      userAccount.role === 'ADMIN' ||
      firebaseUser.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();
    if (!isAdminUser) return;
    if (autoSyncedAdminUidRef.current === firebaseUser.uid) return;
    if (users.length === 0) return;

    autoSyncedAdminUidRef.current = firebaseUser.uid;
    const ops = buildUidSyncOpsForUsers(users);
    if (ops.length === 0) return;

    commitStageOperations([ops]).catch((err) => {
      console.error('Auto UID reconciliation error:', err);
    });
  }, [firebaseUser, userAccount, allSnapshotsReady, users, buildUidSyncOpsForUsers, commitStageOperations]);

  const saveUserAccount = async (user: UserAccount) => {
    try {
      await updateDoc(doc(db, 'users', user.id), {
        displayName: user.displayName.trim().slice(0, 200),
        role: user.role,
        officialId: (user.officialId || '').slice(0, 128),
        isActive: user.isActive,
      });
      await syncUserUidsToRecords(user);
      await logAudit({
        entityType: 'USER',
        entityId: user.id,
        action: 'UPDATE',
        reason: 'Pembaruan peran & status pengguna',
        beforeSummary: '-',
        afterSummary: `${user.email} -> ${user.role} (Aktif: ${user.isActive})`,
      });
      pushToast('success', 'Akun pengguna berhasil disimpan.');
    } catch (err: any) {
      pushToast('error', `Gagal memperbarui akun pengguna: ${err?.message || 'Periksa izin akses'}`);
      handleFirestoreError(err, OperationType.WRITE, `users/${user.id}`);
    }
  };

  const provisionNipUserAccount = async (params: {
    nip: string;
    displayName: string;
    role: UserRole;
    officialId?: string;
    password?: string;
  }): Promise<boolean> => {
    const digits = normalizeNip(params.nip);
    if (digits.length < 6) {
      pushToast('error', 'NIP harus terdiri dari minimal 6 digit angka.');
      return false;
    }
    const email = nipToAuthEmail(digits);
    const rawPw = (params.password || DEFAULT_NIP_PASSWORD).trim() || DEFAULT_NIP_PASSWORD;
    const fbPw = toFirebaseNipPassword(rawPw);
    const secondaryAppName = `nip_prov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const secondaryApp = initializeApp(firebaseConfig, secondaryAppName);
    const secondaryAuth = getAuth(secondaryApp);

    try {
      let uid = '';
      try {
        const cred = await createUserWithEmailAndPassword(secondaryAuth, email, fbPw);
        uid = cred.user.uid;
      } catch (authErr: any) {
        if (authErr?.code === 'auth/email-already-in-use') {
          try {
            const cred = await signInWithEmailAndPassword(secondaryAuth, email, fbPw);
            uid = cred.user.uid;
          } catch {
            const existingByEmail = users.find((u) => u.email.toLowerCase() === email);
            if (existingByEmail) {
              uid = existingByEmail.id;
            } else {
              pushToast(
                'error',
                `NIP ${digits} sudah terdaftar dengan password berbeda. Gunakan password yang sebelumnya ditetapkan untuk menautkan ulang.`,
              );
              return false;
            }
          }
        } else if (authErr?.code === 'auth/operation-not-allowed') {
          pushToast(
            'error',
            'Aktifkan metode login Email/Password terlebih dahulu di Firebase Console (Authentication -> Sign-in method -> Email/Password).',
          );
          return false;
        } else {
          throw authErr;
        }
      }

      const matchedOfficialId =
        (params.officialId || '').trim() ||
        officials.find((o) => o.isActive && normalizeNip(o.nip) === digits)?.id ||
        '';
      const profile: UserAccount = {
        id: uid,
        email,
        displayName: (params.displayName || `NIP ${digits}`).trim().slice(0, 200),
        role: params.role,
        officialId: matchedOfficialId.slice(0, 128),
        isActive: true,
      };
      await setDoc(doc(db, 'users', uid), profile);
      await syncUserUidsToRecords(profile);
      await logAudit({
        entityType: 'USER',
        entityId: uid,
        action: 'CREATE',
        reason: `Aktivasi akun login NIP (${params.role})`,
        beforeSummary: '-',
        afterSummary: `NIP ${digits} (${profile.displayName}) sebagai ${profile.role}`,
      });
      pushToast('success', `Akun login NIP ${digits} (${profile.displayName}) aktif dengan peran ${profile.role}.`);
      return true;
    } catch (err: any) {
      pushToast('error', `Gagal mengaktifkan akun NIP: ${err?.message || 'Periksa izin akses'}`);
      return false;
    } finally {
      try {
        await signOut(secondaryAuth);
      } catch {
        // ignore
      }
      try {
        await deleteApp(secondaryApp);
      } catch {
        // ignore
      }
    }
  };

  const bulkProvisionBpBppNipAccounts = async (password = DEFAULT_NIP_PASSWORD): Promise<number> => {
    const bpBppOfficials = officials.filter(
      (o) =>
        o.isActive &&
        (o.officialType === 'BP' || o.officialType === 'BPP' || o.officialType === 'PBPP') &&
        normalizeNip(o.nip).length >= 6,
    );
    if (bpBppOfficials.length === 0) {
      pushToast('info', 'Belum ada profil pejabat BP, BPP, atau PBPP yang aktif.');
      return 0;
    }
    let count = 0;
    for (const off of bpBppOfficials) {
      const email = nipToAuthEmail(off.nip);
      const alreadyLinked = users.find((u) => u.email.toLowerCase() === email && u.isActive);
      if (alreadyLinked) {
        if (alreadyLinked.officialId !== off.id) {
          const patched = { ...alreadyLinked, officialId: off.id };
          await updateDoc(doc(db, 'users', alreadyLinked.id), { officialId: off.id });
          await syncUserUidsToRecords(patched);
        } else {
          await syncUserUidsToRecords(alreadyLinked);
        }
        continue;
      }
      const ok = await provisionNipUserAccount({
        nip: off.nip,
        displayName: formatOfficialName(off),
        role: off.officialType === 'BP' ? 'BP' : off.officialType === 'PBPP' ? 'PBPP' : 'BPP',
        officialId: off.id,
        password,
      });
      if (ok) count++;
      else break;
    }
    if (count > 0) {
      pushToast('success', `${count} akun login NIP BP/BPP/PBPP berhasil diaktifkan.`);
    }
    return count;
  };

  const saveRolePermission = async (config: RolePermissionConfig) => {
    const clean: RolePermissionConfig = {
      id: config.id,
      label: config.label.trim().slice(0, 100),
      description: (config.description || '').trim().slice(0, 400),
      allowedMenus: Array.from(new Set(config.allowedMenus)).slice(0, 60),
      updatedAt: new Date().toISOString(),
    };
    try {
      await setDoc(doc(db, 'role_permissions', clean.id), clean);
      await logAudit({
        entityType: 'ROLE_PERMISSION',
        entityId: clean.id,
        action: 'UPDATE',
        reason: `Pembaruan hak akses menu untuk peran ${clean.id}`,
        beforeSummary: '-',
        afterSummary: `${clean.id}: ${clean.allowedMenus.length} menu diizinkan`,
      });
      pushToast('success', `Hak akses peran ${clean.label} berhasil disimpan.`);
    } catch (err: any) {
      pushToast('error', `Gagal menyimpan hak akses peran: ${err?.message || 'Periksa izin akses'}`);
      handleFirestoreError(err, OperationType.WRITE, `role_permissions/${clean.id}`);
    }
  };

  const saveUserInvite = async (invite: UserInvite, isNew = false) => {
    const cleanInv: UserInvite = {
      ...invite,
      email: invite.email.trim().toLowerCase().slice(0, 200),
      displayName: invite.displayName.trim().slice(0, 200),
      officialId: (invite.officialId || '').slice(0, 128),
    };
    try {
      if (isNew) {
        await setDoc(doc(db, 'user_invites', cleanInv.id), cleanInv);
      } else {
        await updateDoc(doc(db, 'user_invites', cleanInv.id), {
          displayName: cleanInv.displayName,
          role: cleanInv.role,
          officialId: cleanInv.officialId,
          isActive: cleanInv.isActive,
        });
      }
      await logAudit({
        entityType: 'USER_INVITE',
        entityId: cleanInv.id,
        action: isNew ? 'CREATE' : 'UPDATE',
        reason: 'Pra-registrasi email pengguna SIPANDA',
        beforeSummary: '-',
        afterSummary: `${cleanInv.email} (${cleanInv.role})`,
      });
      pushToast('success', 'Undangan pengguna berhasil disimpan.');
    } catch (err: any) {
      pushToast('error', `Gagal menyimpan undangan pengguna: ${err?.message || 'Periksa izin akses'}`);
      handleFirestoreError(err, OperationType.WRITE, `user_invites/${cleanInv.id}`);
    }
  };

  const deleteUserInvite = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'user_invites', id));
      pushToast('success', 'Undangan pengguna dihapus.');
    } catch (err: any) {
      pushToast('error', `Gagal menghapus undangan: ${err?.message || 'Periksa izin akses'}`);
      handleFirestoreError(err, OperationType.DELETE, `user_invites/${id}`);
    }
  };

  const saveTaxType = async (taxType: TaxType, isNew = false) => {
    const cleanTax: TaxType = {
      ...taxType,
      taxCode: taxType.taxCode.trim().slice(0, 64),
      taxName: taxType.taxName.trim().slice(0, 200),
      defaultRate: Math.max(0, Number(taxType.defaultRate) || 0),
      taxBase: (taxType.taxBase || '').trim().slice(0, 128),
      effectiveStartDate: (taxType.effectiveStartDate || '').slice(0, 32),
      effectiveEndDate: (taxType.effectiveEndDate || '').slice(0, 32),
      description: (taxType.description || '').trim().slice(0, 400),
    };
    try {
      if (isNew) {
        await setDoc(doc(db, 'tax_types', cleanTax.id), cleanTax);
      } else {
        await updateDoc(doc(db, 'tax_types', cleanTax.id), {
          taxCode: cleanTax.taxCode,
          taxName: cleanTax.taxName,
          status: cleanTax.status,
          defaultRate: cleanTax.defaultRate,
          calculationMethod: cleanTax.calculationMethod,
          taxBase: cleanTax.taxBase,
          effectiveStartDate: cleanTax.effectiveStartDate,
          effectiveEndDate: cleanTax.effectiveEndDate,
          description: cleanTax.description,
        });
      }
      await logAudit({
        entityType: 'TAX_TYPE',
        entityId: cleanTax.id,
        action: isNew ? 'CREATE' : 'UPDATE',
        reason: 'Pembaruan master jenis pajak',
        beforeSummary: '-',
        afterSummary: `${cleanTax.taxCode} ${cleanTax.taxName} (${cleanTax.defaultRate}% ${cleanTax.calculationMethod})`,
      });
      pushToast('success', 'Master jenis pajak berhasil disimpan.');
    } catch (err: any) {
      pushToast('error', `Gagal menyimpan jenis pajak: ${err?.message || 'Periksa izin akses'}`);
      handleFirestoreError(err, OperationType.WRITE, `tax_types/${cleanTax.id}`);
    }
  };

  const saveTaxRate = async (rate: TaxRate, isNew = false) => {
    const cleanRate: TaxRate = {
      ...rate,
      rate: Math.max(0, Number(rate.rate) || 0),
      taxBase: (rate.taxBase || '').trim().slice(0, 128),
      effectiveStartDate: (rate.effectiveStartDate || '').slice(0, 32),
      effectiveEndDate: (rate.effectiveEndDate || '').slice(0, 32),
      notes: (rate.notes || '').trim().slice(0, 300),
    };
    try {
      if (isNew) {
        await setDoc(doc(db, 'tax_rates', cleanRate.id), cleanRate);
      } else {
        await updateDoc(doc(db, 'tax_rates', cleanRate.id), {
          rate: cleanRate.rate,
          calculationMethod: cleanRate.calculationMethod,
          taxBase: cleanRate.taxBase,
          effectiveStartDate: cleanRate.effectiveStartDate,
          effectiveEndDate: cleanRate.effectiveEndDate,
          isActive: cleanRate.isActive,
          notes: cleanRate.notes,
        });
      }
      await logAudit({
        entityType: 'TAX_RATE',
        entityId: cleanRate.id,
        action: isNew ? 'CREATE' : 'UPDATE',
        reason: 'Pembaruan tarif pajak',
        beforeSummary: '-',
        afterSummary: `Tarif ${cleanRate.rate}% (${cleanRate.calculationMethod}) mulai ${cleanRate.effectiveStartDate}`,
      });
      pushToast('success', 'Tarif pajak berhasil disimpan.');
    } catch (err: any) {
      pushToast('error', `Gagal menyimpan tarif pajak: ${err?.message || 'Periksa izin akses'}`);
      handleFirestoreError(err, OperationType.WRITE, `tax_rates/${cleanRate.id}`);
    }
  };

  const saveTransactionWithTaxes = async (params: {
    tx: Omit<Transaction, 'id' | 'paKpaUid' | 'pptkUid' | 'treasurerUid' | 'viewerUids' | 'createdByUid'> & { id?: string };
    taxes: {
      taxTypeId: string;
      taxCode: string;
      taxName: string;
      taxBaseAmount: number;
      rate: number;
      taxAmount: number;
      withholdingDate: string;
      withholdingReference: string;
      description: string;
    }[];
  }): Promise<string> => {
    if (!firebaseUser || !userAccount) throw new Error('Belum login');
    const sub = subActivities.find((s) => s.id === params.tx.subActivityId);
    const uids = resolveRoleUids(sub);
    const txId = params.tx.id || makeDocId('tx');

    const fallbackTreasurerId =
      params.tx.treasurerOfficialId ||
      sub?.treasurerOfficialId ||
      officials.find((o) => o.officialType === 'BPP' || o.officialType === 'BP')?.id ||
      'off_bpp_novi';

    const fullTx: Transaction = {
      ...params.tx,
      id: txId,
      txNumber: params.tx.txNumber.trim().slice(0, 128),
      bkuNumber: (params.tx.bkuNumber || '').trim().slice(0, 128),
      proofNumber: (params.tx.proofNumber || '').trim().slice(0, 128),
      spjNumber: (params.tx.spjNumber || '').trim().slice(0, 128),
      treasurerOfficialId: fallbackTreasurerId.slice(0, 128),
      description: params.tx.description.trim().slice(0, 800),
      recipientName: (params.tx.recipientName || '').trim().slice(0, 200),
      expenseCategory: (params.tx.expenseCategory || '').trim().slice(0, 128),
      grossAmount: Math.max(0, Number(params.tx.grossAmount) || 0),
      totalTaxAmount: Math.max(0, Number(params.tx.totalTaxAmount) || 0),
      netAmount: Math.max(0, Number(params.tx.netAmount) || 0),
      notes: (params.tx.notes || '').trim().slice(0, 500),
      supportingDocName: (params.tx.supportingDocName || '').trim().slice(0, 250),
      correctionReason: (params.tx.correctionReason || '').trim().slice(0, 400),
      paKpaUid: uids.paKpaUid,
      pptkUid: uids.pptkUid,
      treasurerUid: uids.treasurerUid || firebaseUser.uid,
      viewerUids: uids.viewerUids,
      createdByUid: firebaseUser.uid,
    };

    const batch = writeBatch(db);
    batch.set(doc(db, 'transactions', txId), fullTx);

    const month = parseInt(params.tx.txDate.split('-')[1] || String(params.tx.month), 10);

    params.taxes.forEach((taxItem) => {
      if (taxItem.taxAmount <= 0) return;
      const ttId = makeDocId('tt');
      const txTax: TransactionTax = {
        id: ttId,
        fiscalYearId: fullTx.fiscalYearId,
        transactionId: txId,
        subActivityId: fullTx.subActivityId,
        treasurerOfficialId: fullTx.treasurerOfficialId,
        paKpaUid: fullTx.paKpaUid,
        pptkUid: fullTx.pptkUid,
        treasurerUid: fullTx.treasurerUid,
        viewerUids: fullTx.viewerUids,
        taxTypeId: taxItem.taxTypeId,
        taxCode: taxItem.taxCode.slice(0, 64),
        taxName: taxItem.taxName.slice(0, 128),
        taxBaseAmount: Math.max(0, Number(taxItem.taxBaseAmount) || 0),
        rate: Math.max(0, Number(taxItem.rate) || 0),
        taxAmount: Math.max(0, Number(taxItem.taxAmount) || 0),
        withholdingDate: taxItem.withholdingDate || fullTx.txDate,
        month,
        withholdingReference: (taxItem.withholdingReference || fullTx.proofNumber || fullTx.txNumber).slice(0, 128),
        paidAmount: 0,
        remainingAmount: Math.max(0, Number(taxItem.taxAmount) || 0),
        paymentStatus: 'BELUM_DISETOR',
        description: (taxItem.description || taxItem.taxName).trim().slice(0, 600),
        status: 'AKTIF',
      };
      batch.set(doc(db, 'transaction_taxes', ttId), txTax);
    });

    try {
      await batch.commit();
      await logAudit({
        fiscalYearId: fullTx.fiscalYearId,
        entityType: 'TRANSACTION',
        entityId: txId,
        action: 'CREATE',
        reason: `Input ${fullTx.txKind}`,
        beforeSummary: '-',
        afterSummary: `${fullTx.txNumber} | Bruto: Rp ${fullTx.grossAmount.toLocaleString('id-ID')} | Pajak: Rp ${fullTx.totalTaxAmount.toLocaleString('id-ID')} | Bersih: Rp ${fullTx.netAmount.toLocaleString('id-ID')}`,
      });
      pushToast('success', 'Transaksi berhasil disimpan dan seluruh laporan telah diperbarui.');
      return txId;
    } catch (err: any) {
      pushToast('error', `Gagal menyimpan transaksi: ${err?.message || 'Periksa izin & data masukan'}`);
      handleFirestoreError(err, OperationType.WRITE, `transactions/${txId}`);
    }
  };

  const updateNpdTransaction = async (params: {
    tx: Transaction;
    txDate: string;
    txNumber: string;
    budgetAccountId: string;
    paymentMethod: Transaction['paymentMethod'];
    description: string;
    recipientName: string;
    grossAmount: number;
    notes: string;
    supportingDocName: string;
  }): Promise<boolean> => {
    if (!firebaseUser || !userAccount) return false;
    const { tx } = params;
    if (tx.status === 'DIKUNCI' && effectiveRole !== 'ADMIN') {
      pushToast('error', 'Transaksi NPD berstatus DIKUNCI hanya dapat diubah oleh Administrator.');
      return false;
    }
    const cleanGross = Math.max(0, Number(params.grossAmount) || 0);
    const month = parseInt(params.txDate.split('-')[1] || String(tx.month), 10);
    const patch = {
      txDate: params.txDate,
      month,
      txNumber: params.txNumber.trim().slice(0, 128),
      budgetAccountId: (params.budgetAccountId || '').slice(0, 128),
      paymentMethod: params.paymentMethod,
      description: params.description.trim().slice(0, 800),
      recipientName: params.recipientName.trim().slice(0, 200),
      grossAmount: cleanGross,
      netAmount: cleanGross,
      notes: (params.notes || '').trim().slice(0, 500),
      supportingDocName: (params.supportingDocName || '').trim().slice(0, 250),
    };
    try {
      await updateDoc(doc(db, 'transactions', tx.id), patch);
      await logAudit({
        fiscalYearId: tx.fiscalYearId,
        entityType: 'TRANSACTION',
        entityId: tx.id,
        action: 'UPDATE',
        reason: `Edit transaksi NPD ${patch.txNumber}`,
        beforeSummary: `${tx.txNumber} (${tx.txDate}) Rp ${tx.grossAmount.toLocaleString('id-ID')}`,
        afterSummary: `${patch.txNumber} (${patch.txDate}) Rp ${cleanGross.toLocaleString('id-ID')}`,
      });
      pushToast('success', `Data NPD ${patch.txNumber} berhasil diperbarui.`);
      return true;
    } catch (err: any) {
      pushToast('error', `Gagal memperbarui NPD: ${err?.message || 'Periksa izin akses'}`);
      handleFirestoreError(err, OperationType.UPDATE, `transactions/${tx.id}`);
      return false;
    }
  };

  const updateExpenseTransactionWithTaxes = async (params: {
    tx: Transaction;
    txDate: string;
    txNumber: string;
    proofNumber: string;
    spjNumber: string;
    budgetAccountId: string;
    paymentMethod: Transaction['paymentMethod'];
    expenseCategory: string;
    recipientName: string;
    description: string;
    grossAmount: number;
    notes: string;
    supportingDocName: string;
    taxes: {
      id?: string;
      taxTypeId: string;
      taxCode: string;
      taxName: string;
      taxBaseAmount: number;
      rate: number;
      taxAmount: number;
      withholdingDate: string;
      withholdingReference: string;
      description: string;
    }[];
  }): Promise<boolean> => {
    if (!firebaseUser || !userAccount) return false;
    const { tx } = params;
    if (tx.status === 'DIKUNCI' && effectiveRole !== 'ADMIN') {
      pushToast('error', 'Transaksi pengeluaran berstatus DIKUNCI hanya dapat diubah oleh Administrator.');
      return false;
    }

    const existingTaxes = transactionTaxes.filter((tt) => tt.transactionId === tx.id && tt.status === 'AKTIF');
    const keptIds = new Set(params.taxes.map((t) => t.id).filter(Boolean) as string[]);

    const removedPaidTax = existingTaxes.find((tt) => !keptIds.has(tt.id) && tt.paidAmount > 0);
    if (removedPaidTax) {
      pushToast(
        'error',
        `Potongan ${removedPaidTax.taxName} sudah disetor. Hapus penyetoran pajak terkait sebelum menghapus potongan tersebut.`,
      );
      return false;
    }

    for (const item of params.taxes) {
      if (item.id) {
        const prev = existingTaxes.find((tt) => tt.id === item.id);
        if (prev && item.taxAmount < prev.paidAmount) {
          pushToast(
            'error',
            `Nominal ${item.taxName} tidak boleh lebih kecil dari pajak yang sudah disetor (Rp ${prev.paidAmount.toLocaleString('id-ID')}).`,
          );
          return false;
        }
      }
    }

    const cleanGross = Math.max(0, Number(params.grossAmount) || 0);
    const totalTaxAmount = params.taxes.reduce((s, x) => s + Math.max(0, Number(x.taxAmount) || 0), 0);
    const netAmount = Math.max(0, cleanGross - totalTaxAmount);
    const month = parseInt(params.txDate.split('-')[1] || String(tx.month), 10);

    const batch = writeBatch(db);
    batch.update(doc(db, 'transactions', tx.id), {
      txDate: params.txDate,
      month,
      txNumber: params.txNumber.trim().slice(0, 128),
      proofNumber: (params.proofNumber || '').trim().slice(0, 128),
      spjNumber: (params.spjNumber || '').trim().slice(0, 128),
      budgetAccountId: (params.budgetAccountId || '').slice(0, 128),
      paymentMethod: params.paymentMethod,
      expenseCategory: (params.expenseCategory || '').trim().slice(0, 128),
      recipientName: (params.recipientName || '').trim().slice(0, 200),
      description: params.description.trim().slice(0, 800),
      grossAmount: cleanGross,
      totalTaxAmount,
      netAmount,
      notes: (params.notes || '').trim().slice(0, 500),
      supportingDocName: (params.supportingDocName || '').trim().slice(0, 250),
    });

    existingTaxes
      .filter((tt) => !keptIds.has(tt.id))
      .forEach((tt) => {
        batch.delete(doc(db, 'transaction_taxes', tt.id));
      });

    params.taxes.forEach((item) => {
      const cleanAmt = Math.max(0, Number(item.taxAmount) || 0);
      if (cleanAmt <= 0) return;
      const wDate = item.withholdingDate || params.txDate;
      const wMonth = parseInt(wDate.split('-')[1] || String(month), 10);
      const wRef = (item.withholdingReference || params.proofNumber || params.txNumber).slice(0, 128);

      if (item.id) {
        const prev = existingTaxes.find((tt) => tt.id === item.id);
        const paid = prev ? prev.paidAmount : 0;
        const remaining = Math.max(0, cleanAmt - paid);
        const paymentStatus =
          remaining === 0 ? 'SUDAH_DISETOR' : paid > 0 ? 'SEBAGIAN_DISETOR' : 'BELUM_DISETOR';
        batch.update(doc(db, 'transaction_taxes', item.id), {
          taxTypeId: item.taxTypeId,
          taxCode: item.taxCode.slice(0, 64),
          taxName: item.taxName.slice(0, 128),
          taxBaseAmount: Math.max(0, Number(item.taxBaseAmount) || 0),
          rate: Math.max(0, Number(item.rate) || 0),
          taxAmount: cleanAmt,
          withholdingDate: wDate,
          month: wMonth,
          withholdingReference: wRef,
          remainingAmount: remaining,
          paymentStatus,
          description: (item.description || item.taxName).trim().slice(0, 600),
        });
      } else {
        const ttId = makeDocId('tt');
        const newTax: TransactionTax = {
          id: ttId,
          fiscalYearId: tx.fiscalYearId,
          transactionId: tx.id,
          subActivityId: tx.subActivityId,
          treasurerOfficialId: tx.treasurerOfficialId,
          paKpaUid: tx.paKpaUid,
          pptkUid: tx.pptkUid,
          treasurerUid: tx.treasurerUid,
          viewerUids: tx.viewerUids,
          taxTypeId: item.taxTypeId,
          taxCode: item.taxCode.slice(0, 64),
          taxName: item.taxName.slice(0, 128),
          taxBaseAmount: Math.max(0, Number(item.taxBaseAmount) || 0),
          rate: Math.max(0, Number(item.rate) || 0),
          taxAmount: cleanAmt,
          withholdingDate: wDate,
          month: wMonth,
          withholdingReference: wRef,
          paidAmount: 0,
          remainingAmount: cleanAmt,
          paymentStatus: 'BELUM_DISETOR',
          description: (item.description || item.taxName).trim().slice(0, 600),
          status: 'AKTIF',
        };
        batch.set(doc(db, 'transaction_taxes', ttId), newTax);
      }
    });

    try {
      await batch.commit();
      await logAudit({
        fiscalYearId: tx.fiscalYearId,
        entityType: 'TRANSACTION',
        entityId: tx.id,
        action: 'UPDATE',
        reason: `Edit pengeluaran ${params.txNumber}`,
        beforeSummary: `${tx.txNumber} Bruto: Rp ${tx.grossAmount.toLocaleString('id-ID')}`,
        afterSummary: `${params.txNumber} Bruto: Rp ${cleanGross.toLocaleString('id-ID')} | Pajak: Rp ${totalTaxAmount.toLocaleString('id-ID')}`,
      });
      pushToast('success', 'Transaksi pengeluaran & potongan pajak berhasil diperbarui.');
      return true;
    } catch (err: any) {
      pushToast('error', `Gagal memperbarui transaksi pengeluaran: ${err?.message || 'Periksa izin akses'}`);
      handleFirestoreError(err, OperationType.UPDATE, `transactions/${tx.id}`);
      return false;
    }
  };

  const updateTransactionTax = async (params: {
    tax: TransactionTax;
    taxTypeId: string;
    taxCode: string;
    taxName: string;
    taxBaseAmount: number;
    rate: number;
    taxAmount: number;
    withholdingDate: string;
    withholdingReference: string;
    description: string;
  }): Promise<boolean> => {
    if (!firebaseUser || !userAccount) return false;
    const { tax } = params;
    const parentTx = transactions.find((t) => t.id === tax.transactionId);
    if (parentTx && parentTx.status === 'DIKUNCI' && effectiveRole !== 'ADMIN') {
      pushToast('error', 'Transaksi induk berstatus DIKUNCI. Buka kunci melalui Administrator.');
      return false;
    }
    const cleanAmt = Math.max(0, Number(params.taxAmount) || 0);
    if (cleanAmt < tax.paidAmount) {
      pushToast(
        'error',
        `Nominal pajak tidak boleh lebih kecil dari pajak yang sudah disetor (Rp ${tax.paidAmount.toLocaleString('id-ID')}).`,
      );
      return false;
    }
    const remaining = Math.max(0, cleanAmt - tax.paidAmount);
    const paymentStatus =
      remaining === 0 ? 'SUDAH_DISETOR' : tax.paidAmount > 0 ? 'SEBAGIAN_DISETOR' : 'BELUM_DISETOR';
    const wMonth = parseInt(params.withholdingDate.split('-')[1] || String(tax.month), 10);

    const batch = writeBatch(db);
    batch.update(doc(db, 'transaction_taxes', tax.id), {
      taxTypeId: params.taxTypeId,
      taxCode: params.taxCode.slice(0, 64),
      taxName: params.taxName.slice(0, 128),
      taxBaseAmount: Math.max(0, Number(params.taxBaseAmount) || 0),
      rate: Math.max(0, Number(params.rate) || 0),
      taxAmount: cleanAmt,
      withholdingDate: params.withholdingDate,
      month: wMonth,
      withholdingReference: (params.withholdingReference || '').trim().slice(0, 128),
      remainingAmount: remaining,
      paymentStatus,
      description: (params.description || params.taxName).trim().slice(0, 600),
    });

    if (parentTx) {
      const otherTaxes = transactionTaxes.filter(
        (x) => x.transactionId === parentTx.id && x.status === 'AKTIF' && x.id !== tax.id,
      );
      const nextTotalTax = otherTaxes.reduce((s, x) => s + x.taxAmount, 0) + cleanAmt;
      const nextNet = Math.max(0, parentTx.grossAmount - nextTotalTax);
      batch.update(doc(db, 'transactions', parentTx.id), {
        totalTaxAmount: nextTotalTax,
        netAmount: nextNet,
      });
    }

    try {
      await batch.commit();
      await logAudit({
        fiscalYearId: tax.fiscalYearId,
        entityType: 'TRANSACTION_TAX',
        entityId: tax.id,
        action: 'UPDATE',
        reason: `Edit potongan pajak ${params.taxName}`,
        beforeSummary: `${tax.taxName} Rp ${tax.taxAmount.toLocaleString('id-ID')}`,
        afterSummary: `${params.taxName} Rp ${cleanAmt.toLocaleString('id-ID')}`,
      });
      pushToast('success', 'Potongan pajak berhasil diperbarui dan transaksi induk ikut disesuaikan.');
      return true;
    } catch (err: any) {
      pushToast('error', `Gagal memperbarui potongan pajak: ${err?.message || 'Periksa izin akses'}`);
      handleFirestoreError(err, OperationType.UPDATE, `transaction_taxes/${tax.id}`);
      return false;
    }
  };

  const updateTaxPayment = async (params: {
    payment: TaxPayment;
    paymentDate: string;
    paymentReference: string;
    ntpn: string;
    description: string;
    proofFileName: string;
  }): Promise<boolean> => {
    if (!firebaseUser || !userAccount) return false;
    const { payment } = params;
    const month = parseInt(params.paymentDate.split('-')[1] || String(payment.month), 10);
    const patch = {
      paymentDate: params.paymentDate,
      month,
      paymentReference: params.paymentReference.trim().slice(0, 128),
      ntpn: (params.ntpn || '').trim().slice(0, 128),
      description: params.description.trim().slice(0, 600),
      proofFileName: (params.proofFileName || '').trim().slice(0, 250),
    };
    try {
      await updateDoc(doc(db, 'tax_payments', payment.id), patch);
      await logAudit({
        fiscalYearId: payment.fiscalYearId,
        entityType: 'TAX_PAYMENT',
        entityId: payment.id,
        action: 'UPDATE',
        reason: `Edit penyetoran pajak ${payment.taxName} (${patch.ntpn || patch.paymentReference})`,
        beforeSummary: `${payment.paymentReference} | NTPN: ${payment.ntpn || '-'} | ${payment.paymentDate}`,
        afterSummary: `${patch.paymentReference} | NTPN: ${patch.ntpn || '-'} | ${patch.paymentDate}`,
      });
      pushToast('success', 'Data penyetoran pajak berhasil diperbarui.');
      return true;
    } catch (err: any) {
      pushToast('error', `Gagal memperbarui penyetoran pajak: ${err?.message || 'Periksa izin akses'}`);
      handleFirestoreError(err, OperationType.UPDATE, `tax_payments/${payment.id}`);
      return false;
    }
  };

  const correctOrCancelTransaction = async (params: {
    tx: Transaction;
    action: 'EDIT' | 'CANCEL' | 'REVERSE' | 'LOCK' | 'UNLOCK';
    updatedFields?: Partial<Transaction>;
    reason: string;
  }) => {
    if (!firebaseUser || !userAccount) return;
    const { tx, action, updatedFields, reason } = params;
    const batch = writeBatch(db);

    if (action === 'LOCK') {
      batch.update(doc(db, 'transactions', tx.id), { status: 'DIKUNCI', correctionReason: reason });
    } else if (action === 'UNLOCK') {
      batch.update(doc(db, 'transactions', tx.id), { status: 'AKTIF', correctionReason: reason });
    } else if (action === 'CANCEL') {
      batch.update(doc(db, 'transactions', tx.id), { status: 'DIBATALKAN', correctionReason: reason });
      transactionTaxes
        .filter((tt) => tt.transactionId === tx.id && tt.status === 'AKTIF')
        .forEach((tt) => {
          batch.update(doc(db, 'transaction_taxes', tt.id), { status: 'DIBATALKAN' });
        });
    } else if (action === 'EDIT' && updatedFields) {
      const nextMonth = updatedFields.txDate
        ? parseInt(updatedFields.txDate.split('-')[1], 10)
        : tx.month;
      batch.update(doc(db, 'transactions', tx.id), {
        ...updatedFields,
        month: nextMonth,
        status: 'DIKOREKSI',
        correctionReason: reason,
      });
    } else if (action === 'REVERSE') {
      // Mark original as DIKOREKSI and create a reversal/replacement transaction if updatedFields provided
      batch.update(doc(db, 'transactions', tx.id), {
        status: 'DIBATALKAN',
        correctionReason: `Dibalik/dikoreksi: ${reason}`,
      });
      transactionTaxes
        .filter((tt) => tt.transactionId === tx.id && tt.status === 'AKTIF')
        .forEach((tt) => {
          batch.update(doc(db, 'transaction_taxes', tt.id), { status: 'DIBATALKAN' });
        });
      if (updatedFields) {
        const revId = makeDocId('tx');
        const revTx: Transaction = {
          ...tx,
          ...updatedFields,
          id: revId,
          txNumber: `${tx.txNumber}-REV`,
          status: 'AKTIF',
          reversedFromId: tx.id,
          correctionReason: reason,
          createdByUid: firebaseUser.uid,
        };
        batch.set(doc(db, 'transactions', revId), revTx);
      }
    }

    try {
      await batch.commit();
      await logAudit({
        fiscalYearId: tx.fiscalYearId,
        entityType: 'TRANSACTION',
        entityId: tx.id,
        action,
        reason,
        beforeSummary: `${tx.txNumber} (${tx.status}) Rp ${tx.grossAmount.toLocaleString('id-ID')}`,
        afterSummary: `${action} -> ${updatedFields?.grossAmount ? `Rp ${updatedFields.grossAmount.toLocaleString('id-ID')}` : reason}`,
      });
      pushToast('success', `Tindakan ${action} pada transaksi berhasil diproses.`);
    } catch (err: any) {
      pushToast('error', `Gagal memproses koreksi transaksi: ${err?.message || 'Periksa izin akses'}`);
      handleFirestoreError(err, OperationType.UPDATE, `transactions/${tx.id}`);
    }
  };

  const saveTaxPaymentWithAllocations = async (params: {
    paymentDate: string;
    taxType: TaxType;
    subActivityId: string;
    paymentReference: string;
    ntpn: string;
    description: string;
    proofFileName: string;
    allocations: { transactionTax: TransactionTax; allocatedAmount: number }[];
  }) => {
    if (!firebaseUser || !userAccount) return;
    const totalAmount = params.allocations.reduce((s, a) => s + a.allocatedAmount, 0);
    if (totalAmount <= 0) throw new Error('Nominal penyetoran harus lebih dari 0.');

    for (const item of params.allocations) {
      if (item.allocatedAmount > item.transactionTax.remainingAmount) {
        throw new Error(
          `Nominal setor (${item.allocatedAmount}) melebihi sisa kewajiban pajak (${item.transactionTax.remainingAmount}).`,
        );
      }
    }

    const sub = subActivities.find((s) => s.id === params.subActivityId);
    const uids = resolveRoleUids(sub);
    const payId = makeDocId('tp');
    const month = parseInt(params.paymentDate.split('-')[1] || '8', 10);

    const paymentDoc: TaxPayment = {
      id: payId,
      fiscalYearId: sub?.fiscalYearId || selectedFiscalYearId,
      subActivityId: params.subActivityId,
      treasurerOfficialId: sub?.treasurerOfficialId || 'off_bpp_novi',
      paKpaUid: uids.paKpaUid,
      pptkUid: uids.pptkUid,
      treasurerUid: uids.treasurerUid || firebaseUser.uid,
      viewerUids: uids.viewerUids,
      paymentDate: params.paymentDate,
      month,
      paymentReference: params.paymentReference,
      taxTypeId: params.taxType.id,
      taxCode: params.taxType.taxCode,
      taxName: params.taxType.taxName,
      amount: totalAmount,
      ntpn: params.ntpn,
      description: params.description,
      proofFileName: params.proofFileName,
      status: 'AKTIF',
    };

    const batch = writeBatch(db);
    batch.set(doc(db, 'tax_payments', payId), paymentDoc);

    for (const item of params.allocations) {
      const allocId = makeDocId('alloc');
      const allocDoc: TaxPaymentAllocation = {
        id: allocId,
        fiscalYearId: paymentDoc.fiscalYearId,
        taxPaymentId: payId,
        transactionTaxId: item.transactionTax.id,
        allocatedAmount: item.allocatedAmount,
        treasurerUid: paymentDoc.treasurerUid,
        viewerUids: paymentDoc.viewerUids,
      };
      batch.set(doc(db, 'tax_payment_allocations', allocId), allocDoc);

      const newPaid = item.transactionTax.paidAmount + item.allocatedAmount;
      const newRemaining = Math.max(0, item.transactionTax.taxAmount - newPaid);
      const nextStatus =
        newRemaining === 0
          ? 'SUDAH_DISETOR'
          : newPaid > 0
            ? 'SEBAGIAN_DISETOR'
            : 'BELUM_DISETOR';

      batch.update(doc(db, 'transaction_taxes', item.transactionTax.id), {
        paidAmount: newPaid,
        remainingAmount: newRemaining,
        paymentStatus: nextStatus,
      });
    }

    try {
      await batch.commit();
      await logAudit({
        fiscalYearId: paymentDoc.fiscalYearId,
        entityType: 'TAX_PAYMENT',
        entityId: payId,
        action: 'CREATE',
        reason: `Penyetoran ${params.taxType.taxName} (NTPN: ${params.ntpn || '-'})`,
        beforeSummary: '-',
        afterSummary: `Disetor Rp ${totalAmount.toLocaleString('id-ID')} untuk ${params.allocations.length} pemotongan`,
      });
      pushToast('success', 'Penyetoran pajak berhasil dicatat dan saldo kewajiban diperbarui.');
    } catch (err: any) {
      pushToast('error', `Gagal mencatat penyetoran pajak: ${err?.message || 'Periksa izin akses'}`);
      handleFirestoreError(err, OperationType.WRITE, `tax_payments/${payId}`);
    }
  };

  const deleteTransaction = async (tx: Transaction): Promise<boolean> => {
    if (!firebaseUser || !userAccount) return false;
    if (tx.status === 'DIKUNCI' && effectiveRole !== 'ADMIN') {
      pushToast('error', 'Transaksi berstatus DIKUNCI hanya dapat dihapus oleh Administrator.');
      return false;
    }

    if (tx.txKind === 'NPD_PENERIMAAN') {
      const linkedBelanja = transactions.filter((b) => {
        if (b.txKind !== 'BELANJA' || b.status === 'DIBATALKAN' || b.id === tx.id) return false;
        const link = parseNpdLinkNotes(b.notes);
        if (link.npdId) return link.npdId === tx.id;
        if (tx.id.startsWith('tx_2026_') && b.id.startsWith('tx_2026_')) {
          if (b.subActivityId !== tx.subActivityId || b.month !== tx.month) return false;
          if (tx.budgetAccountId) return b.budgetAccountId === tx.budgetAccountId;
          return true;
        }
        return false;
      });
      if (linkedBelanja.length > 0) {
        pushToast(
          'error',
          `NPD ${tx.txNumber} sudah digunakan oleh ${linkedBelanja.length} transaksi belanja. Hapus transaksi belanja terkait terlebih dahulu.`,
        );
        return false;
      }
    }

    const linkedTaxes = transactionTaxes.filter((tt) => tt.transactionId === tx.id);
    const hasPaidTax = linkedTaxes.some(
      (tt) => tt.paidAmount > 0 || taxPaymentAllocations.some((a) => a.transactionTaxId === tt.id),
    );
    if (hasPaidTax) {
      pushToast(
        'error',
        'Transaksi ini memiliki potongan pajak yang sudah disetor. Hapus penyetoran pajak terkait terlebih dahulu di menu Penyetoran Pajak.',
      );
      return false;
    }

    const batch = writeBatch(db);
    linkedTaxes.forEach((tt) => {
      batch.delete(doc(db, 'transaction_taxes', tt.id));
    });
    batch.delete(doc(db, 'transactions', tx.id));

    try {
      await batch.commit();
      await logAudit({
        fiscalYearId: tx.fiscalYearId,
        entityType: 'TRANSACTION',
        entityId: tx.id,
        action: 'DELETE',
        reason: `Hapus transaksi ${tx.txKind}`,
        beforeSummary: `${tx.txNumber} (${tx.bkuNumber || '-'}) Rp ${tx.grossAmount.toLocaleString('id-ID')}`,
        afterSummary: 'Dihapus permanen',
      });
      pushToast(
        'success',
        tx.txKind === 'NPD_PENERIMAAN'
          ? `Transaksi NPD ${tx.txNumber} berhasil dihapus.`
          : `Transaksi ${tx.bkuNumber || tx.txNumber} berhasil dihapus.`,
      );
      return true;
    } catch (err: any) {
      pushToast('error', `Gagal menghapus transaksi: ${err?.message || 'Periksa izin akses'}`);
      handleFirestoreError(err, OperationType.DELETE, `transactions/${tx.id}`);
    }
  };

  const deleteTransactionTax = async (tt: TransactionTax): Promise<boolean> => {
    if (!firebaseUser || !userAccount) return false;
    const hasPayments =
      tt.paidAmount > 0 || taxPaymentAllocations.some((a) => a.transactionTaxId === tt.id);
    if (hasPayments) {
      pushToast(
        'error',
        'Potongan pajak ini sudah memiliki penyetoran. Hapus data penyetoran pajak terkait terlebih dahulu di menu Penyetoran Pajak.',
      );
      return false;
    }

    const parentTx = transactions.find((t) => t.id === tt.transactionId);
    if (parentTx && parentTx.status === 'DIKUNCI' && effectiveRole !== 'ADMIN') {
      pushToast(
        'error',
        'Transaksi belanja induk berstatus DIKUNCI. Buka kunci melalui Administrator terlebih dahulu.',
      );
      return false;
    }

    const batch = writeBatch(db);
    batch.delete(doc(db, 'transaction_taxes', tt.id));
    if (parentTx && tt.status === 'AKTIF') {
      const remainingActiveTaxes = transactionTaxes.filter(
        (x) => x.transactionId === parentTx.id && x.status === 'AKTIF' && x.id !== tt.id,
      );
      const nextTotalTax = remainingActiveTaxes.reduce((s, x) => s + x.taxAmount, 0);
      const nextNet = Math.max(0, parentTx.grossAmount - nextTotalTax);
      batch.update(doc(db, 'transactions', parentTx.id), {
        totalTaxAmount: nextTotalTax,
        netAmount: nextNet,
      });
    }

    try {
      await batch.commit();
      await logAudit({
        fiscalYearId: tt.fiscalYearId,
        entityType: 'TRANSACTION_TAX',
        entityId: tt.id,
        action: 'DELETE',
        reason: `Hapus potongan pajak ${tt.taxName}`,
        beforeSummary: `${tt.taxName} (${tt.withholdingReference}) Rp ${tt.taxAmount.toLocaleString('id-ID')}`,
        afterSummary: 'Dihapus permanen & nilai bersih transaksi induk diperbarui',
      });
      pushToast('success', 'Potongan pajak berhasil dihapus.');
      return true;
    } catch (err: any) {
      pushToast('error', `Gagal menghapus potongan pajak: ${err?.message || 'Periksa izin akses'}`);
      handleFirestoreError(err, OperationType.DELETE, `transaction_taxes/${tt.id}`);
    }
  };

  const deleteTaxPayment = async (payment: TaxPayment): Promise<boolean> => {
    if (!firebaseUser || !userAccount) return false;

    const allocs = taxPaymentAllocations.filter((a) => a.taxPaymentId === payment.id);
    const revertedByTaxId = new Map<string, number>();
    allocs.forEach((a) => {
      revertedByTaxId.set(a.transactionTaxId, (revertedByTaxId.get(a.transactionTaxId) || 0) + a.allocatedAmount);
    });

    const batch = writeBatch(db);
    revertedByTaxId.forEach((revertedAmt, ttId) => {
      const tt = transactionTaxes.find((x) => x.id === ttId);
      if (tt && tt.status === 'AKTIF') {
        const nextPaid = Math.max(0, tt.paidAmount - revertedAmt);
        const nextRemaining = Math.max(0, tt.taxAmount - nextPaid);
        const nextStatus =
          nextPaid <= 0
            ? 'BELUM_DISETOR'
            : nextRemaining <= 0
              ? 'SUDAH_DISETOR'
              : 'SEBAGIAN_DISETOR';
        batch.update(doc(db, 'transaction_taxes', tt.id), {
          paidAmount: nextPaid,
          remainingAmount: nextRemaining,
          paymentStatus: nextStatus,
        });
      }
    });

    allocs.forEach((a) => {
      batch.delete(doc(db, 'tax_payment_allocations', a.id));
    });
    batch.delete(doc(db, 'tax_payments', payment.id));

    try {
      await batch.commit();
      await logAudit({
        fiscalYearId: payment.fiscalYearId,
        entityType: 'TAX_PAYMENT',
        entityId: payment.id,
        action: 'DELETE',
        reason: `Hapus penyetoran pajak ${payment.taxName} (${payment.ntpn || payment.paymentReference})`,
        beforeSummary: `${payment.taxName} | NTPN: ${payment.ntpn || '-'} | Rp ${payment.amount.toLocaleString('id-ID')}`,
        afterSummary: 'Dihapus permanen & saldo kewajiban pajak dikembalikan',
      });
      pushToast('success', 'Penyetoran pajak berhasil dihapus dan saldo kewajiban pajak dikembalikan.');
      return true;
    } catch (err: any) {
      pushToast('error', `Gagal menghapus penyetoran pajak: ${err?.message || 'Periksa izin akses'}`);
      handleFirestoreError(err, OperationType.DELETE, `tax_payments/${payment.id}`);
    }
  };

  const saveCashAccount = async (cash: CashAccount) => {
    const cleanCash: CashAccount = {
      ...cash,
      cashOnHand: Math.max(0, Number(cash.cashOnHand) || 0),
      bankBalance: Math.max(0, Number(cash.bankBalance) || 0),
      openingBalance: Math.max(0, Number(cash.openingBalance) || 0),
      notes: (cash.notes || '').trim().slice(0, 300),
    };
    try {
      const exists = cashAccounts.some((c) => c.id === cleanCash.id);
      if (exists) {
        await updateDoc(doc(db, 'cash_accounts', cleanCash.id), {
          cashOnHand: cleanCash.cashOnHand,
          bankBalance: cleanCash.bankBalance,
          openingBalance: cleanCash.openingBalance,
          notes: cleanCash.notes,
          treasurerUid: cleanCash.treasurerUid,
        });
      } else {
        await setDoc(doc(db, 'cash_accounts', cleanCash.id), cleanCash);
      }
      pushToast('success', 'Posisi kas tunai dan saldo bank berhasil diperbarui.');
    } catch (err: any) {
      pushToast('error', `Gagal menyimpan posisi kas: ${err?.message || 'Periksa izin akses'}`);
      handleFirestoreError(err, OperationType.WRITE, `cash_accounts/${cleanCash.id}`);
    }
  };

  const syncInitialDatabase = async () => {
    if (!firebaseUser || !userAccount) return;
    try {
      await writeSeedToFirestore(
        firebaseUser.uid,
        (userAccount.displayName || '').trim().slice(0, 200) || 'Administrator',
        false,
      );
      pushToast('success', 'Database awal BKPSDM Cilacap TA 2026 berhasil disinkronkan (11 Kegiatan, 31 Sub Kegiatan, 219 Rekening).');
    } catch (err: any) {
      pushToast('error', `Gagal sinkronisasi database awal: ${err?.message || 'Periksa izin akses'}`);
      handleFirestoreError(err, OperationType.WRITE, err?.failedPath || 'budget_accounts');
    }
  };

  const resetDemoData = async () => {
    if (!firebaseUser || !userAccount) return;
    try {
      await writeSeedToFirestore(
        firebaseUser.uid,
        (userAccount.displayName || '').trim().slice(0, 200) || 'Administrator',
        true,
      );
      pushToast('success', 'Data referensi BKPSDM Kabupaten Cilacap TA 2026 berhasil dimuat ulang.');
    } catch (err: any) {
      pushToast('error', `Gagal memuat ulang data referensi: ${err?.message || 'Periksa izin akses'}`);
      handleFirestoreError(err, OperationType.WRITE, err?.failedPath || 'organizations');
    }
  };

  const resetApplicationData = async (options: ResetDataOptions): Promise<number> => {
    if (!firebaseUser || !userAccount) return 0;
    const isAllYears = options.fiscalYearScope === 'ALL';
    const targetFyId = selectedFiscalYearId || activeFiscalYear?.id || 'fy_2026';

    const collectionsToDelete: string[] =
      options.scope === 'TX_ONLY'
        ? [
            'tax_payment_allocations',
            'transaction_taxes',
            'tax_payments',
            'transactions',
          ]
        : [
            'tax_payment_allocations',
            'transaction_taxes',
            'tax_payments',
            'transactions',
            'cash_accounts',
            'budget_changes',
            'budget_accounts',
            'assignments',
            'sub_activities',
            'activities',
            'budget_versions',
            ...(options.includeOfficials ? ['officials'] : []),
          ];

    let affectedCount = 0;

    try {
      for (const colName of collectionsToDelete) {
        const targetQuery = isAllYears
          ? collection(db, colName)
          : query(collection(db, colName), where('fiscalYearId', '==', targetFyId));
        const snap = await getDocs(targetQuery);
        if (snap.empty) continue;

        for (let i = 0; i < snap.docs.length; i += 400) {
          const chunk = snap.docs.slice(i, i + 400);
          const batch = writeBatch(db);
          chunk.forEach((d) => batch.delete(d.ref));
          await batch.commit();
          affectedCount += chunk.length;
        }
      }

      if (options.scope === 'TX_ONLY') {
        const cashQuery = isAllYears
          ? collection(db, 'cash_accounts')
          : query(collection(db, 'cash_accounts'), where('fiscalYearId', '==', targetFyId));
        const cashSnap = await getDocs(cashQuery);
        for (let i = 0; i < cashSnap.docs.length; i += 400) {
          const chunk = cashSnap.docs.slice(i, i + 400);
          const batch = writeBatch(db);
          chunk.forEach((d) =>
            batch.update(d.ref, {
              cashOnHand: 0,
              bankBalance: 0,
              openingBalance: 0,
              notes: 'Saldo kas direset untuk lembaran baru',
            }),
          );
          await batch.commit();
          affectedCount += chunk.length;
        }
      }

      try {
        Object.keys(localStorage).forEach((key) => {
          if (key.startsWith('sipanda_saved_vendors_')) {
            localStorage.removeItem(key);
          }
        });
      } catch {
        // ignore storage access issues
      }

      const fyLabel = isAllYears
        ? 'Semua Tahun Anggaran'
        : `TA ${fiscalYears.find((f) => f.id === targetFyId)?.year || targetFyId}`;

      await logAudit({
        fiscalYearId: isAllYears ? (activeFiscalYear?.id || targetFyId) : targetFyId,
        entityType: 'SYSTEM',
        entityId: isAllYears ? 'ALL_FISCAL_YEARS' : targetFyId,
        action: 'RESET_CLEAN',
        reason:
          options.scope === 'TX_ONLY'
            ? `Reset seluruh transaksi, pajak, dan saldo kas (${fyLabel})`
            : `Reset total data operasional & anggaran untuk membuka lembaran baru (${fyLabel}${options.includeOfficials ? ', termasuk pejabat' : ''})`,
        beforeSummary: '-',
        afterSummary: `${affectedCount} dokumen dibersihkan (${options.scope} · ${fyLabel}).`,
      });

      pushToast(
        'success',
        options.scope === 'TX_ONLY'
          ? `Reset transaksi & pajak selesai (${affectedCount} data dibersihkan). Master anggaran tetap aman.`
          : `Reset data lembaran baru selesai (${affectedCount} data dibersihkan). Silakan mulai input atau impor anggaran baru.`,
      );
      return affectedCount;
    } catch (err: any) {
      pushToast('error', `Gagal mereset data: ${err?.message || 'Periksa izin akses Administrator'}`);
      handleFirestoreError(err, OperationType.DELETE, 'reset_application_data');
      return 0;
    }
  };

  const restoreBackupData = async (payload: Record<string, any[]>) => {
    const stageCols = [
      ['organizations', 'fiscal_years', 'officials', 'activities', 'budget_versions', 'tax_types'],
      ['sub_activities', 'tax_rates'],
      ['assignments', 'budget_accounts', 'cash_accounts'],
      ['budget_changes', 'transactions', 'tax_payments'],
      ['transaction_taxes', 'tax_payment_allocations'],
    ];

    try {
      const scopedSet = new Set([
        'cash_accounts',
        'transactions',
        'tax_payments',
        'transaction_taxes',
        'tax_payment_allocations',
      ]);
      const isBootstrapAdmin =
        auth.currentUser?.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();

      const allCols = stageCols.flat();
      const existingMap: Record<string, Set<string>> = {};

      await Promise.all(
        allCols.map(async (c) => {
          if (isBootstrapAdmin || !scopedSet.has(c)) {
            const snap = await getDocs(collection(db, c));
            existingMap[c] = new Set(snap.docs.map((d) => d.id));
          } else {
            const items = Array.isArray(payload[c]) ? payload[c] : [];
            const found = new Set<string>();
            await Promise.all(
              items
                .filter((it) => it?.id)
                .map(async (it) => {
                  const id = String(it.id);
                  const s = await getDoc(doc(db, c, id));
                  if (s.exists()) found.add(id);
                }),
            );
            existingMap[c] = found;
          }
        }),
      );

      let count = 0;
      const stages = stageCols.map((cols) => {
        const ops: { type: 'set' | 'update'; colName: string; id: string; data: any }[] = [];
        for (const colName of cols) {
          const items = payload[colName];
          if (!Array.isArray(items)) continue;
          for (const item of items) {
            if (!item?.id) continue;
            const docId = String(item.id);
            const exists = existingMap[colName]?.has(docId);
            if (colName === 'tax_payment_allocations' && exists) {
              continue; // immutable collection
            }
            if (!exists) {
              ops.push({ type: 'set', colName, id: docId, data: item });
              count++;
            } else {
              // Preserve immutable keys like id/fiscalYearId on existing documents
              const mutableClone = { ...item };
              delete mutableClone.id;
              delete mutableClone.fiscalYearId;
              if (colName === 'budget_accounts') {
                delete mutableClone.activityId;
                delete mutableClone.subActivityId;
              }
              if (colName === 'transactions') {
                delete mutableClone.txKind;
                delete mutableClone.activityId;
                delete mutableClone.subActivityId;
                delete mutableClone.treasurerOfficialId;
                delete mutableClone.txNumber;
                delete mutableClone.reversedFromId;
                delete mutableClone.createdByUid;
              }
              ops.push({ type: 'update', colName, id: docId, data: mutableClone });
              count++;
            }
          }
        }
        return ops;
      });

      await commitStageOperations(stages);
      await logAudit({
        entityType: 'SYSTEM',
        entityId: 'BACKUP_RESTORE',
        action: 'RESTORE',
        reason: 'Pemulihan data dari file backup JSON',
        beforeSummary: '-',
        afterSummary: `${count} dokumen dipulihkan.`,
      });
      pushToast('success', `${count} dokumen berhasil dipulihkan dari backup.`);
    } catch (err: any) {
      pushToast('error', `Gagal memulihkan data backup: ${err?.message || 'Format atau izin tidak valid'}`);
      handleFirestoreError(err, OperationType.WRITE, 'backup_restore');
    }
  };

  const value: SipandaContextValue = {
    firebaseUser,
    userAccount,
    effectiveRole,
    previewRole,
    setPreviewRole,
    previewOfficialId,
    setPreviewOfficialId,
    authLoading,
    dataLoading,
    loginWithGoogle,
    loginWithNip,
    logout,
    organizations,
    organization,
    fiscalYears,
    selectedFiscalYearId,
    setSelectedFiscalYearId,
    activeFiscalYear,
    activities,
    subActivities,
    budgetAccounts,
    budgetVersions,
    budgetChanges,
    officials,
    assignments,
    users,
    userInvites,
    rolePermissions,
    allowedMenusForEffectiveRole,
    taxTypes,
    taxRates,
    transactions,
    transactionTaxes,
    taxPayments,
    taxPaymentAllocations,
    cashAccounts,
    auditLogs,
    scopedActivities,
    scopedSubActivities,
    scopedBudgetAccounts,
    scopedTransactions,
    scopedTransactionTaxes,
    scopedTaxPayments,
    duplicateBudgetStats,
    toasts,
    pushToast,
    dismissToast,
    saveOrganization,
    saveFiscalYear,
    setActiveFiscalYear,
    saveActivity,
    saveSubActivity,
    saveBudgetAccount,
    cleanupDuplicateBudgetData,
    importBudgetRows,
    saveBudgetChange,
    updateBudgetChangeStatus,
    saveOfficial,
    saveAssignment,
    saveActivityPbppAssignment,
    saveUserAccount,
    saveUserInvite,
    deleteUserInvite,
    provisionNipUserAccount,
    bulkProvisionBpBppNipAccounts,
    saveRolePermission,
    saveTaxType,
    saveTaxRate,
    saveTransactionWithTaxes,
    updateNpdTransaction,
    updateExpenseTransactionWithTaxes,
    updateTransactionTax,
    updateTaxPayment,
    correctOrCancelTransaction,
    saveTaxPaymentWithAllocations,
    deleteTransaction,
    deleteTransactionTax,
    deleteTaxPayment,
    saveCashAccount,
    syncInitialDatabase,
    resetDemoData,
    resetApplicationData,
    restoreBackupData,
  };

  return <SipandaContext.Provider value={value}>{children}</SipandaContext.Provider>;
};

export function useSipanda() {
  const ctx = useContext(SipandaContext);
  if (!ctx) throw new Error('useSipanda must be used inside SipandaProvider');
  return ctx;
}
