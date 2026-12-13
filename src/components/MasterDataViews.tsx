import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  FileSpreadsheet,
  GitCompare,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Upload,
  AlertCircle,
  Trash2,
  Edit3,
} from 'lucide-react';
import { useSipanda } from '../context/SipandaContext';
import { Activity, BudgetAccount, FiscalYear, NavSectionId, Organization, SubActivity } from '../types';
import {
  canonicalizeBudgetCode,
  formatOfficialName,
  formatRupiah,
  getBudgetAccountCompositeKey,
  makeDocId,
  stripBudgetCodePunctuation,
} from '../utils/formatters';
import {
  downloadBudgetSampleExcel,
  downloadBudgetTemplateExcel,
  downloadImportResultExcel,
  ImportBudgetType,
  ImportedBudgetRow,
  parseBudgetExcel,
  revalidateImportedRows,
  splitCodeAndName,
} from '../utils/excelUtils';
import { SearchableSelect } from './SearchableSelect';

export const MasterDataViews: React.FC<{ section: NavSectionId }> = ({ section }) => {
  const {
    organization,
    saveOrganization,
    fiscalYears,
    selectedFiscalYearId,
    setSelectedFiscalYearId,
    saveFiscalYear,
    setActiveFiscalYear,
    activeFiscalYear,
    scopedActivities,
    scopedSubActivities,
    scopedBudgetAccounts,
    activities,
    subActivities,
    budgetAccounts,
    budgetChanges,
    officials,
    effectiveRole,
    saveActivity,
    saveSubActivity,
    saveBudgetAccount,
    importBudgetRows,
    saveBudgetChange,
    updateBudgetChangeStatus,
    syncInitialDatabase,
    duplicateBudgetStats,
    cleanupDuplicateBudgetData,
    pushToast,
  } = useSipanda();

  const canEditMaster = effectiveRole === 'ADMIN';
  const canEditChanges =
    effectiveRole === 'ADMIN' ||
    effectiveRole === 'PA_KPA' ||
    effectiveRole === 'BP' ||
    effectiveRole === 'BPP' ||
    effectiveRole === 'PBPP';

  // --- Saving & Sync States ---
  const [savingOrg, setSavingOrg] = useState(false);
  const [savingFy, setSavingFy] = useState(false);
  const [savingAct, setSavingAct] = useState(false);
  const [savingSub, setSavingSub] = useState(false);
  const [savingAcc, setSavingAcc] = useState(false);
  const [syncingSeed, setSyncingSeed] = useState(false);
  const [cleaningDupes, setCleaningDupes] = useState(false);
  const [savingChgAccId, setSavingChgAccId] = useState<string | null>(null);
  const [updatingChgId, setUpdatingChgId] = useState<string | null>(null);
  const [expandedActMap, setExpandedActMap] = useState<Record<string, boolean>>({});
  const [expandedSubMap, setExpandedSubMap] = useState<Record<string, boolean>>({});

  // --- 1. Identitas SKPD ---
  const [orgForm, setOrgForm] = useState<Organization>(organization);
  useEffect(() => setOrgForm(organization), [organization]);

  // --- 2. Tahun Anggaran ---
  const [newYear, setNewYear] = useState<number>(2027);

  // --- 3. Kegiatan Form & Filter ---
  const [actSearch, setActSearch] = useState('');
  const [actForm, setActForm] = useState<Partial<Activity>>({
    code: '',
    name: '',
    paKpaOfficialId: '',
    isActive: true,
  });

  // --- 4. Sub Kegiatan Form & Filter ---
  const [subFilterActId, setSubFilterActId] = useState('');
  const [subSearch, setSubSearch] = useState('');
  const [subForm, setSubForm] = useState<Partial<SubActivity>>({
    activityId: '',
    code: '',
    name: '',
    paKpaOfficialId: '',
    pptkOfficialId: '',
    treasurerOfficialId: '',
    isActive: true,
  });

  // --- 5. Rekening Belanja Form & Filter ---
  const [accFilterActId, setAccFilterActId] = useState('');
  const [accFilterSubId, setAccFilterSubId] = useState('');
  const [accFilterExpenseType, setAccFilterExpenseType] = useState('');
  const [accSearch, setAccSearch] = useState('');
  const [accForm, setAccForm] = useState<Partial<BudgetAccount>>({
    subActivityId: '',
    code: '',
    name: '',
    expenseType: 'Belanja Barang dan Jasa',
    fundingSource: 'PAD / DAU',
    definitiveAmount: 0,
    isActive: true,
  });

  // --- 6. Excel / CSV Import State ---
  const [importBudgetType, setImportBudgetType] = useState<ImportBudgetType>('DEFINITIF');
  const [importMode, setImportMode] = useState<'ADD_ONLY' | 'UPSERT'>('UPSERT');
  const [importPreview, setImportPreview] = useState<ImportedBudgetRow[]>([]);
  const [importFormat, setImportFormat] = useState<'TEMPLATE_COMBINED' | 'TEMPLATE_FLAT' | 'HIERARCHICAL_SIPD' | null>(null);
  const [importPreviewFilter, setImportPreviewFilter] = useState<'ALL' | 'ERROR' | 'VALID'>('ALL');
  const [editingImportRow, setEditingImportRow] = useState<number | null>(null);
  const [selectedImportFile, setSelectedImportFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [importDocNo, setImportDocNo] = useState<string>('DPPA/A.1/5.03/002/2026');
  const [importEffDate, setImportEffDate] = useState<string>('2026-09-01');
  const [importReason, setImportReason] = useState<string>('Import Anggaran Perubahan melalui Excel/CSV');
  const [importChangeStatus, setImportChangeStatus] = useState<'DRAFT' | 'DISETUJUI' | 'BERLAKU'>('BERLAKU');

  // --- 7. Perubahan Anggaran State (Per-Rekening Tambah/Kurang) ---
  const [chgActId, setChgActId] = useState<string>('');
  const [chgSubId, setChgSubId] = useState<string>('');
  const [chgInputs, setChgInputs] = useState<
    Record<string, { mode: 'ADD' | 'SUB'; delta: number; reason: string }>
  >({});
  const [chgDate, setChgDate] = useState<string>('2026-09-01');
  const [chgDocNo, setChgDocNo] = useState<string>('DPPA/A.1/5.03/002/2026');
  const [chgStatus, setChgStatus] = useState<'DRAFT' | 'DISETUJUI' | 'BERLAKU'>('BERLAKU');

  const sortedScopedActivities = useMemo(
    () => [...scopedActivities].sort((a, b) => a.code.localeCompare(b.code)),
    [scopedActivities],
  );

  const sortedScopedSubActivities = useMemo(
    () => [...scopedSubActivities].sort((a, b) => a.code.localeCompare(b.code)),
    [scopedSubActivities],
  );

  useEffect(() => {
    if (!subForm.id && !subForm.activityId && sortedScopedActivities.length > 0) {
      setSubForm((prev) => ({ ...prev, activityId: sortedScopedActivities[0].id }));
    }
  }, [sortedScopedActivities, subForm.id, subForm.activityId]);

  useEffect(() => {
    if (!accForm.id && !accForm.subActivityId && sortedScopedSubActivities.length > 0) {
      setAccForm((prev) => ({ ...prev, subActivityId: sortedScopedSubActivities[0].id }));
    }
  }, [sortedScopedSubActivities, accForm.id, accForm.subActivityId]);

  useEffect(() => {
    const matchingSubs = sortedScopedSubActivities.filter(
      (s) => !chgActId || s.activityId === chgActId,
    );
    if (matchingSubs.length === 0) {
      if (chgSubId) setChgSubId('');
      return;
    }
    if (!matchingSubs.some((s) => s.id === chgSubId)) {
      setChgSubId(matchingSubs[0].id);
    }
  }, [sortedScopedSubActivities, chgActId, chgSubId]);

  const handleSyncSeed = async () => {
    setSyncingSeed(true);
    try {
      await syncInitialDatabase();
    } finally {
      setSyncingSeed(false);
    }
  };

  const handleCleanupDuplicates = async () => {
    setCleaningDupes(true);
    try {
      await cleanupDuplicateBudgetData();
    } finally {
      setCleaningDupes(false);
    }
  };

  const existingAccountKeys = useMemo(() => {
    const keys = new Set<string>();
    const addPair = (subCode?: string, accCode?: string) => {
      if (!subCode || !accCode) return;
      keys.add(getBudgetAccountCompositeKey(subCode, accCode));
      const ss = stripBudgetCodePunctuation(subCode);
      const sa = stripBudgetCodePunctuation(accCode);
      if (ss.length >= 5 && sa.length >= 5) {
        keys.add(`STRIP:${ss}::${sa}`);
      }
    };
    const subMap = new Map<string, SubActivity>();
    subActivities
      .filter((s) => !selectedFiscalYearId || s.fiscalYearId === selectedFiscalYearId)
      .forEach((s) => subMap.set(s.id, s));
    scopedSubActivities.forEach((s) => subMap.set(s.id, s));

    budgetAccounts
      .filter((a) => !selectedFiscalYearId || a.fiscalYearId === selectedFiscalYearId)
      .forEach((a) => {
        const sub = subMap.get(a.subActivityId);
        if (sub) addPair(sub.code, a.code);
      });
    scopedBudgetAccounts.forEach((a) => {
      const sub = subMap.get(a.subActivityId);
      if (sub) addPair(sub.code, a.code);
    });
    return keys;
  }, [budgetAccounts, scopedBudgetAccounts, subActivities, scopedSubActivities, selectedFiscalYearId]);

  const handleExcelUpload = async (file: File) => {
    setSelectedImportFile(file);
    const parsed = await parseBudgetExcel(file, existingAccountKeys, importMode, importBudgetType);
    setImportPreview(parsed.rows);
    setImportFormat(parsed.formatDetected);
    setEditingImportRow(null);
    const invalidCount = parsed.rows.filter((r) => !r.isValid).length;
    setImportPreviewFilter(invalidCount > 0 ? 'ALL' : 'ALL');
    const fmtLabel =
      parsed.formatDetected === 'HIERARCHICAL_SIPD'
        ? 'Format Hierarki SIPD/Proyeksi'
        : parsed.formatDetected === 'TEMPLATE_COMBINED'
          ? 'Format Gabungan (Kode - Nama dipisah otomatis)'
          : 'Format Template 8 Kolom';
    if (invalidCount > 0) {
      pushToast(
        'info',
        `${parsed.rows.length} baris dibaca (${fmtLabel}). Ditemukan ${invalidCount} baris error — perbaiki di tabel preview sebelum simpan.`,
      );
    } else {
      pushToast(
        'success',
        `${parsed.rows.length} rekening dibaca (${fmtLabel}) untuk Anggaran ${importBudgetType === 'PERUBAHAN' ? 'Perubahan' : 'Definitif'} dan seluruhnya valid.`,
      );
    }
  };

  const handleBudgetTypeChange = (nextType: ImportBudgetType) => {
    setImportBudgetType(nextType);
    if (nextType === 'PERUBAHAN' && importMode === 'ADD_ONLY') {
      setImportMode('UPSERT');
    }
    if (importPreview.length > 0) {
      const nextMode = nextType === 'PERUBAHAN' && importMode === 'ADD_ONLY' ? 'UPSERT' : importMode;
      setImportPreview(revalidateImportedRows(importPreview, existingAccountKeys, nextMode, nextType));
    }
  };

  const handleImportModeChange = (nextMode: 'ADD_ONLY' | 'UPSERT') => {
    setImportMode(nextMode);
    if (importPreview.length > 0) {
      setImportPreview(revalidateImportedRows(importPreview, existingAccountKeys, nextMode, importBudgetType));
    }
  };

  const handleUpdatePreviewRow = (rowNumber: number, patch: Partial<ImportedBudgetRow>) => {
    setImportPreview((prev) => {
      const updated = prev.map((r) => (r.rowNumber === rowNumber ? { ...r, ...patch } : r));
      return revalidateImportedRows(updated, existingAccountKeys, importMode, importBudgetType);
    });
  };

  const handleDeletePreviewRow = (rowNumber: number) => {
    setImportPreview((prev) => {
      const remaining = prev
        .filter((r) => r.rowNumber !== rowNumber)
        .map((r, idx) => ({ ...r, rowNumber: idx + 1 }));
      return revalidateImportedRows(remaining, existingAccountKeys, importMode, importBudgetType);
    });
    if (editingImportRow === rowNumber) setEditingImportRow(null);
  };

  const handleRemoveErrorRows = () => {
    setImportPreview((prev) => {
      const remaining = prev
        .filter((r) => r.isValid)
        .map((r, idx) => ({ ...r, rowNumber: idx + 1 }));
      return revalidateImportedRows(remaining, existingAccountKeys, importMode, importBudgetType);
    });
    setImportPreviewFilter('ALL');
    setEditingImportRow(null);
  };

  const handleRevalidate = () => {
    if (importPreview.length === 0) {
      pushToast('error', 'Unggah file Excel/CSV terlebih dahulu.');
      return;
    }
    const revalidated = revalidateImportedRows(importPreview, existingAccountKeys, importMode, importBudgetType);
    setImportPreview(revalidated);
    const invalidCount = revalidated.filter((r) => !r.isValid).length;
    if (invalidCount === 0) {
      pushToast('success', 'Seluruh baris valid (0 error) dan siap disimpan.');
    } else {
      pushToast('error', `Masih ada ${invalidCount} baris error. Perbaiki atau hapus baris error terlebih dahulu.`);
    }
  };

  const handleCommitImport = async () => {
    if (importPreview.length === 0) {
      pushToast('error', 'Tidak ada data untuk disimpan.');
      return;
    }
    const invalid = importPreview.filter((r) => !r.isValid);
    if (invalid.length > 0) {
      pushToast(
        'error',
        `Masih ada ${invalid.length} baris error. Perbaiki atau hapus semua baris error sebelum menyimpan.`,
      );
      setImportPreviewFilter('ERROR');
      return;
    }
    setImporting(true);
    try {
      await importBudgetRows(
        importPreview,
        importMode,
        selectedFiscalYearId,
        importBudgetType,
        importBudgetType === 'PERUBAHAN'
          ? {
              docNumber: importDocNo,
              effectiveDate: importEffDate,
              reason: importReason,
              status: importChangeStatus,
            }
          : undefined,
      );
      setImportPreview((prev) =>
        prev.map((r) => ({
          ...r,
          actionStatus: `Tersimpan (${importBudgetType === 'PERUBAHAN' ? 'Anggaran Perubahan' : 'Anggaran Definitif'})`,
        })),
      );
      setEditingImportRow(null);
    } finally {
      setImporting(false);
    }
  };

  if (section === 'skpd-identity') {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-6 max-w-4xl">
        <h2 className="text-base font-bold text-slate-900">Pengaturan Identitas SKPD</h2>
        <p className="text-xs text-slate-500 mt-1">
          Identitas ini ditampilkan secara otomatis pada header laporan BKU, Rekapitulasi Per Rincian Objek, SPJ Fungsional, dan Buku Pajak/PPh.
        </p>

        <form
          className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setSavingOrg(true);
            try {
              await saveOrganization(orgForm);
            } finally {
              setSavingOrg(false);
            }
          }}
        >
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Kabupaten/Kota</label>
            <input
              type="text"
              required
              disabled={!canEditMaster}
              value={orgForm.regencyName}
              onChange={(e) => setOrgForm({ ...orgForm, regencyName: e.target.value })}
              className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Kode SKPD</label>
            <input
              type="text"
              required
              disabled={!canEditMaster}
              value={orgForm.skpdCode}
              onChange={(e) => setOrgForm({ ...orgForm, skpdCode: e.target.value })}
              className="w-full text-sm font-mono border border-slate-300 rounded-lg px-3 py-2"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Lengkap SKPD</label>
            <input
              type="text"
              required
              disabled={!canEditMaster}
              value={orgForm.skpdName}
              onChange={(e) => setOrgForm({ ...orgForm, skpdName: e.target.value })}
              className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Singkatan SKPD</label>
            <input
              type="text"
              required
              disabled={!canEditMaster}
              value={orgForm.skpdShortName}
              onChange={(e) => setOrgForm({ ...orgForm, skpdShortName: e.target.value })}
              className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Mata Uang</label>
            <input
              type="text"
              required
              disabled={!canEditMaster}
              value={orgForm.currency}
              onChange={(e) => setOrgForm({ ...orgForm, currency: e.target.value })}
              className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Kota Penandatanganan Laporan</label>
            <input
              type="text"
              required
              disabled={!canEditMaster}
              value={orgForm.citySignature}
              onChange={(e) => setOrgForm({ ...orgForm, citySignature: e.target.value })}
              className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Kode Prefix BKU</label>
            <input
              type="text"
              disabled={!canEditMaster}
              value={orgForm.bkuPrefixCode}
              onChange={(e) => setOrgForm({ ...orgForm, bkuPrefixCode: e.target.value })}
              className="w-full text-sm font-mono border border-slate-300 rounded-lg px-3 py-2"
            />
          </div>

          {canEditMaster && (
            <div className="sm:col-span-2 pt-2">
              <button
                type="submit"
                disabled={savingOrg}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#E8F838] hover:bg-[#dce92f] disabled:opacity-50 text-[#15462E] font-bold text-xs cursor-pointer shadow-xs"
              >
                <Save className="w-4 h-4" />
                {savingOrg ? 'Menyimpan...' : 'Simpan Identitas SKPD'}
              </button>
            </div>
          )}
        </form>
      </div>
    );
  }

  if (section === 'fiscal-years') {
    return (
      <div className="space-y-6">
        {canEditMaster && (
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <h3 className="text-sm font-bold text-slate-900 mb-3">Tambah Tahun Anggaran Baru</h3>
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tahun</label>
                <input
                  type="number"
                  min={2020}
                  max={2100}
                  value={newYear}
                  onChange={(e) => setNewYear(Number(e.target.value))}
                  className="text-sm border border-slate-300 rounded-lg px-3 py-2 w-32 font-mono"
                />
              </div>
              <button
                type="button"
                disabled={savingFy}
                onClick={async () => {
                  const fyId = `fy_${newYear}`;
                  if (fiscalYears.some((f) => f.year === newYear)) {
                    pushToast('error', `Tahun Anggaran ${newYear} sudah terdaftar.`);
                    return;
                  }
                  setSavingFy(true);
                  try {
                    const fy: FiscalYear = {
                      id: fyId,
                      year: newYear,
                      label: `Tahun Anggaran ${newYear}`,
                      isActive: false,
                      activeBudgetVersion: 'DEFINITIF',
                      isClosed: false,
                    };
                    await saveFiscalYear(fy, true);
                  } finally {
                    setSavingFy(false);
                  }
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#E8F838] hover:bg-[#dce92f] disabled:opacity-50 text-[#15462E] font-bold text-xs cursor-pointer shadow-xs"
              >
                <Plus className="w-4 h-4" />
                {savingFy ? 'Menyimpan...' : 'Tambah Tahun Anggaran'}
              </button>
            </div>
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-bold text-slate-900 mb-3">Daftar Tahun Anggaran Multi-Tahun</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="text-left py-2.5 font-semibold">Tahun</th>
                  <th className="text-left py-2.5 font-semibold">Label</th>
                  <th className="text-left py-2.5 font-semibold">Versi Pagu Berlaku</th>
                  <th className="text-left py-2.5 font-semibold">Status</th>
                  <th className="text-right py-2.5 font-semibold">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[...fiscalYears]
                  .sort((a, b) => a.year - b.year)
                  .map((fy) => (
                    <tr key={fy.id} className="hover:bg-slate-50">
                      <td className="py-2.5 font-mono font-bold text-slate-900">{fy.year}</td>
                      <td className="py-2.5">{fy.label}</td>
                      <td className="py-2.5">
                        <SearchableSelect
                          disabled={!canEditChanges}
                          value={fy.activeBudgetVersion}
                          onChange={(e) =>
                            saveFiscalYear({
                              ...fy,
                              activeBudgetVersion: e.target.value as 'DEFINITIF' | 'PERUBAHAN',
                            })
                          }
                          className="text-xs border border-slate-300 rounded px-2 py-1 bg-white"
                        >
                          <option value="DEFINITIF">Anggaran Definitif</option>
                          <option value="PERUBAHAN">Anggaran Perubahan</option>
                        </SearchableSelect>
                      </td>
                      <td className="py-2.5 font-medium">
                        {fy.isActive ? (
                          <span className="text-emerald-700 font-semibold">Tahun Aktif</span>
                        ) : (
                          <span className="text-slate-500">Nonaktif</span>
                        )}
                      </td>
                      <td className="py-2.5 text-right space-x-2">
                        <button
                          type="button"
                          onClick={() => setSelectedFiscalYearId(fy.id)}
                          className="px-2.5 py-1 rounded border border-slate-300 text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          Buka Data
                        </button>
                        {canEditMaster && !fy.isActive && (
                          <button
                            type="button"
                            onClick={() => setActiveFiscalYear(fy.id)}
                            className="px-2.5 py-1 rounded bg-[#288C54] text-white hover:bg-[#1B4D35] cursor-pointer"
                          >
                            Jadikan Aktif
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  if (section === 'activities') {
    const kpaOfficials = officials.filter((o) => o.officialType === 'PA' || o.officialType === 'KPA');
    const filteredActivities = sortedScopedActivities.filter((a) => {
      if (!actSearch.trim()) return true;
      const q = actSearch.toLowerCase();
      return a.code.toLowerCase().includes(q) || a.name.toLowerCase().includes(q);
    });

    return (
      <div className="space-y-6">
        {canEditMaster && (
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between gap-3 mb-4">
              <h3 className="text-sm font-bold text-slate-900">
                {actForm.id ? 'Edit Kegiatan' : `Tambah Kegiatan Baru (TA ${activeFiscalYear?.year || 2026})`}
              </h3>
              {actForm.id && (
                <button
                  type="button"
                  onClick={() => setActForm({ code: '', name: '', paKpaOfficialId: '', isActive: true })}
                  className="text-xs px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal Edit
                </button>
              )}
            </div>
            <form
              className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!actForm.code?.trim() || !actForm.name?.trim()) {
                  pushToast('error', 'Kode dan nama kegiatan wajib diisi.');
                  return;
                }
                setSavingAct(true);
                try {
                  const isNew = !actForm.id;
                  const payload: Activity = {
                    id: actForm.id || makeDocId('act'),
                    fiscalYearId: actForm.fiscalYearId || selectedFiscalYearId,
                    code: actForm.code.trim(),
                    name: actForm.name.trim(),
                    paKpaOfficialId: actForm.paKpaOfficialId || '',
                    paKpaUid: actForm.paKpaUid || '',
                    isActive: actForm.isActive ?? true,
                  };
                  await saveActivity(payload, isNew);
                  setActForm({ code: '', name: '', paKpaOfficialId: '', isActive: true });
                } finally {
                  setSavingAct(false);
                }
              }}
            >
              <div className="md:col-span-3">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kode Kegiatan</label>
                <input
                  type="text"
                  required
                  value={actForm.code || ''}
                  onChange={(e) => setActForm({ ...actForm, code: e.target.value })}
                  placeholder="Contoh: 50301209"
                  className="w-full text-xs font-mono border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div className="md:col-span-5">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Kegiatan</label>
                <input
                  type="text"
                  required
                  value={actForm.name || ''}
                  onChange={(e) => setActForm({ ...actForm, name: e.target.value })}
                  placeholder="Nama kegiatan..."
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div className="md:col-span-3">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Pejabat PA/KPA</label>
                <SearchableSelect
                  value={actForm.paKpaOfficialId || ''}
                  onChange={(e) => setActForm({ ...actForm, paKpaOfficialId: e.target.value })}
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
                >
                  <option value="">-- Pilih PA/KPA --</option>
                  {kpaOfficials.map((o) => (
                    <option key={o.id} value={o.id}>
                      {formatOfficialName(o)}
                    </option>
                  ))}
                </SearchableSelect>
              </div>
              <div className="md:col-span-1">
                <button
                  type="submit"
                  disabled={savingAct}
                  className="w-full px-3 py-2 rounded-lg bg-[#288C54] hover:bg-[#1B4D35] disabled:opacity-50 text-white font-semibold text-xs cursor-pointer"
                >
                  {savingAct ? '...' : 'Simpan'}
                </button>
              </div>
            </form>
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="sticky-filter-bar bg-white/95 backdrop-blur-xs -mx-5 px-5 py-3 -mt-2 mb-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-[#15462E]">
              Daftar Kegiatan TA {activeFiscalYear?.year || 2026} ({filteredActivities.length})
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={actSearch}
                  onChange={(e) => setActSearch(e.target.value)}
                  placeholder="Cari kode / nama kegiatan..."
                  className="text-xs border border-slate-300 rounded-lg pl-8 pr-3 py-1.5 w-60"
                />
              </div>
              {canEditMaster && sortedScopedActivities.length === 0 && (
                <button
                  type="button"
                  disabled={syncingSeed}
                  onClick={handleSyncSeed}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#288C54] hover:bg-[#1B4D35] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingSeed ? 'animate-spin' : ''}`} />
                  {syncingSeed ? 'Memuat...' : 'Muat Data Awal BKPSDM 2026'}
                </button>
              )}
            </div>
          </div>

          {filteredActivities.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 space-y-2">
              <p>Belum ada data kegiatan pada filter ini.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="text-left py-2.5 font-semibold">Kode Kegiatan</th>
                    <th className="text-left py-2.5 font-semibold">Nama Kegiatan</th>
                    <th className="text-left py-2.5 font-semibold">PA/KPA Penanggung Jawab</th>
                    <th className="text-left py-2.5 font-semibold">Status</th>
                    {canEditMaster && <th className="text-right py-2.5 font-semibold">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredActivities.map((a) => {
                    const kpa = officials.find((o) => o.id === a.paKpaOfficialId);
                    return (
                      <tr key={a.id} className="hover:bg-slate-50">
                        <td className="py-2.5 font-mono font-semibold text-blue-600">{a.code}</td>
                        <td className="py-2.5 text-slate-800">{a.name}</td>
                        <td className="py-2.5 text-slate-700">{formatOfficialName(kpa)}</td>
                        <td className="py-2.5">
                          <span className={a.isActive ? 'text-emerald-700 font-semibold' : 'text-slate-400'}>
                            {a.isActive ? 'Aktif' : 'Nonaktif'}
                          </span>
                        </td>
                        {canEditMaster && (
                          <td className="py-2.5 text-right space-x-2 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setActForm(a)}
                              className="text-blue-600 hover:underline font-medium cursor-pointer"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => saveActivity({ ...a, isActive: !a.isActive })}
                              className="text-slate-600 hover:underline cursor-pointer"
                            >
                              {a.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (section === 'sub-activities') {
    const kpaOfficials = officials.filter((o) => o.officialType === 'PA' || o.officialType === 'KPA');
    const pptkOfficials = officials.filter((o) => o.officialType === 'PPTK');
    const treasOfficials = officials.filter((o) => o.officialType === 'BP' || o.officialType === 'BPP');

    const filteredSubActivities = sortedScopedSubActivities.filter((s) => {
      if (subFilterActId && s.activityId !== subFilterActId) return false;
      if (subSearch.trim()) {
        const q = subSearch.toLowerCase();
        return s.code.toLowerCase().includes(q) || s.name.toLowerCase().includes(q);
      }
      return true;
    });

    return (
      <div className="space-y-6">
        {canEditMaster && (
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between gap-3 mb-4">
              <h3 className="text-sm font-bold text-slate-900">
                {subForm.id ? 'Edit Sub Kegiatan' : 'Tambah Sub Kegiatan Baru'}
              </h3>
              {subForm.id && (
                <button
                  type="button"
                  onClick={() =>
                    setSubForm({
                      activityId: sortedScopedActivities[0]?.id || '',
                      code: '',
                      name: '',
                      paKpaOfficialId: '',
                      pptkOfficialId: '',
                      treasurerOfficialId: '',
                      isActive: true,
                    })
                  }
                  className="text-xs px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal Edit
                </button>
              )}
            </div>
            <form
              className="grid grid-cols-1 md:grid-cols-12 gap-3"
              onSubmit={async (e) => {
                e.preventDefault();
                const chosenActId = subForm.activityId || sortedScopedActivities[0]?.id || '';
                if (!chosenActId) {
                  pushToast('error', 'Pilih Kegiatan induk terlebih dahulu.');
                  return;
                }
                if (!subForm.code?.trim() || !subForm.name?.trim()) {
                  pushToast('error', 'Kode dan nama sub kegiatan wajib diisi.');
                  return;
                }
                setSavingSub(true);
                try {
                  const isNew = !subForm.id;
                  const payload: SubActivity = {
                    id: subForm.id || makeDocId('sub'),
                    fiscalYearId: subForm.fiscalYearId || selectedFiscalYearId,
                    activityId: chosenActId,
                    code: subForm.code.trim(),
                    name: subForm.name.trim(),
                    paKpaOfficialId: subForm.paKpaOfficialId || '',
                    pptkOfficialId: subForm.pptkOfficialId || '',
                    treasurerOfficialId: subForm.treasurerOfficialId || '',
                    paKpaUid: subForm.paKpaUid || '',
                    pptkUid: subForm.pptkUid || '',
                    treasurerUid: subForm.treasurerUid || '',
                    isActive: subForm.isActive ?? true,
                  };
                  await saveSubActivity(payload, isNew);
                  setSubForm({
                    activityId: chosenActId,
                    code: '',
                    name: '',
                    paKpaOfficialId: '',
                    pptkOfficialId: '',
                    treasurerOfficialId: '',
                    isActive: true,
                  });
                } finally {
                  setSavingSub(false);
                }
              }}
            >
              <div className="md:col-span-4">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kegiatan Induk</label>
                <SearchableSelect
                  required
                  value={subForm.activityId || ''}
                  onChange={(e) => setSubForm({ ...subForm, activityId: e.target.value })}
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
                >
                  <option value="">-- Pilih Kegiatan --</option>
                  {sortedScopedActivities.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} - {a.name}
                    </option>
                  ))}
                </SearchableSelect>
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kode Sub Kegiatan</label>
                <input
                  type="text"
                  required
                  value={subForm.code || ''}
                  onChange={(e) => setSubForm({ ...subForm, code: e.target.value })}
                  placeholder="503012090002"
                  className="w-full text-xs font-mono border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div className="md:col-span-6">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Sub Kegiatan</label>
                <input
                  type="text"
                  required
                  value={subForm.name || ''}
                  onChange={(e) => setSubForm({ ...subForm, name: e.target.value })}
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div className="md:col-span-4">
                <label className="block text-xs font-semibold text-slate-700 mb-1">PA/KPA</label>
                <SearchableSelect
                  value={subForm.paKpaOfficialId || ''}
                  onChange={(e) => setSubForm({ ...subForm, paKpaOfficialId: e.target.value })}
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
                >
                  <option value="">-- Pilih PA/KPA --</option>
                  {kpaOfficials.map((o) => (
                    <option key={o.id} value={o.id}>
                      {formatOfficialName(o)}
                    </option>
                  ))}
                </SearchableSelect>
              </div>
              <div className="md:col-span-4">
                <label className="block text-xs font-semibold text-slate-700 mb-1">PPTK</label>
                <SearchableSelect
                  value={subForm.pptkOfficialId || ''}
                  onChange={(e) => setSubForm({ ...subForm, pptkOfficialId: e.target.value })}
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
                >
                  <option value="">-- Pilih PPTK --</option>
                  {pptkOfficials.map((o) => (
                    <option key={o.id} value={o.id}>
                      {formatOfficialName(o)}
                    </option>
                  ))}
                </SearchableSelect>
              </div>
              <div className="md:col-span-3">
                <label className="block text-xs font-semibold text-slate-700 mb-1">BP / BPP</label>
                <SearchableSelect
                  value={subForm.treasurerOfficialId || ''}
                  onChange={(e) => setSubForm({ ...subForm, treasurerOfficialId: e.target.value })}
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
                >
                  <option value="">-- Pilih Bendahara --</option>
                  {treasOfficials.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.officialType}: {formatOfficialName(o)}
                    </option>
                  ))}
                </SearchableSelect>
              </div>
              <div className="md:col-span-1 flex items-end">
                <button
                  type="submit"
                  disabled={savingSub}
                  className="w-full px-3 py-2 rounded-lg bg-[#288C54] hover:bg-[#1B4D35] disabled:opacity-50 text-white font-semibold text-xs cursor-pointer"
                >
                  {savingSub ? '...' : 'Simpan'}
                </button>
              </div>
            </form>
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="sticky-filter-bar bg-white/95 backdrop-blur-xs -mx-5 px-5 py-3 -mt-2 mb-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-[#15462E]">
              Daftar Sub Kegiatan TA {activeFiscalYear?.year || 2026} ({filteredSubActivities.length})
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              <SearchableSelect
                value={subFilterActId}
                onChange={(e) => setSubFilterActId(e.target.value)}
                className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white max-w-64"
              >
                <option value="">Semua Kegiatan</option>
                {sortedScopedActivities.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} - {a.name}
                  </option>
                ))}
              </SearchableSelect>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={subSearch}
                  onChange={(e) => setSubSearch(e.target.value)}
                  placeholder="Cari kode / nama sub kegiatan..."
                  className="text-xs border border-slate-300 rounded-lg pl-8 pr-3 py-1.5 w-56"
                />
              </div>
              {(subFilterActId || subSearch) && (
                <button
                  type="button"
                  onClick={() => {
                    setSubFilterActId('');
                    setSubSearch('');
                  }}
                  className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" /> Reset
                </button>
              )}
              {canEditMaster && sortedScopedSubActivities.length === 0 && (
                <button
                  type="button"
                  disabled={syncingSeed}
                  onClick={handleSyncSeed}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#288C54] hover:bg-[#1B4D35] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingSeed ? 'animate-spin' : ''}`} />
                  {syncingSeed ? 'Memuat...' : 'Muat Data Awal BKPSDM 2026'}
                </button>
              )}
            </div>
          </div>

          {filteredSubActivities.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">
              Tidak ada sub kegiatan yang sesuai dengan filter.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="text-left py-2.5 font-semibold">Kode</th>
                    <th className="text-left py-2.5 font-semibold">Sub Kegiatan & Induk</th>
                    <th className="text-left py-2.5 font-semibold">PA/KPA</th>
                    <th className="text-left py-2.5 font-semibold">PPTK</th>
                    <th className="text-left py-2.5 font-semibold">BP/BPP</th>
                    <th className="text-left py-2.5 font-semibold">Status</th>
                    {canEditMaster && <th className="text-right py-2.5 font-semibold">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSubActivities.map((s) => {
                    const act =
                      scopedActivities.find((a) => a.id === s.activityId) ||
                      activities.find((a) => a.id === s.activityId);
                    const kpa = officials.find((o) => o.id === s.paKpaOfficialId);
                    const pptk = officials.find((o) => o.id === s.pptkOfficialId);
                    const tr = officials.find((o) => o.id === s.treasurerOfficialId);
                    return (
                      <tr key={s.id} className="hover:bg-slate-50">
                        <td className="py-2.5 font-mono font-semibold text-blue-600">{s.code}</td>
                        <td className="py-2.5">
                          <p className="font-medium text-slate-900">{s.name}</p>
                          <p className="text-[11px] text-slate-500">Induk: {act?.code} - {act?.name}</p>
                        </td>
                        <td className="py-2.5">{formatOfficialName(kpa)}</td>
                        <td className="py-2.5">{formatOfficialName(pptk)}</td>
                        <td className="py-2.5">{formatOfficialName(tr)}</td>
                        <td className="py-2.5">
                          <span className={s.isActive ? 'text-emerald-700 font-semibold' : 'text-slate-400'}>
                            {s.isActive ? 'Aktif' : 'Nonaktif'}
                          </span>
                        </td>
                        {canEditMaster && (
                          <td className="py-2.5 text-right space-x-2 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setSubForm(s)}
                              className="text-blue-600 hover:underline font-medium cursor-pointer"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => saveSubActivity({ ...s, isActive: !s.isActive })}
                              className="text-slate-600 hover:underline cursor-pointer"
                            >
                              {s.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (section === 'budget-accounts' || section === 'budget-definitive') {
    const filteredAccounts = [...scopedBudgetAccounts]
      .filter((acc) => {
        if (accFilterActId && acc.activityId !== accFilterActId) return false;
        if (accFilterSubId && acc.subActivityId !== accFilterSubId) return false;
        if (accFilterExpenseType && acc.expenseType !== accFilterExpenseType) return false;
        if (accSearch.trim()) {
          const q = accSearch.toLowerCase();
          const sub =
            scopedSubActivities.find((s) => s.id === acc.subActivityId) ||
            subActivities.find((s) => s.id === acc.subActivityId);
          const act =
            scopedActivities.find((a) => a.id === acc.activityId) ||
            activities.find((a) => a.id === acc.activityId);
          return (
            acc.code.toLowerCase().includes(q) ||
            acc.name.toLowerCase().includes(q) ||
            (sub?.code || '').toLowerCase().includes(q) ||
            (sub?.name || '').toLowerCase().includes(q) ||
            (act?.code || '').toLowerCase().includes(q) ||
            (act?.name || '').toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => a.code.localeCompare(b.code));

    // Bangun pohon hierarki KEGIATAN -> SUB KEGIATAN -> REKENING dengan agregasi bottom-up
    const activityGroups = (() => {
      const actMap = new Map<
        string,
        {
          activityId: string;
          code: string;
          name: string;
          definitive: number;
          revised: number;
          active: number;
          subs: Map<
            string,
            {
              subActivityId: string;
              code: string;
              name: string;
              definitive: number;
              revised: number;
              active: number;
              accounts: BudgetAccount[];
            }
          >;
        }
      >();

      filteredAccounts.forEach((acc) => {
        const sub =
          scopedSubActivities.find((s) => s.id === acc.subActivityId) ||
          subActivities.find((s) => s.id === acc.subActivityId);
        const act =
          scopedActivities.find((a) => a.id === (sub?.activityId || acc.activityId)) ||
          activities.find((a) => a.id === (sub?.activityId || acc.activityId));
        const actKey = act?.id || acc.activityId || 'unknown_act';
        const subKey = sub?.id || acc.subActivityId || 'unknown_sub';

        if (!actMap.has(actKey)) {
          actMap.set(actKey, {
            activityId: actKey,
            code: act?.code || '-',
            name: act?.name || 'Kegiatan Lainnya',
            definitive: 0,
            revised: 0,
            active: 0,
            subs: new Map(),
          });
        }
        const actNode = actMap.get(actKey)!;
        if (!actNode.subs.has(subKey)) {
          actNode.subs.set(subKey, {
            subActivityId: subKey,
            code: sub?.code || '-',
            name: sub?.name || 'Sub Kegiatan Lainnya',
            definitive: 0,
            revised: 0,
            active: 0,
            accounts: [],
          });
        }
        const subNode = actNode.subs.get(subKey)!;
        subNode.accounts.push(acc);
        subNode.definitive += acc.definitiveAmount;
        subNode.revised += acc.revisedAmount;
        subNode.active += acc.activeAmount;
      });

      const list = Array.from(actMap.values()).map((actNode) => {
        const subList = Array.from(actNode.subs.values()).sort((a, b) =>
          a.code.localeCompare(b.code),
        );
        subList.forEach((s) => s.accounts.sort((a, b) => a.code.localeCompare(b.code)));
        const definitive = subList.reduce((s, n) => s + n.definitive, 0);
        const revised = subList.reduce((s, n) => s + n.revised, 0);
        const active = subList.reduce((s, n) => s + n.active, 0);
        return {
          activityId: actNode.activityId,
          code: actNode.code,
          name: actNode.name,
          definitive,
          revised,
          active,
          subs: subList,
        };
      });

      return list.sort((a, b) => a.code.localeCompare(b.code));
    })();

    const totalDefinitif = activityGroups.reduce((s, a) => s + a.definitive, 0);
    const totalPerubahan = activityGroups.reduce((s, a) => s + a.revised, 0);
    const totalPaguAktif = activityGroups.reduce((s, a) => s + a.active, 0);

    const setAllExpanded = (expanded: boolean) => {
      const nextAct: Record<string, boolean> = {};
      const nextSub: Record<string, boolean> = {};
      activityGroups.forEach((a) => {
        nextAct[a.activityId] = expanded;
        a.subs.forEach((s) => {
          nextSub[s.subActivityId] = expanded;
        });
      });
      setExpandedActMap(nextAct);
      setExpandedSubMap(nextSub);
    };

    return (
      <div className="space-y-6">
        {section === 'budget-accounts' && canEditMaster && (
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between gap-3 mb-4">
              <h3 className="text-sm font-bold text-[#15462E]">
                {accForm.id ? 'Edit Rekening Belanja' : 'Tambah Rekening Belanja Baru'}
              </h3>
              {accForm.id && (
                <button
                  type="button"
                  onClick={() =>
                    setAccForm({
                      subActivityId: sortedScopedSubActivities[0]?.id || '',
                      code: '',
                      name: '',
                      expenseType: 'Belanja Barang dan Jasa',
                      fundingSource: 'PAD / DAU',
                      definitiveAmount: 0,
                      isActive: true,
                    })
                  }
                  className="text-xs px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal Edit
                </button>
              )}
            </div>
            <form
              className="grid grid-cols-1 md:grid-cols-12 gap-3"
              onSubmit={async (e) => {
                e.preventDefault();
                const sub = subActivities.find((s) => s.id === accForm.subActivityId);
                if (!sub) {
                  pushToast('error', 'Pilih Sub Kegiatan induk.');
                  return;
                }
                if (!accForm.code?.trim() || !accForm.name?.trim()) {
                  pushToast('error', 'Kode dan nama rekening belanja wajib diisi.');
                  return;
                }
                setSavingAcc(true);
                try {
                  const isNew = !accForm.id;
                  const defAmt = Number(accForm.definitiveAmount || 0);
                  const nextRevised =
                    isNew || !(accForm.revisedAmount && accForm.revisedAmount > 0)
                      ? defAmt
                      : accForm.revisedAmount;
                  const payload: BudgetAccount = {
                    id: accForm.id || makeDocId('acc'),
                    fiscalYearId: accForm.fiscalYearId || selectedFiscalYearId,
                    activityId: sub.activityId,
                    subActivityId: sub.id,
                    code: accForm.code.trim(),
                    name: accForm.name.trim(),
                    expenseType: accForm.expenseType || 'Belanja Barang dan Jasa',
                    fundingSource: accForm.fundingSource || 'PAD / DAU',
                    definitiveAmount: defAmt,
                    revisedAmount: nextRevised,
                    activeAmount:
                      activeFiscalYear?.activeBudgetVersion === 'PERUBAHAN'
                        ? nextRevised
                        : defAmt,
                    paKpaUid: sub.paKpaUid,
                    pptkUid: sub.pptkUid,
                    treasurerUid: sub.treasurerUid,
                    isActive: accForm.isActive ?? true,
                  };
                  await saveBudgetAccount(payload, isNew);
                  setAccForm({
                    subActivityId: sub.id,
                    code: '',
                    name: '',
                    expenseType: 'Belanja Barang dan Jasa',
                    fundingSource: 'PAD / DAU',
                    definitiveAmount: 0,
                    isActive: true,
                  });
                } finally {
                  setSavingAcc(false);
                }
              }}
            >
              <div className="md:col-span-4">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Sub Kegiatan Induk</label>
                <SearchableSelect
                  required
                  disabled={Boolean(accForm.id)}
                  value={accForm.subActivityId || ''}
                  onChange={(e) => setAccForm({ ...accForm, subActivityId: e.target.value })}
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white disabled:bg-slate-100 disabled:text-slate-600"
                >
                  <option value="">-- Pilih Sub Kegiatan --</option>
                  {sortedScopedSubActivities.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} - {s.name}
                    </option>
                  ))}
                </SearchableSelect>
                {accForm.id && (
                  <p className="text-[10px] text-slate-500 mt-0.5">
                    Sub kegiatan induk tidak dapat dipindah pada mode edit.
                  </p>
                )}
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kode Rekening</label>
                <input
                  type="text"
                  required
                  value={accForm.code || ''}
                  onChange={(e) => setAccForm({ ...accForm, code: e.target.value })}
                  placeholder="510201001004"
                  className="w-full text-xs font-mono border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div className="md:col-span-6">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Rekening Belanja</label>
                <input
                  type="text"
                  required
                  value={accForm.name || ''}
                  onChange={(e) => setAccForm({ ...accForm, name: e.target.value })}
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div className="md:col-span-3">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Jenis Belanja</label>
                <SearchableSelect
                  value={accForm.expenseType || 'Belanja Barang dan Jasa'}
                  onChange={(e) => setAccForm({ ...accForm, expenseType: e.target.value })}
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
                >
                  <option value="Belanja Pegawai">Belanja Pegawai</option>
                  <option value="Belanja Barang dan Jasa">Belanja Barang dan Jasa</option>
                  <option value="Belanja Modal">Belanja Modal</option>
                </SearchableSelect>
              </div>
              <div className="md:col-span-3">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Sumber Dana</label>
                <input
                  type="text"
                  value={accForm.fundingSource || ''}
                  onChange={(e) => setAccForm({ ...accForm, fundingSource: e.target.value })}
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div className="md:col-span-4">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Anggaran Definitif (Rp)</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={accForm.definitiveAmount ?? 0}
                  onChange={(e) => setAccForm({ ...accForm, definitiveAmount: Number(e.target.value) })}
                  className="w-full text-xs font-mono border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div className="md:col-span-2 flex items-end">
                <button
                  type="submit"
                  disabled={savingAcc}
                  className="w-full px-3 py-2 rounded-lg bg-[#E8F838] hover:bg-[#dce92f] disabled:opacity-50 text-[#15462E] font-bold text-xs cursor-pointer shadow-xs"
                >
                  {savingAcc ? 'Menyimpan...' : 'Simpan Rekening'}
                </button>
              </div>
            </form>
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#15462E]">
                {section === 'budget-definitive'
                  ? `Anggaran Definitif & Perubahan TA ${activeFiscalYear?.year || 2026} (Hierarki)`
                  : `Master Rekening Belanja TA ${activeFiscalYear?.year || 2026} (Hierarki)`}
              </h3>
              <p className="text-xs text-slate-500">
                Susunan hierarki Kegiatan &rarr; Sub Kegiatan &rarr; Rekening. Jumlah Sub Kegiatan dihitung dari total rekeningnya, dan jumlah Kegiatan dihitung dari total Sub Kegiatan di dalamnya.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {canEditMaster && duplicateBudgetStats.totalDuplicateDocs > 0 && (
                <button
                  type="button"
                  disabled={cleaningDupes}
                  onClick={handleCleanupDuplicates}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E05252] hover:bg-[#c84343] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer shadow-xs"
                >
                  <Sparkles className={`w-3.5 h-3.5 ${cleaningDupes ? 'animate-spin' : ''}`} />
                  {cleaningDupes
                    ? 'Membersihkan...'
                    : `Bersihkan Data Ganda (${duplicateBudgetStats.totalDuplicateDocs})`}
                </button>
              )}
              {canEditMaster && (
                <button
                  type="button"
                  disabled={syncingSeed}
                  onClick={handleSyncSeed}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#288C54]/30 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 text-[#15462E] text-xs font-semibold cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingSeed ? 'animate-spin' : ''}`} />
                  {syncingSeed ? 'Memuat Data Awal...' : 'Muat Data Awal BKPSDM 2026'}
                </button>
              )}
              <div className="text-right text-xs font-mono space-y-0.5">
                <p className="font-bold text-[#15462E]">
                  Definitif: {formatRupiah(totalDefinitif)}
                </p>
                <p className="text-slate-600">
                  Perubahan: {formatRupiah(totalPerubahan)} · Aktif: <span className="font-semibold text-[#288C54]">{formatRupiah(totalPaguAktif)}</span>
                </p>
              </div>
            </div>
          </div>

          {/* Sticky Filter Bar */}
          <div className="sticky-filter-bar bg-slate-50/95 backdrop-blur-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 p-3 rounded-lg border border-slate-200 shadow-xs">
            <div className="lg:col-span-3">
              <SearchableSelect
                value={accFilterActId}
                onChange={(e) => {
                  setAccFilterActId(e.target.value);
                  setAccFilterSubId('');
                }}
                className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
              >
                <option value="">Semua Kegiatan ({sortedScopedActivities.length})</option>
                {sortedScopedActivities.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} - {a.name}
                  </option>
                ))}
              </SearchableSelect>
            </div>
            <div className="lg:col-span-3">
              <SearchableSelect
                value={accFilterSubId}
                onChange={(e) => setAccFilterSubId(e.target.value)}
                className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
              >
                <option value="">Semua Sub Kegiatan</option>
                {sortedScopedSubActivities
                  .filter((s) => !accFilterActId || s.activityId === accFilterActId)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} - {s.name}
                    </option>
                  ))}
              </SearchableSelect>
            </div>
            <div className="lg:col-span-2">
              <SearchableSelect
                value={accFilterExpenseType}
                onChange={(e) => setAccFilterExpenseType(e.target.value)}
                className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
              >
                <option value="">Semua Jenis Belanja</option>
                <option value="Belanja Pegawai">Belanja Pegawai</option>
                <option value="Belanja Barang dan Jasa">Belanja Barang dan Jasa</option>
                <option value="Belanja Modal">Belanja Modal</option>
              </SearchableSelect>
            </div>
            <div className="lg:col-span-3 relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={accSearch}
                onChange={(e) => setAccSearch(e.target.value)}
                placeholder="Cari kode / nama kegiatan, sub, rekening..."
                className="w-full text-xs border border-slate-300 rounded-lg pl-8 pr-3 py-2 bg-white"
              />
            </div>
            <div className="lg:col-span-1 flex items-center justify-end">
              <button
                type="button"
                onClick={() => {
                  setAccFilterActId('');
                  setAccFilterSubId('');
                  setAccFilterExpenseType('');
                  setAccSearch('');
                }}
                className="w-full inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
                title="Reset Filter"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span>
              Menampilkan <strong>{activityGroups.length}</strong> Kegiatan &middot;{' '}
              <strong>{activityGroups.reduce((s, a) => s + a.subs.length, 0)}</strong> Sub Kegiatan &middot;{' '}
              <strong>{filteredAccounts.length}</strong> Rekening Belanja
            </span>
            <div className="flex items-center gap-2">
              {activityGroups.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => setAllExpanded(true)}
                    className="px-2 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-700 cursor-pointer"
                  >
                    Buka Semua
                  </button>
                  <button
                    type="button"
                    onClick={() => setAllExpanded(false)}
                    className="px-2 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-700 cursor-pointer"
                  >
                    Tutup Semua
                  </button>
                </>
              )}
              <span>
                Versi Pagu Berlaku:{' '}
                <strong className="text-[#288C54]">{activeFiscalYear?.activeBudgetVersion || 'DEFINITIF'}</strong>
              </span>
            </div>
          </div>

          {filteredAccounts.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 space-y-3">
              <p>
                {(effectiveRole === 'BPP' || effectiveRole === 'PBPP') && scopedSubActivities.length === 0
                  ? `Belum ada Sub Kegiatan yang ditugaskan ke akun ini pada TA ${activeFiscalYear?.year || 2026}. Hubungi Administrator untuk menetapkan penugasan di menu Penugasan Kegiatan.`
                  : scopedBudgetAccounts.length === 0
                    ? `Belum ada data rekening belanja pada Tahun Anggaran ${activeFiscalYear?.year || 2026}.`
                    : 'Tidak ada rekening belanja yang sesuai dengan filter pencarian.'}
              </p>
              {canEditMaster && scopedBudgetAccounts.length === 0 && (
                <button
                  type="button"
                  disabled={syncingSeed}
                  onClick={handleSyncSeed}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#288C54] hover:bg-[#1B4D35] disabled:opacity-50 text-white font-semibold text-xs cursor-pointer"
                >
                  <RefreshCw className={`w-4 h-4 ${syncingSeed ? 'animate-spin' : ''}`} />
                  {syncingSeed ? 'Memuat Data BKPSDM 2026...' : 'Muat Data Awal BKPSDM 2026 (219 Rekening)'}
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-[#1B4D35] text-white">
                    <th className="text-left py-2.5 px-3 font-semibold">Kode / Hierarki Anggaran</th>
                    <th className="text-left py-2.5 px-3 font-semibold">Klasifikasi</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Anggaran Definitif</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Anggaran Perubahan</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Pagu Aktif</th>
                    <th className="text-left py-2.5 px-3 font-semibold">Status</th>
                    {canEditMaster && section === 'budget-accounts' && (
                      <th className="text-right py-2.5 px-3 font-semibold">Aksi</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {activityGroups.map((actNode) => {
                    const isActOpen = expandedActMap[actNode.activityId] ?? true;
                    const colCount = canEditMaster && section === 'budget-accounts' ? 7 : 6;
                    return (
                      <React.Fragment key={actNode.activityId}>
                        {/* Level 1: KEGIATAN */}
                        <tr
                          onClick={() =>
                            setExpandedActMap((prev) => ({
                              ...prev,
                              [actNode.activityId]: !isActOpen,
                            }))
                          }
                          className="bg-emerald-50/90 hover:bg-emerald-100/80 cursor-pointer font-bold text-[#15462E]"
                        >
                          <td className="py-2.5 px-3" colSpan={2}>
                            <div className="flex items-start gap-2">
                              {isActOpen ? (
                                <ChevronDown className="w-4 h-4 mt-0.5 shrink-0 text-[#1B4D35]" />
                              ) : (
                                <ChevronRight className="w-4 h-4 mt-0.5 shrink-0 text-[#1B4D35]" />
                              )}
                              <div>
                                <span className="inline-block text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#1B4D35] text-white mr-2">
                                  KEGIATAN
                                </span>
                                <span className="font-mono">{actNode.code}</span>
                                <span className="ml-2">{actNode.name}</span>
                                <span className="ml-2 text-[11px] font-normal text-slate-600">
                                  ({actNode.subs.length} Sub Kegiatan)
                                </span>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {formatRupiah(actNode.definitive)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {formatRupiah(actNode.revised)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#15462E]">
                            {formatRupiah(actNode.active)}
                          </td>
                          <td className="py-2.5 px-3" colSpan={colCount - 5} />
                        </tr>

                        {/* Level 2: SUB KEGIATAN */}
                        {isActOpen &&
                          actNode.subs.map((subNode) => {
                            const isSubOpen = expandedSubMap[subNode.subActivityId] ?? true;
                            return (
                              <React.Fragment key={subNode.subActivityId}>
                                <tr
                                  onClick={() =>
                                    setExpandedSubMap((prev) => ({
                                      ...prev,
                                      [subNode.subActivityId]: !isSubOpen,
                                    }))
                                  }
                                  className="bg-slate-50/90 hover:bg-slate-100 cursor-pointer font-semibold text-slate-800"
                                >
                                  <td className="py-2 px-3 pl-8" colSpan={2}>
                                    <div className="flex items-start gap-2">
                                      {isSubOpen ? (
                                        <ChevronDown className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#288C54]" />
                                      ) : (
                                        <ChevronRight className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#288C54]" />
                                      )}
                                      <div>
                                        <span className="inline-block text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#288C54]/15 text-[#15462E] mr-2">
                                          SUB KEGIATAN
                                        </span>
                                        <span className="font-mono text-[#1B4D35]">{subNode.code}</span>
                                        <span className="ml-2">{subNode.name}</span>
                                        <span className="ml-2 text-[11px] font-normal text-slate-500">
                                          ({subNode.accounts.length} Rekening)
                                        </span>
                                      </div>
                                    </div>
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono tabular-nums">
                                    {formatRupiah(subNode.definitive)}
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono tabular-nums">
                                    {formatRupiah(subNode.revised)}
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono tabular-nums text-[#288C54]">
                                    {formatRupiah(subNode.active)}
                                  </td>
                                  <td className="py-2 px-3" colSpan={colCount - 5} />
                                </tr>

                                {/* Level 3: REKENING BELANJA */}
                                {isSubOpen &&
                                  subNode.accounts.map((acc) => (
                                    <tr key={acc.id} className="hover:bg-emerald-50/30 bg-white">
                                      <td className="py-2 px-3 pl-14">
                                        <p className="font-mono font-semibold text-[#288C54]">{acc.code}</p>
                                        <p className="text-slate-800">{acc.name}</p>
                                      </td>
                                      <td className="py-2 px-3 text-slate-600">{acc.expenseType}</td>
                                      <td className="py-2 px-3 text-right font-mono tabular-nums">
                                        {formatRupiah(acc.definitiveAmount)}
                                      </td>
                                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
                                        {formatRupiah(acc.revisedAmount)}
                                      </td>
                                      <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-[#15462E]">
                                        {formatRupiah(acc.activeAmount)}
                                      </td>
                                      <td className="py-2 px-3">
                                        <span
                                          className={
                                            acc.isActive ? 'text-[#288C54] font-semibold' : 'text-slate-400'
                                          }
                                        >
                                          {acc.isActive ? 'Aktif' : 'Nonaktif'}
                                        </span>
                                      </td>
                                      {canEditMaster && section === 'budget-accounts' && (
                                        <td className="py-2 px-3 text-right space-x-2 whitespace-nowrap">
                                          <button
                                            type="button"
                                            onClick={() => setAccForm(acc)}
                                            className="text-[#288C54] hover:underline font-medium cursor-pointer"
                                          >
                                            Edit
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => saveBudgetAccount({ ...acc, isActive: !acc.isActive })}
                                            className="text-slate-600 hover:underline cursor-pointer"
                                          >
                                            {acc.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                                          </button>
                                        </td>
                                      )}
                                    </tr>
                                  ))}
                              </React.Fragment>
                            );
                          })}
                      </React.Fragment>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="bg-[#184231] text-white font-bold">
                    <td className="py-2.5 px-3" colSpan={2}>
                      TOTAL KESELURUHAN ANGGARAN (HASIL PENJUMLAHAN HIERARKI)
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {formatRupiah(totalDefinitif)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {formatRupiah(totalPerubahan)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#E8F838]">
                      {formatRupiah(totalPaguAktif)}
                    </td>
                    <td
                      className="py-2.5 px-3"
                      colSpan={canEditMaster && section === 'budget-accounts' ? 2 : 1}
                    />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (section === 'budget-import') {
    const validRows = importPreview.filter((r) => r.isValid);
    const invalidRows = importPreview.filter((r) => !r.isValid);
    const totalImportNominal = validRows.reduce((s, r) => s + r.definitiveAmount, 0);
    const uniqueActCount = new Set(validRows.map((r) => canonicalizeBudgetCode(r.activityCode))).size;
    const uniqueSubCount = new Set(validRows.map((r) => canonicalizeBudgetCode(r.subActivityCode))).size;
    const canCommitImport = importPreview.length > 0 && invalidRows.length === 0 && !importing;

    const displayedPreviewRows = importPreview.filter((r) => {
      if (importPreviewFilter === 'ERROR') return !r.isValid;
      if (importPreviewFilter === 'VALID') return r.isValid;
      return true;
    });

    return (
      <div className="space-y-6">
        {canEditMaster && duplicateBudgetStats.totalDuplicateDocs > 0 && (
          <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="text-xs text-red-800">
              <p className="font-bold">
                Terdeteksi {duplicateBudgetStats.totalDuplicateDocs} dokumen anggaran ganda di database
                ({duplicateBudgetStats.duplicateActivities} kegiatan, {duplicateBudgetStats.duplicateSubActivities} sub kegiatan, {duplicateBudgetStats.duplicateBudgetAccounts} rekening).
              </p>
              <p className="text-[11px] text-red-700 mt-0.5">
                Klik bersihkan agar seluruh transaksi &amp; pagu disatukan sebelum mengimpor data baru.
              </p>
            </div>
            <button
              type="button"
              disabled={cleaningDupes}
              onClick={handleCleanupDuplicates}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#E05252] hover:bg-[#c84343] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer shrink-0"
            >
              <Sparkles className={`w-3.5 h-3.5 ${cleaningDupes ? 'animate-spin' : ''}`} />
              {cleaningDupes ? 'Membersihkan...' : `Bersihkan Data Ganda (${duplicateBudgetStats.totalDuplicateDocs})`}
            </button>
          </div>
        )}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Import Anggaran Terpadu — Format Gabungan (Kode - Nama) Otomatis Dipisah Sistem
              </h3>
              <p className="text-xs text-slate-600 mt-1">
                Mendukung <span className="font-semibold text-blue-600">1 file tunggal</span> (.xlsx, .xls, atau .csv) dengan kolom{' '}
                <strong>Kegiatan</strong>, <strong>Sub Kegiatan</strong>, dan <strong>Rekening Belanja</strong> format gabungan (<span className="font-mono">Kode - Nama</span>), format 8 kolom terpisah, maupun format SIPD bertingkat.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => downloadBudgetTemplateExcel(importBudgetType, 'COMBINED')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-blue-300 bg-sky-50 hover:bg-sky-100 text-xs font-semibold text-blue-700 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Template Gabungan {importBudgetType === 'PERUBAHAN' ? 'Perubahan' : 'Definitif'} (.xlsx)
              </button>
              <button
                type="button"
                onClick={() => downloadBudgetSampleExcel(importBudgetType, 'COMBINED')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-blue-600" />
                Contoh Data Gabungan
              </button>
              <button
                type="button"
                onClick={() => downloadBudgetTemplateExcel(importBudgetType, 'SEPARATED')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
                title="Unduh template alternatif dengan kolom Kode dan Nama terpisah (8 kolom)"
              >
                <Download className="w-3.5 h-3.5" />
                Template 8 Kolom
              </button>
            </div>
          </div>

          <div className="rounded-lg bg-sky-50/70 border border-blue-200 px-3.5 py-2.5 text-[11px] text-slate-700 space-y-1">
            <p className="font-bold text-blue-700">
              Format Kolom Gabungan (Otomatis Dipisah Saat Preview):
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2 font-mono text-[11px]">
              <div className="bg-white/90 rounded px-2.5 py-1.5 border border-blue-100">
                <span className="text-slate-500 block font-sans text-[10px] font-semibold">Kegiatan</span>
                5.03.01.2.02 - Administrasi Keuangan Perangkat Daerah
              </div>
              <div className="bg-white/90 rounded px-2.5 py-1.5 border border-blue-100">
                <span className="text-slate-500 block font-sans text-[10px] font-semibold">Sub Kegiatan</span>
                5.03.01.2.02.0001 - Penyediaan Gaji dan Tunjangan ASN
              </div>
              <div className="bg-white/90 rounded px-2.5 py-1.5 border border-blue-100">
                <span className="text-slate-500 block font-sans text-[10px] font-semibold">Rekening Belanja</span>
                5.1.01.01.002.00001 - Belanja Tunjangan Keluarga PNS
              </div>
            </div>
          </div>

          {/* Pilihan Jelas Jenis Anggaran: Definitif vs Perubahan */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={() => handleBudgetTypeChange('DEFINITIF')}
              className={`text-left p-3.5 rounded-xl border-2 transition-all cursor-pointer ${
                importBudgetType === 'DEFINITIF'
                  ? 'border-[#288C54] bg-emerald-50/70'
                  : 'border-slate-200 bg-white hover:border-[#38B27B]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900">1. Import Anggaran Definitif (DPA Awal)</span>
                <span
                  className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                    importBudgetType === 'DEFINITIF'
                      ? 'bg-[#288C54] text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  DEFINITIF
                </span>
              </div>
              <p className="text-[11px] text-slate-600 mt-1">
                Mengisi atau memperbarui pagu awal tahun anggaran (kolom Anggaran Definitif).
              </p>
            </button>

            <button
              type="button"
              onClick={() => handleBudgetTypeChange('PERUBAHAN')}
              className={`text-left p-3.5 rounded-xl border-2 transition-all cursor-pointer ${
                importBudgetType === 'PERUBAHAN'
                  ? 'border-[#288C54] bg-emerald-50/70'
                  : 'border-slate-200 bg-white hover:border-[#38B27B]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900">2. Import Anggaran Perubahan (DPPA / Pergeseran)</span>
                <span
                  className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                    importBudgetType === 'PERUBAHAN'
                      ? 'bg-[#E8F838] text-[#15462E]'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  PERUBAHAN
                </span>
              </div>
              <p className="text-[11px] text-slate-600 mt-1">
                Mengisi kolom Anggaran Perubahan tanpa menimpa Anggaran Definitif &amp; mencatat riwayat perubahan otomatis.
              </p>
            </button>
          </div>

          {importBudgetType === 'PERUBAHAN' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Nomor Dokumen DPPA</label>
                <input
                  type="text"
                  value={importDocNo}
                  onChange={(e) => setImportDocNo(e.target.value)}
                  className="w-full text-xs font-mono border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Tanggal Berlaku Perubahan</label>
                <input
                  type="date"
                  value={importEffDate}
                  onChange={(e) => setImportEffDate(e.target.value)}
                  className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Status Penetapan</label>
                <SearchableSelect
                  value={importChangeStatus}
                  onChange={(e) => setImportChangeStatus(e.target.value as 'DRAFT' | 'DISETUJUI' | 'BERLAKU')}
                  className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                >
                  <option value="BERLAKU">Berlaku (Aktifkan Pagu Perubahan)</option>
                  <option value="DISETUJUI">Disetujui</option>
                  <option value="DRAFT">Draft</option>
                </SearchableSelect>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Keterangan / Alasan Import</label>
                <input
                  type="text"
                  value={importReason}
                  onChange={(e) => setImportReason(e.target.value)}
                  className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end pt-2 border-t border-slate-200">
            <div className="md:col-span-5">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Pilih File Spreadsheet (.xlsx / .xls / .csv)
              </label>
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) handleExcelUpload(file);
                }}
                className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-slate-50"
              />
              {selectedImportFile && (
                <p className="text-[11px] text-slate-500 mt-1 truncate">
                  File aktif: <span className="font-medium text-slate-700">{selectedImportFile.name}</span>
                </p>
              )}
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Mode Import Ulang</label>
              <SearchableSelect
                value={importMode}
                onChange={(e) => handleImportModeChange(e.target.value as 'ADD_ONLY' | 'UPSERT')}
                className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
              >
                <option value="UPSERT">Tambah &amp; Perbarui Data Lama</option>
                <option value="ADD_ONLY">Tambah Data Baru Saja</option>
              </SearchableSelect>
            </div>

            <div className="md:col-span-4 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={importPreview.length === 0}
                onClick={handleRevalidate}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-xs font-semibold text-slate-800 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-[#288C54]" />
                Cek Ulang Error
              </button>
              <button
                type="button"
                disabled={!canCommitImport}
                onClick={handleCommitImport}
                title={
                  invalidRows.length > 0
                    ? `Masih ada ${invalidRows.length} baris error. Perbaiki dulu sebelum menyimpan.`
                    : 'Simpan seluruh data yang sudah valid'
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E8F838] hover:bg-[#d8e928] disabled:opacity-50 disabled:cursor-not-allowed text-[#15462E] text-xs font-bold cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                {importing
                  ? 'Menyimpan...'
                  : invalidRows.length > 0
                    ? `Simpan Terkunci (${invalidRows.length} Error)`
                    : `Simpan (${importBudgetType === 'PERUBAHAN' ? 'Perubahan' : 'Definitif'})`}
              </button>
              <button
                type="button"
                disabled={importPreview.length === 0}
                onClick={() => downloadImportResultExcel(importPreview, importBudgetType)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#288C54] hover:bg-[#1B4D35] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download Hasil
              </button>
            </div>
          </div>
        </div>

        {/* Preview Data Table (Hasil Pemisahan Otomatis + Perbaikan Error Langsung) */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                Preview Pemisahan Otomatis &amp; Pemeriksaan Error
              </h3>
              <span
                className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                  importBudgetType === 'PERUBAHAN'
                    ? 'bg-amber-100 text-amber-900 border border-amber-300'
                    : 'bg-sky-100 text-blue-700 border border-blue-200'
                }`}
              >
                Target: Anggaran {importBudgetType === 'PERUBAHAN' ? 'Perubahan (DPPA)' : 'Definitif (DPA)'}
              </span>
              {importFormat && (
                <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                  {importFormat === 'HIERARCHICAL_SIPD'
                    ? 'Format Hierarki SIPD'
                    : importFormat === 'TEMPLATE_COMBINED'
                      ? 'Format Gabungan (Kode - Nama Dipisah Otomatis)'
                      : 'Format Template 8 Kolom'}
                </span>
              )}
            </div>
            {importPreview.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-600 font-mono">
                  {uniqueActCount} Keg · {uniqueSubCount} Sub Keg · {validRows.length}/{importPreview.length} Valid · Total: {formatRupiah(totalImportNominal)}
                </span>
                {selectedImportFile && (
                  <button
                    type="button"
                    onClick={() => handleExcelUpload(selectedImportFile)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Muat Ulang File
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Status Banner Validasi & Filter */}
          {importPreview.length > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              {invalidRows.length > 0 ? (
                <div className="flex-1 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                    <span>
                      <strong>Ditemukan {invalidRows.length} baris error.</strong> Perbaiki langsung pada kolom di bawah atau hapus baris error sebelum tombol Simpan aktif.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleRemoveErrorRows}
                    className="px-2.5 py-1 rounded border border-red-300 bg-white hover:bg-red-100 text-red-700 text-[11px] font-semibold cursor-pointer"
                  >
                    Hapus Semua Baris Error
                  </button>
                </div>
              ) : (
                <div className="flex-1 flex items-center gap-2 rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-800">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    <strong>0 Error!</strong> Seluruh {importPreview.length} baris telah dipisah otomatis dan valid. Klik <strong>Simpan</strong> untuk menyimpan ke database.
                  </span>
                </div>
              )}

              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg text-[11px] font-semibold shrink-0">
                <button
                  type="button"
                  onClick={() => setImportPreviewFilter('ALL')}
                  className={`px-2.5 py-1 rounded cursor-pointer ${
                    importPreviewFilter === 'ALL' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Semua ({importPreview.length})
                </button>
                <button
                  type="button"
                  onClick={() => setImportPreviewFilter('ERROR')}
                  className={`px-2.5 py-1 rounded cursor-pointer ${
                    importPreviewFilter === 'ERROR' ? 'bg-red-600 text-white shadow-xs' : 'text-red-700'
                  }`}
                >
                  Error ({invalidRows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setImportPreviewFilter('VALID')}
                  className={`px-2.5 py-1 rounded cursor-pointer ${
                    importPreviewFilter === 'VALID' ? 'bg-emerald-600 text-white shadow-xs' : 'text-emerald-700'
                  }`}
                >
                  Valid ({validRows.length})
                </button>
              </div>
            </div>
          )}

          {importPreview.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              Unggah file Excel/CSV terlebih dahulu untuk melihat hasil pemisahan otomatis Kode &amp; Nama Kegiatan, Sub Kegiatan, dan Rekening Belanja.
            </p>
          ) : displayedPreviewRows.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              Tidak ada baris pada filter ini.
            </p>
          ) : (
            <div className="overflow-x-auto max-h-[580px] overflow-y-auto border border-slate-200 rounded-lg">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-slate-50 z-10 border-b border-slate-200">
                  <tr className="text-slate-600">
                    <th className="text-left py-2.5 px-2 font-semibold w-10">No</th>
                    <th className="text-left py-2.5 px-2 font-semibold min-w-52">
                      Kegiatan <span className="font-normal text-slate-400">(Kode / Nama)</span>
                    </th>
                    <th className="text-left py-2.5 px-2 font-semibold min-w-56">
                      Sub Kegiatan <span className="font-normal text-slate-400">(Kode / Nama)</span>
                    </th>
                    <th className="text-left py-2.5 px-2 font-semibold min-w-60">
                      Rekening Belanja <span className="font-normal text-slate-400">(Kode / Nama)</span>
                    </th>
                    <th className="text-right py-2.5 px-2 font-semibold min-w-36">
                      {importBudgetType === 'PERUBAHAN' ? 'Anggaran Perubahan' : 'Anggaran Definitif'}
                    </th>
                    <th className="text-left py-2.5 px-2 font-semibold min-w-44">Status / Validasi</th>
                    <th className="text-right py-2.5 px-2 font-semibold w-24">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {displayedPreviewRows.map((r) => {
                    const isEditing = !r.isValid || editingImportRow === r.rowNumber;
                    return (
                      <tr key={r.rowNumber} className={r.isValid ? 'hover:bg-slate-50/70' : 'bg-red-50/70'}>
                        <td className="py-2 px-2 font-mono align-top">{r.rowNumber}</td>
                        <td className="py-2 px-2 align-top">
                          {isEditing ? (
                            <div className="space-y-1">
                              <input
                                type="text"
                                value={r.activityCode}
                                placeholder="Kode Kegiatan"
                                onChange={(e) => {
                                  const val = e.target.value;
                                  if (val.includes(' - ') && !r.activityName) {
                                    const parsed = splitCodeAndName(val);
                                    handleUpdatePreviewRow(r.rowNumber, {
                                      activityCode: parsed.code,
                                      activityName: parsed.name,
                                    });
                                  } else {
                                    handleUpdatePreviewRow(r.rowNumber, { activityCode: val });
                                  }
                                }}
                                className={`w-full text-[11px] font-mono border rounded px-2 py-1 bg-white ${
                                  !r.activityCode ? 'border-red-400' : 'border-slate-300'
                                }`}
                              />
                              <input
                                type="text"
                                value={r.activityName}
                                placeholder="Nama Kegiatan"
                                onChange={(e) =>
                                  handleUpdatePreviewRow(r.rowNumber, { activityName: e.target.value })
                                }
                                className={`w-full text-[11px] border rounded px-2 py-1 bg-white ${
                                  !r.activityName ? 'border-red-400' : 'border-slate-300'
                                }`}
                              />
                            </div>
                          ) : (
                            <>
                              <span className="font-mono text-[11px] font-semibold text-blue-600">
                                {r.activityCode}
                              </span>
                              <p className="text-slate-700 line-clamp-2">{r.activityName}</p>
                            </>
                          )}
                        </td>
                        <td className="py-2 px-2 align-top">
                          {isEditing ? (
                            <div className="space-y-1">
                              <input
                                type="text"
                                value={r.subActivityCode}
                                placeholder="Kode Sub Kegiatan"
                                onChange={(e) => {
                                  const val = e.target.value;
                                  if (val.includes(' - ') && !r.subActivityName) {
                                    const parsed = splitCodeAndName(val);
                                    handleUpdatePreviewRow(r.rowNumber, {
                                      subActivityCode: parsed.code,
                                      subActivityName: parsed.name,
                                    });
                                  } else {
                                    handleUpdatePreviewRow(r.rowNumber, { subActivityCode: val });
                                  }
                                }}
                                className={`w-full text-[11px] font-mono border rounded px-2 py-1 bg-white ${
                                  !r.subActivityCode ? 'border-red-400' : 'border-slate-300'
                                }`}
                              />
                              <input
                                type="text"
                                value={r.subActivityName}
                                placeholder="Nama Sub Kegiatan"
                                onChange={(e) =>
                                  handleUpdatePreviewRow(r.rowNumber, { subActivityName: e.target.value })
                                }
                                className={`w-full text-[11px] border rounded px-2 py-1 bg-white ${
                                  !r.subActivityName ? 'border-red-400' : 'border-slate-300'
                                }`}
                              />
                            </div>
                          ) : (
                            <>
                              <span className="font-mono text-[11px] font-semibold text-blue-600">
                                {r.subActivityCode}
                              </span>
                              <p className="text-slate-700 line-clamp-2">{r.subActivityName}</p>
                            </>
                          )}
                        </td>
                        <td className="py-2 px-2 align-top">
                          {isEditing ? (
                            <div className="space-y-1">
                              <input
                                type="text"
                                value={r.accountCode}
                                placeholder="Kode Rekening (cth: 5.1.01.01.002.00001)"
                                onChange={(e) => {
                                  const val = e.target.value;
                                  if (val.includes(' - ') && !r.accountName) {
                                    const parsed = splitCodeAndName(val);
                                    handleUpdatePreviewRow(r.rowNumber, {
                                      accountCode: parsed.code,
                                      accountName: parsed.name,
                                    });
                                  } else {
                                    handleUpdatePreviewRow(r.rowNumber, { accountCode: val });
                                  }
                                }}
                                className={`w-full text-[11px] font-mono border rounded px-2 py-1 bg-white ${
                                  !r.accountCode ? 'border-red-400' : 'border-slate-300'
                                }`}
                              />
                              <input
                                type="text"
                                value={r.accountName}
                                placeholder="Nama Rekening Belanja"
                                onChange={(e) =>
                                  handleUpdatePreviewRow(r.rowNumber, { accountName: e.target.value })
                                }
                                className={`w-full text-[11px] border rounded px-2 py-1 bg-white ${
                                  !r.accountName ? 'border-red-400' : 'border-slate-300'
                                }`}
                              />
                            </div>
                          ) : (
                            <>
                              <span className="font-mono text-[11px] font-semibold text-slate-900">
                                {r.accountCode}
                              </span>
                              <p className="text-slate-700 line-clamp-2">{r.accountName}</p>
                            </>
                          )}
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold align-top">
                          {isEditing ? (
                            <input
                              type="number"
                              min={0}
                              value={Number.isNaN(r.definitiveAmount) ? '' : r.definitiveAmount}
                              onChange={(e) => {
                                const raw = e.target.value;
                                handleUpdatePreviewRow(r.rowNumber, {
                                  definitiveAmount: raw === '' ? NaN : Number(raw),
                                });
                              }}
                              className={`w-36 text-right font-mono text-[11px] border rounded px-2 py-1 bg-white ${
                                Number.isNaN(r.definitiveAmount) || r.definitiveAmount < 0
                                  ? 'border-red-400'
                                  : 'border-slate-300'
                              }`}
                            />
                          ) : (
                            formatRupiah(r.definitiveAmount)
                          )}
                        </td>
                        <td className="py-2 px-2 align-top">
                          {r.isValid ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              {r.actionStatus || 'Valid'}
                            </span>
                          ) : (
                            <span className="inline-flex items-start gap-1 text-red-700 font-medium">
                              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                              <span>{r.errors.join('; ')}</span>
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-2 text-right align-top whitespace-nowrap space-x-1.5">
                          {r.isValid && (
                            <button
                              type="button"
                              onClick={() =>
                                setEditingImportRow(
                                  editingImportRow === r.rowNumber ? null : r.rowNumber,
                                )
                              }
                              className="inline-flex items-center gap-0.5 text-[11px] text-blue-600 hover:underline font-medium cursor-pointer"
                              title={editingImportRow === r.rowNumber ? 'Selesai edit' : 'Edit baris ini'}
                            >
                              <Edit3 className="w-3 h-3" />
                              {editingImportRow === r.rowNumber ? 'Selesai' : 'Edit'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeletePreviewRow(r.rowNumber)}
                            className="inline-flex items-center gap-0.5 text-[11px] text-red-600 hover:underline font-medium cursor-pointer"
                            title="Hapus baris ini dari preview"
                          >
                            <Trash2 className="w-3 h-3" />
                            Hapus
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  // --- 8. Perubahan Anggaran (Per Rekening: Tambah / Kurang -> Hasil Anggaran Perubahan) ---
  const filteredSubsForChange = sortedScopedSubActivities.filter(
    (s) => !chgActId || s.activityId === chgActId,
  );
  const targetSub = chgSubId || filteredSubsForChange[0]?.id || '';
  const accountsForChange = [...scopedBudgetAccounts]
    .filter((a) => a.subActivityId === targetSub)
    .sort((a, b) => a.code.localeCompare(b.code));

  const subChangeSummary = accountsForChange.reduce(
    (sum, acc) => {
      const defEntry = chgInputs[acc.id] ?? {
        mode: acc.revisedAmount < acc.definitiveAmount ? ('SUB' as const) : ('ADD' as const),
        delta: Math.abs(acc.revisedAmount - acc.definitiveAmount),
        reason: '',
      };
      const resulting =
        defEntry.mode === 'ADD'
          ? acc.definitiveAmount + defEntry.delta
          : Math.max(0, acc.definitiveAmount - defEntry.delta);
      return {
        definitif: sum.definitif + acc.definitiveAmount,
        perubahan: sum.perubahan + resulting,
      };
    },
    { definitif: 0, perubahan: 0 },
  );

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 mb-4">
          <div>
            <h3 className="text-sm font-bold text-[#15462E] flex items-center gap-2">
              <GitCompare className="w-4 h-4 text-[#288C54]" />
              Pengelolaan Perubahan Anggaran Per Rekening (TA {activeFiscalYear?.year || 2026})
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              Pilih Kegiatan dan Sub Kegiatan, lalu input Tambah (+) atau Kurang (-) pada masing-masing rekening. Hasil Anggaran Perubahan dihitung otomatis dari Anggaran Definitif.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-600">Versi Pagu Aktif:</span>
            <span className="font-bold text-[#288C54]">
              {activeFiscalYear?.activeBudgetVersion === 'PERUBAHAN' ? 'Anggaran Perubahan' : 'Anggaran Definitif'}
            </span>
          </div>
        </div>

        {effectiveRole === 'PBPP' && sortedScopedSubActivities.length === 0 && (
          <div className="mb-4 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-900">
            <p className="font-bold">Belum Ada Sub Kegiatan yang Ditugaskan</p>
            <p className="mt-0.5 text-amber-800">
              Akun Pembantu BPP Anda belum ditugaskan mengampu Sub Kegiatan mana pun. Hubungi Administrator untuk mengatur penugasan di menu Penugasan Kegiatan.
            </p>
          </div>
        )}

        {/* Sticky Filter & Parameter Perubahan */}
        <div className="sticky-filter-bar bg-slate-50/95 backdrop-blur-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 p-3 rounded-lg border border-slate-200 mb-5 shadow-xs">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">1. Cari Kegiatan</label>
            <SearchableSelect
              value={chgActId}
              onChange={(e) => {
                setChgActId(e.target.value);
                setChgSubId('');
              }}
              className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
            >
              <option value="">Semua Kegiatan ({sortedScopedActivities.length})</option>
              {sortedScopedActivities.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} - {a.name}
                </option>
              ))}
            </SearchableSelect>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">2. Pilih Sub Kegiatan</label>
            <SearchableSelect
              value={targetSub}
              onChange={(e) => setChgSubId(e.target.value)}
              className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
            >
              {filteredSubsForChange.length === 0 ? (
                <option value="">-- Tidak ada sub kegiatan --</option>
              ) : (
                filteredSubsForChange.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} - {s.name}
                  </option>
                ))
              )}
            </SearchableSelect>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal Berlaku Perubahan</label>
            <input
              type="date"
              value={chgDate}
              onChange={(e) => setChgDate(e.target.value)}
              className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Nomor Dokumen DPPA</label>
            <input
              type="text"
              value={chgDocNo}
              onChange={(e) => setChgDocNo(e.target.value)}
              className="w-full text-xs font-mono border border-slate-300 rounded-lg px-3 py-2 bg-white"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Status Penetapan</label>
            <SearchableSelect
              value={chgStatus}
              onChange={(e) => setChgStatus(e.target.value as 'DRAFT' | 'DISETUJUI' | 'BERLAKU')}
              className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
            >
              <option value="DRAFT">Draft</option>
              <option value="DISETUJUI">Disetujui</option>
              <option value="BERLAKU">Berlaku (Ubah Pagu Aktif)</option>
            </SearchableSelect>
          </div>
        </div>

        {accountsForChange.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-500">
            Belum ada rekening belanja pada sub kegiatan ini.
          </p>
        ) : (
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-[#1B4D35] text-white">
                  <th className="text-left py-2.5 px-3 font-semibold">Rekening Belanja</th>
                  <th className="text-right py-2.5 px-3 font-semibold">Anggaran Definitif</th>
                  <th className="text-left py-2.5 px-3 font-semibold">Tambah (+) / Kurang (-) &amp; Nominal</th>
                  <th className="text-right py-2.5 px-3 font-semibold">Anggaran Perubahan (Hasil)</th>
                  <th className="text-left py-2.5 px-3 font-semibold">Alasan Perubahan</th>
                  {canEditChanges && <th className="text-right py-2.5 px-3 font-semibold">Simpan</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {accountsForChange.map((acc) => {
                  const defaultMode: 'ADD' | 'SUB' =
                    acc.revisedAmount < acc.definitiveAmount ? 'SUB' : 'ADD';
                  const defaultDelta = Math.abs(acc.revisedAmount - acc.definitiveAmount);
                  const entry = chgInputs[acc.id] ?? {
                    mode: defaultMode,
                    delta: defaultDelta,
                    reason: '',
                  };
                  const rawResult =
                    entry.mode === 'ADD'
                      ? acc.definitiveAmount + entry.delta
                      : acc.definitiveAmount - entry.delta;
                  const newAmount = Math.max(0, rawResult);
                  const diff = newAmount - acc.definitiveAmount;
                  const isRowSaving = savingChgAccId === acc.id;
                  const exceedsDefinitive = entry.mode === 'SUB' && entry.delta > acc.definitiveAmount;
                  return (
                    <tr key={acc.id} className="hover:bg-emerald-50/25">
                      <td className="py-2.5 px-3">
                        <span className="font-mono font-semibold text-[#288C54]">{acc.code}</span>
                        <p className="text-slate-800">{acc.name}</p>
                        <p className="text-[11px] text-slate-500">
                          Tersimpan saat ini: {formatRupiah(acc.revisedAmount)}
                        </p>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-700 whitespace-nowrap">
                        {formatRupiah(acc.definitiveAmount)}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-1.5">
                          <div className="inline-flex rounded-lg border border-slate-300 overflow-hidden shrink-0">
                            <button
                              type="button"
                              disabled={!canEditChanges || isRowSaving}
                              onClick={() =>
                                setChgInputs((prev) => ({
                                  ...prev,
                                  [acc.id]: { ...entry, mode: 'ADD' },
                                }))
                              }
                              className={`px-2 py-1.5 text-[11px] font-bold cursor-pointer transition-colors ${
                                entry.mode === 'ADD'
                                  ? 'bg-[#288C54] text-white'
                                  : 'bg-white text-slate-600 hover:bg-slate-50'
                              }`}
                            >
                              + Tambah
                            </button>
                            <button
                              type="button"
                              disabled={!canEditChanges || isRowSaving}
                              onClick={() =>
                                setChgInputs((prev) => ({
                                  ...prev,
                                  [acc.id]: { ...entry, mode: 'SUB' },
                                }))
                              }
                              className={`px-2 py-1.5 text-[11px] font-bold cursor-pointer transition-colors ${
                                entry.mode === 'SUB'
                                  ? 'bg-[#E05252] text-white'
                                  : 'bg-white text-slate-600 hover:bg-slate-50'
                              }`}
                            >
                              - Kurang
                            </button>
                          </div>
                          <input
                            type="number"
                            min={0}
                            disabled={!canEditChanges || isRowSaving}
                            value={entry.delta}
                            onChange={(e) =>
                              setChgInputs((prev) => ({
                                ...prev,
                                [acc.id]: { ...entry, delta: Math.max(0, Number(e.target.value) || 0) },
                              }))
                            }
                            placeholder="Nominal perubahan..."
                            className="w-36 text-right font-mono text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                          />
                        </div>
                        {exceedsDefinitive && (
                          <p className="text-[10px] text-[#E05252] mt-1 font-medium">
                            Pengurangan melebihi definitif (hasil dibatasi Rp 0).
                          </p>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <p className="font-bold text-[#15462E] text-sm">{formatRupiah(newAmount)}</p>
                        <p
                          className={`text-[11px] font-semibold ${
                            diff > 0 ? 'text-[#288C54]' : diff < 0 ? 'text-[#E05252]' : 'text-slate-500'
                          }`}
                        >
                          Selisih: {diff > 0 ? `+${formatRupiah(diff)}` : formatRupiah(diff)}
                        </p>
                      </td>
                      <td className="py-2.5 px-3">
                        <input
                          type="text"
                          disabled={!canEditChanges || isRowSaving}
                          placeholder="Alasan penambahan/pengurangan..."
                          value={entry.reason}
                          onChange={(e) =>
                            setChgInputs((prev) => ({
                              ...prev,
                              [acc.id]: { ...entry, reason: e.target.value },
                            }))
                          }
                          className="w-full min-w-44 text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                        />
                      </td>
                      {canEditChanges && (
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            disabled={isRowSaving}
                            onClick={async () => {
                              if (!entry.reason.trim()) {
                                pushToast('error', 'Isi alasan perubahan anggaran terlebih dahulu.');
                                return;
                              }
                              setSavingChgAccId(acc.id);
                              try {
                                await saveBudgetChange({
                                  budgetAccount: acc,
                                  newAmount,
                                  reason: entry.reason.trim(),
                                  effectiveDate: chgDate,
                                  docNumber: chgDocNo,
                                  status: chgStatus,
                                });
                                setChgInputs((prev) => ({
                                  ...prev,
                                  [acc.id]: {
                                    mode: newAmount < acc.definitiveAmount ? 'SUB' : 'ADD',
                                    delta: Math.abs(newAmount - acc.definitiveAmount),
                                    reason: '',
                                  },
                                }));
                              } finally {
                                setSavingChgAccId(null);
                              }
                            }}
                            className="px-3.5 py-1.5 rounded-lg bg-[#E8F838] hover:bg-[#dce92f] disabled:opacity-50 text-[#15462E] font-bold text-xs cursor-pointer shadow-xs"
                          >
                            {isRowSaving ? '...' : 'Simpan'}
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-[#184231] text-white font-bold">
                  <td className="py-2.5 px-3">TOTAL SUB KEGIATAN TERPILIH</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {formatRupiah(subChangeSummary.definitif)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {subChangeSummary.perubahan - subChangeSummary.definitif > 0
                      ? `+${formatRupiah(subChangeSummary.perubahan - subChangeSummary.definitif)}`
                      : formatRupiah(subChangeSummary.perubahan - subChangeSummary.definitif)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#E8F838]">
                    {formatRupiah(subChangeSummary.perubahan)}
                  </td>
                  <td className="py-2.5 px-3" colSpan={canEditChanges ? 2 : 1} />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      {/* History of Budget Changes */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <h3 className="text-sm font-bold text-[#15462E] mb-3">Riwayat Perubahan & Versi Anggaran</h3>
        {(() => {
          const scopedSubIds = new Set(scopedSubActivities.map((s) => s.id));
          const visibleChanges = budgetChanges.filter(
            (c) =>
              c.fiscalYearId === selectedFiscalYearId &&
              (effectiveRole === 'ADMIN' || effectiveRole === 'BP' || scopedSubIds.has(c.subActivityId)),
          );
          if (visibleChanges.length === 0) {
            return (
              <p className="text-xs text-slate-500 py-4">
                Belum ada riwayat perubahan anggaran pada tahun anggaran ini.
              </p>
            );
          }
          return (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="text-left py-2 font-semibold">Tanggal / Dokumen</th>
                    <th className="text-left py-2 font-semibold">Rekening</th>
                    <th className="text-right py-2 font-semibold">Sebelum</th>
                    <th className="text-right py-2 font-semibold">Sesudah</th>
                    <th className="text-right py-2 font-semibold">Selisih</th>
                    <th className="text-left py-2 font-semibold pl-3">Alasan & Pengguna</th>
                    <th className="text-left py-2 font-semibold">Status</th>
                    {canEditChanges && <th className="text-right py-2 font-semibold">Tindakan</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleChanges.map((c) => {
                    const acc =
                      scopedBudgetAccounts.find((a) => a.id === c.budgetAccountId) ||
                      budgetAccounts.find((a) => a.id === c.budgetAccountId);
                    const isUpdating = updatingChgId === c.id;
                    return (
                      <tr key={c.id} className="hover:bg-emerald-50/20">
                        <td className="py-2">
                          <span className="font-semibold text-slate-800">{c.effectiveDate}</span>
                          <p className="text-[11px] font-mono text-slate-500">{c.docNumber}</p>
                        </td>
                        <td className="py-2">
                          <span className="font-mono text-[#288C54] font-semibold">{acc?.code}</span>
                          <p className="text-slate-700 line-clamp-1">{acc?.name}</p>
                        </td>
                        <td className="py-2 text-right font-mono tabular-nums">{formatRupiah(c.previousAmount)}</td>
                        <td className="py-2 text-right font-mono tabular-nums font-semibold">{formatRupiah(c.newAmount)}</td>
                        <td
                          className={`py-2 text-right font-mono tabular-nums font-semibold ${
                            c.difference > 0 ? 'text-[#288C54]' : c.difference < 0 ? 'text-[#E05252]' : 'text-slate-500'
                          }`}
                        >
                          {c.difference > 0 ? `+${formatRupiah(c.difference)}` : formatRupiah(c.difference)}
                        </td>
                        <td className="py-2 pl-3">
                          <p className="text-slate-800">{c.reason}</p>
                          <p className="text-[11px] text-slate-500">Oleh: {c.changedByName}</p>
                        </td>
                        <td className="py-2 font-semibold">{c.status}</td>
                        {canEditChanges && (
                          <td className="py-2 text-right space-x-1.5 whitespace-nowrap">
                            {c.status === 'DRAFT' && (
                              <button
                                type="button"
                                disabled={isUpdating}
                                onClick={async () => {
                                  setUpdatingChgId(c.id);
                                  try {
                                    await updateBudgetChangeStatus(c, 'DISETUJUI');
                                  } finally {
                                    setUpdatingChgId(null);
                                  }
                                }}
                                className="px-2.5 py-1 rounded border border-[#288C54]/30 bg-emerald-50 text-[#15462E] hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
                              >
                                Setujui
                              </button>
                            )}
                            {c.status !== 'BERLAKU' && (
                              <button
                                type="button"
                                disabled={isUpdating}
                                onClick={async () => {
                                  setUpdatingChgId(c.id);
                                  try {
                                    await updateBudgetChangeStatus(c, 'BERLAKU');
                                  } finally {
                                    setUpdatingChgId(null);
                                  }
                                }}
                                className="px-2.5 py-1 rounded bg-[#288C54] text-white hover:bg-[#1B4D35] disabled:opacity-50 cursor-pointer"
                              >
                                Sahkan &amp; Berlakukan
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
          );
        })()}
      </div>
    </div>
  );
};
