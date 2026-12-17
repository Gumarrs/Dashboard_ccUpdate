import { useState } from 'react';
import {
  AlertCircle,
  ClipboardCheck,
  FileSpreadsheet,
  Radar,
  ShieldCheck,
} from 'lucide-react';
import { googleSignInWithWorkspace } from '../lib/firebase';

export function GoogleSignInButton({
  onClick,
  loading,
  label = 'Sign in with Google',
}: {
  onClick: () => void;
  loading?: boolean;
  label?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={loading}
      className="w-full inline-flex items-center justify-center gap-3 px-4 py-2.5 text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 active:bg-slate-100 disabled:opacity-60 rounded-md shadow-2xs transition-colors cursor-pointer"
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 48 48"
        className="w-5 h-5 shrink-0"
        aria-hidden="true"
      >
        <path
          fill="#EA4335"
          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
        />
        <path
          fill="#4285F4"
          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
        />
        <path
          fill="#FBBC05"
          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
        />
        <path
          fill="#34A853"
          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
        />
        <path fill="none" d="M0 0h48v48H0z" />
      </svg>
      <span>{loading ? 'Menghubungkan...' : label}</span>
    </button>
  );
}

export function AuthGate() {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleGoogleLogin() {
    setLoading(true);
    setErrorMsg(null);
    try {
      await googleSignInWithWorkspace();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal masuk dengan Google.';
      if (!msg.includes('popup-closed-by-user')) {
        setErrorMsg(msg);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="w-full border-b border-slate-200 bg-white">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <span className="text-lg font-bold tracking-tight text-slate-900 font-display whitespace-nowrap shrink-0">
            Cost Control Integration App (CIA)
          </span>
          <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">
            Cost Control & Audit Analytics
          </span>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="max-w-5xl w-full grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-between py-2">
            <div>
              <p className="text-xs font-medium text-sky-800 mb-3">
                Sistem Audit Pengendalian Biaya Terpadu
              </p>
              <h1 className="text-3xl lg:text-4xl font-bold tracking-tight text-slate-900 leading-tight mb-4">
                CAR Anomaly Review, Pengecekan Surat Jalan, Finding, dan Recap Data Analyst.
              </h1>
              <p className="text-base text-slate-600 leading-relaxed max-w-xl mb-10">
                Hubungkan akun Google Anda untuk membaca folder Google Drive & spreadsheet DATA
                ANALYSIS store secara langsung, mendeteksi anomali multi-sheet (Daily SO, Variance,
                Penyusutan, In/TITO, Cost Drivers, Process Management), dan mengelola temuan audit
                dalam satu ruang kerja.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-6 pt-8 border-t border-slate-200">
              <div>
                <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm mb-1">
                  <Radar className="w-4 h-4 text-sky-800 shrink-0" />
                  01. CAR — Comprehensive Anomaly Review
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Baca langsung Google Drive & Sheets store untuk Anomaly Checker 6 kategori dan
                  Critical Finding lintas store.
                </p>
              </div>
              <div>
                <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm mb-1">
                  <ClipboardCheck className="w-4 h-4 text-sky-800 shrink-0" />
                  02. Pengecekan Surat Jalan
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Rekonsiliasi PO vs Surat Jalan, impor CSV, serta ekstraksi foto/PDF dokumen dengan
                  AI.
                </p>
              </div>
              <div>
                <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm mb-1">
                  <ShieldCheck className="w-4 h-4 text-sky-800 shrink-0" />
                  03. Manajemen Finding
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Pelacakan temuan audit, investigasi vendor, hingga pencatatan cost saving.
                </p>
              </div>
              <div>
                <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm mb-1">
                  <FileSpreadsheet className="w-4 h-4 text-sky-800 shrink-0" />
                  04. Recap Data Analyst
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Matriks kinerja tiap analyst, analisa selisih, dan penyusunan laporan eksekutif AI.
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 flex items-center">
            <div className="w-full bg-white border border-slate-200 rounded-lg p-8">
              <h2 className="text-xl font-bold text-slate-900 mb-2">Masuk ke Ruang Kerja</h2>
              <p className="text-sm text-slate-600 mb-6 leading-relaxed">
                Masuk dengan Google untuk mengakses ruang kerja Cost Control serta menghubungkan
                Google Drive dan Google Sheets bagi modul CAR dan ARFI.
              </p>

              {errorMsg && (
                <div className="mb-5 p-3 bg-red-50 border border-red-200 rounded-md flex items-start gap-2 text-xs text-red-800">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <GoogleSignInButton onClick={handleGoogleLogin} loading={loading} />

              <div className="mt-6 pt-5 border-t border-slate-200 text-xs text-slate-500 leading-relaxed">
                Akses Google Drive &amp; Sheets digunakan untuk membaca laporan store (CAR) dan
                menulis rekap, highlight, update status, kunci sheet, serta bukti Quick Adjust
                (ARFI) hanya setelah Anda memberikan konfirmasi.
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
