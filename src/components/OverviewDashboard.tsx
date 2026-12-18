import {
  ArrowRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileCheck2,
  FileSpreadsheet,
  RotateCcw,
  ScrollText,
  Wallet,
} from 'lucide-react';

export type AppTabKey =
  | 'overview'
  | 'car'
  | 'arfi'
  | 'sr'
  | 'rta'
  | 'pac'
  | 'notes'
  | 'anomalies'
  | 'findings'
  | 'recap';

interface OverviewDashboardProps {
  userName: string;
  workspaceConnected: boolean;
  connectingWorkspace: boolean;
  onConnectWorkspace: () => void;
  onNavigate: (tab: AppTabKey) => void;
}

interface AppModuleCard {
  key: AppTabKey;
  code: string;
  scope: string;
  title: string;
  description: string;
  icon: typeof FileSpreadsheet;
}

const WORKSPACE_MODULES: AppModuleCard[] = [
  {
    key: 'car',
    code: 'CAR',
    scope: 'Google Drive & Sheets',
    title: 'Comprehensive Anomaly Review',
    description:
      'Pemindaian 6 kategori anomali laporan store (Daily SO, Variance, Penyusutan, In/TITO, Cost Drivers, Process) dan Critical Finding.',
    icon: FileSpreadsheet,
  },
  {
    key: 'arfi',
    code: 'ARFI',
    scope: 'Google Drive & Sheets',
    title: 'Auto Recap Findings Identification',
    description:
      'Rekap temuan otomatis, highlight selisih, pembaruan status audit, kunci sheet, serta lampiran bukti Quick Adjust.',
    icon: FileCheck2,
  },
  {
    key: 'sr',
    code: 'SR',
    scope: 'Google Drive & Sheets',
    title: 'Statement Report Generator',
    description:
      'Penyusunan Statement Cost Control mingguan per store lengkap dengan ringkasan kinerja dan ekspor PDF siap kirim.',
    icon: ScrollText,
  },
  {
    key: 'rta',
    code: 'RTA',
    scope: 'Google Drive & Sheets',
    title: 'Return Tracking & Approval',
    description:
      'Pelacakan pengembalian barang store, pratinjau foto bukti retur langsung dari Drive, serta persetujuan status retur.',
    icon: RotateCcw,
  },
  {
    key: 'pac',
    code: 'PAC',
    scope: 'Google Drive & Sheets',
    title: 'Petty Cash Analytics Control',
    description:
      'Analisis pengeluaran kas kecil per store atau All Store, filter periode/rentang tanggal, Top 3 item, dan ekspor Excel/PDF.',
    icon: Wallet,
  },
];

const UPCOMING_DRAFT_SLOTS = [
  {
    index: '01',
    title: 'Monitoring Budget vs Aktual Store',
    status: 'Tampilan Sementara · Akan Diupdate',
    description:
      'Slot sementara untuk kontrol pagu anggaran bulanan, perbandingan realisasi biaya per kategori, dan peringatan overbudget.',
  },
  {
    index: '02',
    title: 'Rekonsiliasi Invoice & Pembayaran Vendor',
    status: 'Tampilan Sementara · Akan Diupdate',
    description:
      'Slot sementara untuk pencocokan faktur tagihan supplier terhadap PO, surat jalan, serta status pelunasan keuangan.',
  },
  {
    index: '03',
    title: 'Modul Tambahan Tim Berikutnya',
    status: 'Tampilan Sementara · Belum Final',
    description:
      'Ruang sementara untuk integrasi workflow atau alat analisa tambahan yang akan diperbarui oleh tim Cost Control.',
  },
];

export function OverviewDashboard({
  userName,
  workspaceConnected,
  connectingWorkspace,
  onConnectWorkspace,
  onNavigate,
}: OverviewDashboardProps) {
  return (
    <div className="space-y-8">
      {/* Welcome Banner */}
      <section className="bg-white border border-slate-200 rounded-lg p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
        <div className="max-w-2xl">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mb-2">
            <span>Cost Control Integration App (CIA)</span>
            <span aria-hidden="true">·</span>
            <span>Ruang Kerja Tim</span>
            <span aria-hidden="true">·</span>
            <span>{userName}</span>
          </div>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 font-display text-balance">
            Welcome Cost Control Team
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed mt-2">
            Pusat akses seluruh modul pengendalian biaya tim. Pilih aplikasi di bawah ini untuk
            memulai audit laporan store Google Drive &amp; Sheets, rekap temuan, statement report,
            pelacakan retur, hingga analisa petty cash.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row lg:flex-col items-start sm:items-center lg:items-end gap-3 shrink-0">
          <a
            href="https://drive.google.com/drive/folders/1VhZ-iyzWyrLpvIKjLSnzhr39FTdR1xyJ?hl=ID"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-sky-900 hover:bg-sky-800 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ExternalLink className="w-4 h-4" />
            Akses Google Drive
          </a>
          {workspaceConnected ? (
            <div className="inline-flex items-center gap-2 text-xs font-medium text-emerald-700">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Google Drive &amp; Sheets terhubung</span>
            </div>
          ) : (
            <button
              type="button"
              onClick={onConnectWorkspace}
              disabled={connectingWorkspace}
              className="text-xs font-medium text-slate-500 hover:text-sky-900 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {connectingWorkspace
                ? 'Menghubungkan Workspace...'
                : 'Hubungkan sesi Drive & Sheets'}
            </button>
          )}
        </div>
      </section>

      {/* Primary Apps: Google Drive & Sheets */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Aplikasi Operasional Store
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Terhubung langsung ke folder Google Drive &amp; spreadsheet masing-masing store
            </p>
          </div>
          <span className="text-xs text-slate-500 font-mono tabular-nums">
            {WORKSPACE_MODULES.length} modul aktif
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {WORKSPACE_MODULES.map((mod) => {
            const Icon = mod.icon;
            return (
              <button
                key={mod.key}
                type="button"
                onClick={() => onNavigate(mod.key)}
                className="group text-left bg-white border border-slate-200 hover:border-sky-700 rounded-lg p-5 flex flex-col justify-between gap-4 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-700"
              >
                <div>
                  <div className="flex items-center justify-between gap-3 mb-3">
                    <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
                      <span className="font-mono font-semibold text-sky-900">{mod.code}</span>
                      <span aria-hidden="true">·</span>
                      <span>{mod.scope}</span>
                    </div>
                    <Icon className="w-4 h-4 text-slate-400 group-hover:text-sky-800 transition-colors shrink-0" />
                  </div>
                  <h4 className="text-base font-semibold text-slate-900 group-hover:text-sky-900 transition-colors">
                    {mod.title}
                  </h4>
                  <p className="text-xs text-slate-600 leading-relaxed mt-1.5">
                    {mod.description}
                  </p>
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs font-medium text-sky-900">
                  <span>Buka Aplikasi</span>
                  <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Upcoming / Temporary Draft Section */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Modul Tambahan — Tampilan Sementara
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Placeholder sementara untuk fitur tambahan yang sedang direncanakan dan akan diupdate
              lebih lanjut
            </p>
          </div>
          <span className="text-xs text-amber-700 font-medium">
            Draft · Belum Final
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {UPCOMING_DRAFT_SLOTS.map((slot) => (
            <div
              key={slot.index}
              className="bg-slate-50 border border-dashed border-slate-300 rounded-lg p-5 flex flex-col justify-between gap-3"
            >
              <div>
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500 mb-2.5">
                  <span className="font-mono font-semibold text-slate-600">
                    Slot {slot.index}
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-amber-700 font-medium">
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span>{slot.status}</span>
                  </span>
                </div>
                <h4 className="text-sm font-semibold text-slate-800">{slot.title}</h4>
                <p className="text-xs text-slate-500 leading-relaxed mt-1.5">{slot.description}</p>
              </div>
              <p className="pt-3 border-t border-slate-200/80 text-[11px] text-slate-400">
                Menunggu konfirmasi detail alur kerja &amp; sumber data
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
