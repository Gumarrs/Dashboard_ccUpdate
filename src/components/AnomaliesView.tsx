import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  BrainCircuit,
  CheckCircle2,
  Radar,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  ANOMALY_SEVERITIES,
  ANOMALY_STATUSES,
  ANOMALY_TYPES,
  type Anomaly,
  type AnomalySeverity,
  type AnomalyStatus,
  type AnomalyType,
  type DeliveryNote,
} from '../types/costControl';
import { runDeterministicAnomalyScan } from '../lib/anomalyEngine';
import { createAnomaly, deleteAnomaly, updateAnomalyStatus } from '../lib/firestoreService';
import { formatCompactIDR, formatIDR } from '../lib/formatters';
import { AnomalyStatusLabel, SeverityLabel } from './StatusText';

interface AnomaliesViewProps {
  ownerId: string;
  notes: DeliveryNote[];
  anomalies: Anomaly[];
  onEscalateToFinding: (anomaly: Anomaly) => void;
}

export function AnomaliesView({
  ownerId,
  notes,
  anomalies,
  onEscalateToFinding,
}: AnomaliesViewProps) {
  const [search, setSearch] = useState('');
  const [severityFilter, setSeverityFilter] = useState<'Semua' | AnomalySeverity>('Semua');
  const [statusFilter, setStatusFilter] = useState<'Semua' | AnomalyStatus>('Semua');

  const [runningRules, setRunningRules] = useState(false);
  const [runningAi, setRunningAi] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const existingFingerprints = useMemo(() => {
    const set = new Set<string>();
    for (const a of anomalies) {
      set.add(`${a.deliveryNoteId}::${a.anomalyType}`);
    }
    return set;
  }, [anomalies]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return anomalies.filter((a) => {
      if (severityFilter !== 'Semua' && a.severity !== severityFilter) return false;
      if (statusFilter !== 'Semua' && a.status !== statusFilter) return false;
      if (!q) return true;
      return (
        a.sjNumber.toLowerCase().includes(q) ||
        a.vendor.toLowerCase().includes(q) ||
        a.project.toLowerCase().includes(q) ||
        a.anomalyType.toLowerCase().includes(q) ||
        a.description.toLowerCase().includes(q)
      );
    });
  }, [anomalies, search, severityFilter, statusFilter]);

  const summary = useMemo(() => {
    const active = anomalies.filter((a) => a.status === 'Terdeteksi' || a.status === 'Ditinjau');
    const high = active.filter((a) => a.severity === 'Tinggi').length;
    const totalImpact = active.reduce((sum, a) => sum + a.financialImpact, 0);
    const escalated = anomalies.filter((a) => a.status === 'Eskalasi').length;
    return { activeCount: active.length, high, totalImpact, escalated };
  }, [anomalies]);

  async function handleRunRuleScan() {
    if (notes.length === 0) {
      setFeedback({ type: 'error', text: 'Belum ada data surat jalan untuk dipindai.' });
      return;
    }
    setRunningRules(true);
    setFeedback(null);
    try {
      const candidates = runDeterministicAnomalyScan(notes);
      const fresh = candidates.filter((c) => !existingFingerprints.has(c.fingerprint));
      if (fresh.length === 0) {
        setFeedback({
          type: 'success',
          text: 'Pemindaian aturan selesai. Tidak ditemukan anomali baru di luar catatan yang sudah ada.',
        });
        return;
      }

      for (const item of fresh) {
        const { fingerprint: _fp, ...payload } = item;
        void _fp;
        await createAnomaly(ownerId, payload);
      }

      setFeedback({
        type: 'success',
        text: `${fresh.length} anomali baru berhasil dideteksi oleh mesin aturan sistem.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menjalankan pemindaian aturan.',
      });
    } finally {
      setRunningRules(false);
    }
  }

  async function handleRunAiScan() {
    if (notes.length === 0) {
      setFeedback({ type: 'error', text: 'Belum ada data surat jalan untuk dianalisa AI.' });
      return;
    }
    setRunningAi(true);
    setFeedback(null);
    try {
      const compactPayload = notes.slice(0, 60).map((n) => ({
        id: n.id,
        sjNumber: n.sjNumber,
        poNumber: n.poNumber,
        date: n.date,
        poDate: n.poDate,
        vendor: n.vendor,
        project: n.project,
        itemName: n.itemName,
        category: n.category,
        unit: n.unit,
        poQty: n.poQty,
        sjQty: n.sjQty,
        poUnitPrice: n.poUnitPrice,
        sjUnitPrice: n.sjUnitPrice,
        poTotal: n.poTotal,
        sjTotal: n.sjTotal,
        varianceAmount: n.varianceAmount,
        analystName: n.analystName,
        status: n.status,
      }));

      const resp = await fetch('/api/ai/detect-anomalies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deliveryNotes: compactPayload }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Gagal menjalankan deteksi anomali AI.');
      }

      const noteById = new Map(notes.map((n) => [n.id, n]));
      let createdCount = 0;

      for (const raw of data.anomalies || []) {
        const note = noteById.get(raw.deliveryNoteId);
        if (!note) continue;
        const type: AnomalyType = ANOMALY_TYPES.includes(raw.anomalyType)
          ? raw.anomalyType
          : 'Overbudget Biaya';
        const fp = `${note.id}::${type}`;
        if (existingFingerprints.has(fp)) continue;

        existingFingerprints.add(fp);
        await createAnomaly(ownerId, {
          deliveryNoteId: note.id,
          sjNumber: note.sjNumber,
          vendor: note.vendor,
          project: note.project,
          anomalyType: type,
          severity: ANOMALY_SEVERITIES.includes(raw.severity) ? raw.severity : 'Sedang',
          financialImpact: Number(raw.financialImpact) || Math.abs(note.varianceAmount),
          description: raw.description || 'Terdeteksi anomali biaya melalui analisa AI.',
          recommendation:
            raw.recommendation || 'Lakukan verifikasi ulang dengan tim procurement & vendor.',
          source: 'Analisa AI',
          status: 'Terdeteksi',
          analystName: note.analystName,
        });
        createdCount += 1;
      }

      setFeedback({
        type: 'success',
        text:
          createdCount > 0
            ? `Analisa mendalam AI menambahkan ${createdCount} anomali baru untuk ditinjau.`
            : 'Analisa AI selesai. Seluruh anomali signifikan pada data saat ini sudah tercatat.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menjalankan analisa anomali AI.',
      });
    } finally {
      setRunningAi(false);
    }
  }

  async function handleStatusUpdate(anomaly: Anomaly, status: AnomalyStatus) {
    setFeedback(null);
    try {
      await updateAnomalyStatus(anomaly.id, status);
      setFeedback({
        type: 'success',
        text: `Status anomali ${anomaly.sjNumber} diperbarui menjadi ${status}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memperbarui status anomali.',
      });
    }
  }

  async function handleDelete(anomaly: Anomaly) {
    setFeedback(null);
    try {
      await deleteAnomaly(anomaly.id);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus anomali.',
      });
    }
  }

  return (
    <div className="space-y-5">
      {feedback && (
        <div
          className={`px-4 py-3 rounded-md border text-sm flex items-center justify-between gap-3 ${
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

      {/* Summary Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500 mb-1.5">Anomali Aktif</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {summary.activeCount}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {summary.high} berisiko tinggi · {anomalies.length} total kasus
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500 mb-1.5">
            Potensi Kebocoran Biaya Aktif
          </p>
          <p className="text-2xl font-bold font-mono tabular-nums text-red-700">
            {formatCompactIDR(summary.totalImpact)}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Akumulasi dampak finansial sebelum eskalasi finding
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500 mb-1.5">Sudah Dieskalasi ke Finding</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-sky-900">
            {summary.escalated}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Sedang atau telah ditindaklanjuti pada modul Finding
          </p>
        </div>
      </div>

      {/* Controls & Dual Detection Engines */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nomor SJ, vendor, jenis anomali, atau uraian..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-sky-800"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleRunRuleScan}
              disabled={runningRules || runningAi}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-60 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Radar className="w-3.5 h-3.5 text-sky-900" />
              {runningRules ? 'Memindai Aturan...' : 'Jalankan Audit Aturan'}
            </button>

            <button
              type="button"
              onClick={handleRunAiScan}
              disabled={runningAi || runningRules}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-sky-900 hover:bg-sky-800 disabled:opacity-60 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <BrainCircuit className="w-3.5 h-3.5" />
              {runningAi ? 'Menganalisa Pola AI...' : 'Analisa Mendalam AI'}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
            {(['Semua', ...ANOMALY_SEVERITIES] as const).map((sev) => (
              <button
                key={sev}
                type="button"
                onClick={() => setSeverityFilter(sev)}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  severityFilter === sev
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {sev === 'Semua' ? 'Semua Risiko' : `Risiko ${sev}`}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="anomaly-status-filter" className="text-xs text-slate-500">
              Status:
            </label>
            <select
              id="anomaly-status-filter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'Semua' | AnomalyStatus)}
              className="text-xs border border-slate-300 rounded-md px-2.5 py-1.5 bg-white text-slate-800 focus:outline-none focus:border-sky-800"
            >
              <option value="Semua">Semua Status</option>
              {ANOMALY_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Anomaly List */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center">
            <Radar className="w-8 h-8 text-slate-300 mx-auto mb-3" />
            <p className="text-sm font-medium text-slate-800 mb-1">
              Belum ada anomali pada tampilan ini
            </p>
            <p className="text-xs text-slate-500 mb-4 max-w-md mx-auto">
              Jalankan Audit Aturan untuk pemeriksaan cepat (duplikasi SJ, selisih qty/harga, tanggal
              PO) atau jalankan Analisa Mendalam AI untuk pola penyimpangan lintas vendor.
            </p>
            <button
              type="button"
              onClick={handleRunRuleScan}
              disabled={runningRules}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-sky-900 hover:bg-sky-800 rounded-md cursor-pointer"
            >
              <Radar className="w-3.5 h-3.5" />
              Jalankan Audit Aturan
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {filtered.map((a) => {
              const isLocked = a.status === 'Eskalasi' || a.status === 'Diabaikan';
              return (
                <div key={a.id} className="p-5 hover:bg-slate-50/70 transition-colors">
                  <div className="flex flex-wrap items-start justify-between gap-4 mb-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 mb-1">
                        <span className="font-mono font-semibold text-slate-900">{a.sjNumber}</span>
                        <span aria-hidden="true">·</span>
                        <span>{a.vendor}</span>
                        <span aria-hidden="true">·</span>
                        <span>{a.project}</span>
                        <span aria-hidden="true">·</span>
                        <span>{a.source}</span>
                      </div>
                      <h3 className="text-sm font-semibold text-slate-900">{a.anomalyType}</h3>
                    </div>

                    <div className="flex items-center gap-5 shrink-0">
                      <div className="text-right">
                        <p className="text-xs text-slate-500">Potensi Dampak</p>
                        <p className="text-sm font-bold font-mono tabular-nums text-red-700">
                          {formatIDR(a.financialImpact)}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <SeverityLabel severity={a.severity} />
                        <AnomalyStatusLabel status={a.status} />
                      </div>
                    </div>
                  </div>

                  <p className="text-xs text-slate-700 leading-relaxed mb-2">{a.description}</p>
                  <p className="text-xs text-slate-600 leading-relaxed mb-4">
                    <span className="font-medium text-slate-800">Rekomendasi:</span>{' '}
                    {a.recommendation}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
                    <span className="text-xs text-slate-500">
                      Analyst pemeriksa: <strong className="font-medium text-slate-700">{a.analystName}</strong>
                    </span>

                    <div className="flex flex-wrap items-center gap-2">
                      {!isLocked && (
                        <>
                          <button
                            type="button"
                            onClick={() => onEscalateToFinding(a)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-sky-900 hover:bg-sky-800 rounded-md cursor-pointer whitespace-nowrap"
                          >
                            Eskalasi ke Finding
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                          {a.status === 'Terdeteksi' && (
                            <button
                              type="button"
                              onClick={() => handleStatusUpdate(a, 'Ditinjau')}
                              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer whitespace-nowrap"
                            >
                              Tandai Ditinjau
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleStatusUpdate(a, 'Diabaikan')}
                            className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                          >
                            Abaikan
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDelete(a)}
                        className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
                        aria-label="Hapus anomali"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
