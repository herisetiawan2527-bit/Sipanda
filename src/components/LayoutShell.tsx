import React, { useEffect, useRef, useState } from 'react';
import {
  Database,
  UserCog,
  ArrowLeftRight,
  FileBarChart2,
  TrendingUp,
  Briefcase,
  Landmark,
  BadgeCheck,
  UserPlus,
  PieChart,
  Gauge,
  LayoutDashboard,
  Building2,
  Calendar,
  FolderTree,
  Layers,
  CreditCard,
  FileSpreadsheet,
  Wallet,
  GitCompare,
  Users,
  UserCheck,
  Shield,
  ClipboardList,
  ArrowDownCircle,
  ArrowUpCircle,
  Percent,
  Send,
  Repeat,
  ListOrdered,
  FileEdit,
  BookOpen,
  FileText,
  FileCheck2,
  Receipt,
  BarChart3,
  Activity as ActivityIcon,
  Eye,
  Settings,
  Hash,
  LayoutTemplate,
  History,
  DatabaseBackup,
  LogOut,
  Menu,
  X,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  AlertCircle,
  Info,
} from 'lucide-react';
import { useSipanda } from '../context/SipandaContext';
import { NavSectionId, UserRole } from '../types';
import {
  APP_FONTS,
  AppFontId,
  applyAppFontCssVars,
  readSavedAppFont,
  saveAppFont,
} from '../utils/appFonts';
import { SearchableSelect } from './SearchableSelect';

interface MenuItem {
  id: NavSectionId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: UserRole[];
}

interface MenuGroup {
  key: string;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  items: MenuItem[];
}

const MENU_GROUPS: MenuGroup[] = [
  {
    key: 'main',
    title: 'UTAMA',
    icon: LayoutDashboard,
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['ADMIN', 'PA_KPA', 'PPTK', 'BP', 'BPP', 'PBPP'] },
    ],
  },
  {
    key: 'master',
    title: 'MASTER DATA',
    icon: Database,
    items: [
      { id: 'skpd-identity', label: 'Identitas SKPD', icon: Building2, roles: ['ADMIN', 'PA_KPA'] },
      { id: 'fiscal-years', label: 'Tahun Anggaran', icon: Calendar, roles: ['ADMIN', 'PA_KPA'] },
      { id: 'activities', label: 'Data Kegiatan', icon: FolderTree, roles: ['ADMIN', 'PA_KPA', 'PPTK', 'BP'] },
      { id: 'sub-activities', label: 'Data Sub Kegiatan', icon: Layers, roles: ['ADMIN', 'PA_KPA', 'PPTK', 'BP', 'BPP'] },
      { id: 'budget-accounts', label: 'Data Rekening Belanja', icon: CreditCard, roles: ['ADMIN', 'PA_KPA', 'PPTK', 'BP', 'BPP'] },
      { id: 'budget-import', label: 'Import Anggaran Excel', icon: FileSpreadsheet, roles: ['ADMIN'] },
      { id: 'budget-definitive', label: 'Anggaran Definitif', icon: Wallet, roles: ['ADMIN', 'PA_KPA', 'PPTK', 'BP', 'BPP'] },
      { id: 'budget-changes', label: 'Perubahan Anggaran', icon: GitCompare, roles: ['ADMIN', 'PA_KPA', 'PPTK', 'BP', 'BPP', 'PBPP'] },
    ],
  },
  {
    key: 'officials',
    title: 'DATA PEJABAT DAN PENGGUNA',
    icon: UserCog,
    items: [
      { id: 'officials', label: 'Profil Pejabat', icon: Users, roles: ['ADMIN', 'PA_KPA'] },
      { id: 'officials-pakpa', label: 'PA/KPA', icon: UserCheck, roles: ['ADMIN', 'PA_KPA'] },
      { id: 'officials-pptk', label: 'PPTK', icon: Briefcase, roles: ['ADMIN', 'PA_KPA'] },
      { id: 'officials-bp', label: 'Bendahara Pengeluaran', icon: Landmark, roles: ['ADMIN', 'PA_KPA'] },
      { id: 'officials-bpp', label: 'Bendahara Pengeluaran Pembantu', icon: BadgeCheck, roles: ['ADMIN', 'PA_KPA'] },
      { id: 'officials-pbpp', label: 'Pembantu BPP (PBPP)', icon: UserPlus, roles: ['ADMIN', 'PA_KPA'] },
      { id: 'users-management', label: 'Manajemen Pengguna', icon: Shield, roles: ['ADMIN'] },
      { id: 'assignments', label: 'Penugasan Kegiatan', icon: ClipboardList, roles: ['ADMIN', 'PA_KPA'] },
    ],
  },
  {
    key: 'transactions',
    title: 'TRANSAKSI',
    icon: ArrowLeftRight,
    items: [
      { id: 'tx-npd', label: 'Penerimaan NPD', icon: ArrowDownCircle, roles: ['ADMIN', 'BP', 'BPP', 'PBPP'] },
      { id: 'tx-npd-list', label: 'Daftar Riwayat NPD', icon: ClipboardList, roles: ['ADMIN', 'PA_KPA', 'PPTK', 'BP', 'BPP', 'PBPP'] },
      { id: 'tx-expense', label: 'Input Pengeluaran', icon: ArrowUpCircle, roles: ['ADMIN', 'BP', 'BPP', 'PBPP'] },
      { id: 'tx-expense-list', label: 'Daftar Pengeluaran Belanja', icon: Receipt, roles: ['ADMIN', 'PA_KPA', 'PPTK', 'BP', 'BPP', 'PBPP'] },
      { id: 'tx-tax-withholding', label: 'Potongan Pajak', icon: Percent, roles: ['ADMIN', 'BP', 'BPP', 'PBPP', 'PPTK'] },
      { id: 'tx-tax-payment', label: 'Penyetoran Pajak', icon: Send, roles: ['ADMIN', 'BP', 'BPP', 'PBPP'] },
      { id: 'tx-other', label: 'Transaksi Lainnya', icon: Repeat, roles: ['ADMIN', 'BP', 'BPP'] },
      { id: 'tx-list', label: 'Daftar Transaksi', icon: ListOrdered, roles: ['ADMIN', 'PA_KPA', 'PPTK', 'BP', 'BPP', 'PBPP'] },
      { id: 'tx-correction', label: 'Koreksi Transaksi', icon: FileEdit, roles: ['ADMIN', 'BP', 'BPP'] },
    ],
  },
  {
    key: 'reports',
    title: 'LAPORAN',
    icon: FileBarChart2,
    items: [
      { id: 'report-bku', label: 'Buku Kas Umum', icon: BookOpen, roles: ['ADMIN', 'PA_KPA', 'PPTK', 'BP', 'BPP', 'PBPP'] },
      { id: 'report-rincian-objek', label: 'Rekapitulasi Per Rincian Objek', icon: FileText, roles: ['ADMIN', 'PA_KPA', 'PPTK', 'BP', 'BPP', 'PBPP'] },
      { id: 'report-spj-fungsional', label: 'SPJ Fungsional', icon: FileCheck2, roles: ['ADMIN', 'PA_KPA', 'PPTK', 'BP', 'BPP', 'PBPP'] },
      { id: 'report-buku-pajak', label: 'Buku Pajak/PPh', icon: Receipt, roles: ['ADMIN', 'PA_KPA', 'PPTK', 'BP', 'BPP', 'PBPP'] },
      { id: 'report-rekap-anggaran', label: 'Rekapitulasi Anggaran & Realisasi', icon: BarChart3, roles: ['ADMIN', 'PA_KPA', 'PPTK', 'BP', 'BPP', 'PBPP'] },
      { id: 'report-rekap-kegiatan', label: 'Rekapitulasi Per Kegiatan', icon: PieChart, roles: ['ADMIN', 'PA_KPA', 'PPTK', 'BP', 'BPP', 'PBPP'] },
      { id: 'report-rekap-sub-kegiatan', label: 'Rekapitulasi Per Sub Kegiatan', icon: Layers, roles: ['ADMIN', 'PA_KPA', 'PPTK', 'BP', 'BPP', 'PBPP'] },
      { id: 'report-lra', label: 'Laporan Realisasi Anggaran', icon: FileSpreadsheet, roles: ['ADMIN', 'PA_KPA', 'PPTK', 'BP', 'BPP', 'PBPP'] },
    ],
  },
  {
    key: 'monitoring',
    title: 'MONITORING',
    icon: ActivityIcon,
    items: [
      { id: 'monitoring-anggaran', label: 'Monitoring Anggaran', icon: ActivityIcon, roles: ['ADMIN', 'PA_KPA', 'PPTK', 'BP', 'BPP', 'PBPP'] },
      { id: 'monitoring-realisasi', label: 'Monitoring Realisasi', icon: TrendingUp, roles: ['ADMIN', 'PA_KPA', 'PPTK', 'BP', 'BPP', 'PBPP'] },
      { id: 'monitoring-sisa-pagu', label: 'Monitoring Sisa Pagu', icon: Gauge, roles: ['ADMIN', 'PA_KPA', 'PPTK', 'BP', 'BPP', 'PBPP'] },
      { id: 'monitoring-bendahara', label: 'Monitoring Per Bendahara', icon: Eye, roles: ['ADMIN', 'PA_KPA', 'BP'] },
      { id: 'monitoring-pajak', label: 'Monitoring Pajak', icon: Receipt, roles: ['ADMIN', 'PA_KPA', 'PPTK', 'BP', 'BPP', 'PBPP'] },
    ],
  },
  {
    key: 'settings',
    title: 'PENGATURAN',
    icon: Settings,
    items: [
      { id: 'settings-tax', label: 'Pengaturan Pajak', icon: Percent, roles: ['ADMIN'] },
      { id: 'settings-rbac', label: 'Role Management & Hak Akses', icon: Shield, roles: ['ADMIN'] },
      { id: 'settings-bku', label: 'Pengaturan Nomor BKU', icon: Hash, roles: ['ADMIN'] },
      { id: 'settings-npd', label: 'Pengaturan Nomor NPD', icon: ListOrdered, roles: ['ADMIN'] },
      { id: 'settings-report', label: 'Pengaturan Format Laporan', icon: LayoutTemplate, roles: ['ADMIN'] },
      { id: 'settings-audit', label: 'Audit Trail', icon: History, roles: ['ADMIN', 'PA_KPA'] },
      { id: 'settings-backup', label: 'Backup & Reset Data', icon: DatabaseBackup, roles: ['ADMIN'] },
    ],
  },
];

export const LayoutShell: React.FC<{
  activeNav: NavSectionId;
  onSelectNav: (id: NavSectionId) => void;
  children: React.ReactNode;
}> = ({ activeNav, onSelectNav, children }) => {
  const {
    organization,
    fiscalYears,
    selectedFiscalYearId,
    setSelectedFiscalYearId,
    userAccount,
    effectiveRole,
    allowedMenusForEffectiveRole,
    previewRole,
    setPreviewRole,
    previewOfficialId,
    setPreviewOfficialId,
    officials,
    budgetAccounts,
    dataLoading,
    logout,
    toasts,
    dismissToast,
  } = useSipanda();

  const [appFont, setAppFont] = useState<AppFontId>(() => readSavedAppFont());

  useEffect(() => {
    applyAppFontCssVars(appFont);
  }, [appFont]);

  const activeFont = APP_FONTS[appFont] || APP_FONTS.OPEN_SANS;

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  // Single-open downward submenu state (auto-opens on hover on desktop, tap on mobile)
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const transitionLockUntilRef = useRef<number>(0);

  const clearCloseTimer = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const scheduleCloseGroup = () => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setOpenGroup(null);
      closeTimerRef.current = null;
    }, 180);
  };

  const activateGroupOnHover = (groupKey: string) => {
    clearCloseTimer();
    const now = Date.now();
    if (now < transitionLockUntilRef.current) return;
    setOpenGroup((prev) => {
      if (prev === groupKey) return prev;
      if (prev !== null) {
        // Prevent sibling headers sliding past the stationary cursor from hijacking during collapse/expand
        transitionLockUntilRef.current = now + 260;
      }
      return groupKey;
    });
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        clearCloseTimer();
        setOpenGroup(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      clearCloseTimer();
    };
  }, []);

  const toggleGroup = (key: string) => {
    clearCloseTimer();
    transitionLockUntilRef.current = 0;
    setOpenGroup((prev) => (prev === key ? null : key));
  };

  const activeItemLabel =
    MENU_GROUPS.flatMap((g) => g.items).find((i) => i.id === activeNav)?.label || 'Dashboard';

  const handleNavClick = (id: NavSectionId) => {
    onSelectNav(id);
    setMobileMenuOpen(false);
  };

  const renderSidebarContent = (isDesktop: boolean) => (
    <div className="flex flex-col h-full text-white select-none bg-[#134D37]">
      {/* Brand Header */}
      <div className="px-4 py-4 border-b border-white/15 flex items-center justify-between gap-2 bg-[#184231]">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#E8F838] text-[#15462E] font-display font-extrabold text-sm flex items-center justify-center shrink-0 shadow-xs">
              SP
            </div>
            <div className="min-w-0">
              <p className="font-display font-extrabold text-base text-white tracking-tight truncate">
                SIPANDA
              </p>
              <p className="text-[11px] font-semibold text-emerald-100 truncate">
                {organization.skpdShortName || 'BKPSDM'} · {organization.regencyName}
              </p>
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-emerald-100 hover:text-white hover:bg-white/15"
          aria-label="Tutup menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Navigation Groups */}
      <nav
        onMouseEnter={isDesktop ? clearCloseTimer : undefined}
        onMouseLeave={isDesktop ? scheduleCloseGroup : undefined}
        className="flex-1 overflow-y-auto px-3 py-4 space-y-2"
      >
        {MENU_GROUPS.map((group) => {
          const visibleItems = group.items.filter((item) => allowedMenusForEffectiveRole.includes(item.id));
          if (visibleItems.length === 0) return null;
          const isMain = group.key === 'main';
          const isOpen = isMain || openGroup === group.key;
          const hasActiveChild = !isMain && visibleItems.some((item) => item.id === activeNav);
          const GroupIcon = group.icon;

          return (
            <div key={group.key}>
              {!isMain && (
                <button
                  type="button"
                  onMouseEnter={isDesktop ? () => activateGroupOnHover(group.key) : undefined}
                  onClick={() => {
                    if (isDesktop) {
                      clearCloseTimer();
                      transitionLockUntilRef.current = 0;
                      setOpenGroup(group.key);
                    } else {
                      toggleGroup(group.key);
                    }
                  }}
                  aria-expanded={isOpen}
                  className={`group w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-display font-bold tracking-wider transition-colors cursor-pointer border ${
                    isOpen || hasActiveChild
                      ? 'bg-[#288C54] border-[#38B27B]/40 text-white shadow-xs'
                      : 'border-transparent text-white hover:bg-white/10 hover:border-white/10'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 transition-colors ${
                        isOpen || hasActiveChild
                          ? 'bg-[#184231] text-[#E8F838]'
                          : 'bg-white/10 text-[#4CD964] group-hover:bg-white/15'
                      }`}
                    >
                      <GroupIcon className="w-4 h-4" />
                    </span>
                    <span className="truncate text-left">{group.title}</span>
                  </span>
                  {isOpen ? (
                    <ChevronDown className="w-4 h-4 shrink-0 text-[#E8F838]" />
                  ) : (
                    <ChevronRight className="w-4 h-4 shrink-0 text-emerald-100" />
                  )}
                </button>
              )}
              <div
                aria-hidden={!isOpen}
                className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                  isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0 pointer-events-none'
                }`}
              >
                <div className="overflow-hidden">
                  <div
                    className={`${
                      isMain ? 'space-y-1' : 'mt-1.5 ml-4 pl-2.5 border-l border-white/15 space-y-1'
                    }`}
                  >
                    {visibleItems.map((item) => {
                      const Icon = item.icon;
                      const active = activeNav === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          tabIndex={isOpen ? 0 : -1}
                          onMouseEnter={
                            isDesktop && isMain
                              ? () => {
                                  clearCloseTimer();
                                  transitionLockUntilRef.current = 0;
                                  setOpenGroup(null);
                                }
                              : undefined
                          }
                          onClick={() => handleNavClick(item.id)}
                          className={`w-full flex items-center gap-2.5 ${
                            isMain ? 'px-2.5 py-2 text-xs font-display tracking-wider uppercase' : 'px-3 py-2 text-[13.5px]'
                          } rounded-lg transition-colors text-left cursor-pointer ${
                            active
                              ? `bg-[#E8F838] text-[#15462E] ${isMain ? 'font-bold' : 'font-semibold'} shadow-xs`
                              : `text-white ${isMain ? 'font-bold' : 'font-normal'} hover:bg-white/12`
                          }`}
                        >
                          {isMain ? (
                            <span
                              className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 ${
                                active ? 'bg-[#15462E] text-[#E8F838]' : 'bg-white/10 text-[#4CD964]'
                              }`}
                            >
                              <Icon className="w-4 h-4" />
                            </span>
                          ) : (
                            <Icon
                              className={`w-4 h-4 shrink-0 ${
                                active ? 'text-[#15462E]' : 'text-[#4CD964]'
                              }`}
                            />
                          )}
                          <span className="truncate">{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </nav>

      {/* Footer user summary */}
      <div className="p-3.5 border-t border-white/15 bg-[#184231]">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-bold text-white truncate">
              {userAccount?.displayName || 'Pengguna'}
            </p>
            <p className="text-[11px] text-[#E8F838] font-bold truncate">
              Peran: {effectiveRole.replace('_', '/')}
              {previewRole ? ' (Pratinjau)' : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={logout}
            title="Keluar dari SIPANDA"
            className="p-2 rounded-lg text-emerald-100 hover:text-white hover:bg-white/15 transition-colors shrink-0 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div
      className="min-h-screen flex bg-white text-[#212529]"
      style={{
        fontFamily: activeFont.bodyStack,
        ['--font-sans' as string]: activeFont.bodyStack,
        ['--font-display' as string]: activeFont.headingStack,
        ['--font-mono' as string]: activeFont.bodyStack,
      }}
    >
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-72 shrink-0 sticky top-0 h-screen no-print">
        {renderSidebarContent(true)}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-[#121516]/60"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] h-full z-10">
            {renderSidebarContent(false)}
          </div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 bg-white">
        {/* Topbar */}
        <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-6 py-3 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 text-[#212529] hover:bg-emerald-50"
              aria-label="Buka menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span className="truncate font-semibold text-[#134D37]">{organization.skpdShortName}</span>
                <span aria-hidden="true">/</span>
                <span className="truncate">{activeItemLabel}</span>
              </div>
              <h1 className="font-display text-base sm:text-lg font-bold text-[#121516] truncate">
                {activeItemLabel}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Formal Font Selector (applies across all menu views) */}
            <label
              className="inline-flex items-center gap-1.5 text-xs bg-white border border-slate-300 rounded-lg px-2.5 py-2 text-[#212529] focus-within:ring-2 focus-within:ring-[#288C54]/25"
              title="Pilih gaya huruf formal untuk seluruh tampilan menu"
            >
              <span className="hidden sm:inline text-[11px] font-medium text-slate-500 whitespace-nowrap">
                Font:
              </span>
              <select
                aria-label="Pilih Tampilan Font"
                value={appFont}
                onChange={(e) => {
                  const next = e.target.value as AppFontId;
                  setAppFont(next);
                  saveAppFont(next);
                }}
                className="text-xs font-semibold bg-transparent text-[#212529] cursor-pointer focus:outline-none"
              >
                {(Object.keys(APP_FONTS) as AppFontId[]).map((key) => (
                  <option key={key} value={key}>
                    {APP_FONTS[key].label}
                  </option>
                ))}
              </select>
            </label>

            {/* Multi-Year Selector */}
            <SearchableSelect
              aria-label="Pilih Tahun Anggaran"
              value={selectedFiscalYearId}
              onChange={(e) => setSelectedFiscalYearId(e.target.value)}
              className="text-xs font-semibold bg-white border border-slate-300 rounded-lg px-2.5 py-2 text-[#212529] focus:outline-none focus:ring-2 focus:ring-[#288C54]/25"
            >
              {fiscalYears.map((fy) => (
                <option key={fy.id} value={fy.id}>
                  TA {fy.year} ({fy.activeBudgetVersion === 'PERUBAHAN' ? 'Perubahan' : 'Definitif'})
                </option>
              ))}
            </SearchableSelect>

            {/* Admin Role Preview Switcher */}
            {userAccount?.role === 'ADMIN' && (
              <div className="hidden md:flex items-center gap-1.5">
                <SearchableSelect
                  aria-label="Pratinjau Peran"
                  value={previewRole || ''}
                  onChange={(e) => {
                    const val = e.target.value as UserRole | '';
                    setPreviewRole(val ? val : null);
                    const activeOfficials = officials.filter((o) => o.isActive);
                    if (val === 'PBPP') {
                      const pbpp =
                        activeOfficials.find((o) => o.officialType === 'PBPP') ||
                        officials.find((o) => o.officialType === 'PBPP');
                      setPreviewOfficialId(pbpp?.id || null);
                    } else if (val === 'BPP') {
                      const bpp =
                        activeOfficials.find((o) => o.officialType === 'BPP') ||
                        officials.find((o) => o.officialType === 'BPP');
                      setPreviewOfficialId(bpp?.id || null);
                    } else if (val === 'BP') {
                      const bp =
                        activeOfficials.find((o) => o.officialType === 'BP') ||
                        officials.find((o) => o.officialType === 'BP');
                      setPreviewOfficialId(bp?.id || null);
                    } else if (val === 'PPTK') {
                      const pptk =
                        activeOfficials.find((o) => o.officialType === 'PPTK') ||
                        officials.find((o) => o.officialType === 'PPTK');
                      setPreviewOfficialId(pptk?.id || null);
                    } else if (val === 'PA_KPA') {
                      const kpa =
                        activeOfficials.find((o) => o.officialType === 'KPA' || o.officialType === 'PA') ||
                        officials.find((o) => o.officialType === 'KPA' || o.officialType === 'PA');
                      setPreviewOfficialId(kpa?.id || null);
                    } else {
                      setPreviewOfficialId(null);
                    }
                  }}
                  className="text-xs bg-[#E8F838]/35 border border-[#288C54]/40 rounded-lg px-2.5 py-2 text-[#15462E] font-semibold focus:outline-none"
                >
                  <option value="">Mode: Admin Penuh</option>
                  <option value="PA_KPA">Pratinjau: PA/KPA</option>
                  <option value="PPTK">Pratinjau: PPTK</option>
                  <option value="BP">Pratinjau: BP</option>
                  <option value="BPP">Pratinjau: BPP</option>
                  <option value="PBPP">Pratinjau: PBPP</option>
                </SearchableSelect>
                {previewRole && (() => {
                  const matchingOfficials = officials.filter((o) => {
                    if (!o.isActive) return false;
                    if (previewRole === 'PA_KPA') {
                      return o.officialType === 'PA' || o.officialType === 'KPA';
                    }
                    return o.officialType === previewRole;
                  });
                  const previewOptions =
                    matchingOfficials.length > 0
                      ? matchingOfficials
                      : officials.filter((o) => o.isActive);
                  return (
                    <SearchableSelect
                      aria-label="Pilih Pejabat Pratinjau"
                      value={previewOfficialId || ''}
                      onChange={(e) => setPreviewOfficialId(e.target.value || null)}
                      className="text-xs bg-white border border-slate-300 rounded-lg px-2 py-2 text-[#212529] max-w-52"
                    >
                      {previewOptions.length === 0 ? (
                        <option value="">-- Belum ada pejabat aktif --</option>
                      ) : (
                        previewOptions.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.officialType}: {o.fullName}
                          </option>
                        ))
                      )}
                    </SearchableSelect>
                  );
                })()}
              </div>
            )}
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto bg-white">
          {dataLoading && budgetAccounts.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-md mx-auto my-12">
              <div className="w-9 h-9 border-4 border-[#288C54] border-t-[#E8F838] rounded-full animate-spin mx-auto mb-3" />
              <p className="text-sm font-semibold text-[#121516]">Memuat Data Anggaran...</p>
              <p className="text-xs text-slate-500 mt-1">
                Menyinkronkan master anggaran dan transaksi dari database Cloud Firestore.
              </p>
            </div>
          ) : (
            children
          )}
        </main>
      </div>

      {/* Toast Stack */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none no-print">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-2.5 px-4 py-3 rounded-xl border shadow-md text-xs font-medium bg-white ${
              t.type === 'success'
                ? 'border-[#38B27B] text-[#15462E]'
                : t.type === 'error'
                  ? 'border-[#E05252] text-[#9f2323]'
                  : 'border-[#288C54] text-[#134D37]'
            }`}
          >
            {t.type === 'success' && <CheckCircle2 className="w-4 h-4 text-[#4CD964] shrink-0 mt-0.5" />}
            {t.type === 'error' && <AlertCircle className="w-4 h-4 text-[#E05252] shrink-0 mt-0.5" />}
            {t.type === 'info' && <Info className="w-4 h-4 text-[#288C54] shrink-0 mt-0.5" />}
            <span className="flex-1 leading-relaxed">{t.text}</span>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              className="text-slate-400 hover:text-[#121516]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};
