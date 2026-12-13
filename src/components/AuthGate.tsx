import React, { useState } from 'react';
import {
  ShieldCheck,
  Lock,
  FileSpreadsheet,
  Printer,
  LogOut,
  KeyRound,
  Eye,
  EyeOff,
  AlertCircle,
  UserCheck,
} from 'lucide-react';
import { useSipanda } from '../context/SipandaContext';
import { extractNipFromAuthEmail } from '../utils/nipAuth';

export const AuthGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { firebaseUser, userAccount, authLoading, loginWithGoogle, loginWithNip, logout } = useSipanda();

  const [loginMode, setLoginMode] = useState<'NIP' | 'GOOGLE'>('NIP');
  const [nipInput, setNipInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submittingNip, setSubmittingNip] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const handleNipSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setSubmittingNip(true);
    try {
      const res = await loginWithNip(nipInput, passwordInput);
      if (!res.ok) {
        setLoginError(res.error || 'Gagal masuk dengan NIP. Periksa kembali NIP dan password Anda.');
      }
    } finally {
      setSubmittingNip(false);
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-xl px-8 py-7 text-center max-w-sm w-full shadow-xs">
          <div className="w-10 h-10 border-4 border-[#288C54] border-t-[#E8F838] rounded-full animate-spin mx-auto mb-4" />
          <p className="font-display text-sm font-semibold text-[#121516]">Memuat Sistem SIPANDA...</p>
          <p className="text-xs text-slate-500 mt-1">Memverifikasi sesi dan koneksi database</p>
        </div>
      </div>
    );
  }

  if (!firebaseUser) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col justify-between p-4 sm:p-8">
        <div className="max-w-5xl w-full mx-auto my-auto grid grid-cols-1 lg:grid-cols-12 bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
          {/* Left Panel */}
          <div
            className="lg:col-span-7 text-white p-8 sm:p-10 flex flex-col justify-between"
            style={{
              background: 'linear-gradient(155deg, #1B4D35 0%, #288C54 45%, #329F60 72%, #174E3E 100%)',
            }}
          >
            <div>
              <div className="inline-flex items-center gap-2.5 text-[#E8F838] text-xs font-display font-semibold tracking-wide mb-5">
                <ShieldCheck className="w-4 h-4 text-[#4CD964]" />
                <span>KABUPATEN CILACAP · BKPSDM</span>
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white leading-snug">
                SIPANDA
              </h1>
              <p className="text-sm sm:text-base text-emerald-50 mt-2 leading-relaxed">
                Sistem Informasi Pengendalian Anggaran dan Administrasi Keuangan SKPD
              </p>

              <div className="mt-8 space-y-4 border-t border-white/20 pt-6">
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-[#184231]/65 border border-white/25 flex items-center justify-center shrink-0 text-[#E8F838]">
                    <FileSpreadsheet className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-display text-sm font-semibold text-white">Anggaran Definitif, Perubahan &amp; Import Excel</p>
                    <p className="text-xs text-emerald-100 mt-0.5">
                      Pengendalian pagu multi-tahun dengan pelacakan versi anggaran tanpa menimpa data historis.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-[#184231]/65 border border-white/25 flex items-center justify-center shrink-0 text-[#E8F838]">
                    <Printer className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-display text-sm font-semibold text-white">Laporan Resmi Standar SKPD</p>
                    <p className="text-xs text-emerald-100 mt-0.5">
                      BKU, Rekapitulasi Per Rincian Objek, SPJ Fungsional (C3), Buku Pajak/PPh, LRA, dan Lampiran NPD siap cetak PDF.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-[#184231]/65 border border-white/25 flex items-center justify-center shrink-0 text-[#E8F838]">
                    <Lock className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-display text-sm font-semibold text-white">Hak Akses Berbasis Peran &amp; Penugasan</p>
                    <p className="text-xs text-emerald-100 mt-0.5">
                      Login khusus BP, BPP &amp; Pembantu BPP (PBPP) menggunakan NIP serta isolasi data per sub kegiatan penugasan.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-8 pt-4 border-t border-white/20 text-xs text-emerald-100">
              Badan Kepegawaian dan Pengembangan Sumber Daya Manusia Kabupaten Cilacap
            </div>
          </div>

          {/* Right Panel */}
          <div className="lg:col-span-5 p-8 sm:p-10 flex flex-col justify-center bg-white">
            <div className="mb-5">
              <h2 className="font-display text-xl font-bold text-[#121516]">Masuk ke SIPANDA</h2>
              <p className="text-xs text-slate-600 mt-1">
                Pilih metode masuk sesuai peran Anda di SKPD.
              </p>
            </div>

            {/* Mode Switch Tabs */}
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-lg border border-slate-200 mb-5">
              <button
                type="button"
                onClick={() => {
                  setLoginMode('NIP');
                  setLoginError(null);
                }}
                className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  loginMode === 'NIP'
                    ? 'bg-white text-[#134D37] shadow-xs border border-[#288C54]/30'
                    : 'text-slate-600 hover:text-[#121516]'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>BP / BPP / PBPP</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setLoginMode('GOOGLE');
                  setLoginError(null);
                }}
                className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  loginMode === 'GOOGLE'
                    ? 'bg-white text-[#134D37] shadow-xs border border-[#288C54]/30'
                    : 'text-slate-600 hover:text-[#121516]'
                }`}
              >
                <UserCheck className="w-3.5 h-3.5" />
                <span>Admin / Google</span>
              </button>
            </div>

            {loginMode === 'NIP' ? (
              <form onSubmit={handleNipSubmit} className="space-y-4">
                <div>
                  <label htmlFor="nip-login-input" className="block text-xs font-semibold text-[#212529] mb-1">
                    NIP Pegawai (BP / BPP / PBPP)
                  </label>
                  <input
                    id="nip-login-input"
                    type="text"
                    required
                    autoComplete="username"
                    value={nipInput}
                    onChange={(e) => setNipInput(e.target.value)}
                    placeholder="Contoh: 19830121 200901 1 001"
                    className="w-full text-sm font-mono border border-slate-300 rounded-lg px-3.5 py-2.5 text-[#121516] focus:outline-none focus:ring-2 focus:ring-[#288C54]/25 focus:border-[#288C54]"
                  />
                </div>

                <div>
                  <label htmlFor="nip-password-input" className="block text-xs font-semibold text-[#212529] mb-1">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="nip-password-input"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={passwordInput}
                      onChange={(e) => setPasswordInput(e.target.value)}
                      placeholder="Masukkan password Anda"
                      className="w-full text-sm border border-slate-300 rounded-lg pl-3.5 pr-10 py-2.5 text-[#121516] focus:outline-none focus:ring-2 focus:ring-[#288C54]/25 focus:border-[#288C54]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-[#212529] cursor-pointer"
                      aria-label={showPassword ? 'Sembunyikan password' : 'Lihat password'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1.5">
                    Gunakan NIP pejabat BP/BPP/PBPP yang telah diaktifkan oleh Administrator beserta password Anda.
                  </p>
                </div>

                {loginError && (
                  <div className="flex items-start gap-2 rounded-lg border border-[#E05252]/40 bg-red-50 px-3 py-2.5 text-xs text-[#9f2323]">
                    <AlertCircle className="w-4 h-4 text-[#E05252] shrink-0 mt-0.5" />
                    <span>{loginError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submittingNip}
                  className="w-full flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-[#E8F838] hover:bg-[#dce92d] disabled:opacity-60 text-[#15462E] font-display font-bold text-sm transition-colors cursor-pointer shadow-xs border border-[#288C54]/25"
                >
                  <KeyRound className="w-4 h-4" />
                  <span>{submittingNip ? 'Memverifikasi NIP...' : 'Masuk dengan NIP'}</span>
                </button>
              </form>
            ) : (
              <div className="space-y-4">
                <p className="text-xs text-slate-600 leading-relaxed">
                  Gunakan akun Google resmi yang telah didaftarkan oleh Administrator SKPD (Administrator, PA/KPA, atau PPTK).
                </p>
                <button
                  type="button"
                  onClick={loginWithGoogle}
                  className="w-full flex items-center justify-center gap-3 px-5 py-3 rounded-lg bg-[#E8F838] hover:bg-[#dce92d] text-[#15462E] font-display font-bold text-sm transition-colors cursor-pointer shadow-xs border border-[#288C54]/25"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#15462E"
                      d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
                    />
                  </svg>
                  Masuk dengan Akun Google
                </button>
              </div>
            )}

            <div className="mt-6 pt-5 border-t border-slate-200 text-xs text-slate-500 space-y-1.5">
              <p className="font-semibold text-[#212529]">Informasi Keamanan &amp; Akses:</p>
              <p>Autentikasi terenkripsi melalui Firebase Authentication dengan validasi aturan keamanan dan pemisahan peran sisi server.</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (userAccount && !userAccount.isActive) {
    const nipDisplay = extractNipFromAuthEmail(firebaseUser.email);
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-8 text-center">
          <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto mb-4 border border-amber-200">
            <Lock className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-slate-900">Menunggu Aktivasi Administrator</h2>
          <p className="text-sm text-slate-600 mt-2">
            Akun{' '}
            <span className="font-semibold text-slate-800">
              {nipDisplay ? `NIP ${nipDisplay}` : firebaseUser.email}
            </span>{' '}
            belum diaktifkan atau belum ditetapkan penugasannya oleh Administrator SKPD.
          </p>
          <button
            type="button"
            onClick={logout}
            className="mt-6 inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Keluar
          </button>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};
