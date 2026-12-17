import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertCircle,
  BookOpenCheck,
  CheckCircle2,
  Download,
  FileText,
  Printer,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AnalystRecap,
  AnalystRecapInput,
  Anomaly,
  DeliveryNote,
  Finding,
} from '../types/costControl';
import { createAnalystRecap, deleteAnalystRecap } from '../lib/firestoreService';
import { exportToCsv, formatCompactIDR, formatIDR, todayISO } from '../lib/formatters';

interface RecapAnalystViewProps {
  ownerId: string;
  notes: DeliveryNote[];
  anomalies: Anomaly[];
  findings: Finding[];
  recaps: AnalystRecap[];
}

interface AnalystRow {
  analystName: string;
  totalNotes: number;
  verifiedMatch: number;
  anomalyCount: number;
  findingCount: number;
  closedFindings: number;
  totalPoValue: number;
  totalSjValue: number;
  totalVariance: number;
  totalSaved: number;
}

export function RecapAnalystView({
  ownerId,
  notes,
  anomalies,
  findings,
  recaps,
}: RecapAnalystViewProps) {
  const [analystScope, setAnalystScope] = useState<string>('Semua Analyst');
  const [periodLabel, setPeriodLabel] = useState<string>('Desember 2026');

  const [generating, setGenerating] = useState(false);
  const [savingRecap, setSavingRecap] = useState(false);
  const [draftRecap, setDraftRecap] = useState<AnalystRecapInput | null>(null);
  const [viewingArchive, setViewingArchive] = useState<AnalystRecap | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const analystNames = useMemo(() => {
    const names = new Set<string>();
    notes.forEach((n) => names.add(n.analystName));
    anomalies.forEach((a) => names.add(a.analystName));
    findings.forEach((f) => names.add(f.analystName));
    return Array.from(names).sort();
  }, [notes, anomalies, findings]);

  const scopedNotes = useMemo(
    () =>
      analystScope === 'Semua Analyst'
        ? notes
        : notes.filter((n) => n.analystName === analystScope),
    [notes, analystScope]
  );

  const scopedAnomalies = useMemo(
    () =>
      analystScope === 'Semua Analyst'
        ? anomalies
        : anomalies.filter((a) => a.analystName === analystScope),
    [anomalies, analystScope]
  );

  const scopedFindings = useMemo(
    () =>
      analystScope === 'Semua Analyst'
        ? findings
        : findings.filter((f) => f.analystName === analystScope),
    [findings, analystScope]
  );

  const analystMatrix = useMemo<AnalystRow[]>(() => {
    const map = new Map<string, AnalystRow>();
    const ensure = (name: string) => {
      let row = map.get(name);
      if (!row) {
        row = {
          analystName: name,
          totalNotes: 0,
          verifiedMatch: 0,
          anomalyCount: 0,
          findingCount: 0,
          closedFindings: 0,
          totalPoValue: 0,
          totalSjValue: 0,
          totalVariance: 0,
          totalSaved: 0,
        };
        map.set(name, row);
      }
      return row;
    };

    for (const n of scopedNotes) {
      const r = ensure(n.analystName);
      r.totalNotes += 1;
      if (n.status === 'Sesuai') r.verifiedMatch += 1;
      r.totalPoValue += n.poTotal;
      r.totalSjValue += n.sjTotal;
      r.totalVariance += n.varianceAmount;
    }

    for (const a of scopedAnomalies) {
      const r = ensure(a.analystName);
      r.anomalyCount += 1;
    }

    for (const f of scopedFindings) {
      const r = ensure(f.analystName);
      r.findingCount += 1;
      if (f.status === 'Selesai') r.closedFindings += 1;
      r.totalSaved += f.savedAmount;
    }

    return Array.from(map.values()).sort((a, b) => b.totalNotes - a.totalNotes);
  }, [scopedNotes, scopedAnomalies, scopedFindings]);

  const totals = useMemo(() => {
    const totalPoValue = scopedNotes.reduce((s, n) => s + n.poTotal, 0);
    const totalSjValue = scopedNotes.reduce((s, n) => s + n.sjTotal, 0);
    const totalVariance = totalSjValue - totalPoValue;
    const totalSaved = scopedFindings.reduce((s, f) => s + f.savedAmount, 0);
    return {
      totalNotes: scopedNotes.length,
      anomalyCount: scopedAnomalies.length,
      findingCount: scopedFindings.length,
      totalPoValue,
      totalSjValue,
      totalVariance,
      totalSaved,
    };
  }, [scopedNotes, scopedAnomalies, scopedFindings]);

  const chartData = useMemo(
    () =>
      analystMatrix.map((row) => ({
        name: row.analystName,
        SelisihJt: Math.round(Math.max(0, row.totalVariance) / 1_000_000),
        SavingJt: Math.round(row.totalSaved / 1_000_000),
      })),
    [analystMatrix]
  );

  async function handleGenerateAiRecap() {
    if (scopedNotes.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Belum ada data surat jalan pada cakupan analis ini untuk direkap.',
      });
      return;
    }
    setGenerating(true);
    setFeedback(null);
    try {
      const resp = await fetch('/api/ai/generate-recap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          periodLabel,
          analystScope,
          metrics: totals,
          analystBreakdown: analystMatrix,
          topAnomalies: scopedAnomalies.slice(0, 10).map((a) => ({
            sjNumber: a.sjNumber,
            vendor: a.vendor,
            project: a.project,
            anomalyType: a.anomalyType,
            severity: a.severity,
            financialImpact: a.financialImpact,
          })),
          topFindings: scopedFindings.slice(0, 10).map((f) => ({
            findingCode: f.findingCode,
            title: f.title,
            vendor: f.vendor,
            severity: f.severity,
            financialImpact: f.financialImpact,
            savedAmount: f.savedAmount,
            status: f.status,
          })),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Gagal menyusun laporan rekap AI.');
      }

      const r = data.recap;
      setViewingArchive(null);
      setDraftRecap({
        title: r.title || `Rekap Cost Control — ${periodLabel}`,
        periodLabel,
        analystScope,
        ...totals,
        executiveSummary: r.executiveSummary || '',
        keyRisks: Array.isArray(r.keyRisks) ? r.keyRisks.slice(0, 8) : [],
        recommendations: Array.isArray(r.recommendations) ? r.recommendations.slice(0, 8) : [],
      });
      setFeedback({
        type: 'success',
        text: 'Draf rekap eksekutif selesai dibuat. Klik Simpan ke Arsip untuk menyimpan permanen.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyusun rekap data analyst.',
      });
    } finally {
      setGenerating(false);
    }
  }

  async function handleSaveRecap() {
    if (!draftRecap) return;
    setSavingRecap(true);
    setFeedback(null);
    try {
      await createAnalystRecap(ownerId, draftRecap);
      setDraftRecap(null);
      setFeedback({
        type: 'success',
        text: 'Laporan Rekap Data Analyst berhasil disimpan ke arsip Firestore.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan rekap ke arsip.',
      });
    } finally {
      setSavingRecap(false);
    }
  }

  async function handleDeleteRecap(recap: AnalystRecap) {
    setFeedback(null);
    try {
      await deleteAnalystRecap(recap.id);
      if (viewingArchive?.id === recap.id) setViewingArchive(null);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus arsip rekap.',
      });
    }
  }

  function handleExportAnalystCsv() {
    exportToCsv(
      `vericost-recap-analyst-${todayISO()}.csv`,
      [
        'Nama Analyst',
        'Total SJ Dicek',
        'SJ Sesuai',
        'Anomali Ditemukan',
        'Total Finding',
        'Finding Selesai',
        'Total Nilai PO',
        'Total Nilai SJ',
        'Selisih Biaya',
        'Total Cost Saving',
      ],
      analystMatrix.map((r) => [
        r.analystName,
        r.totalNotes,
        r.verifiedMatch,
        r.anomalyCount,
        r.findingCount,
        r.closedFindings,
        r.totalPoValue,
        r.totalSjValue,
        r.totalVariance,
        r.totalSaved,
      ])
    );
  }

  const activeReport: AnalystRecapInput | null = draftRecap ?? viewingArchive;

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          className={`no-print px-4 py-3 rounded-md border text-sm flex items-center justify-between gap-3 ${
            feedback.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'error' ? (
              <AlertCircle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-current opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Filter & Generate Bar */}
      <div className="no-print bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label htmlFor="scope-analyst" className="block text-[11px] text-slate-500 mb-1">
              Cakupan Data Analyst
            </label>
            <select
              id="scope-analyst"
              value={analystScope}
              onChange={(e) => setAnalystScope(e.target.value)}
              className="text-xs border border-slate-300 rounded-md px-3 py-2 bg-white text-slate-800 focus:outline-none focus:border-sky-800"
            >
              <option value="Semua Analyst">Semua Analyst ({analystNames.length})</option>
              {analystNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="period-label" className="block text-[11px] text-slate-500 mb-1">
              Label Periode Laporan
            </label>
            <input
              id="period-label"
              type="text"
              maxLength={80}
              value={periodLabel}
              onChange={(e) => setPeriodLabel(e.target.value)}
              className="text-xs border border-slate-300 rounded-md px-3 py-2 bg-white text-slate-800 focus:outline-none focus:border-sky-800 w-44"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportAnalystCsv}
            disabled={analystMatrix.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Ekspor Matriks CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" />
            Cetak Laporan
          </button>
          <button
            type="button"
            onClick={handleGenerateAiRecap}
            disabled={generating || scopedNotes.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-900 hover:bg-sky-800 disabled:opacity-60 rounded-md cursor-pointer whitespace-nowrap shrink-0"
          >
            <BookOpenCheck className="w-3.5 h-3.5" />
            {generating ? 'Menyusun Rekap AI...' : 'Susun Recap Eksekutif AI'}
          </button>
        </div>
      </div>

      {/* Analyst Performance Matrix Table + Chart */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-8 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Rekapitulasi Kinerja per Data Analyst
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Akumulasi surat jalan diperiksa, temuan anomali, dan realisasi penghematan biaya
              </p>
            </div>
          </div>

          {analystMatrix.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              Belum ada aktivitas data analyst untuk direkap.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-4">Data Analyst</th>
                    <th className="py-2.5 px-4 text-right">SJ Dicek</th>
                    <th className="py-2.5 px-4 text-right">Anomali</th>
                    <th className="py-2.5 px-4 text-right">Finding</th>
                    <th className="py-2.5 px-4 text-right">Selisih Biaya</th>
                    <th className="py-2.5 px-4 text-right">Cost Saving</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {analystMatrix.map((row) => (
                    <tr key={row.analystName} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">
                        {row.analystName}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                        {row.totalNotes}
                        <span className="text-slate-400 ml-1">({row.verifiedMatch} ok)</span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-700 font-medium">
                        {row.anomalyCount}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                        {row.closedFindings}/{row.findingCount}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono tabular-nums font-medium whitespace-nowrap ${
                          row.totalVariance > 0 ? 'text-red-700' : 'text-slate-700'
                        }`}
                      >
                        {row.totalVariance > 0 ? '+' : ''}
                        {formatIDR(row.totalVariance)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-emerald-700 whitespace-nowrap">
                        {formatIDR(row.totalSaved)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="xl:col-span-4 bg-white border border-slate-200 rounded-lg p-6">
          <h2 className="text-base font-semibold text-slate-900 mb-1">
            Selisih vs Cost Saving per Analyst
          </h2>
          <p className="text-xs text-slate-500 mb-5">Dalam Juta Rupiah (Rp Jt)</p>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 4, right: 4, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 11, fill: '#475569' }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />
                <YAxis tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                <Tooltip
                  formatter={(v) => [`Rp ${v ?? 0} Jt`, '']}
                  contentStyle={{ borderRadius: '6px', border: '1px solid #e2e8f0', fontSize: '12px' }}
                />
                <Bar dataKey="SelisihJt" name="Selisih Biaya (Jt)" fill="#b91c1c" radius={[3, 3, 0, 0]} />
                <Bar dataKey="SavingJt" name="Cost Saving (Jt)" fill="#15803d" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Executive Report Preview + Saved Archive Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg p-6">
          {!activeReport ? (
            <div className="py-12 text-center max-w-md mx-auto">
              <FileText className="w-8 h-8 text-slate-300 mx-auto mb-3" />
              <h3 className="text-sm font-semibold text-slate-900 mb-1">
                Laporan Rekap Eksekutif Data Analyst
              </h3>
              <p className="text-xs text-slate-500 leading-relaxed mb-5">
                Klik tombol &ldquo;Susun Recap Eksekutif AI&rdquo; untuk menghasilkan narasi
                manajemen, analisa risiko vendor utama, dan rencana perbaikan berdasarkan seluruh
                data surat jalan, anomali, dan finding Anda.
              </p>
              <button
                type="button"
                onClick={handleGenerateAiRecap}
                disabled={generating || scopedNotes.length === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-900 hover:bg-sky-800 disabled:opacity-60 rounded-md cursor-pointer"
              >
                <BookOpenCheck className="w-3.5 h-3.5" />
                {generating ? 'Menyusun Rekap AI...' : 'Susun Recap Eksekutif AI'}
              </button>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
                <div>
                  <p className="text-xs text-slate-500 mb-1">
                    {activeReport.periodLabel} · Cakupan: {activeReport.analystScope}
                  </p>
                  <h2 className="text-lg font-bold text-slate-900">{activeReport.title}</h2>
                </div>
                {draftRecap && (
                  <button
                    type="button"
                    onClick={handleSaveRecap}
                    disabled={savingRecap}
                    className="no-print inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-md cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {savingRecap ? 'Menyimpan...' : 'Simpan ke Arsip'}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-5 border-b border-slate-100 text-xs">
                <div>
                  <p className="text-slate-500">Surat Jalan</p>
                  <p className="font-mono font-bold text-slate-900 text-sm mt-0.5">
                    {activeReport.totalNotes} dok
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Anomali / Finding</p>
                  <p className="font-mono font-bold text-slate-900 text-sm mt-0.5">
                    {activeReport.anomalyCount} / {activeReport.findingCount}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Selisih Biaya</p>
                  <p className="font-mono font-bold text-red-700 text-sm mt-0.5">
                    {formatCompactIDR(activeReport.totalVariance)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Cost Saving</p>
                  <p className="font-mono font-bold text-emerald-700 text-sm mt-0.5">
                    {formatCompactIDR(activeReport.totalSaved)}
                  </p>
                </div>
              </div>

              <div>
                <h3 className="text-xs font-semibold text-slate-900 mb-2">Ringkasan Eksekutif</h3>
                <div className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                  {activeReport.executiveSummary}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-slate-100">
                <div>
                  <h3 className="text-xs font-semibold text-red-800 mb-2.5">
                    Risiko Biaya Utama
                  </h3>
                  <ul className="space-y-2 text-xs text-slate-700 list-disc pl-4 leading-relaxed">
                    {activeReport.keyRisks.map((risk, idx) => (
                      <li key={idx}>{risk}</li>
                    ))}
                  </ul>
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-sky-900 mb-2.5">
                    Rekomendasi Tindak Lanjut
                  </h3>
                  <ul className="space-y-2 text-xs text-slate-700 list-disc pl-4 leading-relaxed">
                    {activeReport.recommendations.map((rec, idx) => (
                      <li key={idx}>{rec}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Archive Sidebar */}
        <div className="no-print lg:col-span-4 bg-white border border-slate-200 rounded-lg overflow-hidden h-fit">
          <div className="px-5 py-4 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">Arsip Recap Tersimpan</h3>
            <p className="text-xs text-slate-500 mt-0.5">{recaps.length} laporan tersimpan</p>
          </div>

          {recaps.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              Belum ada arsip rekap tersimpan. Susun dan simpan laporan rekap pertama Anda.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {recaps.map((r) => (
                <div
                  key={r.id}
                  onClick={() => {
                    setDraftRecap(null);
                    setViewingArchive(r);
                  }}
                  className={`p-4 hover:bg-slate-50 transition-colors cursor-pointer flex items-start justify-between gap-3 ${
                    viewingArchive?.id === r.id ? 'bg-sky-50/60' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 truncate">{r.title}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {r.periodLabel} · {r.analystScope}
                    </p>
                    <p className="text-[11px] font-mono text-emerald-700 mt-1">
                      Saving: {formatCompactIDR(r.totalSaved)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteRecap(r);
                    }}
                    className="p-1 text-slate-400 hover:text-red-700 shrink-0 cursor-pointer"
                    aria-label="Hapus arsip"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
