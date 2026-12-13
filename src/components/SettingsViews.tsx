import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  DatabaseBackup,
  Download,
  Image as ImageIcon,
  Plus,
  RefreshCw,
  Save,
  Shield,
  Trash2,
  Upload,
} from 'lucide-react';
import { useSipanda } from '../context/SipandaContext';
import {
  NavSectionId,
  NpdResetMode,
  RolePermissionConfig,
  TaxCalculationMethod,
  TaxRate,
  TaxType,
  UserRole,
} from '../types';
import {
  ALL_MENU_DEFINITIONS,
  BPP_STANDARD_MENUS,
  DEFAULT_ROLE_PERMISSIONS,
  ROLE_LABELS,
  getAllowedMenusForRole,
} from '../data/rolePermissions';
import {
  formatDateId,
  formatRupiah,
  generateBkuNumber,
  generateNpdNumber,
  makeDocId,
} from '../utils/formatters';
import { SearchableSelect } from './SearchableSelect';

export const SettingsViews: React.FC<{ section: NavSectionId }> = ({ section }) => {
  const {
    organization,
    saveOrganization,
    activeFiscalYear,
    selectedFiscalYearId,
    taxTypes,
    taxRates,
    saveTaxType,
    saveTaxRate,
    cashAccounts,
    saveCashAccount,
    scopedSubActivities,
    auditLogs,
    effectiveRole,
    activities,
    subActivities,
    budgetAccounts,
    budgetVersions,
    budgetChanges,
    officials,
    assignments,
    transactions,
    transactionTaxes,
    taxPayments,
    taxPaymentAllocations,
    fiscalYears,
    rolePermissions,
    saveRolePermission,
    resetDemoData,
    resetApplicationData,
    restoreBackupData,
    pushToast,
  } = useSipanda();

  const isAdmin = effectiveRole === 'ADMIN';

  // --- Saving states ---
  const [savingTaxType, setSavingTaxType] = useState(false);
  const [savingTaxRate, setSavingTaxRate] = useState(false);
  const [savingBku, setSavingBku] = useState(false);
  const [savingNpd, setSavingNpd] = useState(false);
  const [savingReport, setSavingReport] = useState(false);
  const [savingCashId, setSavingCashId] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);
  const [selectedRoleTab, setSelectedRoleTab] = useState<UserRole>('BPP');
  const [draftRoleMenus, setDraftRoleMenus] = useState<NavSectionId[]>(() => [...BPP_STANDARD_MENUS]);
  const [savingRolePerm, setSavingRolePerm] = useState(false);

  useEffect(() => {
    setDraftRoleMenus(getAllowedMenusForRole(selectedRoleTab, rolePermissions));
  }, [selectedRoleTab, rolePermissions]);

  // --- 1. Pengaturan Pajak ---
  const [taxForm, setTaxForm] = useState<Partial<TaxType>>({
    taxCode: '',
    taxName: '',
    defaultRate: 0,
    calculationMethod: 'PERCENT_BRUTO',
    taxBase: 'Nilai Bruto',
    effectiveStartDate: '2026-01-01',
    effectiveEndDate: '',
    status: 'AKTIF',
    description: '',
  });
  const [editingTaxId, setEditingTaxId] = useState<string>('');

  const [rateForm, setRateForm] = useState<Partial<TaxRate>>({
    taxTypeId: '',
    rate: 0,
    calculationMethod: 'PERCENT_BRUTO',
    taxBase: 'DPP',
    effectiveStartDate: '2026-01-01',
    effectiveEndDate: '',
    isActive: true,
    notes: '',
  });

  useEffect(() => {
    if (taxTypes.length > 0 && !taxTypes.some((t) => t.id === rateForm.taxTypeId)) {
      setRateForm((prev) => ({ ...prev, taxTypeId: taxTypes[0].id }));
    }
  }, [taxTypes, rateForm.taxTypeId]);

  // --- 3 & 4. Pengaturan Nomor BKU, NPD & Format Laporan / KOP ---
  const [bkuPattern, setBkuPattern] = useState(organization.bkuFormatPattern);
  const [bkuPrefix, setBkuPrefix] = useState(organization.bkuPrefixCode);
  const [bkuResetMode, setBkuResetMode] = useState<NpdResetMode>(organization.bkuResetMode || 'YEARLY');
  const [bkuStartSeq, setBkuStartSeq] = useState<number>(Number(organization.bkuStartSeq || 1));
  const [npdPattern, setNpdPattern] = useState(organization.npdFormatPattern || 'NPD/{month}/{year}/{seq}');
  const [npdPrefix, setNpdPrefix] = useState(organization.npdPrefixCode || organization.bkuPrefixCode || '4.05.1.1');
  const [npdResetMode, setNpdResetMode] = useState<NpdResetMode>(organization.npdResetMode || 'MONTHLY');
  const [npdStartSeq, setNpdStartSeq] = useState<number>(Number(organization.npdStartSeq || 1));
  const [kopShowLogo, setKopShowLogo] = useState<boolean>(organization.kopShowLogo !== false);
  const [kopLogoDataUrl, setKopLogoDataUrl] = useState<string>(organization.kopLogoDataUrl || '');
  const [kopLine1, setKopLine1] = useState<string>(
    organization.kopLine1 ?? `PEMERINTAH ${organization.regencyName.toUpperCase()}`,
  );
  const [kopLine2, setKopLine2] = useState<string>(organization.kopLine2 ?? organization.skpdName);
  const [kopAddress, setKopAddress] = useState<string>(organization.kopAddress ?? '');
  const [kopContact, setKopContact] = useState<string>(organization.kopContact ?? '');
  const [citySignature, setCitySignature] = useState(organization.citySignature);
  const [footerNote, setFooterNote] = useState(organization.reportFooterNote);
  const [cashDrafts, setCashDrafts] = useState<
    Record<string, { cashOnHand: number; bankBalance: number; notes: string }>
  >({});

  useEffect(() => {
    setBkuPattern(organization.bkuFormatPattern);
    setBkuPrefix(organization.bkuPrefixCode);
    setBkuResetMode(organization.bkuResetMode || 'YEARLY');
    setBkuStartSeq(Number(organization.bkuStartSeq || 1));
    setNpdPattern(organization.npdFormatPattern || 'NPD/{month}/{year}/{seq}');
    setNpdPrefix(organization.npdPrefixCode ?? organization.bkuPrefixCode ?? '4.05.1.1');
    setNpdResetMode(organization.npdResetMode || 'MONTHLY');
    setNpdStartSeq(Number(organization.npdStartSeq || 1));
    setKopShowLogo(organization.kopShowLogo !== false);
    setKopLogoDataUrl(organization.kopLogoDataUrl || '');
    setKopLine1(organization.kopLine1 ?? `PEMERINTAH ${organization.regencyName.toUpperCase()}`);
    setKopLine2(organization.kopLine2 ?? organization.skpdName);
    setKopAddress(organization.kopAddress ?? '');
    setKopContact(organization.kopContact ?? '');
    setCitySignature(organization.citySignature);
    setFooterNote(organization.reportFooterNote);
  }, [organization]);

  const handleUploadKopLogo = (file: File) => {
    if (!file.type.startsWith('image/')) {
      pushToast('error', 'Format file harus berupa gambar (PNG, JPG, WEBP, atau SVG).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 220;
        const scale = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim));
        const w = Math.max(24, Math.round((img.width || maxDim) * scale));
        const h = Math.max(24, Math.round((img.height || maxDim) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          pushToast('error', 'Gagal memproses gambar logo.');
          return;
        }
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        let dataUrl = canvas.toDataURL('image/png');
        if (dataUrl.length > 110000) {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        }
        if (dataUrl.length > 145000) {
          pushToast('error', 'Ukuran logo masih terlalu besar setelah kompresi. Gunakan gambar lebih sederhana.');
          return;
        }
        setKopLogoDataUrl(dataUrl);
        setKopShowLogo(true);
        pushToast('success', 'Logo KOP berhasil dimuat. Klik Simpan KOP & Format Laporan untuk menyimpan.');
      };
      img.onerror = () => {
        pushToast('error', 'Gambar logo tidak valid atau gagal dibaca.');
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  // --- 5. Audit Trail ---
  const [auditSearch, setAuditSearch] = useState('');
  const [auditActionFilter, setAuditActionFilter] = useState('ALL');

  const filteredAudits = useMemo(() => {
    return [...auditLogs]
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
      .filter((l) => {
        if (auditActionFilter !== 'ALL' && l.action !== auditActionFilter) return false;
        if (!auditSearch.trim()) return true;
        const q = auditSearch.toLowerCase();
        return (
          l.actorName.toLowerCase().includes(q) ||
          l.entityType.toLowerCase().includes(q) ||
          l.reason.toLowerCase().includes(q) ||
          l.afterSummary.toLowerCase().includes(q)
        );
      });
  }, [auditLogs, auditSearch, auditActionFilter]);

  // --- 6. Backup / Reset Confirmation ---
  const [confirmReset, setConfirmReset] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [cleanResetScope, setCleanResetScope] = useState<'TX_ONLY' | 'ALL_DATA'>('TX_ONLY');
  const [cleanResetFyScope, setCleanResetFyScope] = useState<'SELECTED' | 'ALL'>('SELECTED');
  const [cleanResetIncludeOfficials, setCleanResetIncludeOfficials] = useState(false);
  const [showCleanResetConfirm, setShowCleanResetConfirm] = useState(false);
  const [cleanResetConfirmText, setCleanResetConfirmText] = useState('');
  const [cleanResetting, setCleanResetting] = useState(false);

  const cleanResetStats = useMemo(() => {
    const matchFy = (fyId: string) =>
      cleanResetFyScope === 'ALL' || fyId === selectedFiscalYearId;
    return {
      transactions: transactions.filter((t) => matchFy(t.fiscalYearId)).length,
      taxes: transactionTaxes.filter((t) => matchFy(t.fiscalYearId)).length,
      taxPayments: taxPayments.filter((t) => matchFy(t.fiscalYearId)).length,
      budgetAccounts: budgetAccounts.filter((b) => matchFy(b.fiscalYearId)).length,
      subActivities: subActivities.filter((s) => matchFy(s.fiscalYearId)).length,
      activities: activities.filter((a) => matchFy(a.fiscalYearId)).length,
      officials: officials.filter((o) => matchFy(o.fiscalYearId)).length,
    };
  }, [
    cleanResetFyScope,
    selectedFiscalYearId,
    transactions,
    transactionTaxes,
    taxPayments,
    budgetAccounts,
    subActivities,
    activities,
    officials,
  ]);

  const resetTaxForm = () => {
    setEditingTaxId('');
    setTaxForm({
      taxCode: '',
      taxName: '',
      defaultRate: 0,
      calculationMethod: 'PERCENT_BRUTO',
      taxBase: 'Nilai Bruto',
      effectiveStartDate: '2026-01-01',
      effectiveEndDate: '',
      status: 'AKTIF',
      description: '',
    });
  };

  const handleSaveTaxType = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taxForm.taxCode?.trim() || !taxForm.taxName?.trim()) {
      pushToast('error', 'Kode pajak dan nama pajak wajib diisi.');
      return;
    }
    setSavingTaxType(true);
    try {
      const id = editingTaxId || makeDocId('tax');
      await saveTaxType(
        {
          id,
          taxCode: taxForm.taxCode.trim(),
          taxName: taxForm.taxName.trim(),
          status: taxForm.status || 'AKTIF',
          defaultRate: Number(taxForm.defaultRate || 0),
          calculationMethod: (taxForm.calculationMethod || 'PERCENT_BRUTO') as TaxCalculationMethod,
          taxBase: taxForm.taxBase || 'Nilai Bruto',
          effectiveStartDate: taxForm.effectiveStartDate || '2026-01-01',
          effectiveEndDate: taxForm.effectiveEndDate || '',
          description: taxForm.description || '',
        },
        !editingTaxId,
      );
      resetTaxForm();
    } finally {
      setSavingTaxType(false);
    }
  };

  const handleSaveTaxRate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rateForm.taxTypeId) {
      pushToast('error', 'Pilih jenis pajak terlebih dahulu.');
      return;
    }
    setSavingTaxRate(true);
    try {
      const id = makeDocId('rate');
      await saveTaxRate(
        {
          id,
          taxTypeId: rateForm.taxTypeId,
          rate: Number(rateForm.rate || 0),
          calculationMethod: (rateForm.calculationMethod || 'PERCENT_BRUTO') as TaxCalculationMethod,
          taxBase: rateForm.taxBase || 'DPP',
          effectiveStartDate: rateForm.effectiveStartDate || '2026-01-01',
          effectiveEndDate: rateForm.effectiveEndDate || '',
          isActive: rateForm.isActive ?? true,
          notes: rateForm.notes || '',
        },
        true,
      );
      setRateForm((prev) => ({ ...prev, notes: '' }));
    } finally {
      setSavingTaxRate(false);
    }
  };

  const handleExportBackupJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      organizations: [organization],
      fiscal_years: fiscalYears,
      officials,
      activities,
      sub_activities: subActivities,
      assignments,
      budget_versions: budgetVersions,
      budget_accounts: budgetAccounts,
      budget_changes: budgetChanges,
      tax_types: taxTypes,
      tax_rates: taxRates,
      transactions,
      transaction_taxes: transactionTaxes,
      tax_payments: taxPayments,
      tax_payment_allocations: taxPaymentAllocations,
      cash_accounts: cashAccounts,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SIPANDA_Backup_${organization.skpdShortName}_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast('success', 'File backup JSON berhasil diunduh.');
  };

  const handleRestoreJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setRestoring(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      await restoreBackupData(parsed);
    } catch (err: any) {
      pushToast('error', `Gagal membaca file JSON: ${err?.message || 'Format tidak valid'}`);
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* 1. PENGATURAN PAJAK */}
      {section === 'settings-tax' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <form onSubmit={handleSaveTaxType} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">
                {editingTaxId ? 'Ubah Master Jenis Pajak' : 'Tambah Master Jenis Pajak'}
              </h3>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Kode Pajak</label>
                  <input
                    type="text"
                    value={taxForm.taxCode || ''}
                    onChange={(e) => setTaxForm({ ...taxForm, taxCode: e.target.value })}
                    placeholder="C00000000021"
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Nama Pajak</label>
                  <input
                    type="text"
                    value={taxForm.taxName || ''}
                    onChange={(e) => setTaxForm({ ...taxForm, taxName: e.target.value })}
                    placeholder="PPN / PPh 21 / Pajak Daerah"
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                    required
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Tarif Default (%)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={taxForm.defaultRate ?? 0}
                    onChange={(e) => setTaxForm({ ...taxForm, defaultRate: Number(e.target.value) })}
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Metode Hitung</label>
                  <SearchableSelect
                    value={taxForm.calculationMethod}
                    onChange={(e) => setTaxForm({ ...taxForm, calculationMethod: e.target.value as TaxCalculationMethod })}
                    className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
                  >
                    <option value="PERCENT_BRUTO">% dari Bruto</option>
                    <option value="PERCENT_DPP">% dari DPP (100/111)</option>
                    <option value="FIXED">Nominal Tetap</option>
                    <option value="MANUAL">Input Manual</option>
                  </SearchableSelect>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Status</label>
                  <SearchableSelect
                    value={taxForm.status}
                    onChange={(e) => setTaxForm({ ...taxForm, status: e.target.value as 'AKTIF' | 'NONAKTIF' })}
                    className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
                  >
                    <option value="AKTIF">Aktif</option>
                    <option value="NONAKTIF">Nonaktif</option>
                  </SearchableSelect>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Dasar Pengenaan Pajak</label>
                  <input
                    type="text"
                    value={taxForm.taxBase || ''}
                    onChange={(e) => setTaxForm({ ...taxForm, taxBase: e.target.value })}
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Mulai Berlaku</label>
                  <input
                    type="date"
                    value={taxForm.effectiveStartDate || ''}
                    onChange={(e) => setTaxForm({ ...taxForm, effectiveStartDate: e.target.value })}
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                  />
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={!isAdmin || savingTaxType}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E8F838] hover:bg-[#ddf026] text-[#15462E] font-bold text-xs cursor-pointer disabled:opacity-50 shadow-xs"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingTaxType ? 'Menyimpan...' : 'Simpan Jenis Pajak'}
                </button>
                {editingTaxId && (
                  <button
                    type="button"
                    onClick={resetTaxForm}
                    className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-medium hover:bg-slate-50 cursor-pointer"
                  >
                    Batal
                  </button>
                )}
              </div>
            </form>

            <form onSubmit={handleSaveTaxRate} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">Tambah Riwayat Tarif Pajak</h3>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Jenis Pajak</label>
                  <SearchableSelect
                    required
                    value={rateForm.taxTypeId || ''}
                    onChange={(e) => setRateForm({ ...rateForm, taxTypeId: e.target.value })}
                    className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
                  >
                    <option value="">-- Pilih Jenis Pajak --</option>
                    {taxTypes.map((tt) => (
                      <option key={tt.id} value={tt.id}>
                        {tt.taxName} ({tt.taxCode})
                      </option>
                    ))}
                  </SearchableSelect>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Tarif (%)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={rateForm.rate ?? 0}
                    onChange={(e) => setRateForm({ ...rateForm, rate: Number(e.target.value) })}
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Tanggal Mulai</label>
                  <input
                    type="date"
                    value={rateForm.effectiveStartDate || ''}
                    onChange={(e) => setRateForm({ ...rateForm, effectiveStartDate: e.target.value })}
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Tanggal Berakhir (Opsional)</label>
                  <input
                    type="date"
                    value={rateForm.effectiveEndDate || ''}
                    onChange={(e) => setRateForm({ ...rateForm, effectiveEndDate: e.target.value })}
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Keterangan / Dasar Regulasi</label>
                <input
                  type="text"
                  value={rateForm.notes || ''}
                  onChange={(e) => setRateForm({ ...rateForm, notes: e.target.value })}
                  placeholder="Contoh: PMK Tarif PPN / PPh Pasal 23 Jasa Pemeliharaan"
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <button
                type="submit"
                disabled={!isAdmin || savingTaxRate}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#288C54] hover:bg-[#1B4D35] text-white font-semibold text-xs cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                {savingTaxRate ? 'Menyimpan...' : 'Simpan Tarif Baru'}
              </button>
            </form>
          </div>

          {/* Table Jenis Pajak */}
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <h3 className="text-sm font-bold text-slate-900 mb-3">Daftar Master Jenis Pajak</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="text-left py-2 px-3 font-semibold">Kode</th>
                    <th className="text-left py-2 px-3 font-semibold">Nama Pajak</th>
                    <th className="text-right py-2 px-3 font-semibold">Tarif Default</th>
                    <th className="text-left py-2 px-3 font-semibold">Metode</th>
                    <th className="text-left py-2 px-3 font-semibold">Status</th>
                    {isAdmin && <th className="text-right py-2 px-3 font-semibold">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {taxTypes.map((tt) => (
                    <tr key={tt.id}>
                      <td className="py-2 px-3 font-mono font-semibold text-[#1B4D35]">{tt.taxCode}</td>
                      <td className="py-2 px-3 font-medium">{tt.taxName}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{tt.defaultRate}%</td>
                      <td className="py-2 px-3">{tt.calculationMethod}</td>
                      <td className="py-2 px-3">
                        <span className={tt.status === 'AKTIF' ? 'font-semibold text-[#288C54]' : 'text-slate-400'}>
                          {tt.status}
                        </span>
                      </td>
                      {isAdmin && (
                        <td className="py-2 px-3 text-right space-x-2 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTaxId(tt.id);
                              setTaxForm(tt);
                            }}
                            className="text-[#288C54] font-semibold hover:underline cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              saveTaxType(
                                { ...tt, status: tt.status === 'AKTIF' ? 'NONAKTIF' : 'AKTIF' },
                                false,
                              )
                            }
                            className="text-slate-600 hover:underline cursor-pointer"
                          >
                            {tt.status === 'AKTIF' ? 'Nonaktifkan' : 'Aktifkan'}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Table Riwayat Tarif */}
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <h3 className="text-sm font-bold text-slate-900 mb-3">Riwayat Tarif Pajak Aktif &amp; Historis</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="text-left py-2 px-3 font-semibold">Jenis Pajak</th>
                    <th className="text-right py-2 px-3 font-semibold">Tarif (%)</th>
                    <th className="text-left py-2 px-3 font-semibold">Metode</th>
                    <th className="text-left py-2 px-3 font-semibold">Berlaku Mulai</th>
                    <th className="text-left py-2 px-3 font-semibold">Status</th>
                    <th className="text-left py-2 px-3 font-semibold">Catatan</th>
                    {isAdmin && <th className="text-right py-2 px-3 font-semibold">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {taxRates.map((tr) => {
                    const tt = taxTypes.find((x) => x.id === tr.taxTypeId);
                    return (
                      <tr key={tr.id}>
                        <td className="py-2 px-3 font-semibold">{tt?.taxName || tr.taxTypeId}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">{tr.rate}%</td>
                        <td className="py-2 px-3">{tr.calculationMethod}</td>
                        <td className="py-2 px-3">{formatDateId(tr.effectiveStartDate)}</td>
                        <td className="py-2 px-3">
                          <span className={tr.isActive ? 'text-emerald-700 font-semibold' : 'text-slate-400'}>
                            {tr.isActive ? 'Aktif' : 'Nonaktif'}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-slate-600">{tr.notes || '-'}</td>
                        {isAdmin && (
                          <td className="py-2 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => saveTaxRate({ ...tr, isActive: !tr.isActive }, false)}
                              className="text-slate-600 hover:underline cursor-pointer"
                            >
                              {tr.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 2. ROLE MANAGEMENT & HAK AKSES */}
      {section === 'settings-rbac' && (() => {
        const roleOrder: UserRole[] = ['BPP', 'PBPP', 'BP', 'PPTK', 'PA_KPA', 'ADMIN'];
        const groupedMenus = ALL_MENU_DEFINITIONS.reduce<Record<string, typeof ALL_MENU_DEFINITIONS>>(
          (acc, item) => {
            if (!acc[item.group]) acc[item.group] = [];
            acc[item.group].push(item);
            return acc;
          },
          {},
        );
        const isRoleLocked = selectedRoleTab === 'ADMIN';
        const roleMeta =
          rolePermissions.find((r) => r.id === selectedRoleTab) ||
          DEFAULT_ROLE_PERMISSIONS[selectedRoleTab];

        const toggleMenu = (menuId: NavSectionId) => {
          if (isRoleLocked) return;
          setDraftRoleMenus((prev) =>
            prev.includes(menuId) ? prev.filter((id) => id !== menuId) : [...prev, menuId],
          );
        };

        const toggleGroup = (items: typeof ALL_MENU_DEFINITIONS) => {
          if (isRoleLocked) return;
          const ids = items.map((i) => i.id);
          const allSelected = ids.every((id) => draftRoleMenus.includes(id));
          if (allSelected) {
            setDraftRoleMenus((prev) => prev.filter((id) => !ids.includes(id)));
          } else {
            setDraftRoleMenus((prev) => Array.from(new Set([...prev, ...ids])));
          }
        };

        return (
          <div className="space-y-6">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                <div className="flex items-start gap-3">
                  <Shield className="w-5 h-5 text-[#288C54] shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-sm font-bold text-[#121516] font-display">
                      Role Management &amp; Pengaturan Menu Peran
                    </h3>
                    <p className="text-xs text-slate-600 mt-1">
                      Pilih peran yang ingin diatur lalu tentukan menu apa saja yang dapat diakses. Perubahan berlaku langsung untuk pengguna dengan peran tersebut.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {(selectedRoleTab === 'BPP' || selectedRoleTab === 'PBPP') && (
                    <button
                      type="button"
                      disabled={!isAdmin || savingRolePerm}
                      onClick={() => setDraftRoleMenus([...BPP_STANDARD_MENUS])}
                      className="px-3 py-2 rounded-lg border border-[#38B27B] bg-emerald-50 hover:bg-emerald-100 text-[#1B4D35] text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      Terapkan Tugas Standar {selectedRoleTab}
                    </button>
                  )}
                  {!isRoleLocked && (
                    <>
                      <button
                        type="button"
                        disabled={!isAdmin || savingRolePerm}
                        onClick={() =>
                          setDraftRoleMenus([...DEFAULT_ROLE_PERMISSIONS[selectedRoleTab].allowedMenus])
                        }
                        className="px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        Reset Bawaan Role
                      </button>
                      <button
                        type="button"
                        disabled={!isAdmin || savingRolePerm || draftRoleMenus.length === 0}
                        onClick={async () => {
                          if (draftRoleMenus.length === 0) {
                            pushToast('error', 'Pilih minimal satu menu untuk peran ini.');
                            return;
                          }
                          setSavingRolePerm(true);
                          try {
                            const payload: RolePermissionConfig = {
                              id: selectedRoleTab,
                              label: ROLE_LABELS[selectedRoleTab],
                              description: roleMeta.description,
                              allowedMenus: draftRoleMenus,
                              updatedAt: new Date().toISOString(),
                            };
                            await saveRolePermission(payload);
                          } finally {
                            setSavingRolePerm(false);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E8F838] hover:bg-[#ddf026] disabled:opacity-50 text-[#15462E] text-xs font-bold cursor-pointer shadow-xs"
                      >
                        <Save className="w-3.5 h-3.5" />
                        {savingRolePerm ? 'Menyimpan...' : `Simpan Role ${selectedRoleTab}`}
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Selectable Role Tabs */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                {roleOrder.map((roleKey) => {
                  const active = selectedRoleTab === roleKey;
                  const count = getAllowedMenusForRole(roleKey, rolePermissions).length;
                  return (
                    <button
                      key={roleKey}
                      type="button"
                      onClick={() => setSelectedRoleTab(roleKey)}
                      className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-gradient-to-br from-[#1B4D35] to-[#288C54] border-[#1B4D35] text-white shadow-xs'
                          : 'bg-slate-50 border-slate-200 text-[#212529] hover:bg-emerald-50/60 hover:border-[#38B27B]'
                      }`}
                    >
                      <p className="text-xs font-bold font-display">{roleKey.replace('_', '/')}</p>
                      <p className={`text-[11px] mt-0.5 line-clamp-1 ${active ? 'text-emerald-100' : 'text-slate-500'}`}>
                        {ROLE_LABELS[roleKey]}
                      </p>
                      <p className={`text-[11px] font-semibold mt-1.5 ${active ? 'text-[#E8F838]' : 'text-[#288C54]'}`}>
                        {count} menu aktif
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 px-3.5 py-2.5 text-xs text-slate-700 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <span>
                  <strong className="text-[#1B4D35]">{ROLE_LABELS[selectedRoleTab]}:</strong>{' '}
                  {roleMeta.description}
                </span>
                <span className="font-bold text-[#288C54] shrink-0">
                  Terpilih: {draftRoleMenus.length} menu
                </span>
              </div>

              {/* Menu Checklist Grouped */}
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {Object.entries(groupedMenus).map(([groupName, items]) => {
                  const allChecked = items.every((i) => draftRoleMenus.includes(i.id));
                  return (
                    <div key={groupName} className="border border-slate-200 rounded-xl p-3.5 bg-white">
                      <div className="flex items-center justify-between gap-2 pb-2 mb-2.5 border-b border-slate-100">
                        <span className="text-xs font-bold text-[#1B4D35] uppercase tracking-wide font-display">
                          {groupName}
                        </span>
                        {!isRoleLocked && (
                          <button
                            type="button"
                            onClick={() => toggleGroup(items)}
                            className="text-[11px] font-semibold text-[#288C54] hover:underline cursor-pointer"
                          >
                            {allChecked ? 'Kosongkan' : 'Pilih Semua'}
                          </button>
                        )}
                      </div>
                      <div className="space-y-2">
                        {items.map((item) => {
                          const checked = draftRoleMenus.includes(item.id);
                          return (
                            <label
                              key={item.id}
                              className={`flex items-center gap-2.5 text-xs ${
                                isRoleLocked ? 'opacity-75 cursor-not-allowed' : 'cursor-pointer'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={isRoleLocked || !isAdmin}
                                onChange={() => toggleMenu(item.id)}
                                className="w-4 h-4 rounded border-slate-300 accent-[#288C54]"
                              />
                              <span className={checked ? 'font-medium text-[#121516]' : 'text-slate-500'}>
                                {item.label}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Ringkasan Matriks Hak Akses */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h4 className="text-sm font-bold text-[#121516] font-display">Ringkasan Matriks Hak Akses Pengguna (RBAC)</h4>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="text-left py-2.5 px-3 font-semibold">Peran</th>
                      <th className="text-left py-2.5 px-3 font-semibold">Cakupan Data</th>
                      <th className="text-left py-2.5 px-3 font-semibold">Menu Aktif</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    <tr>
                      <td className="py-2.5 px-3 font-bold text-slate-900">Administrator (ADMIN)</td>
                      <td className="py-2.5 px-3">Seluruh SKPD &amp; Semua Tahun</td>
                      <td className="py-2.5 px-3">Seluruh menu ({getAllowedMenusForRole('ADMIN', rolePermissions).length} menu)</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3 font-bold text-slate-900">PA / KPA</td>
                      <td className="py-2.5 px-3">Sub Kegiatan di bawah kewenangannya</td>
                      <td className="py-2.5 px-3">{getAllowedMenusForRole('PA_KPA', rolePermissions).length} menu dikonfigurasi</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3 font-bold text-slate-900">PPTK</td>
                      <td className="py-2.5 px-3">Sub Kegiatan yang ditugaskan</td>
                      <td className="py-2.5 px-3">{getAllowedMenusForRole('PPTK', rolePermissions).length} menu dikonfigurasi</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3 font-bold text-slate-900">Bendahara Pengeluaran (BP)</td>
                      <td className="py-2.5 px-3">Seluruh Sub Kegiatan SKPD</td>
                      <td className="py-2.5 px-3">{getAllowedMenusForRole('BP', rolePermissions).length} menu dikonfigurasi</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3 font-bold text-slate-900">Bendahara Pengeluaran Pembantu (BPP)</td>
                      <td className="py-2.5 px-3">Sub Kegiatan yang ditugaskan saja</td>
                      <td className="py-2.5 px-3">
                        {getAllowedMenusForRole('BPP', rolePermissions).length} menu (standar: Perubahan Anggaran, NPD, Pengeluaran, &amp; Laporan)
                      </td>
                    </tr>
                    <tr className="bg-emerald-50/40">
                      <td className="py-2.5 px-3 font-bold text-[#1B4D35]">Pembantu Bendahara Pengeluaran Pembantu (PBPP)</td>
                      <td className="py-2.5 px-3">Sub Kegiatan yang ditugaskan saja (membantu input BPP)</td>
                      <td className="py-2.5 px-3">
                        {getAllowedMenusForRole('PBPP', rolePermissions).length} menu (input Perubahan Anggaran, NPD, Pengeluaran &amp; lihat laporan — tidak muncul di tanda tangan dokumen)
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      })()}

      {/* 3. PENGATURAN NOMOR BKU */}
      {section === 'settings-bku' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 max-w-3xl space-y-5">
          <div>
            <h3 className="text-sm font-bold text-[#15462E]">Pengaturan Format Penomoran BKU Otomatis</h3>
            <p className="text-xs text-slate-600 mt-1">
              Atur pola nomor BKU, kode unit/sub, mode reset nomor urut, serta nomor urut awal agar penomoran otomatis sesuai buku register BKU SKPD.
            </p>
          </div>

          <div className="space-y-2">
            <p className="text-[11px] font-semibold text-slate-600">Pilih Contoh Pola Cepat:</p>
            <div className="flex flex-wrap gap-2">
              {[
                { label: 'Standar BKU SKPD', pattern: '{seq}/{prefix}/BP-GU/{month}/{year}' },
                { label: 'Nomor BKU Bulanan', pattern: 'BKU/{month}/{year}/{seq4}' },
                { label: 'Romawi + Kode Unit', pattern: '{seq3}/BKU-{prefix}/{roman_month}/{year}' },
              ].map((preset) => (
                <button
                  key={preset.pattern}
                  type="button"
                  onClick={() => setBkuPattern(preset.pattern)}
                  className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                    bkuPattern === preset.pattern
                      ? 'border-[#288C54] bg-emerald-50 text-[#15462E] font-semibold'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {preset.label}: <span className="font-mono">{preset.pattern}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Pola Nomor BKU</label>
              <input
                type="text"
                value={bkuPattern}
                onChange={(e) => setBkuPattern(e.target.value)}
                className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 font-mono"
              />
              <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                Token tersedia: <span className="font-mono">{'{seq}'}</span> (5 digit),{' '}
                <span className="font-mono">{'{seq4}'}</span>, <span className="font-mono">{'{seq3}'}</span>,{' '}
                <span className="font-mono">{'{prefix}'}</span>, <span className="font-mono">{'{month}'}</span>,{' '}
                <span className="font-mono">{'{roman_month}'}</span>, <span className="font-mono">{'{year}'}</span>
              </p>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Kode Awalan Unit / Sub ({'{prefix}'})</label>
              <input
                type="text"
                value={bkuPrefix}
                onChange={(e) => setBkuPrefix(e.target.value)}
                className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 font-mono"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Digunakan jika pola mengandung token <span className="font-mono">{'{prefix}'}</span>.
              </p>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Aturan Reset Nomor Urut</label>
              <SearchableSelect
                value={bkuResetMode}
                onChange={(e) => setBkuResetMode(e.target.value as NpdResetMode)}
                className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
              >
                <option value="YEARLY">Lanjut Sepanjang Tahun Anggaran</option>
                <option value="MONTHLY">Reset Setiap Bulan (Mulai Nomor Awal per Bulan)</option>
              </SearchableSelect>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Nomor Urut Awal Minimal</label>
              <input
                type="number"
                min={1}
                max={999999}
                value={bkuStartSeq}
                onChange={(e) => setBkuStartSeq(Math.max(1, Number(e.target.value) || 1))}
                className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 font-mono tabular-nums"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Berguna jika penomoran BKU melanjutkan nomor register sebelumnya (misal mulai dari 330 atau 1).
              </p>
            </div>
          </div>

          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
            <div>
              <span className="text-slate-500">Pratinjau Nomor BKU (Mulai Urut ke-{bkuStartSeq || 1}): </span>
              <span className="font-mono font-bold text-[#1B4D35]">
                {generateBkuNumber(
                  bkuPattern,
                  bkuStartSeq || 1,
                  new Date().getMonth() + 1,
                  activeFiscalYear?.year || 2026,
                  bkuPrefix,
                )}
              </span>
            </div>
            <p className="text-[11px] text-slate-500">
              Mode saat ini:{' '}
              <span className="font-semibold text-slate-700">
                {bkuResetMode === 'MONTHLY' ? 'Reset setiap ganti bulan' : 'Nomor urut berlanjut 1 tahun anggaran'}
              </span>
              {' · '}Mulai minimal dari urut ke-{bkuStartSeq || 1}.
            </p>
          </div>

          <button
            type="button"
            disabled={!isAdmin || savingBku}
            onClick={async () => {
              if (!bkuPattern.trim()) {
                pushToast('error', 'Pola nomor BKU tidak boleh kosong.');
                return;
              }
              setSavingBku(true);
              try {
                await saveOrganization({
                  ...organization,
                  bkuFormatPattern: bkuPattern.trim(),
                  bkuPrefixCode: bkuPrefix.trim(),
                  bkuResetMode,
                  bkuStartSeq: Math.max(1, Math.round(Number(bkuStartSeq) || 1)),
                });
              } finally {
                setSavingBku(false);
              }
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E8F838] hover:bg-[#ddf026] text-[#15462E] font-bold text-xs cursor-pointer disabled:opacity-50 shadow-xs"
          >
            <Save className="w-3.5 h-3.5" />
            {savingBku ? 'Menyimpan...' : 'Simpan Format BKU'}
          </button>
        </div>
      )}

      {/* 3B. PENGATURAN NOMOR NPD */}
      {section === 'settings-npd' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 max-w-3xl space-y-5">
          <div>
            <h3 className="text-sm font-bold text-[#15462E]">
              Pengaturan Format Penomoran NPD Otomatis
            </h3>
            <p className="text-xs text-slate-600 mt-1">
              Atur pola nomor Nota Pencairan Dana (NPD), kode awalan, mode reset nomor urut, serta nomor awal agar otomatis terisi saat Bendahara menginput penerimaan NPD.
            </p>
          </div>

          <div className="space-y-2">
            <p className="text-[11px] font-semibold text-slate-600">Pilih Contoh Pola Cepat:</p>
            <div className="flex flex-wrap gap-2">
              {[
                { label: 'Standar Bulan/Tahun', pattern: 'NPD/{month}/{year}/{seq}' },
                { label: 'Urut Depan + Kode Unit', pattern: '{seq}/NPD/{prefix}/{month}/{year}' },
                { label: 'Jenis Pencairan + Romawi', pattern: '{seq}/NPD-{method}/{roman_month}/{year}' },
                { label: 'Tahunan 4 Digit', pattern: 'NPD/{year}/{seq4}' },
              ].map((preset) => (
                <button
                  key={preset.pattern}
                  type="button"
                  onClick={() => setNpdPattern(preset.pattern)}
                  className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                    npdPattern === preset.pattern
                      ? 'border-[#288C54] bg-emerald-50 text-[#15462E] font-semibold'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {preset.label}: <span className="font-mono">{preset.pattern}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Pola Nomor NPD
              </label>
              <input
                type="text"
                value={npdPattern}
                onChange={(e) => setNpdPattern(e.target.value)}
                placeholder="NPD/{month}/{year}/{seq}"
                className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 font-mono"
              />
              <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                Token tersedia: <span className="font-mono">{'{seq}'}</span> (3 digit),{' '}
                <span className="font-mono">{'{seq4}'}</span> (4 digit),{' '}
                <span className="font-mono">{'{prefix}'}</span>,{' '}
                <span className="font-mono">{'{method}'}</span> (GU/UP/TU/LS),{' '}
                <span className="font-mono">{'{month}'}</span>,{' '}
                <span className="font-mono">{'{roman_month}'}</span>,{' '}
                <span className="font-mono">{'{year}'}</span>
              </p>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Kode Awalan Unit / SKPD ({'{prefix}'})
              </label>
              <input
                type="text"
                value={npdPrefix}
                onChange={(e) => setNpdPrefix(e.target.value)}
                placeholder="4.05.1.1"
                className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 font-mono"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Digunakan jika pola mengandung token <span className="font-mono">{'{prefix}'}</span>.
              </p>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Aturan Reset Nomor Urut
              </label>
              <SearchableSelect
                value={npdResetMode}
                onChange={(e) => setNpdResetMode(e.target.value as NpdResetMode)}
                className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
              >
                <option value="MONTHLY">Reset Setiap Bulan (001 per bulan)</option>
                <option value="YEARLY">Lanjut Sepanjang Tahun Anggaran</option>
              </SearchableSelect>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Nomor Urut Awal Minimal
              </label>
              <input
                type="number"
                min={1}
                max={999999}
                value={npdStartSeq}
                onChange={(e) => setNpdStartSeq(Math.max(1, Number(e.target.value) || 1))}
                className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 font-mono tabular-nums"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Berguna jika penomoran NPD melanjutkan nomor dari pencatatan sebelumnya.
              </p>
            </div>
          </div>

          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
            <div>
              <span className="text-slate-500">Pratinjau Nomor NPD: </span>
              <span className="font-mono font-bold text-[#1B4D35]">
                {generateNpdNumber(
                  npdPattern,
                  npdStartSeq || 1,
                  new Date().getMonth() + 1,
                  activeFiscalYear?.year || 2026,
                  npdPrefix,
                  'GU',
                )}
              </span>
            </div>
            <p className="text-[11px] text-slate-500">
              Mode saat ini:{' '}
              <span className="font-semibold text-slate-700">
                {npdResetMode === 'MONTHLY' ? 'Reset setiap ganti bulan' : 'Nomor urut berlanjut 1 tahun anggaran'}
              </span>
              {' · '}Mulai minimal dari urut ke-{npdStartSeq || 1}.
            </p>
          </div>

          <button
            type="button"
            disabled={!isAdmin || savingNpd}
            onClick={async () => {
              if (!npdPattern.trim()) {
                pushToast('error', 'Pola nomor NPD tidak boleh kosong.');
                return;
              }
              setSavingNpd(true);
              try {
                await saveOrganization({
                  ...organization,
                  npdFormatPattern: npdPattern.trim(),
                  npdPrefixCode: npdPrefix.trim(),
                  npdResetMode,
                  npdStartSeq: Math.max(1, Math.round(Number(npdStartSeq) || 1)),
                });
              } finally {
                setSavingNpd(false);
              }
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E8F838] hover:bg-[#ddf026] text-[#15462E] font-bold text-xs cursor-pointer disabled:opacity-50 shadow-xs"
          >
            <Save className="w-3.5 h-3.5" />
            {savingNpd ? 'Menyimpan...' : 'Simpan Format NPD'}
          </button>
        </div>
      )}

      {/* 4. PENGATURAN FORMAT LAPORAN, KOP RESMI & POSISI KAS */}
      {section === 'settings-report' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-5 max-w-4xl space-y-5">
            <div>
              <h3 className="text-sm font-bold text-[#15462E]">
                Pengaturan KOP Surat Seragam &amp; Format Semua Cetakan Laporan
              </h3>
              <p className="text-xs text-slate-600 mt-1">
                KOP dan logo yang diatur di sini akan tampil seragam pada seluruh cetakan PDF maupun pratinjau laporan (BKU, Rincian Objek, SPJ Fungsional, Buku Pajak, LRA, Rekapitulasi, dan NPD).
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Logo Upload Box */}
              <div className="lg:col-span-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800">Logo Instansi / Daerah</span>
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#15462E] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={kopShowLogo}
                      onChange={(e) => setKopShowLogo(e.target.checked)}
                      className="rounded border-slate-300 text-[#288C54]"
                    />
                    Tampilkan Logo
                  </label>
                </div>

                <div className="h-32 rounded-lg border border-dashed border-slate-300 bg-white flex flex-col items-center justify-center p-2 overflow-hidden">
                  {kopLogoDataUrl ? (
                    <img
                      src={kopLogoDataUrl}
                      alt="Logo KOP"
                      className="max-h-24 max-w-full object-contain"
                    />
                  ) : (
                    <div className="text-center text-slate-400 space-y-1">
                      <ImageIcon className="w-7 h-7 mx-auto opacity-60" />
                      <p className="text-[11px]">Belum ada logo diunggah</p>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <label className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[#288C54] bg-white hover:bg-emerald-50 text-[#15462E] text-xs font-semibold cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    {kopLogoDataUrl ? 'Ganti Logo' : 'Upload Logo'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/svg+xml"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleUploadKopLogo(file);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  {kopLogoDataUrl && (
                    <button
                      type="button"
                      onClick={() => setKopLogoDataUrl('')}
                      className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-[#E05252] text-xs font-semibold cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Hapus
                    </button>
                  )}
                </div>
                <p className="text-[10px] text-slate-500 leading-relaxed">
                  Disarankan file PNG transparan atau JPG resolusi persegi. Gambar otomatis dikompresi agar cepat dimuat saat cetak PDF.
                </p>
              </div>

              {/* KOP Text Fields & Signature/Footer */}
              <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Baris 1 KOP (Nama Pemerintah Daerah)
                  </label>
                  <input
                    type="text"
                    value={kopLine1}
                    onChange={(e) => setKopLine1(e.target.value)}
                    placeholder="PEMERINTAH KABUPATEN CILACAP"
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 font-semibold"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Baris 2 KOP (Nama Perangkat Daerah / SKPD)
                  </label>
                  <input
                    type="text"
                    value={kopLine2}
                    onChange={(e) => setKopLine2(e.target.value)}
                    placeholder="BADAN KEPEGAWAIAN DAN PENGEMBANGAN SUMBER DAYA MANUSIA"
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 font-semibold"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Baris 3 KOP (Alamat Kantor SKPD)
                  </label>
                  <input
                    type="text"
                    value={kopAddress}
                    onChange={(e) => setKopAddress(e.target.value)}
                    placeholder="Jalan Jenderal Sudirman Nomor 123 Cilacap"
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Baris 4 KOP (Telepon / Email / Laman — Opsional)
                  </label>
                  <input
                    type="text"
                    value={kopContact}
                    onChange={(e) => setKopContact(e.target.value)}
                    placeholder="Telp. (0282) 534000 · Laman: bkpsdm.cilacapkab.go.id"
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Kota Tempat Tanda Tangan
                  </label>
                  <input
                    type="text"
                    value={citySignature}
                    onChange={(e) => setCitySignature(e.target.value)}
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Catatan Kaki Laporan
                  </label>
                  <input
                    type="text"
                    value={footerNote}
                    onChange={(e) => setFooterNote(e.target.value)}
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                  />
                </div>
              </div>
            </div>

            {/* Live KOP Preview */}
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-slate-600">
                Pratinjau KOP Seragam pada Semua Cetakan Laporan:
              </p>
              <div className="rounded-xl border border-slate-300 bg-white px-6 py-4 text-black">
                <div className="relative flex items-center justify-center min-h-[64px] border-b-[3px] border-double border-black pb-3">
                  {kopShowLogo && kopLogoDataUrl && (
                    <img
                      src={kopLogoDataUrl}
                      alt="Pratinjau Logo KOP"
                      className="h-14 w-14 object-contain sm:absolute sm:left-2 mr-3 sm:mr-0 shrink-0"
                    />
                  )}
                  <div className={`text-center leading-snug ${kopShowLogo && kopLogoDataUrl ? 'sm:px-20' : ''}`}>
                    <p className="text-xs sm:text-sm font-bold uppercase tracking-wide">
                      {kopLine1 || `PEMERINTAH ${organization.regencyName.toUpperCase()}`}
                    </p>
                    <p className="text-sm sm:text-base font-extrabold uppercase">
                      {kopLine2 || organization.skpdName}
                    </p>
                    {kopAddress && <p className="text-[11px] mt-0.5">{kopAddress}</p>}
                    {kopContact && <p className="text-[10.5px] text-slate-700">{kopContact}</p>}
                  </div>
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={!isAdmin || savingReport}
              onClick={async () => {
                setSavingReport(true);
                try {
                  await saveOrganization({
                    ...organization,
                    kopShowLogo,
                    kopLogoDataUrl,
                    kopLine1,
                    kopLine2,
                    kopAddress,
                    kopContact,
                    citySignature,
                    reportFooterNote: footerNote,
                  });
                } finally {
                  setSavingReport(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#E8F838] hover:bg-[#ddf026] text-[#15462E] font-bold text-xs cursor-pointer disabled:opacity-50 shadow-xs"
            >
              <Save className="w-3.5 h-3.5" />
              {savingReport ? 'Menyimpan...' : 'Simpan KOP & Format Laporan'}
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900">Posisi Kas Tunai &amp; Saldo Bank Penutupan BKU</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="text-left py-2 px-3 font-semibold">Sub Kegiatan</th>
                    <th className="text-right py-2 px-3 font-semibold">Tunai (Rp)</th>
                    <th className="text-right py-2 px-3 font-semibold">Saldo Bank (Rp)</th>
                    <th className="text-left py-2 px-3 font-semibold">Catatan</th>
                    <th className="text-right py-2 px-3 font-semibold">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {cashAccounts
                    .filter((c) => c.fiscalYearId === selectedFiscalYearId)
                    .map((c) => {
                      const sub = scopedSubActivities.find((s) => s.id === c.subActivityId);
                      const draft = cashDrafts[c.id] || {
                        cashOnHand: c.cashOnHand,
                        bankBalance: c.bankBalance,
                        notes: c.notes,
                      };
                      const isSavingRow = savingCashId === c.id;
                      return (
                        <tr key={c.id}>
                          <td className="py-2 px-3 font-medium">
                            {sub?.code || c.subActivityId} · {sub?.name || ''}
                          </td>
                          <td className="py-2 px-3 text-right">
                            <input
                              type="number"
                              min={0}
                              value={draft.cashOnHand}
                              onChange={(e) =>
                                setCashDrafts((prev) => ({
                                  ...prev,
                                  [c.id]: { ...draft, cashOnHand: Number(e.target.value) },
                                }))
                              }
                              className="w-32 text-right font-mono text-xs border border-slate-300 rounded px-2 py-1"
                            />
                          </td>
                          <td className="py-2 px-3 text-right">
                            <input
                              type="number"
                              min={0}
                              value={draft.bankBalance}
                              onChange={(e) =>
                                setCashDrafts((prev) => ({
                                  ...prev,
                                  [c.id]: { ...draft, bankBalance: Number(e.target.value) },
                                }))
                              }
                              className="w-32 text-right font-mono text-xs border border-slate-300 rounded px-2 py-1"
                            />
                          </td>
                          <td className="py-2 px-3">
                            <input
                              type="text"
                              value={draft.notes}
                              onChange={(e) =>
                                setCashDrafts((prev) => ({
                                  ...prev,
                                  [c.id]: { ...draft, notes: e.target.value },
                                }))
                              }
                              className="w-full min-w-44 text-xs border border-slate-300 rounded px-2 py-1"
                            />
                          </td>
                          <td className="py-2 px-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              disabled={isSavingRow}
                              onClick={async () => {
                                setSavingCashId(c.id);
                                try {
                                  await saveCashAccount({
                                    ...c,
                                    cashOnHand: draft.cashOnHand,
                                    bankBalance: draft.bankBalance,
                                    notes: draft.notes,
                                  });
                                } finally {
                                  setSavingCashId(null);
                                }
                              }}
                              className="px-3 py-1 rounded bg-[#288C54] hover:bg-[#1B4D35] disabled:opacity-50 text-white font-semibold cursor-pointer"
                            >
                              {isSavingRow ? '...' : 'Simpan'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 5. AUDIT TRAIL */}
      {section === 'settings-audit' && (
        <div className="space-y-4">
          <div className="sticky-filter-bar p-4 flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-[#121516] font-display">Log Jejak Audit Sistem (Audit Trail)</h3>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder="Cari pengguna, entitas, alasan..."
                className="text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
              />
              <SearchableSelect
                value={auditActionFilter}
                onChange={(e) => setAuditActionFilter(e.target.value)}
                className="text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
              >
                <option value="ALL">Semua Aksi</option>
                <option value="CREATE">CREATE</option>
                <option value="UPDATE">UPDATE</option>
                <option value="EDIT">EDIT</option>
                <option value="CANCEL">CANCEL</option>
                <option value="REVERSE">REVERSE</option>
                <option value="LOCK">LOCK</option>
                <option value="UNLOCK">UNLOCK</option>
                <option value="ASSIGN">ASSIGN</option>
                <option value="STATUS_CHANGE">STATUS_CHANGE</option>
                <option value="IMPORT_DEFINITIF">IMPORT_DEFINITIF</option>
                <option value="IMPORT_PERUBAHAN">IMPORT_PERUBAHAN</option>
                <option value="IMPORT_EXCEL">IMPORT_EXCEL</option>
                <option value="SEED_DATA">SEED_DATA</option>
                <option value="RESET_SEED">RESET_SEED</option>
                <option value="RESET_CLEAN">RESET_CLEAN</option>
                <option value="RESTORE">RESTORE</option>
              </SearchableSelect>
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="text-left py-2 px-3 font-semibold">Waktu</th>
                    <th className="text-left py-2 px-3 font-semibold">Pengguna</th>
                    <th className="text-left py-2 px-3 font-semibold">Aksi &amp; Entitas</th>
                    <th className="text-left py-2 px-3 font-semibold">Alasan</th>
                    <th className="text-left py-2 px-3 font-semibold">Ringkasan Sesudah</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredAudits.slice(0, 100).map((log) => (
                    <tr key={log.id} className="align-top hover:bg-slate-50">
                      <td className="py-2 px-3 whitespace-nowrap font-mono text-[11px] text-slate-500">
                        {log.timestamp.replace('T', ' ').slice(0, 19)}
                      </td>
                      <td className="py-2 px-3">
                        <span className="font-semibold text-slate-900">{log.actorName}</span>
                        <span className="block text-[10px] text-slate-500">{log.actorRole}</span>
                      </td>
                      <td className="py-2 px-3">
                        <span className="font-mono font-semibold text-[#1B4D35]">{log.action}</span>
                        <span className="block text-[10px] text-slate-500">{log.entityType}</span>
                      </td>
                      <td className="py-2 px-3 text-slate-700">{log.reason}</td>
                      <td className="py-2 px-3 text-slate-600">{log.afterSummary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 6. BACKUP & RESTORE DATA */}
      {section === 'settings-backup' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <DatabaseBackup className="w-6 h-6 text-[#288C54]" />
              <h3 className="text-sm font-bold text-slate-900">Export Backup Lengkap (JSON)</h3>
              <p className="text-xs text-slate-600">
                Unduh seluruh master data anggaran, pejabat, transaksi, pemotongan dan penyetoran pajak ke dalam satu file JSON terstruktur.
              </p>
              <button
                type="button"
                onClick={handleExportBackupJson}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#288C54] hover:bg-[#1B4D35] text-white font-semibold text-xs cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Unduh Backup JSON
              </button>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <Upload className="w-6 h-6 text-[#1B4D35]" />
              <h3 className="text-sm font-bold text-slate-900">Restore dari File Backup</h3>
              <p className="text-xs text-slate-600">
                Pulihkan dokumen master dan transaksi dari file backup JSON hasil ekspor SIPANDA sebelumnya.
              </p>
              <label className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#174E3E] hover:bg-[#1B4D35] text-white font-semibold text-xs cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                {restoring ? 'Memulihkan...' : 'Pilih File Backup JSON'}
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={handleRestoreJsonFile}
                  className="hidden"
                  disabled={!isAdmin || restoring}
                />
              </label>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <RefreshCw className="w-6 h-6 text-[#288C54]" />
              <h3 className="text-sm font-bold text-slate-900">Muat Ulang Data Awal BKPSDM 2026</h3>
              <p className="text-xs text-slate-600">
                Memulihkan data referensi BKPSDM Kabupaten Cilacap Tahun Anggaran 2026 sesuai standar 4 laporan PDF resmi.
              </p>
              {!confirmReset ? (
                <button
                  type="button"
                  disabled={!isAdmin}
                  onClick={() => setConfirmReset(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E8F838] hover:bg-[#ddf026] text-[#15462E] font-bold text-xs cursor-pointer disabled:opacity-50 shadow-xs"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Reset Data Referensi 2026
                </button>
              ) : (
                <div className="p-3 rounded-lg bg-emerald-50 border border-[#38B27B] space-y-2">
                  <p className="text-[11px] font-semibold text-[#15462E]">
                    Konfirmasi: Muat ulang dataset referensi BKPSDM Cilacap TA 2026?
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={resetting}
                      onClick={async () => {
                        setResetting(true);
                        try {
                          await resetDemoData();
                          setConfirmReset(false);
                        } finally {
                          setResetting(false);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-[#288C54] hover:bg-[#1B4D35] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> {resetting ? 'Memuat Ulang...' : 'Ya, Muat Ulang'}
                    </button>
                    <button
                      type="button"
                      disabled={resetting}
                      onClick={() => setConfirmReset(false)}
                      className="px-3 py-1.5 rounded-md border border-slate-300 bg-white text-xs font-medium cursor-pointer"
                    >
                      Batal
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Zona Reset Data (Buka Lembaran Baru) */}
          <div className="bg-white border border-rose-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="p-2.5 rounded-lg bg-rose-50 text-rose-600 shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Reset Data (Buka Lembaran Baru)
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Bersihkan data transaksi atau seluruh master anggaran secara terkontrol untuk memulai pencatatan tahun/periode baru tanpa memuat ulang data sampel BKPSDM.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleExportBackupJson}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 font-semibold text-xs cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Unduh Backup JSON Dulu
              </button>
            </div>

            {!isAdmin && (
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
                Hanya pengguna dengan peran Administrator yang dapat menjalankan fitur Reset Data.
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label
                className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition ${
                  cleanResetScope === 'TX_ONLY'
                    ? 'border-rose-500 bg-rose-50/50'
                    : 'border-slate-200 hover:border-slate-300 bg-white'
                }`}
              >
                <input
                  type="radio"
                  name="cleanResetScope"
                  checked={cleanResetScope === 'TX_ONLY'}
                  onChange={() => {
                    setCleanResetScope('TX_ONLY');
                    setShowCleanResetConfirm(false);
                    setCleanResetConfirmText('');
                  }}
                  className="mt-0.5 accent-rose-600"
                />
                <div className="space-y-1">
                  <div className="text-xs font-bold text-slate-900">
                    Reset Transaksi, Pajak &amp; Saldo Kas Saja
                  </div>
                  <p className="text-[11px] text-slate-600">
                    Menghapus seluruh penerimaan NPD, pengeluaran belanja, penerimaan/pengeluaran lain, pemotongan &amp; penyetoran pajak, serta mengenolkan saldo kas. Master Kegiatan, Sub Kegiatan, Rekening Anggaran, dan Pejabat tetap dipertahankan.
                  </p>
                </div>
              </label>

              <label
                className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition ${
                  cleanResetScope === 'ALL_DATA'
                    ? 'border-rose-500 bg-rose-50/50'
                    : 'border-slate-200 hover:border-slate-300 bg-white'
                }`}
              >
                <input
                  type="radio"
                  name="cleanResetScope"
                  checked={cleanResetScope === 'ALL_DATA'}
                  onChange={() => {
                    setCleanResetScope('ALL_DATA');
                    setShowCleanResetConfirm(false);
                    setCleanResetConfirmText('');
                  }}
                  className="mt-0.5 accent-rose-600"
                />
                <div className="space-y-1">
                  <div className="text-xs font-bold text-slate-900">
                    Kosongkan Semua Data (Lembaran Baru Total)
                  </div>
                  <p className="text-[11px] text-slate-600">
                    Menghapus seluruh Transaksi, Pajak, Kas, Perubahan Anggaran, Penugasan, Rekening Belanja, Sub Kegiatan, dan Kegiatan agar siap impor Excel DPA/RKA baru dari nol. Identitas SKPD, Pengguna, Tahun Anggaran, Jenis Pajak &amp; Log Audit tetap aman.
                  </p>
                </div>
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center bg-slate-50 border border-slate-200 rounded-xl p-3.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Cakupan Tahun Anggaran
                </label>
                <SearchableSelect
                  value={cleanResetFyScope}
                  onChange={(e) => {
                    setCleanResetFyScope(e.target.value as 'SELECTED' | 'ALL');
                    setShowCleanResetConfirm(false);
                    setCleanResetConfirmText('');
                  }}
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
                >
                  <option value="SELECTED">
                    Hanya Tahun Anggaran Terpilih ({activeFiscalYear?.label || selectedFiscalYearId})
                  </option>
                  <option value="ALL">Semua Tahun Anggaran</option>
                </SearchableSelect>
              </div>

              {cleanResetScope === 'ALL_DATA' ? (
                <label className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer pt-3 md:pt-4">
                  <input
                    type="checkbox"
                    checked={cleanResetIncludeOfficials}
                    onChange={(e) => setCleanResetIncludeOfficials(e.target.checked)}
                    className="w-4 h-4 accent-rose-600 rounded"
                  />
                  <span>
                    Ikut kosongkan data <strong>Master Pejabat</strong> ({cleanResetStats.officials} pejabat)
                  </span>
                </label>
              ) : (
                <div className="text-[11px] text-slate-600 md:pt-4">
                  Master anggaran ({cleanResetStats.activities} kegiatan, {cleanResetStats.subActivities} sub kegiatan, {cleanResetStats.budgetAccounts} rekening) tidak akan disentuh.
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2 text-[11px]">
              <span className="px-2.5 py-1 rounded-md bg-rose-50 border border-rose-200 text-rose-800 font-semibold">
                {cleanResetStats.transactions} Transaksi (NPD &amp; Belanja)
              </span>
              <span className="px-2.5 py-1 rounded-md bg-rose-50 border border-rose-200 text-rose-800 font-semibold">
                {cleanResetStats.taxes} Pemotongan Pajak
              </span>
              <span className="px-2.5 py-1 rounded-md bg-rose-50 border border-rose-200 text-rose-800 font-semibold">
                {cleanResetStats.taxPayments} Setoran Pajak
              </span>
              {cleanResetScope === 'ALL_DATA' && (
                <>
                  <span className="px-2.5 py-1 rounded-md bg-rose-50 border border-rose-200 text-rose-800 font-semibold">
                    {cleanResetStats.activities} Kegiatan
                  </span>
                  <span className="px-2.5 py-1 rounded-md bg-rose-50 border border-rose-200 text-rose-800 font-semibold">
                    {cleanResetStats.subActivities} Sub Kegiatan
                  </span>
                  <span className="px-2.5 py-1 rounded-md bg-rose-50 border border-rose-200 text-rose-800 font-semibold">
                    {cleanResetStats.budgetAccounts} Rekening Belanja
                  </span>
                  {cleanResetIncludeOfficials && (
                    <span className="px-2.5 py-1 rounded-md bg-rose-50 border border-rose-200 text-rose-800 font-semibold">
                      {cleanResetStats.officials} Pejabat
                    </span>
                  )}
                </>
              )}
            </div>

            {!showCleanResetConfirm ? (
              <div className="flex items-center justify-end">
                <button
                  type="button"
                  disabled={!isAdmin}
                  onClick={() => {
                    setCleanResetConfirmText('');
                    setShowCleanResetConfirm(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold text-xs cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {cleanResetScope === 'TX_ONLY'
                    ? 'Reset Transaksi & Pajak...'
                    : 'Kosongkan Data untuk Lembaran Baru...'}
                </button>
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-rose-50 border border-rose-300 space-y-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="text-xs font-bold text-rose-950">
                      Konfirmasi Reset Data — Tindakan ini tidak dapat dibatalkan!
                    </p>
                    <p className="text-[11px] text-rose-800">
                      Ketik <span className="font-mono font-bold bg-white px-1.5 py-0.5 rounded border border-rose-200">RESET</span> pada kolom di bawah ini untuk mengonfirmasi penghapusan{' '}
                      {cleanResetScope === 'TX_ONLY'
                        ? 'seluruh transaksi, pajak, dan saldo kas'
                        : 'seluruh data transaksi dan master anggaran'}
                      .
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <input
                    type="text"
                    value={cleanResetConfirmText}
                    onChange={(e) => setCleanResetConfirmText(e.target.value)}
                    placeholder="Ketik RESET"
                    className="w-44 text-xs font-mono border border-rose-300 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-rose-500"
                  />
                  <button
                    type="button"
                    disabled={
                      cleanResetting ||
                      cleanResetConfirmText.trim().toUpperCase() !== 'RESET'
                    }
                    onClick={async () => {
                      setCleanResetting(true);
                      try {
                        await resetApplicationData({
                          scope: cleanResetScope,
                          fiscalYearScope: cleanResetFyScope,
                          includeOfficials:
                            cleanResetScope === 'ALL_DATA'
                              ? cleanResetIncludeOfficials
                              : false,
                        });
                        setShowCleanResetConfirm(false);
                        setCleanResetConfirmText('');
                      } finally {
                        setCleanResetting(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {cleanResetting ? 'Sedang Menghapus Data...' : 'Ya, Reset Data Sekarang'}
                  </button>
                  <button
                    type="button"
                    disabled={cleanResetting}
                    onClick={() => {
                      setShowCleanResetConfirm(false);
                      setCleanResetConfirmText('');
                    }}
                    className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 cursor-pointer"
                  >
                    Batal
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
