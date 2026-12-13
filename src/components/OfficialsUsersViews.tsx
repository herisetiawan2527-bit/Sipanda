import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  KeyRound,
  Plus,
  RotateCcw,
  Search,
  Shield,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useSipanda } from '../context/SipandaContext';
import {
  Assignment,
  NavSectionId,
  Official,
  OfficialType,
  UserInvite,
  UserRole,
} from '../types';
import { formatOfficialName, getTodayIsoDate, makeDocId } from '../utils/formatters';
import {
  DEFAULT_NIP_PASSWORD,
  extractNipFromAuthEmail,
  nipToAuthEmail,
  normalizeNip,
} from '../utils/nipAuth';
import { SearchableSelect } from './SearchableSelect';

const OFFICIAL_TYPE_ORDER: Record<OfficialType, number> = {
  PA: 1,
  KPA: 1,
  PPTK: 2,
  BP: 3,
  BPP: 4,
  PBPP: 5,
};

function sortOfficialsByTypeAndName(list: Official[]): Official[] {
  return [...list].sort((a, b) => {
    const rankA = OFFICIAL_TYPE_ORDER[a.officialType] ?? 99;
    const rankB = OFFICIAL_TYPE_ORDER[b.officialType] ?? 99;
    if (rankA !== rankB) return rankA - rankB;
    const nameA = (a.fullName || '').trim();
    const nameB = (b.fullName || '').trim();
    const nameCmp = nameA.localeCompare(nameB, 'id', { sensitivity: 'base' });
    if (nameCmp !== 0) return nameCmp;
    const fullCmp = formatOfficialName(a).localeCompare(formatOfficialName(b), 'id', {
      sensitivity: 'base',
    });
    if (fullCmp !== 0) return fullCmp;
    return (a.nip || '').localeCompare(b.nip || '', 'id');
  });
}

function parseAsgCreatedMs(id: string): number {
  const m = id.match(/^asg_(\d+)_/);
  return m ? Number(m[1]) : 0;
}

export const OfficialsUsersViews: React.FC<{ section: NavSectionId }> = ({ section }) => {
  const {
    organization,
    selectedFiscalYearId,
    activeFiscalYear,
    officials,
    scopedActivities,
    scopedSubActivities,
    activities,
    subActivities,
    assignments,
    users,
    userInvites,
    effectiveRole,
    saveOfficial,
    saveAssignment,
    saveActivityPbppAssignment,
    saveUserAccount,
    saveUserInvite,
    deleteUserInvite,
    provisionNipUserAccount,
    bulkProvisionBpBppNipAccounts,
    pushToast,
  } = useSipanda();

  const isAdmin = effectiveRole === 'ADMIN';

  const defaultOfficialType: OfficialType =
    section === 'officials-pakpa'
      ? 'KPA'
      : section === 'officials-pptk'
        ? 'PPTK'
        : section === 'officials-bp'
          ? 'BP'
          : section === 'officials-bpp'
            ? 'BPP'
            : section === 'officials-pbpp'
              ? 'PBPP'
              : 'PPTK';

  // --- Saving & Filter States ---
  const [savingInvite, setSavingInvite] = useState(false);
  const [savingOff, setSavingOff] = useState(false);
  const [savingAsg, setSavingAsg] = useState(false);
  const [offSearch, setOffSearch] = useState('');

  const [offForm, setOffForm] = useState<Partial<Official>>({
    fullName: '',
    frontTitle: '',
    backTitle: '',
    nip: '',
    skpd: organization.skpdName,
    position: '',
    officialType: defaultOfficialType,
    isActive: true,
  });

  useEffect(() => {
    setOffForm((prev) => ({
      ...prev,
      officialType: prev.id ? prev.officialType : defaultOfficialType,
    }));
  }, [defaultOfficialType]);

  // --- User Invite Form ---
  const [inviteForm, setInviteForm] = useState<Partial<UserInvite>>({
    email: '',
    displayName: '',
    role: 'BPP',
    officialId: '',
    isActive: true,
  });

  // --- NIP Account Provisioning State ---
  const [bulkNipPassword, setBulkNipPassword] = useState(DEFAULT_NIP_PASSWORD);
  const [bulkProvisioning, setBulkProvisioning] = useState(false);
  const [provisioningOfficialId, setProvisioningOfficialId] = useState<string | null>(null);
  const [savingNipUser, setSavingNipUser] = useState(false);
  const [nipUserForm, setNipUserForm] = useState<{
    nip: string;
    displayName: string;
    role: UserRole;
    officialId: string;
    password: string;
  }>({
    nip: '',
    displayName: '',
    role: 'BPP',
    officialId: '',
    password: DEFAULT_NIP_PASSWORD,
  });

  // --- Assignment Filters & Form ---
  const [asgFilterAct, setAsgFilterAct] = useState('');
  const [asgFilterSub, setAsgFilterSub] = useState('');
  const [asgFilterName, setAsgFilterName] = useState('');
  const [asgFilterPbpp, setAsgFilterPbpp] = useState('');
  const [editingSubId, setEditingSubId] = useState<string>('');
  const [applyPbppToActivity, setApplyPbppToActivity] = useState(false);
  const [asgForm, setAsgForm] = useState({
    paKpaOfficialId: '',
    pptkOfficialId: '',
    treasurerOfficialId: '',
    pbppOfficialIds: [] as string[],
    effectiveDate: getTodayIsoDate(),
    isActive: true,
    notes: '',
  });
  const [bulkPbppModalOpen, setBulkPbppModalOpen] = useState(false);
  const [bulkPbppActId, setBulkPbppActId] = useState('');
  const [bulkPbppIds, setBulkPbppIds] = useState<string[]>([]);
  const [bulkPbppDate, setBulkPbppDate] = useState(getTodayIsoDate());
  const [bulkPbppNotes, setBulkPbppNotes] = useState('');
  const [savingBulkPbpp, setSavingBulkPbpp] = useState(false);

  const sortedOfficials = useMemo(() => sortOfficialsByTypeAndName(officials), [officials]);

  const filteredOfficials = useMemo(() => {
    const filtered = sortedOfficials.filter((o) => {
      if (section === 'officials-pakpa' && o.officialType !== 'PA' && o.officialType !== 'KPA') return false;
      if (section === 'officials-pptk' && o.officialType !== 'PPTK') return false;
      if (section === 'officials-bp' && o.officialType !== 'BP') return false;
      if (section === 'officials-bpp' && o.officialType !== 'BPP') return false;
      if (section === 'officials-pbpp' && o.officialType !== 'PBPP') return false;
      if (offSearch.trim()) {
        const q = offSearch.toLowerCase();
        return (
          formatOfficialName(o).toLowerCase().includes(q) ||
          o.nip.toLowerCase().includes(q) ||
          o.position.toLowerCase().includes(q)
        );
      }
      return true;
    });
    return sortOfficialsByTypeAndName(filtered);
  }, [sortedOfficials, section, offSearch]);

  if (section === 'users-management') {
    const bpBppOfficials = sortedOfficials.filter(
      (o) => o.officialType === 'BP' || o.officialType === 'BPP' || o.officialType === 'PBPP',
    );

    return (
      <div className="space-y-6">
        {/* Panel Login BP & BPP (NIP + Password General 12345) */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#E6F4EC] text-[#1B4D35] flex items-center justify-center shrink-0 border border-emerald-200">
                <KeyRound className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#121516]">
                  Akun Login BP, BPP &amp; PBPP Menggunakan NIP
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Aktifkan akun login BP, BPP, dan Pembantu BPP (PBPP) agar dapat masuk menggunakan NIP dan password general (default: <span className="font-mono font-semibold text-slate-800">{DEFAULT_NIP_PASSWORD}</span>).
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <label htmlFor="bulk-nip-pw" className="text-[11px] font-semibold text-slate-600">
                  Password Default:
                </label>
                <input
                  id="bulk-nip-pw"
                  type="text"
                  value={bulkNipPassword}
                  onChange={(e) => setBulkNipPassword(e.target.value)}
                  className="w-24 text-xs font-mono border border-slate-300 rounded-lg px-2.5 py-1.5 text-slate-900"
                />
              </div>
              <button
                type="button"
                disabled={bulkProvisioning || !isAdmin}
                onClick={async () => {
                  setBulkProvisioning(true);
                  try {
                    await bulkProvisionBpBppNipAccounts(bulkNipPassword || DEFAULT_NIP_PASSWORD);
                  } finally {
                    setBulkProvisioning(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#288C54] hover:bg-[#1B4D35] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                {bulkProvisioning ? 'Mengaktifkan...' : 'Aktifkan Semua BP/BPP/PBPP'}
              </button>
            </div>
          </div>

          {bpBppOfficials.length === 0 ? (
            <p className="text-xs text-slate-500 py-2">
              Belum ada data pejabat BP, BPP, atau PBPP. Tambahkan terlebih dahulu pada menu Pejabat Pengelola.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="text-left py-2.5 px-3 font-semibold">Nama Pejabat</th>
                    <th className="text-left py-2.5 px-3 font-semibold">NIP (Username Login)</th>
                    <th className="text-left py-2.5 px-3 font-semibold">Jabatan</th>
                    <th className="text-left py-2.5 px-3 font-semibold">Peran Aktif</th>
                    <th className="text-left py-2.5 px-3 font-semibold">Status Login NIP</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {bpBppOfficials.map((off) => {
                    const emailKey = nipToAuthEmail(off.nip);
                    const linkedUser = users.find(
                      (u) =>
                        (emailKey && u.email.toLowerCase() === emailKey) ||
                        (u.officialId === off.id && u.email.endsWith('@nip.sipanda.id')),
                    );
                    const isProv = provisioningOfficialId === off.id;
                    const defaultRole: UserRole =
                      off.officialType === 'BP'
                        ? 'BP'
                        : off.officialType === 'PBPP'
                          ? 'PBPP'
                          : 'BPP';
                    return (
                      <tr key={off.id}>
                        <td className="py-2.5 px-3 font-semibold text-slate-900">
                          {formatOfficialName(off)}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-700">
                          {off.nip || '-'}
                        </td>
                        <td className="py-2.5 px-3">
                          <span className="inline-flex px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold border border-slate-200">
                            {off.officialType}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          {linkedUser ? (
                            <SearchableSelect
                              value={linkedUser.role}
                              onChange={(e) =>
                                saveUserAccount({
                                  ...linkedUser,
                                  role: e.target.value as UserRole,
                                })
                              }
                              className="text-xs border border-slate-300 rounded px-2 py-1 bg-white"
                            >
                              <option value="BP">BP</option>
                              <option value="BPP">BPP</option>
                              <option value="PBPP">PBPP</option>
                              <option value="PPTK">PPTK</option>
                              <option value="PA_KPA">PA_KPA</option>
                              <option value="ADMIN">ADMIN</option>
                            </SearchableSelect>
                          ) : (
                            <span className="text-slate-500">{defaultRole}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          {linkedUser ? (
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold border ${
                                linkedUser.isActive
                                  ? 'bg-emerald-50 text-[#1B4D35] border-emerald-200'
                                  : 'bg-slate-100 text-slate-600 border-slate-300'
                              }`}
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              {linkedUser.isActive ? 'Siap Login NIP' : 'Nonaktif'}
                            </span>
                          ) : (
                            <span className="inline-flex px-2 py-0.5 rounded text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200">
                              Belum Diaktifkan
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            disabled={isProv || !isAdmin || normalizeNip(off.nip).length < 6}
                            onClick={async () => {
                              setProvisioningOfficialId(off.id);
                              try {
                                await provisionNipUserAccount({
                                  nip: off.nip,
                                  displayName: formatOfficialName(off),
                                  role: linkedUser?.role || defaultRole,
                                  officialId: off.id,
                                  password: bulkNipPassword || DEFAULT_NIP_PASSWORD,
                                });
                              } finally {
                                setProvisioningOfficialId(null);
                              }
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#E8F838] hover:bg-[#dce82a] disabled:opacity-50 text-[#15462E] font-bold text-xs cursor-pointer"
                          >
                            {isProv
                              ? 'Memproses...'
                              : linkedUser
                                ? 'Sinkronkan Akun'
                                : 'Aktifkan Login NIP'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Manual NIP Activation Form */}
          <div className="pt-4 border-t border-slate-200">
            <p className="text-xs font-bold text-slate-800 mb-2.5">
              Tambah / Aktivasi Akun Login NIP Manual
            </p>
            <form
              className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
              onSubmit={async (e) => {
                e.preventDefault();
                if (normalizeNip(nipUserForm.nip).length < 6) {
                  pushToast('error', 'Masukkan NIP minimal 6 digit angka.');
                  return;
                }
                setSavingNipUser(true);
                try {
                  const ok = await provisionNipUserAccount({
                    nip: nipUserForm.nip,
                    displayName: nipUserForm.displayName || `NIP ${normalizeNip(nipUserForm.nip)}`,
                    role: nipUserForm.role,
                    officialId: nipUserForm.officialId,
                    password: nipUserForm.password || DEFAULT_NIP_PASSWORD,
                  });
                  if (ok) {
                    setNipUserForm({
                      nip: '',
                      displayName: '',
                      role: 'BPP',
                      officialId: '',
                      password: DEFAULT_NIP_PASSWORD,
                    });
                  }
                } finally {
                  setSavingNipUser(false);
                }
              }}
            >
              <div className="md:col-span-3">
                <label className="block text-xs font-semibold text-slate-700 mb-1">NIP</label>
                <input
                  type="text"
                  required
                  value={nipUserForm.nip}
                  onChange={(e) => setNipUserForm({ ...nipUserForm, nip: e.target.value })}
                  placeholder="19830121 200901 1 001"
                  className="w-full text-xs font-mono border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div className="md:col-span-3">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Pengguna</label>
                <input
                  type="text"
                  required
                  value={nipUserForm.displayName}
                  onChange={(e) => setNipUserForm({ ...nipUserForm, displayName: e.target.value })}
                  placeholder="Nama Lengkap BP/BPP"
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Peran</label>
                <SearchableSelect
                  value={nipUserForm.role}
                  onChange={(e) => setNipUserForm({ ...nipUserForm, role: e.target.value as UserRole })}
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
                >
                  <option value="BPP">BPP</option>
                  <option value="PBPP">PBPP (Pembantu BPP)</option>
                  <option value="BP">BP</option>
                  <option value="PPTK">PPTK</option>
                  <option value="PA_KPA">PA / KPA</option>
                  <option value="ADMIN">ADMIN</option>
                </SearchableSelect>
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Pejabat Terkait</label>
                <SearchableSelect
                  value={nipUserForm.officialId}
                  onChange={(e) => {
                    const offId = e.target.value;
                    const matched = officials.find((o) => o.id === offId);
                    setNipUserForm((prev) => ({
                      ...prev,
                      officialId: offId,
                      nip: matched?.nip ? matched.nip : prev.nip,
                      displayName: matched ? formatOfficialName(matched) : prev.displayName,
                      role:
                        matched?.officialType === 'BP'
                          ? 'BP'
                          : matched?.officialType === 'PBPP'
                            ? 'PBPP'
                            : matched?.officialType === 'BPP'
                              ? 'BPP'
                              : prev.role,
                    }));
                  }}
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
                >
                  <option value="">-- Pilih Pejabat --</option>
                  {sortedOfficials.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.officialType}: {formatOfficialName(o)}
                    </option>
                  ))}
                </SearchableSelect>
              </div>
              <div className="md:col-span-1">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Pass</label>
                <input
                  type="text"
                  value={nipUserForm.password}
                  onChange={(e) => setNipUserForm({ ...nipUserForm, password: e.target.value })}
                  className="w-full text-xs font-mono border border-slate-300 rounded-lg px-2.5 py-2"
                />
              </div>
              <div className="md:col-span-1">
                <button
                  type="submit"
                  disabled={savingNipUser || !isAdmin}
                  className="w-full px-3 py-2 rounded-lg bg-[#E8F838] hover:bg-[#dce82a] disabled:opacity-50 text-[#15462E] font-bold text-xs cursor-pointer"
                >
                  {savingNipUser ? '...' : 'Buat'}
                </button>
              </div>
            </form>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-blue-600" />
              <h3 className="text-sm font-bold text-slate-900">
                {inviteForm.id
                  ? 'Edit Pra-Registrasi Pengguna (Google Sign-In)'
                  : 'Pra-Registrasi Pengguna Baru (Google Sign-In)'}
              </h3>
            </div>
            {inviteForm.id && (
              <button
                type="button"
                onClick={() =>
                  setInviteForm({ email: '', displayName: '', role: 'BPP', officialId: '', isActive: true })
                }
                className="text-xs px-3 py-1 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal Edit
              </button>
            )}
          </div>
          <p className="text-xs text-slate-500 mb-4">
            Daftarkan alamat email Google pejabat (Admin, PA/KPA, PPTK) dan hubungkan dengan profil Pejabat SKPD agar hak akses diterapkan otomatis saat pengguna login.
          </p>
          <form
            className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!inviteForm.email?.trim()) return;
              setSavingInvite(true);
              try {
                const inv: UserInvite = {
                  id: inviteForm.id || makeDocId('inv'),
                  email: inviteForm.email.trim().toLowerCase(),
                  displayName: inviteForm.displayName?.trim() || inviteForm.email.trim(),
                  role: (inviteForm.role as UserRole) || 'BPP',
                  officialId: inviteForm.officialId || '',
                  isActive: inviteForm.isActive ?? true,
                };
                await saveUserInvite(inv, !inviteForm.id);
                setInviteForm({ email: '', displayName: '', role: 'BPP', officialId: '', isActive: true });
              } finally {
                setSavingInvite(false);
              }
            }}
          >
            <div className="md:col-span-3">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Email Google</label>
              <input
                type="email"
                required
                value={inviteForm.email || ''}
                onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })}
                placeholder="nama@gmail.com"
                className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
              />
            </div>
            <div className="md:col-span-3">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Tampilan</label>
              <input
                type="text"
                required
                value={inviteForm.displayName || ''}
                onChange={(e) => setInviteForm({ ...inviteForm, displayName: e.target.value })}
                placeholder="Novi Susanto"
                className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
              />
            </div>
              <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Hak Akses</label>
              <SearchableSelect
                value={inviteForm.role || 'BPP'}
                onChange={(e) => setInviteForm({ ...inviteForm, role: e.target.value as UserRole })}
                className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
              >
                <option value="ADMIN">ADMIN</option>
                <option value="PA_KPA">PA / KPA</option>
                <option value="PPTK">PPTK</option>
                <option value="BP">BP</option>
                <option value="BPP">BPP</option>
                <option value="PBPP">PBPP</option>
              </SearchableSelect>
            </div>
            <div className="md:col-span-3">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Profil Pejabat Terkait</label>
              <SearchableSelect
                value={inviteForm.officialId || ''}
                onChange={(e) => setInviteForm({ ...inviteForm, officialId: e.target.value })}
                className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
              >
                <option value="">-- Tidak terikat pejabat --</option>
                {sortedOfficials.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.officialType}: {formatOfficialName(o)}
                  </option>
                ))}
              </SearchableSelect>
            </div>
            <div className="md:col-span-1">
              <button
                type="submit"
                disabled={savingInvite}
                className="w-full px-3 py-2 rounded-lg bg-[#E8F838] hover:bg-[#dce82a] disabled:opacity-50 text-[#15462E] font-bold text-xs cursor-pointer"
              >
                {savingInvite ? '...' : 'Simpan'}
              </button>
            </div>
          </form>
        </div>

        {/* Registered Active Users */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-bold text-[#121516] mb-3">Pengguna Terdaftar</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="text-left py-2.5 font-semibold">Nama &amp; Identitas Login</th>
                  <th className="text-left py-2.5 font-semibold">Peran</th>
                  <th className="text-left py-2.5 font-semibold">Pejabat Terkait</th>
                  <th className="text-left py-2.5 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => {
                  const nipCode = extractNipFromAuthEmail(u.email);
                  return (
                    <tr key={u.id}>
                      <td className="py-2.5">
                        <p className="font-semibold text-slate-900">{u.displayName}</p>
                        {nipCode ? (
                          <p className="text-[11px] font-mono text-[#288C54]">
                            Login NIP: {nipCode}
                          </p>
                        ) : (
                          <p className="text-[11px] text-slate-500">{u.email}</p>
                        )}
                      </td>
                      <td className="py-2.5">
                        <SearchableSelect
                          value={u.role}
                          onChange={(e) => saveUserAccount({ ...u, role: e.target.value as UserRole })}
                          className="text-xs border border-slate-300 rounded px-2 py-1 bg-white"
                        >
                          <option value="ADMIN">ADMIN</option>
                          <option value="PA_KPA">PA_KPA</option>
                          <option value="PPTK">PPTK</option>
                          <option value="BP">BP</option>
                          <option value="BPP">BPP</option>
                          <option value="PBPP">PBPP</option>
                        </SearchableSelect>
                      </td>
                      <td className="py-2.5">
                        <SearchableSelect
                          value={u.officialId || ''}
                          onChange={(e) => saveUserAccount({ ...u, officialId: e.target.value })}
                          className="text-xs border border-slate-300 rounded px-2 py-1 bg-white max-w-56"
                        >
                          <option value="">-- Pilih Pejabat --</option>
                          {sortedOfficials.map((o) => (
                            <option key={o.id} value={o.id}>
                              {o.officialType}: {formatOfficialName(o)}
                            </option>
                          ))}
                        </SearchableSelect>
                      </td>
                      <td className="py-2.5">
                        <button
                          type="button"
                          onClick={() => saveUserAccount({ ...u, isActive: !u.isActive })}
                          className={`px-2.5 py-1 rounded text-xs font-semibold cursor-pointer ${
                            u.isActive
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-slate-100 text-slate-600 border border-slate-300'
                          }`}
                        >
                          {u.isActive ? 'Aktif' : 'Nonaktif'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Invites Table */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-bold text-slate-900 mb-3">Daftar Pra-Registrasi Email</h3>
          {userInvites.length === 0 ? (
            <p className="text-xs text-slate-500">Belum ada undangan email pengguna.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="text-left py-2 font-semibold">Email</th>
                    <th className="text-left py-2 font-semibold">Nama</th>
                    <th className="text-left py-2 font-semibold">Peran</th>
                    <th className="text-left py-2 font-semibold">Pejabat</th>
                    <th className="text-right py-2 font-semibold">Hapus</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {userInvites.map((inv) => {
                    const off = officials.find((o) => o.id === inv.officialId);
                    return (
                      <tr key={inv.id}>
                        <td className="py-2 font-mono">{inv.email}</td>
                        <td className="py-2">{inv.displayName}</td>
                        <td className="py-2 font-semibold">{inv.role}</td>
                        <td className="py-2">{formatOfficialName(off)}</td>
                        <td className="py-2 text-right space-x-2 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setInviteForm(inv)}
                            className="text-blue-600 hover:underline font-medium cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteUserInvite(inv.id)}
                            className="text-red-600 hover:text-red-800 p-1 cursor-pointer inline-flex align-middle"
                            title="Hapus Undangan"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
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

  if (section === 'assignments') {
    const kpaList = officials
      .filter((o) => o.isActive && (o.officialType === 'PA' || o.officialType === 'KPA'))
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
    const pptkList = officials
      .filter((o) => o.isActive && o.officialType === 'PPTK')
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
    const treasList = officials
      .filter((o) => o.isActive && (o.officialType === 'BP' || o.officialType === 'BPP'))
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
    const pbppList = officials
      .filter((o) => o.isActive && o.officialType === 'PBPP')
      .sort((a, b) => a.fullName.localeCompare(b.fullName));

    const getSubAssignment = (subId: string, fiscalYearId?: string): Assignment | undefined => {
      const matching = assignments.filter(
        (a) => a.subActivityId === subId && (!fiscalYearId || a.fiscalYearId === fiscalYearId),
      );
      if (matching.length === 0) return undefined;
      return [...matching].sort((a, b) => {
        if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
        const ta = parseAsgCreatedMs(a.id);
        const tb = parseAsgCreatedMs(b.id);
        if (ta !== tb) return tb - ta;
        return (b.effectiveDate || '').localeCompare(a.effectiveDate || '');
      })[0];
    };

    const getActivityDefaultEffectiveDate = (actId: string): string => {
      if (!actId) return getTodayIsoDate();
      const actSubsList = scopedSubActivities.filter((s) => s.activityId === actId);
      for (const sub of actSubsList) {
        const asg = getSubAssignment(sub.id, sub.fiscalYearId);
        if (asg?.effectiveDate) return asg.effectiveDate;
      }
      return getTodayIsoDate();
    };

    const hasActiveLoginAccount = (off: Official) => {
      const email = nipToAuthEmail(normalizeNip(off.nip));
      return users.some(
        (u) => u.isActive && (u.officialId === off.id || u.email.toLowerCase() === email),
      );
    };

    const yearSubs = scopedSubActivities.filter((s) => {
      if (asgFilterAct && s.activityId !== asgFilterAct) return false;
      if (asgFilterSub && s.id !== asgFilterSub) return false;
      if (asgFilterPbpp === '__NONE__') {
        if ((s.pbppOfficialIds || []).length > 0) return false;
      } else if (asgFilterPbpp === '__ANY__') {
        if ((s.pbppOfficialIds || []).length === 0) return false;
      } else if (asgFilterPbpp) {
        if (!(s.pbppOfficialIds || []).includes(asgFilterPbpp)) return false;
      }
      if (asgFilterName.trim()) {
        const q = asgFilterName.toLowerCase();
        const kpa = formatOfficialName(officials.find((o) => o.id === s.paKpaOfficialId)).toLowerCase();
        const pptk = formatOfficialName(officials.find((o) => o.id === s.pptkOfficialId)).toLowerCase();
        const tr = formatOfficialName(officials.find((o) => o.id === s.treasurerOfficialId)).toLowerCase();
        const pbppNames = (s.pbppOfficialIds || [])
          .map((pid) => formatOfficialName(officials.find((o) => o.id === pid)).toLowerCase())
          .join(' ');
        if (!kpa.includes(q) && !pptk.includes(q) && !tr.includes(q) && !pbppNames.includes(q)) return false;
      }
      return true;
    });

    const sortedActs = [...scopedActivities].sort((a, b) => a.code.localeCompare(b.code));

    return (
      <div className="space-y-5">
        <div className="sticky-filter-bar bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <ClipboardList className="w-4 h-4 text-[#288C54]" />
                <h3 className="text-sm font-bold text-[#121516]">
                  Pengaturan Penanggung Jawab &amp; Pembantu BPP Kegiatan (TA {activeFiscalYear?.year})
                </h3>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Tentukan PA/KPA, PPTK, BP/BPP, serta <strong>Pembantu BPP (PBPP)</strong> agar saat PBPP login hanya dapat mengakses Sub Kegiatan yang diampu saja.
              </p>
            </div>
            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  const defaultAct = asgFilterAct || sortedActs[0]?.id || '';
                  setBulkPbppActId(defaultAct);
                  setBulkPbppIds([]);
                  setBulkPbppDate(getActivityDefaultEffectiveDate(defaultAct));
                  setBulkPbppNotes('');
                  setBulkPbppModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#184231] hover:bg-[#134D37] text-white text-xs font-semibold cursor-pointer shrink-0 shadow-xs"
              >
                <Users className="w-3.5 h-3.5 text-[#E8F838]" />
                Atur Pembantu BPP per Kegiatan
              </button>
            )}
          </div>

          {/* Filters */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-3">
              <SearchableSelect
                value={asgFilterAct}
                onChange={(e) => {
                  setAsgFilterAct(e.target.value);
                  setAsgFilterSub('');
                }}
                className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
              >
                <option value="">Semua Kegiatan</option>
                {sortedActs.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} - {a.name}
                  </option>
                ))}
              </SearchableSelect>
            </div>
            <div className="sm:col-span-3">
              <SearchableSelect
                value={asgFilterSub}
                onChange={(e) => setAsgFilterSub(e.target.value)}
                className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
              >
                <option value="">Semua Sub Kegiatan</option>
                {[...scopedSubActivities]
                  .filter((s) => !asgFilterAct || s.activityId === asgFilterAct)
                  .sort((a, b) => a.code.localeCompare(b.code))
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} - {s.name}
                    </option>
                  ))}
              </SearchableSelect>
            </div>
            <div className="sm:col-span-3">
              <SearchableSelect
                value={asgFilterPbpp}
                onChange={(e) => setAsgFilterPbpp(e.target.value)}
                className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
              >
                <option value="">Semua Pembantu BPP (PBPP)</option>
                <option value="__ANY__">Sudah Ada Pembantu BPP</option>
                <option value="__NONE__">Belum Ada Pembantu BPP</option>
                {pbppList.map((p) => (
                  <option key={p.id} value={p.id}>
                    PBPP: {formatOfficialName(p)}
                  </option>
                ))}
              </SearchableSelect>
            </div>
            <div className="sm:col-span-2">
              <input
                type="text"
                value={asgFilterName}
                onChange={(e) => setAsgFilterName(e.target.value)}
                placeholder="Cari PA/KPA, PPTK, BPP, PBPP..."
                className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
              />
            </div>
            <div className="sm:col-span-1 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setAsgFilterAct('');
                  setAsgFilterSub('');
                  setAsgFilterPbpp('');
                  setAsgFilterName('');
                }}
                className="w-full inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg border border-slate-300 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset
              </button>
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          {/* Assignments Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="text-left py-2.5 font-semibold">Kegiatan</th>
                  <th className="text-left py-2.5 font-semibold">Sub Kegiatan</th>
                  <th className="text-left py-2.5 font-semibold">PA/KPA</th>
                  <th className="text-left py-2.5 font-semibold">PPTK</th>
                  <th className="text-left py-2.5 font-semibold">BP/BPP</th>
                  <th className="text-left py-2.5 font-semibold">Pembantu BPP (PBPP)</th>
                  <th className="text-left py-2.5 font-semibold whitespace-nowrap">Tgl Berlaku</th>
                  <th className="text-left py-2.5 font-semibold">Status</th>
                  {isAdmin && <th className="text-right py-2.5 font-semibold">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {yearSubs.map((s) => {
                  const act =
                    scopedActivities.find((a) => a.id === s.activityId) ||
                    activities.find((a) => a.id === s.activityId);
                  const kpa = officials.find((o) => o.id === s.paKpaOfficialId);
                  const pptk = officials.find((o) => o.id === s.pptkOfficialId);
                  const tr = officials.find((o) => o.id === s.treasurerOfficialId);
                  const activeAsg = getSubAssignment(s.id, s.fiscalYearId);
                  const assignedPbpps = (s.pbppOfficialIds || [])
                    .map((pid) => officials.find((o) => o.id === pid))
                    .filter((x): x is Official => Boolean(x));
                  return (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="py-2.5 pr-2">
                        <span className="font-mono text-[#288C54] font-semibold">{act?.code}</span>
                        <p className="text-slate-700 line-clamp-2 max-w-48">{act?.name}</p>
                      </td>
                      <td className="py-2.5 pr-2">
                        <span className="font-mono text-[#288C54] font-semibold">{s.code}</span>
                        <p className="text-slate-900 font-medium line-clamp-2 max-w-56">{s.name}</p>
                      </td>
                      <td className="py-2.5 pr-2">{formatOfficialName(kpa)}</td>
                      <td className="py-2.5 pr-2">{formatOfficialName(pptk)}</td>
                      <td className="py-2.5 pr-2">
                        <span className="font-medium text-slate-900">{formatOfficialName(tr)}</span>
                        <span className="block text-[10px] text-slate-500">{tr?.officialType}</span>
                      </td>
                      <td className="py-2.5 pr-2">
                        {assignedPbpps.length === 0 ? (
                          <span className="text-[11px] text-slate-400 italic">Belum ditugaskan</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {assignedPbpps.map((p) => {
                              const activeLogin = hasActiveLoginAccount(p);
                              return (
                                <span
                                  key={p.id}
                                  title={activeLogin ? 'Akun NIP aktif' : 'Akun login NIP belum diaktifkan di Manajemen Pengguna'}
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold border ${
                                    activeLogin
                                      ? 'bg-[#E6F4EC] text-[#1B4D35] border-emerald-200'
                                      : 'bg-amber-50 text-amber-800 border-amber-200'
                                  }`}
                                >
                                  {formatOfficialName(p)}
                                  {!activeLogin && ' (Belum Aktif)'}
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 pr-2 font-mono text-slate-700 whitespace-nowrap">
                        {activeAsg?.effectiveDate || '-'}
                      </td>
                      <td className="py-2.5">
                        <span className={s.isActive ? 'text-[#288C54] font-semibold' : 'text-slate-400'}>
                          {s.isActive ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      {isAdmin && (
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingSubId(s.id);
                              setApplyPbppToActivity(false);
                              setAsgForm({
                                paKpaOfficialId: s.paKpaOfficialId,
                                pptkOfficialId: s.pptkOfficialId,
                                treasurerOfficialId: s.treasurerOfficialId,
                                pbppOfficialIds: s.pbppOfficialIds || [],
                                effectiveDate: activeAsg?.effectiveDate || getTodayIsoDate(),
                                isActive: s.isActive,
                                notes: activeAsg?.notes || '',
                              });
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#E8F838] hover:bg-[#dce82a] text-[#15462E] font-bold cursor-pointer whitespace-nowrap"
                          >
                            Ubah / Pilih PBPP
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

        {/* Assignment Editor Popup Modal */}
        {isAdmin && editingSubId && (() => {
          const editingSub =
            scopedSubActivities.find((s) => s.id === editingSubId) ||
            subActivities.find((s) => s.id === editingSubId);
          const editingAct = editingSub
            ? scopedActivities.find((a) => a.id === editingSub.activityId) ||
              activities.find((a) => a.id === editingSub.activityId)
            : undefined;
          const siblingSubCount = editingSub
            ? subActivities.filter(
                (x) =>
                  x.fiscalYearId === editingSub.fiscalYearId &&
                  x.activityId === editingSub.activityId &&
                  x.id !== editingSub.id,
              ).length
            : 0;
          return (
            <div
              className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
              onClick={() => {
                if (!savingAsg) setEditingSubId('');
              }}
            >
              <div
                className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 bg-slate-50 rounded-t-2xl">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">
                      Ubah Penugasan Pejabat &amp; Pembantu BPP
                    </h4>
                    {editingSub && (
                      <div className="mt-1 space-y-0.5">
                        {editingAct && (
                          <p className="text-[11px] text-slate-500">
                            <span className="font-mono font-semibold text-[#288C54]">{editingAct.code}</span> — {editingAct.name}
                          </p>
                        )}
                        <p className="text-xs font-semibold text-slate-800">
                          <span className="font-mono text-[#1B4D35]">{editingSub.code}</span> — {editingSub.name}
                        </p>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={savingAsg}
                    onClick={() => setEditingSubId('')}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer disabled:opacity-50"
                    aria-label="Tutup modal penugasan"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form
                  className="p-5 grid grid-cols-1 md:grid-cols-12 gap-4"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!editingSub) return;
                    setSavingAsg(true);
                    try {
                      const payload: Assignment = {
                        id: makeDocId('asg'),
                        fiscalYearId: editingSub.fiscalYearId,
                        activityId: editingSub.activityId,
                        subActivityId: editingSub.id,
                        paKpaOfficialId: asgForm.paKpaOfficialId,
                        pptkOfficialId: asgForm.pptkOfficialId,
                        treasurerOfficialId: asgForm.treasurerOfficialId,
                        pbppOfficialIds: asgForm.pbppOfficialIds,
                        effectiveDate: asgForm.effectiveDate,
                        isActive: asgForm.isActive,
                        notes: asgForm.notes || 'Pembaruan penugasan pejabat & PBPP',
                      };
                      await saveAssignment(payload);
                      if (applyPbppToActivity && siblingSubCount > 0) {
                        await saveActivityPbppAssignment({
                          activityId: editingSub.activityId,
                          fiscalYearId: editingSub.fiscalYearId,
                          pbppOfficialIds: asgForm.pbppOfficialIds,
                          effectiveDate: asgForm.effectiveDate,
                          notes: asgForm.notes || `Penetapan PBPP serentak pada kegiatan ${editingAct?.code || ''}`,
                          excludeSubActivityId: editingSub.id,
                        });
                      }
                      setEditingSubId('');
                    } finally {
                      setSavingAsg(false);
                    }
                  }}
                >
                  <div className="md:col-span-6">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">PA / KPA (Penanda Tangan)</label>
                    <SearchableSelect
                      required
                      value={asgForm.paKpaOfficialId}
                      onChange={(e) => setAsgForm({ ...asgForm, paKpaOfficialId: e.target.value })}
                      className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
                    >
                      <option value="">-- Pilih PA/KPA --</option>
                      {kpaList.map((o) => (
                        <option key={o.id} value={o.id}>
                          {formatOfficialName(o)}
                        </option>
                      ))}
                    </SearchableSelect>
                  </div>
                  <div className="md:col-span-6">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">PPTK (Penanda Tangan)</label>
                    <SearchableSelect
                      required
                      value={asgForm.pptkOfficialId}
                      onChange={(e) => setAsgForm({ ...asgForm, pptkOfficialId: e.target.value })}
                      className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
                    >
                      <option value="">-- Pilih PPTK --</option>
                      {pptkList.map((o) => (
                        <option key={o.id} value={o.id}>
                          {formatOfficialName(o)}
                        </option>
                      ))}
                    </SearchableSelect>
                  </div>
                  <div className="md:col-span-6">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">BP / BPP (Penanda Tangan)</label>
                    <SearchableSelect
                      required
                      value={asgForm.treasurerOfficialId}
                      onChange={(e) => setAsgForm({ ...asgForm, treasurerOfficialId: e.target.value })}
                      className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
                    >
                      <option value="">-- Pilih BP/BPP --</option>
                      {treasList.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.officialType}: {formatOfficialName(o)}
                        </option>
                      ))}
                    </SearchableSelect>
                  </div>
                  <div className="md:col-span-6">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal Berlaku</label>
                    <input
                      type="date"
                      required
                      value={asgForm.effectiveDate}
                      onChange={(e) => setAsgForm({ ...asgForm, effectiveDate: e.target.value })}
                      className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                    />
                  </div>
                  <div className="md:col-span-12">
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label className="block text-xs font-semibold text-slate-700">
                        Pilih Pembantu BPP (PBPP) yang Mengampu Sub Kegiatan Ini
                      </label>
                      {asgForm.pbppOfficialIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setAsgForm((prev) => ({ ...prev, pbppOfficialIds: [] }))}
                          className="text-[11px] font-semibold text-[#E05252] hover:underline cursor-pointer"
                        >
                          Kosongkan Pilihan PBPP
                        </button>
                      )}
                    </div>
                    {pbppList.length === 0 ? (
                      <p className="text-[11px] text-slate-500 border border-dashed border-slate-300 rounded-lg px-3 py-2">
                        Belum ada pejabat PBPP terdaftar. Tambahkan di menu Data Pejabat → Pembantu BPP (PBPP).
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200 max-h-48 overflow-y-auto">
                        {pbppList.map((p) => {
                          const checked = asgForm.pbppOfficialIds.includes(p.id);
                          const activeLogin = hasActiveLoginAccount(p);
                          return (
                            <label
                              key={p.id}
                              className={`flex items-start gap-2 px-2.5 py-2 rounded-lg border text-xs cursor-pointer ${
                                checked
                                  ? 'bg-[#E6F4EC] border-[#288C54] text-[#15462E] font-semibold'
                                  : 'bg-white border-slate-200 text-slate-700'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setAsgForm((prev) => ({
                                    ...prev,
                                    pbppOfficialIds: checked
                                      ? prev.pbppOfficialIds.filter((id) => id !== p.id)
                                      : [...prev.pbppOfficialIds, p.id],
                                  }))
                                }
                                className="w-3.5 h-3.5 mt-0.5 rounded text-[#288C54]"
                              />
                              <div className="min-w-0 flex-1">
                                <p className="truncate">{formatOfficialName(p)}</p>
                                <div className="flex items-center gap-1.5 mt-0.5 text-[10px]">
                                  <span className="font-mono text-slate-500">NIP {p.nip}</span>
                                  <span
                                    className={`font-semibold ${
                                      activeLogin ? 'text-[#288C54]' : 'text-amber-600'
                                    }`}
                                  >
                                    · {activeLogin ? 'Login NIP Aktif' : 'Belum Aktivasi Login'}
                                  </span>
                                </div>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    )}
                    {siblingSubCount > 0 && (
                      <label className="mt-2.5 flex items-center gap-2 text-xs text-[#15462E] font-medium bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={applyPbppToActivity}
                          onChange={(e) => setApplyPbppToActivity(e.target.checked)}
                          className="w-3.5 h-3.5 rounded text-[#288C54]"
                        />
                        <span>
                          Terapkan pilihan Pembantu BPP ini ke {siblingSubCount} Sub Kegiatan lain dalam Kegiatan yang sama
                        </span>
                      </label>
                    )}
                  </div>
                  <div className="md:col-span-12">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Catatan / Nomor SK Penugasan</label>
                    <input
                      type="text"
                      value={asgForm.notes}
                      onChange={(e) => setAsgForm({ ...asgForm, notes: e.target.value })}
                      placeholder="Contoh: SK Pembagian Tugas Pembantu BPP / Pergantian Pejabat..."
                      className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                    />
                  </div>
                  <div className="md:col-span-12 flex items-center justify-between gap-3 pt-2 border-t border-slate-200">
                    <p className="text-[11px] text-slate-500">
                      Menyimpan perubahan otomatis memperbarui hak akses Pembantu BPP &amp; riwayat penugasan.
                    </p>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={savingAsg}
                        onClick={() => setEditingSubId('')}
                        className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                      >
                        Batal
                      </button>
                      <button
                        type="submit"
                        disabled={savingAsg}
                        className="px-4 py-2 rounded-lg bg-[#E8F838] hover:bg-[#dce82a] disabled:opacity-50 text-[#15462E] font-bold text-xs cursor-pointer"
                      >
                        {savingAsg ? 'Menyimpan...' : 'Simpan Penugasan'}
                      </button>
                    </div>
                  </div>
                </form>
              </div>
            </div>
          );
        })()}

        {/* Bulk Per-Kegiatan PBPP Assignment Modal */}
        {isAdmin && bulkPbppModalOpen && (() => {
          const actSubs = subActivities
            .filter((s) => s.fiscalYearId === selectedFiscalYearId && s.activityId === bulkPbppActId)
            .sort((a, b) => a.code.localeCompare(b.code));
          return (
            <div
              className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
              onClick={() => {
                if (!savingBulkPbpp) setBulkPbppModalOpen(false);
              }}
            >
              <div
                className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 bg-slate-50 rounded-t-2xl">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">
                      Tetapkan Pembantu BPP (PBPP) per Kegiatan
                    </h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Menetapkan PBPP untuk seluruh Sub Kegiatan dalam 1 Kegiatan sekaligus tanpa mengubah PA/KPA, PPTK, atau BP/BPP masing-masing Sub Kegiatan.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={savingBulkPbpp}
                    onClick={() => setBulkPbppModalOpen(false)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer disabled:opacity-50"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form
                  className="p-5 space-y-4"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!bulkPbppActId) {
                      pushToast('error', 'Pilih Kegiatan terlebih dahulu.');
                      return;
                    }
                    setSavingBulkPbpp(true);
                    try {
                      const updated = await saveActivityPbppAssignment({
                        activityId: bulkPbppActId,
                        fiscalYearId: selectedFiscalYearId,
                        pbppOfficialIds: bulkPbppIds,
                        effectiveDate: bulkPbppDate,
                        notes: bulkPbppNotes || 'Penetapan Pembantu BPP per Kegiatan',
                      });
                      if (updated > 0) setBulkPbppModalOpen(false);
                    } finally {
                      setSavingBulkPbpp(false);
                    }
                  }}
                >
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">1. Pilih Kegiatan</label>
                    <SearchableSelect
                      required
                      value={bulkPbppActId}
                      onChange={(e) => {
                        const nextActId = e.target.value;
                        setBulkPbppActId(nextActId);
                        setBulkPbppDate(getActivityDefaultEffectiveDate(nextActId));
                      }}
                      className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
                    >
                      <option value="">-- Pilih Kegiatan --</option>
                      {sortedActs.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.code} - {a.name}
                        </option>
                      ))}
                    </SearchableSelect>
                    {bulkPbppActId && (
                      <p className="text-[11px] text-slate-500 mt-1">
                        Akan memperbarui Pembantu BPP pada <strong>{actSubs.length} Sub Kegiatan</strong> di dalam kegiatan ini.
                      </p>
                    )}
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label className="block text-xs font-semibold text-slate-700">
                        2. Pilih Pembantu BPP (PBPP)
                      </label>
                      {bulkPbppIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setBulkPbppIds([])}
                          className="text-[11px] font-semibold text-[#E05252] hover:underline cursor-pointer"
                        >
                          Kosongkan Semua
                        </button>
                      )}
                    </div>
                    {pbppList.length === 0 ? (
                      <p className="text-[11px] text-slate-500 border border-dashed border-slate-300 rounded-lg px-3 py-2">
                        Belum ada pejabat PBPP terdaftar. Tambahkan di menu Data Pejabat → Pembantu BPP (PBPP).
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200 max-h-48 overflow-y-auto">
                        {pbppList.map((p) => {
                          const checked = bulkPbppIds.includes(p.id);
                          const activeLogin = hasActiveLoginAccount(p);
                          return (
                            <label
                              key={p.id}
                              className={`flex items-start gap-2 px-2.5 py-2 rounded-lg border text-xs cursor-pointer ${
                                checked
                                  ? 'bg-[#E6F4EC] border-[#288C54] text-[#15462E] font-semibold'
                                  : 'bg-white border-slate-200 text-slate-700'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setBulkPbppIds((prev) =>
                                    checked ? prev.filter((id) => id !== p.id) : [...prev, p.id],
                                  )
                                }
                                className="w-3.5 h-3.5 mt-0.5 rounded text-[#288C54]"
                              />
                              <div className="min-w-0 flex-1">
                                <p className="truncate">{formatOfficialName(p)}</p>
                                <p className="text-[10px] font-mono text-slate-500">
                                  NIP {p.nip} ·{' '}
                                  <span className={activeLogin ? 'text-[#288C54] font-semibold' : 'text-amber-600 font-semibold'}>
                                    {activeLogin ? 'Login Aktif' : 'Belum Aktivasi Login'}
                                  </span>
                                </p>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal Berlaku</label>
                      <input
                        type="date"
                        required
                        value={bulkPbppDate}
                        onChange={(e) => setBulkPbppDate(e.target.value)}
                        className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Catatan / Nomor SK</label>
                      <input
                        type="text"
                        value={bulkPbppNotes}
                        onChange={(e) => setBulkPbppNotes(e.target.value)}
                        placeholder="Contoh: Pembagian sub kegiatan PBPP TA 2026"
                        className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                    <button
                      type="button"
                      disabled={savingBulkPbpp}
                      onClick={() => setBulkPbppModalOpen(false)}
                      className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      disabled={savingBulkPbpp || actSubs.length === 0}
                      className="px-4 py-2 rounded-lg bg-[#E8F838] hover:bg-[#dce82a] disabled:opacity-50 text-[#15462E] font-bold text-xs cursor-pointer"
                    >
                      {savingBulkPbpp ? 'Menyimpan...' : `Terapkan ke ${actSubs.length} Sub Kegiatan`}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          );
        })()}

        {/* Assignment History */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-bold text-slate-900 mb-3">Riwayat Penugasan &amp; Pergantian Pejabat</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="text-left py-2 font-semibold">Tanggal Berlaku</th>
                  <th className="text-left py-2 font-semibold">Sub Kegiatan</th>
                  <th className="text-left py-2 font-semibold">PA/KPA</th>
                  <th className="text-left py-2 font-semibold">PPTK</th>
                  <th className="text-left py-2 font-semibold">BP/BPP</th>
                  <th className="text-left py-2 font-semibold">Pembantu BPP</th>
                  <th className="text-left py-2 font-semibold">Keterangan</th>
                  <th className="text-left py-2 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[...assignments]
                  .filter((a) => a.fiscalYearId === selectedFiscalYearId)
                  .sort((a, b) => {
                    if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
                    const dateCmp = (b.effectiveDate || '').localeCompare(a.effectiveDate || '');
                    if (dateCmp !== 0) return dateCmp;
                    return parseAsgCreatedMs(b.id) - parseAsgCreatedMs(a.id);
                  })
                  .map((a) => {
                    const sub =
                      scopedSubActivities.find((s) => s.id === a.subActivityId) ||
                      subActivities.find((s) => s.id === a.subActivityId);
                    const kpa = officials.find((o) => o.id === a.paKpaOfficialId);
                    const pptk = officials.find((o) => o.id === a.pptkOfficialId);
                    const tr = officials.find((o) => o.id === a.treasurerOfficialId);
                    const histPbpps = (a.pbppOfficialIds || [])
                      .map((pid) => officials.find((o) => o.id === pid))
                      .filter(Boolean)
                      .map((p) => formatOfficialName(p));
                    return (
                      <tr key={a.id}>
                        <td className="py-2 font-mono">{a.effectiveDate}</td>
                        <td className="py-2">{sub?.code} - {sub?.name}</td>
                        <td className="py-2">{formatOfficialName(kpa)}</td>
                        <td className="py-2">{formatOfficialName(pptk)}</td>
                        <td className="py-2">{formatOfficialName(tr)}</td>
                        <td className="py-2">
                          {histPbpps.length > 0 ? histPbpps.join(', ') : <span className="text-slate-400">-</span>}
                        </td>
                        <td className="py-2 text-slate-600">{a.notes}</td>
                        <td className="py-2 font-semibold">
                          {a.isActive ? (
                            <span className="text-emerald-700">Berlaku</span>
                          ) : (
                            <span className="text-slate-400">Historis</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // --- Profil Pejabat / PA/KPA / PPTK / BP / BPP / PBPP ---
  return (
    <div className="space-y-5">
      {section === 'officials-pbpp' && (
        <div className="bg-[#E6F4EC] border border-emerald-200 rounded-xl px-4 py-3 text-xs text-[#15462E]">
          <strong>Pembantu Bendahara Pengeluaran Pembantu (PBPP):</strong> Pegawai PBPP dapat login menggunakan NIP untuk membantu input Perubahan Anggaran, NPD, Pengeluaran Belanja, serta melihat laporan pada Sub Kegiatan yang ditugaskan. <strong>PBPP tidak muncul pada blok tanda tangan dokumen PDF atau laporan resmi apa pun.</strong>
        </div>
      )}
      {isAdmin && (
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between gap-3 mb-4">
            <h3 className="text-sm font-bold text-[#121516] flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-[#288C54]" />
              {offForm.id ? 'Edit Profil Pejabat SKPD' : 'Tambah Profil Pejabat SKPD'}
            </h3>
            {offForm.id && (
              <button
                type="button"
                onClick={() =>
                  setOffForm({
                    fullName: '',
                    frontTitle: '',
                    backTitle: '',
                    nip: '',
                    skpd: organization.skpdName,
                    position: '',
                    officialType: defaultOfficialType,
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
              if (!offForm.fullName?.trim() || !offForm.nip?.trim()) {
                pushToast('error', 'Nama lengkap dan NIP wajib diisi.');
                return;
              }
              setSavingOff(true);
              try {
                const isNew = !offForm.id;
                const payload: Official = {
                  id: offForm.id || makeDocId('off'),
                  fiscalYearId: offForm.fiscalYearId || selectedFiscalYearId,
                  fullName: offForm.fullName.trim(),
                  frontTitle: offForm.frontTitle?.trim() || '',
                  backTitle: offForm.backTitle?.trim() || '',
                  nip: offForm.nip.trim(),
                  skpd: offForm.skpd?.trim() || organization.skpdName,
                  position: offForm.position?.trim() || offForm.officialType || 'Pejabat',
                  officialType: (offForm.officialType as OfficialType) || 'PPTK',
                  isActive: offForm.isActive ?? true,
                };
                await saveOfficial(payload, isNew);
                setOffForm({
                  fullName: '',
                  frontTitle: '',
                  backTitle: '',
                  nip: '',
                  skpd: organization.skpdName,
                  position: '',
                  officialType: defaultOfficialType,
                  isActive: true,
                });
              } finally {
                setSavingOff(false);
              }
            }}
          >
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Gelar Depan</label>
              <input
                type="text"
                value={offForm.frontTitle || ''}
                onChange={(e) => setOffForm({ ...offForm, frontTitle: e.target.value })}
                placeholder="Drs."
                className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
              />
            </div>
            <div className="md:col-span-4">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Lengkap (tanpa gelar)</label>
              <input
                type="text"
                required
                value={offForm.fullName || ''}
                onChange={(e) => setOffForm({ ...offForm, fullName: e.target.value })}
                placeholder="NOVI SUSANTO"
                className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Gelar Belakang</label>
              <input
                type="text"
                value={offForm.backTitle || ''}
                onChange={(e) => setOffForm({ ...offForm, backTitle: e.target.value })}
                placeholder="S.Sos"
                className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
              />
            </div>
            <div className="md:col-span-4">
              <label className="block text-xs font-semibold text-slate-700 mb-1">NIP</label>
              <input
                type="text"
                required
                value={offForm.nip || ''}
                onChange={(e) => setOffForm({ ...offForm, nip: e.target.value })}
                placeholder="19830121 200901 1 001"
                className="w-full text-xs font-mono border border-slate-300 rounded-lg px-3 py-2"
              />
            </div>
            <div className="md:col-span-3">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Jenis Pejabat</label>
              <SearchableSelect
                value={offForm.officialType || defaultOfficialType}
                onChange={(e) => setOffForm({ ...offForm, officialType: e.target.value as OfficialType })}
                className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white"
              >
                <option value="PA">PA – Pengguna Anggaran</option>
                <option value="KPA">KPA – Kuasa Pengguna Anggaran</option>
                <option value="PPTK">PPTK – Pejabat Pelaksana Teknis Kegiatan</option>
                <option value="BP">BP – Bendahara Pengeluaran</option>
                <option value="BPP">BPP – Bendahara Pengeluaran Pembantu</option>
                <option value="PBPP">PBPP – Pembantu BPP (Tanpa Tanda Tangan)</option>
              </SearchableSelect>
            </div>
            <div className="md:col-span-4">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Jabatan Struktural / Fungsional</label>
              <input
                type="text"
                value={offForm.position || ''}
                onChange={(e) => setOffForm({ ...offForm, position: e.target.value })}
                className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
              />
            </div>
            <div className="md:col-span-3">
              <label className="block text-xs font-semibold text-slate-700 mb-1">SKPD</label>
              <input
                type="text"
                value={offForm.skpd || ''}
                onChange={(e) => setOffForm({ ...offForm, skpd: e.target.value })}
                className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
              />
            </div>
            <div className="md:col-span-2 flex items-end">
              <button
                type="submit"
                disabled={savingOff}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#E8F838] hover:bg-[#dce82a] disabled:opacity-50 text-[#15462E] font-bold text-xs cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {savingOff ? 'Menyimpan...' : 'Simpan Pejabat'}
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="sticky-filter-bar bg-white border border-slate-200 rounded-xl px-5 py-3.5 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-bold text-[#121516] flex items-center gap-2">
          <Users className="w-4 h-4 text-[#288C54]" />
          Daftar Pejabat ({filteredOfficials.length})
        </h3>
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={offSearch}
            onChange={(e) => setOffSearch(e.target.value)}
            placeholder="Cari nama, NIP, atau jabatan..."
            className="text-xs border border-slate-300 rounded-lg pl-8 pr-3 py-1.5 w-64 bg-white"
          />
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="text-left py-2.5 font-semibold">Jenis</th>
                <th className="text-left py-2.5 font-semibold">Nama & Gelar (Tampilan Laporan)</th>
                <th className="text-left py-2.5 font-semibold">NIP</th>
                <th className="text-left py-2.5 font-semibold">Jabatan</th>
                <th className="text-left py-2.5 font-semibold">Status</th>
                {isAdmin && <th className="text-right py-2.5 font-semibold">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredOfficials.map((o) => (
                <tr key={o.id} className="hover:bg-slate-50">
                  <td className="py-2.5 font-mono font-bold text-[#288C54]">{o.officialType}</td>
                  <td className="py-2.5 font-semibold text-slate-900">{formatOfficialName(o)}</td>
                  <td className="py-2.5 font-mono">{o.nip}</td>
                  <td className="py-2.5 text-slate-700">{o.position}</td>
                  <td className="py-2.5">
                    <span className={o.isActive ? 'text-[#288C54] font-semibold' : 'text-slate-400'}>
                      {o.isActive ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </td>
                  {isAdmin && (
                    <td className="py-2.5 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => setOffForm(o)}
                        className="text-blue-600 hover:underline font-medium cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => saveOfficial({ ...o, isActive: !o.isActive })}
                        className="text-slate-600 hover:underline cursor-pointer"
                      >
                        {o.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
