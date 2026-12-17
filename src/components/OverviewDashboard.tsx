import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Database, Plus } from 'lucide-react';
import type { Anomaly, DeliveryNote, Finding } from '../types/costControl';
import { formatCompactIDR, formatIDR, formatPercent } from '../lib/formatters';
import { DeliveryStatusLabel, FindingStatusLabel, SeverityLabel } from './StatusText';

interface OverviewDashboardProps {
  notes: DeliveryNote[];
  anomalies: Anomaly[];
  findings: Finding[];
  loading: boolean;
  seeding: boolean;
  onLoadSimulation: () => void;
  onNavigate: (tab: 'notes' | 'anomalies' | 'findings' | 'recap') => void;
  onOpenNewNote: () => void;
}

export function OverviewDashboard({
  notes,
  anomalies,
  findings,
  loading,
  seeding,
  onLoadSimulation,
  onNavigate,
  onOpenNewNote,
}: OverviewDashboardProps) {
  const kpis = useMemo(() => {
    const totalPo = notes.reduce((sum, n) => sum + n.poTotal, 0);
    const totalSj = notes.reduce((sum, n) => sum + n.sjTotal, 0);
    const totalVariance = totalSj - totalPo;
    const variancePct = totalPo > 0 ? (totalVariance / totalPo) * 100 : 0;

    const activeAnomalies = anomalies.filter(
      (a) => a.status === 'Terdeteksi' || a.status === 'Ditinjau'
    );
    const highRiskAnomalies = activeAnomalies.filter((a) => a.severity === 'Tinggi').length;

    const totalFindingImpact = findings.reduce((sum, f) => sum + f.financialImpact, 0);
    const totalSaved = findings.reduce((sum, f) => sum + f.savedAmount, 0);
    const closedFindings = findings.filter((f) => f.status === 'Selesai').length;

    return {
      totalPo,
      totalSj,
      totalVariance,
      variancePct,
      activeAnomalyCount: activeAnomalies.length,
      highRiskAnomalies,
      totalFindingImpact,
      totalSaved,
      closedFindings,
    };
  }, [notes, anomalies, findings]);

  const projectChartData = useMemo(() => {
    const map = new Map<string, { project: string; po: number; sj: number }>();
    for (const n of notes) {
      const existing = map.get(n.project) ?? { project: n.project, po: 0, sj: 0 };
      existing.po += n.poTotal;
      existing.sj += n.sjTotal;
      map.set(n.project, existing);
    }
    return Array.from(map.values())
      .map((item) => ({
        project: item.project.length > 22 ? `${item.project.slice(0, 22)}...` : item.project,
        fullName: item.project,
        NilaiPO: Math.round(item.po / 1_000_000),
        RealisasiSJ: Math.round(item.sj / 1_000_000),
      }))
      .slice(0, 6);
  }, [notes]);

  const anomalyByType = useMemo(() => {
    const map = new Map<string, { type: string; count: number; impact: number }>();
    for (const a of anomalies) {
      const curr = map.get(a.anomalyType) ?? { type: a.anomalyType, count: 0, impact: 0 };
      curr.count += 1;
      curr.impact += a.financialImpact;
      map.set(a.anomalyType, curr);
    }
    return Array.from(map.values()).sort((a, b) => b.impact - a.impact);
  }, [anomalies]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="bg-white border border-slate-200 rounded-lg p-5 h-28 animate-pulse">
              <div className="h-3 bg-slate-200 rounded w-1/2 mb-4" />
              <div className="h-6 bg-slate-200 rounded w-3/4" />
            </div>
          ))}
        </div>
        <div className="bg-white border border-slate-200 rounded-lg h-72 animate-pulse" />
      </div>
    );
  }

  if (notes.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-10 max-w-2xl">
        <h2 className="text-xl font-bold text-slate-900 mb-2">
          Ruang Kerja Cost Control Siap Digunakan
        </h2>
        <p className="text-sm text-slate-600 leading-relaxed mb-6">
          Belum ada data surat jalan yang tercatat. Anda dapat langsung menginput surat jalan
          pertama (manual, impor CSV, atau scan dokumen AI), atau memuat 8 data simulasi proyek
          realistis untuk mencoba seluruh alur pengecekan, deteksi anomali, finding, dan recap data
          analyst.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onOpenNewNote}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-sky-900 hover:bg-sky-800 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Input Surat Jalan Pertama
          </button>
          <button
            type="button"
            onClick={onLoadSimulation}
            disabled={seeding}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-60 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Database className="w-4 h-4" />
            {seeding ? 'Memuat Data Simulasi...' : 'Muat Data Simulasi Proyek'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 4-column KPI Strip */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500 mb-2">Realisasi Surat Jalan vs PO</p>
          <p className="text-2xl font-bold text-slate-900 font-mono tabular-nums tracking-tight">
            {formatCompactIDR(kpis.totalSj)}
          </p>
          <p className="text-xs text-slate-500 mt-1.5 font-mono tabular-nums">
            PO: {formatCompactIDR(kpis.totalPo)} · {notes.length} dokumen
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500 mb-2">Selisih Biaya (Variance)</p>
          <p
            className={`text-2xl font-bold font-mono tabular-nums tracking-tight ${
              kpis.totalVariance > 0
                ? 'text-red-700'
                : kpis.totalVariance < 0
                ? 'text-emerald-700'
                : 'text-slate-900'
            }`}
          >
            {kpis.totalVariance > 0 ? '+' : ''}
            {formatCompactIDR(kpis.totalVariance)}
          </p>
          <p className="text-xs text-slate-500 mt-1.5 font-mono tabular-nums">
            Deviasi {formatPercent(kpis.variancePct)} dari nilai kontrak PO
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500 mb-2">Anomali Aktif Perlu Tindak</p>
          <p className="text-2xl font-bold text-slate-900 font-mono tabular-nums tracking-tight">
            {kpis.activeAnomalyCount}
          </p>
          <p className="text-xs text-slate-500 mt-1.5">
            {kpis.highRiskAnomalies} risiko tinggi · {anomalies.length} total terdeteksi
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500 mb-2">Cost Saving dari Finding</p>
          <p className="text-2xl font-bold text-emerald-700 font-mono tabular-nums tracking-tight">
            {formatCompactIDR(kpis.totalSaved)}
          </p>
          <p className="text-xs text-slate-500 mt-1.5 font-mono tabular-nums">
            {kpis.closedFindings}/{findings.length} finding selesai · Dampak {formatCompactIDR(kpis.totalFindingImpact)}
          </p>
        </div>
      </div>

      {/* Charts Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-6">
          <div className="flex items-center justify-between gap-4 mb-5">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Perbandingan Nilai PO vs Surat Jalan per Proyek
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">Nilai dalam Juta Rupiah (Rp Jt)</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('recap')}
              className="inline-flex items-center gap-1 text-xs font-medium text-sky-800 hover:text-sky-900 cursor-pointer whitespace-nowrap shrink-0"
            >
              Lihat Recap Analyst
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={projectChartData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="project"
                  tick={{ fontSize: 11, fill: '#475569' }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#475569' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  formatter={(value) => [`Rp ${value ?? 0} Jt`, '']}
                  contentStyle={{
                    borderRadius: '6px',
                    border: '1px solid #e2e8f0',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="NilaiPO" name="Nilai PO (Jt)" fill="#94a3b8" radius={[3, 3, 0, 0]} />
                <Bar
                  dataKey="RealisasiSJ"
                  name="Realisasi SJ (Jt)"
                  fill="#0c4a6e"
                  radius={[3, 3, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-6 flex flex-col">
          <div className="flex items-center justify-between gap-4 mb-5">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Distribusi Kategori Anomali
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Urutan potensi dampak finansial terbesar
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('anomalies')}
              className="inline-flex items-center gap-1 text-xs font-medium text-sky-800 hover:text-sky-900 cursor-pointer whitespace-nowrap shrink-0"
            >
              Buka Anomali
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {anomalyByType.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-8">
              <p className="text-sm text-slate-600 mb-2">Belum ada anomali tercatat.</p>
              <button
                type="button"
                onClick={() => onNavigate('anomalies')}
                className="text-xs font-medium text-sky-800 hover:underline cursor-pointer"
              >
                Jalankan pemindaian anomali sekarang
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {anomalyByType.map((row) => (
                <div key={row.type} className="py-3 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">{row.type}</p>
                    <p className="text-xs text-slate-500">{row.count} kasus terdeteksi</p>
                  </div>
                  <p className="text-sm font-semibold font-mono tabular-nums text-red-700 whitespace-nowrap">
                    {formatIDR(row.impact)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Split: Recent Delivery Notes & Priority Findings */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-slate-900">
              Pemeriksaan Surat Jalan Terbaru
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('notes')}
              className="inline-flex items-center gap-1 text-xs font-medium text-sky-800 hover:text-sky-900 cursor-pointer whitespace-nowrap shrink-0"
            >
              Semua Surat Jalan
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">No. SJ / Vendor</th>
                  <th className="py-2.5 px-4">Proyek</th>
                  <th className="py-2.5 px-4 text-right">Selisih</th>
                  <th className="py-2.5 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {notes.slice(0, 6).map((note) => (
                  <tr
                    key={note.id}
                    onClick={() => onNavigate('notes')}
                    className="hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <td className="py-3 px-4">
                      <p className="font-mono text-xs font-semibold text-slate-900">
                        {note.sjNumber}
                      </p>
                      <p className="text-xs text-slate-500 truncate max-w-[180px]">{note.vendor}</p>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700 truncate max-w-[170px]">
                      {note.project}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums text-xs font-medium whitespace-nowrap ${
                        note.varianceAmount > 0
                          ? 'text-red-700'
                          : note.varianceAmount < 0
                          ? 'text-emerald-700'
                          : 'text-slate-600'
                      }`}
                    >
                      {note.varianceAmount > 0 ? '+' : ''}
                      {formatIDR(note.varianceAmount)}
                    </td>
                    <td className="py-3 px-4">
                      <DeliveryStatusLabel status={note.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="xl:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-slate-900">Temuan Audit (Findings)</h2>
            <button
              type="button"
              onClick={() => onNavigate('findings')}
              className="inline-flex items-center gap-1 text-xs font-medium text-sky-800 hover:text-sky-900 cursor-pointer whitespace-nowrap shrink-0"
            >
              Kelola Finding
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {findings.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              Belum ada finding audit tercatat. Eskalasi anomali atau buat finding baru.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {findings.slice(0, 5).map((f) => (
                <div
                  key={f.id}
                  onClick={() => onNavigate('findings')}
                  className="p-4 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="font-mono text-xs text-slate-500">
                      {f.findingCode} · {f.sjNumber}
                    </span>
                    <SeverityLabel severity={f.severity} />
                  </div>
                  <p className="text-sm font-medium text-slate-900 line-clamp-1 mb-2">{f.title}</p>
                  <div className="flex items-center justify-between text-xs">
                    <FindingStatusLabel status={f.status} />
                    <span className="font-mono tabular-nums text-slate-700">
                      Dampak {formatCompactIDR(f.financialImpact)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
