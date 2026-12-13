import { NavSectionId, RolePermissionConfig, UserRole } from '../types';

export interface MenuDefinition {
  id: NavSectionId;
  label: string;
  group: string;
}

export const ALL_MENU_DEFINITIONS: MenuDefinition[] = [
  { id: 'dashboard', label: 'Dashboard', group: 'Utama' },

  { id: 'skpd-identity', label: 'Identitas SKPD', group: 'Master Data' },
  { id: 'fiscal-years', label: 'Tahun Anggaran', group: 'Master Data' },
  { id: 'activities', label: 'Data Kegiatan', group: 'Master Data' },
  { id: 'sub-activities', label: 'Data Sub Kegiatan', group: 'Master Data' },
  { id: 'budget-accounts', label: 'Data Rekening Belanja', group: 'Master Data' },
  { id: 'budget-import', label: 'Import Anggaran Excel', group: 'Master Data' },
  { id: 'budget-definitive', label: 'Anggaran Definitif', group: 'Master Data' },
  { id: 'budget-changes', label: 'Perubahan Anggaran', group: 'Master Data' },

  { id: 'officials', label: 'Profil Pejabat', group: 'Data Pejabat & Pengguna' },
  { id: 'officials-pakpa', label: 'PA/KPA', group: 'Data Pejabat & Pengguna' },
  { id: 'officials-pptk', label: 'PPTK', group: 'Data Pejabat & Pengguna' },
  { id: 'officials-bp', label: 'Bendahara Pengeluaran', group: 'Data Pejabat & Pengguna' },
  { id: 'officials-bpp', label: 'Bendahara Pengeluaran Pembantu', group: 'Data Pejabat & Pengguna' },
  { id: 'officials-pbpp', label: 'Pembantu BPP (PBPP)', group: 'Data Pejabat & Pengguna' },
  { id: 'users-management', label: 'Manajemen Pengguna', group: 'Data Pejabat & Pengguna' },
  { id: 'assignments', label: 'Penugasan Kegiatan', group: 'Data Pejabat & Pengguna' },

  { id: 'tx-npd', label: 'Penerimaan NPD', group: 'Transaksi' },
  { id: 'tx-npd-list', label: 'Daftar Riwayat NPD', group: 'Transaksi' },
  { id: 'tx-expense', label: 'Input Pengeluaran', group: 'Transaksi' },
  { id: 'tx-expense-list', label: 'Daftar Pengeluaran Belanja', group: 'Transaksi' },
  { id: 'tx-tax-withholding', label: 'Potongan Pajak', group: 'Transaksi' },
  { id: 'tx-tax-payment', label: 'Penyetoran Pajak', group: 'Transaksi' },
  { id: 'tx-other', label: 'Transaksi Lainnya', group: 'Transaksi' },
  { id: 'tx-list', label: 'Daftar Transaksi', group: 'Transaksi' },
  { id: 'tx-correction', label: 'Koreksi Transaksi', group: 'Transaksi' },

  { id: 'report-bku', label: 'Buku Kas Umum', group: 'Laporan' },
  { id: 'report-rincian-objek', label: 'Rekapitulasi Per Rincian Objek', group: 'Laporan' },
  { id: 'report-spj-fungsional', label: 'SPJ Fungsional', group: 'Laporan' },
  { id: 'report-buku-pajak', label: 'Buku Pajak/PPh', group: 'Laporan' },
  { id: 'report-rekap-anggaran', label: 'Rekapitulasi Anggaran & Realisasi', group: 'Laporan' },
  { id: 'report-rekap-kegiatan', label: 'Rekapitulasi Per Kegiatan', group: 'Laporan' },
  { id: 'report-rekap-sub-kegiatan', label: 'Rekapitulasi Per Sub Kegiatan', group: 'Laporan' },
  { id: 'report-lra', label: 'Laporan Realisasi Anggaran', group: 'Laporan' },

  { id: 'monitoring-anggaran', label: 'Monitoring Anggaran', group: 'Monitoring' },
  { id: 'monitoring-realisasi', label: 'Monitoring Realisasi', group: 'Monitoring' },
  { id: 'monitoring-sisa-pagu', label: 'Monitoring Sisa Pagu', group: 'Monitoring' },
  { id: 'monitoring-bendahara', label: 'Monitoring Per Bendahara', group: 'Monitoring' },
  { id: 'monitoring-pajak', label: 'Monitoring Pajak', group: 'Monitoring' },

  { id: 'settings-tax', label: 'Pengaturan Pajak', group: 'Pengaturan' },
  { id: 'settings-rbac', label: 'Role Management & Hak Akses', group: 'Pengaturan' },
  { id: 'settings-bku', label: 'Pengaturan Nomor BKU', group: 'Pengaturan' },
  { id: 'settings-npd', label: 'Pengaturan Nomor NPD', group: 'Pengaturan' },
  { id: 'settings-report', label: 'Pengaturan Format Laporan', group: 'Pengaturan' },
  { id: 'settings-audit', label: 'Audit Trail', group: 'Pengaturan' },
  { id: 'settings-backup', label: 'Backup & Reset Data', group: 'Pengaturan' },
];

export const ALL_NAV_SECTION_IDS: NavSectionId[] = ALL_MENU_DEFINITIONS.map((m) => m.id);

export const ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: 'Administrator (ADMIN)',
  PA_KPA: 'PA / KPA',
  PPTK: 'PPTK',
  BP: 'Bendahara Pengeluaran (BP)',
  BPP: 'Bendahara Pengeluaran Pembantu (BPP)',
  PBPP: 'Pembantu Bendahara Pengeluaran Pembantu (PBPP)',
};

export const BPP_STANDARD_MENUS: NavSectionId[] = [
  'dashboard',
  'budget-changes',
  'tx-npd',
  'tx-npd-list',
  'tx-expense',
  'tx-expense-list',
  'tx-tax-withholding',
  'tx-tax-payment',
  'tx-list',
  'report-bku',
  'report-rincian-objek',
  'report-spj-fungsional',
  'report-buku-pajak',
  'report-rekap-anggaran',
  'report-rekap-kegiatan',
  'report-rekap-sub-kegiatan',
  'report-lra',
];

export const PBPP_STANDARD_MENUS: NavSectionId[] = [
  'dashboard',
  'budget-changes',
  'tx-npd',
  'tx-npd-list',
  'tx-expense',
  'tx-expense-list',
  'tx-tax-withholding',
  'tx-tax-payment',
  'tx-list',
  'report-bku',
  'report-rincian-objek',
  'report-spj-fungsional',
  'report-buku-pajak',
  'report-rekap-anggaran',
  'report-rekap-kegiatan',
  'report-rekap-sub-kegiatan',
  'report-lra',
  'monitoring-anggaran',
  'monitoring-realisasi',
  'monitoring-sisa-pagu',
  'monitoring-pajak',
];

export const DEFAULT_ROLE_PERMISSIONS: Record<UserRole, RolePermissionConfig> = {
  ADMIN: {
    id: 'ADMIN',
    label: 'Administrator (ADMIN)',
    description:
      'Akses penuh ke seluruh master data, import Excel, manajemen pengguna, role management, transaksi, laporan, dan pengaturan sistem.',
    allowedMenus: [...ALL_NAV_SECTION_IDS],
    updatedAt: '',
  },
  PA_KPA: {
    id: 'PA_KPA',
    label: 'PA / KPA',
    description:
      'Monitoring anggaran, persetujuan perubahan anggaran, penugasan pejabat, audit trail, dan seluruh laporan pertanggungjawaban.',
    allowedMenus: [
      'dashboard',
      'skpd-identity',
      'fiscal-years',
      'activities',
      'sub-activities',
      'budget-accounts',
      'budget-definitive',
      'budget-changes',
      'officials',
      'officials-pakpa',
      'officials-pptk',
      'officials-bp',
      'officials-bpp',
      'officials-pbpp',
      'assignments',
      'tx-npd-list',
      'tx-expense-list',
      'tx-list',
      'report-bku',
      'report-rincian-objek',
      'report-spj-fungsional',
      'report-buku-pajak',
      'report-rekap-anggaran',
      'report-rekap-kegiatan',
      'report-rekap-sub-kegiatan',
      'report-lra',
      'monitoring-anggaran',
      'monitoring-realisasi',
      'monitoring-sisa-pagu',
      'monitoring-bendahara',
      'monitoring-pajak',
      'settings-audit',
    ],
    updatedAt: '',
  },
  PPTK: {
    id: 'PPTK',
    label: 'PPTK',
    description:
      'Monitoring realisasi, sisa pagu, usulan perubahan anggaran, pemotongan pajak, dan laporan pengendalian sub kegiatan penugasan.',
    allowedMenus: [
      'dashboard',
      'activities',
      'sub-activities',
      'budget-accounts',
      'budget-definitive',
      'budget-changes',
      'tx-npd-list',
      'tx-expense-list',
      'tx-tax-withholding',
      'tx-list',
      'report-bku',
      'report-rincian-objek',
      'report-spj-fungsional',
      'report-buku-pajak',
      'report-rekap-anggaran',
      'report-rekap-kegiatan',
      'report-rekap-sub-kegiatan',
      'report-lra',
      'monitoring-anggaran',
      'monitoring-realisasi',
      'monitoring-sisa-pagu',
      'monitoring-pajak',
    ],
    updatedAt: '',
  },
  BP: {
    id: 'BP',
    label: 'Bendahara Pengeluaran (BP)',
    description:
      'Akses Bendahara Pengeluaran SKPD: input perubahan anggaran, NPD, pengeluaran, pajak, transaksi lainnya, monitoring, dan seluruh laporan.',
    allowedMenus: [
      'dashboard',
      'activities',
      'sub-activities',
      'budget-accounts',
      'budget-definitive',
      'budget-changes',
      'tx-npd',
      'tx-npd-list',
      'tx-expense',
      'tx-expense-list',
      'tx-tax-withholding',
      'tx-tax-payment',
      'tx-other',
      'tx-list',
      'tx-correction',
      'report-bku',
      'report-rincian-objek',
      'report-spj-fungsional',
      'report-buku-pajak',
      'report-rekap-anggaran',
      'report-rekap-kegiatan',
      'report-rekap-sub-kegiatan',
      'report-lra',
      'monitoring-anggaran',
      'monitoring-realisasi',
      'monitoring-sisa-pagu',
      'monitoring-bendahara',
      'monitoring-pajak',
    ],
    updatedAt: '',
  },
  BPP: {
    id: 'BPP',
    label: 'Bendahara Pengeluaran Pembantu (BPP)',
    description:
      'Tugas khusus BPP: input perubahan anggaran, input penerimaan NPD, input pengeluaran, dan melihat seluruh laporan pada sub kegiatan penugasannya.',
    allowedMenus: [...BPP_STANDARD_MENUS],
    updatedAt: '',
  },
  PBPP: {
    id: 'PBPP',
    label: 'Pembantu Bendahara Pengeluaran Pembantu (PBPP)',
    description:
      'Pembantu BPP yang membantu penginputan perubahan anggaran, NPD, pengeluaran, pajak, dan melihat laporan tanpa hak tanda tangan dokumen.',
    allowedMenus: [...PBPP_STANDARD_MENUS],
    updatedAt: '',
  },
};

export function getAllowedMenusForRole(
  role: UserRole,
  rolePermissions: RolePermissionConfig[],
): NavSectionId[] {
  if (role === 'ADMIN') {
    return ALL_NAV_SECTION_IDS;
  }
  const custom = rolePermissions.find((r) => r.id === role);
  if (custom && Array.isArray(custom.allowedMenus) && custom.allowedMenus.length > 0) {
    const isLegacyConfig = !custom.updatedAt || custom.updatedAt < '2026-12-06';
    if (!isLegacyConfig) {
      return custom.allowedMenus;
    }
    const merged = [...custom.allowedMenus];
    if (!merged.includes('dashboard')) {
      merged.unshift('dashboard');
    }
    if ((merged.includes('tx-npd') || merged.includes('tx-list')) && !merged.includes('tx-npd-list')) {
      merged.push('tx-npd-list');
    }
    if ((merged.includes('tx-expense') || merged.includes('tx-list')) && !merged.includes('tx-expense-list')) {
      merged.push('tx-expense-list');
    }
    return merged;
  }
  return DEFAULT_ROLE_PERMISSIONS[role]?.allowedMenus || BPP_STANDARD_MENUS;
}
