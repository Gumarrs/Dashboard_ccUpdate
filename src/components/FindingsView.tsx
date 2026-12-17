import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Lock,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  FINDING_SEVERITIES,
  FINDING_STATUSES,
  type Anomaly,
  type DeliveryNote,
  type Finding,
  type FindingInput,
  type FindingSeverity,
  type FindingStatus,
} from '../types/costControl';
import {
  createFinding,
  deleteFinding,
  updateAnomalyStatus,
  updateFindingProgress,
} from '../lib/firestoreService';
import { exportToCsv, formatCompactIDR, formatIDR, todayISO } from '../lib/formatters';
import { FindingStatusLabel, SeverityLabel } from './StatusText';

interface FindingsViewProps {
  ownerId: string;
  defaultAnalyst: string;
  notes: DeliveryNote[];
  findings: Finding[];
  prefillFromAnomaly: Anomaly | null;
  prefillFromNote: DeliveryNote | null;
  onClearPrefill: () => void;
}

export function FindingsView({
  ownerId,
  defaultAnalyst,
  notes,
  findings,
  prefillFromAnomaly,
  prefillFromNote,
  onClearPrefill,
}: FindingsViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Semua' | FindingStatus>('Semua');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [activeFinding, setActiveFinding] = useState<Finding | null>(null);
  const [editStatus, setEditStatus] = useState<FindingStatus>('Investigasi');
  const [editSavedAmount, setEditSavedAmount] = useState<number>(0);
  const [savingUpdate, setSavingUpdate] = useState(false);

  const [linkedAnomalyId, setLinkedAnomalyId] = useState<string | null>(null);
  const [form, setForm] = useState<FindingInput>({
    findingCode: '',
    deliveryNoteId: '',
    sjNumber: '',
    title: '',
    vendor: '',
    project: '',
    severity: 'Mayor',
    financialImpact: 0,
    savedAmount: 0,
    rootCause: '',
    actionPlan: '',
    analystName: defaultAnalyst || 'Tim Cost Control',
    dueDate: todayISO(),
    status: 'Terbuka',
  });
  const [savingForm, setSavingForm] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const nextFindingCode = useMemo(() => {
    const seq = findings.length + 1;
    return `FND-2026-${String(seq).padStart(3, '0')}`;
  }, [findings.length]);

  useEffect(() => {
    if (prefillFromAnomaly) {
      setLinkedAnomalyId(prefillFromAnomaly.id);
      setForm({
        findingCode: nextFindingCode,
        deliveryNoteId: prefillFromAnomaly.deliveryNoteId,
        sjNumber: prefillFromAnomaly.sjNumber,
        title: `${prefillFromAnomaly.anomalyType} — ${prefillFromAnomaly.vendor}`,
        vendor: prefillFromAnomaly.vendor,
        project: prefillFromAnomaly.project,
        severity:
          prefillFromAnomaly.severity === 'Tinggi'
            ? 'Kritis'
            : prefillFromAnomaly.severity === 'Sedang'
            ? 'Mayor'
            : 'Minor',
        financialImpact: prefillFromAnomaly.financialImpact,
        savedAmount: 0,
        rootCause: prefillFromAnomaly.description,
        actionPlan: prefillFromAnomaly.recommendation,
        analystName: prefillFromAnomaly.analystName || defaultAnalyst,
        dueDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
        status: 'Terbuka',
      });
      setShowCreateModal(true);
      onClearPrefill();
    } else if (prefillFromNote) {
      setLinkedAnomalyId(null);
      setForm({
        findingCode: nextFindingCode,
        deliveryNoteId: prefillFromNote.id,
        sjNumber: prefillFromNote.sjNumber,
        title: `Temuan Audit ${prefillFromNote.sjNumber} (${prefillFromNote.itemName})`,
        vendor: prefillFromNote.vendor,
        project: prefillFromNote.project,
        severity: Math.abs(prefillFromNote.varianceAmount) >= 15_000_000 ? 'Kritis' : 'Mayor',
        financialImpact: Math.abs(prefillFromNote.varianceAmount),
        savedAmount: 0,
        rootCause:
          prefillFromNote.notes ||
          `Teridentifikasi selisih antara PO ${prefillFromNote.poNumber} dan Surat Jalan ${prefillFromNote.sjNumber}.`,
        actionPlan: 'Lakukan verifikasi fisik, rekonsiliasi PO, dan konfirmasi penyesuaian ke vendor.',
        analystName: prefillFromNote.analystName || defaultAnalyst,
        dueDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
        status: 'Terbuka',
      });
      setShowCreateModal(true);
      onClearPrefill();
    }
  }, [prefillFromAnomaly, prefillFromNote, nextFindingCode, defaultAnalyst, onClearPrefill]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return findings.filter((f) => {
      if (statusFilter !== 'Semua' && f.status !== statusFilter) return false;
      if (!q) return true;
      return (
        f.findingCode.toLowerCase().includes(q) ||
        f.title.toLowerCase().includes(q) ||
        f.sjNumber.toLowerCase().includes(q) ||
        f.vendor.toLowerCase().includes(q) ||
        f.project.toLowerCase().includes(q) ||
        f.analystName.toLowerCase().includes(q)
      );
    });
  }, [findings, search, statusFilter]);

  const metrics = useMemo(() => {
    const totalImpact = findings.reduce((s, f) => s + f.financialImpact, 0);
    const totalSaved = findings.reduce((s, f) => s + f.savedAmount, 0);
    const openCount = findings.filter((f) => f.status !== 'Selesai').length;
    const recoveryPct = totalImpact > 0 ? (totalSaved / totalImpact) * 100 : 0;
    return { totalImpact, totalSaved, openCount, recoveryPct };
  }, [findings]);

  function openManualCreate() {
    const firstNote = notes[0];
    setLinkedAnomalyId(null);
    setForm({
      findingCode: nextFindingCode,
      deliveryNoteId: firstNote?.id || '',
      sjNumber: firstNote?.sjNumber || '',
      title: '',
      vendor: firstNote?.vendor || '',
      project: firstNote?.project || '',
      severity: 'Mayor',
      financialImpact: firstNote ? Math.abs(firstNote.varianceAmount) : 0,
      savedAmount: 0,
      rootCause: '',
      actionPlan: '',
      analystName: defaultAnalyst || 'Tim Cost Control',
      dueDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
      status: 'Terbuka',
    });
    setShowCreateModal(true);
  }

  function handleSelectNote(noteId: string) {
    const found = notes.find((n) => n.id === noteId);
    if (!found) return;
    setForm((prev) => ({
      ...prev,
      deliveryNoteId: found.id,
      sjNumber: found.sjNumber,
      vendor: found.vendor,
      project: found.project,
      financialImpact: Math.abs(found.varianceAmount),
    }));
  }

  async function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.deliveryNoteId) {
      setFeedback({
        type: 'error',
        text: 'Setiap finding harus terhubung ke dokumen Surat Jalan yang terdaftar.',
      });
      return;
    }
    setSavingForm(true);
    setFeedback(null);
    try {
      await createFinding(ownerId, form);
      if (linkedAnomalyId) {
        await updateAnomalyStatus(linkedAnomalyId, 'Eskalasi');
      }
      setShowCreateModal(false);
      setLinkedAnomalyId(null);
      setFeedback({ type: 'success', text: `Finding ${form.findingCode} berhasil diterbitkan.` });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membuat finding.',
      });
    } finally {
      setSavingForm(false);
    }
  }

  function openUpdateModal(f: Finding) {
    setActiveFinding(f);
    setEditStatus(f.status);
    setEditSavedAmount(f.savedAmount);
  }

  async function handleUpdateProgress(e: React.FormEvent) {
    e.preventDefault();
    if (!activeFinding) return;
    setSavingUpdate(true);
    setFeedback(null);
    try {
      await updateFindingProgress(activeFinding.id, editStatus, editSavedAmount);
      setActiveFinding(null);
      setFeedback({
        type: 'success',
        text: `Finding ${activeFinding.findingCode} diperbarui (${editStatus}).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memperbarui finding.',
      });
    } finally {
      setSavingUpdate(false);
    }
  }

  async function handleDelete(f: Finding) {
    setFeedback(null);
    try {
      await deleteFinding(f.id);
      if (activeFinding?.id === f.id) setActiveFinding(null);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus finding.',
      });
    }
  }

  function handleExportCsv() {
    exportToCsv(
      `vericost-findings-${todayISO()}.csv`,
      [
        'Kode Finding',
        'No SJ',
        'Judul Temuan',
        'Vendor',
        'Proyek',
        'Severity',
        'Dampak Finansial',
        'Cost Saving',
        'Akar Masalah',
        'Rencana Aksi',
        'Analyst',
        'Target Selesai',
        'Status',
      ],
      filtered.map((f) => [
        f.findingCode,
        f.sjNumber,
        f.title,
        f.vendor,
        f.project,
        f.severity,
        f.financialImpact,
        f.savedAmount,
        f.rootCause,
        f.actionPlan,
        f.analystName,
        f.dueDate,
        f.status,
      ])
    );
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

      {/* Metrics Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500 mb-1.5">Finding Aktif (Belum Selesai)</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {metrics.openCount}
          </p>
          <p className="text-xs text-slate-500 mt-1">Dari total {findings.length} temuan audit</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500 mb-1.5">Total Dampak Finansial Finding</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-red-700">
            {formatCompactIDR(metrics.totalImpact)}
          </p>
          <p className="text-xs text-slate-500 mt-1">Nilai potensi kebocoran yang diaudit</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500 mb-1.5">
            Realisasi Cost Saving (Terselamatkan)
          </p>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700">
            {formatCompactIDR(metrics.totalSaved)}
          </p>
          <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            Tingkat pemulihan (recovery rate): {metrics.recoveryPct.toFixed(1)}%
          </p>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari kode finding, judul, nomor SJ, vendor, atau analyst..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-sky-800"
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filtered.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Ekspor CSV
            </button>
            <button
              type="button"
              onClick={openManualCreate}
              disabled={notes.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-sky-900 hover:bg-sky-800 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Buat Finding Baru
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto w-fit max-w-full">
          {(['Semua', ...FINDING_STATUSES] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                statusFilter === st
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Findings Table / List */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center">
            <ShieldCheck className="w-8 h-8 text-slate-300 mx-auto mb-3" />
            <p className="text-sm font-medium text-slate-800 mb-1">Belum ada finding audit</p>
            <p className="text-xs text-slate-500 mb-4">
              Eskalasi temuan dari halaman Deteksi Anomali atau buat finding langsung dari Surat
              Jalan.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {filtered.map((f) => {
              const isClosed = f.status === 'Selesai';
              return (
                <div key={f.id} className="p-5 hover:bg-slate-50/70 transition-colors">
                  <div className="flex flex-wrap items-start justify-between gap-4 mb-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 mb-1">
                        <span className="font-mono font-semibold text-slate-900">
                          {f.findingCode}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{f.sjNumber}</span>
                        <span aria-hidden="true">·</span>
                        <span>{f.vendor}</span>
                        <span aria-hidden="true">·</span>
                        <span>{f.project}</span>
                      </div>
                      <h3 className="text-sm font-semibold text-slate-900">{f.title}</h3>
                    </div>

                    <div className="flex items-center gap-5 shrink-0">
                      <div className="text-right">
                        <p className="text-xs text-slate-500">Dampak / Cost Saving</p>
                        <p className="text-xs font-mono tabular-nums">
                          <span className="text-red-700 font-semibold">
                            {formatIDR(f.financialImpact)}
                          </span>
                          <span className="text-slate-400 mx-1.5">/</span>
                          <span className="text-emerald-700 font-semibold">
                            {formatIDR(f.savedAmount)}
                          </span>
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <SeverityLabel severity={f.severity} />
                        <FindingStatusLabel status={f.status} />
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-600 my-3">
                    <div>
                      <span className="font-medium text-slate-800 block mb-0.5">Akar Masalah</span>
                      <p className="leading-relaxed">{f.rootCause}</p>
                    </div>
                    <div>
                      <span className="font-medium text-slate-800 block mb-0.5">
                        Rencana Tindak Lanjut
                      </span>
                      <p className="leading-relaxed">{f.actionPlan}</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 text-xs">
                    <div className="flex items-center gap-3 text-slate-500">
                      <span>
                        PIC Analyst: <strong className="font-medium text-slate-800">{f.analystName}</strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">Target: {f.dueDate}</span>
                    </div>

                    <div className="flex items-center gap-2">
                      {isClosed ? (
                        <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                          <Lock className="w-3.5 h-3.5" />
                          Arsip Selesai
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openUpdateModal(f)}
                          className="px-3 py-1.5 text-xs font-medium text-sky-900 bg-sky-50 border border-sky-200 hover:bg-sky-100 rounded-md cursor-pointer"
                        >
                          Update Progres & Saving
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDelete(f)}
                        className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
                        aria-label="Hapus finding"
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

      {/* Create Finding Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 overflow-y-auto">
          <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-lg overflow-hidden my-8">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Terbitkan Finding Audit Baru</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={handleCreateSubmit}
              className="p-6 space-y-4 max-h-[80vh] overflow-y-auto"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Kode Finding *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={32}
                    value={form.findingCode}
                    onChange={(e) => setForm({ ...form, findingCode: e.target.value })}
                    className="w-full text-sm font-mono border border-slate-300 rounded-md px-3 py-2 focus:outline-none focus:border-sky-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Surat Jalan Referensi *
                  </label>
                  <select
                    required
                    value={form.deliveryNoteId}
                    onChange={(e) => handleSelectNote(e.target.value)}
                    className="w-full text-sm border border-slate-300 rounded-md px-3 py-2 bg-white focus:outline-none focus:border-sky-800"
                  >
                    <option value="">-- Pilih Surat Jalan --</option>
                    {notes.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.sjNumber} — {n.vendor} ({n.itemName})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Judul Temuan Audit *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={180}
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    placeholder="Contoh: Selisih harga satuan material di luar kontrak PO"
                    className="w-full text-sm border border-slate-300 rounded-md px-3 py-2 focus:outline-none focus:border-sky-800"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Severity</label>
                  <select
                    value={form.severity}
                    onChange={(e) => setForm({ ...form, severity: e.target.value as FindingSeverity })}
                    className="w-full text-sm border border-slate-300 rounded-md px-3 py-2 bg-white focus:outline-none focus:border-sky-800"
                  >
                    {FINDING_SEVERITIES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Target Penyelesaian
                  </label>
                  <input
                    type="date"
                    required
                    value={form.dueDate}
                    onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                    className="w-full text-sm font-mono border border-slate-300 rounded-md px-3 py-2 focus:outline-none focus:border-sky-800"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Dampak Finansial (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={form.financialImpact}
                    onChange={(e) => setForm({ ...form, financialImpact: Number(e.target.value) })}
                    className="w-full text-sm font-mono border border-slate-300 rounded-md px-3 py-2 focus:outline-none focus:border-sky-800"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Cost Saving Awal (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={form.savedAmount}
                    onChange={(e) => setForm({ ...form, savedAmount: Number(e.target.value) })}
                    className="w-full text-sm font-mono border border-slate-300 rounded-md px-3 py-2 focus:outline-none focus:border-sky-800"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    PIC Data Analyst
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={form.analystName}
                    onChange={(e) => setForm({ ...form, analystName: e.target.value })}
                    className="w-full text-sm border border-slate-300 rounded-md px-3 py-2 focus:outline-none focus:border-sky-800"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Akar Masalah (Root Cause) *
                  </label>
                  <textarea
                    rows={3}
                    required
                    maxLength={1000}
                    value={form.rootCause}
                    onChange={(e) => setForm({ ...form, rootCause: e.target.value })}
                    className="w-full text-sm border border-slate-300 rounded-md px-3 py-2 focus:outline-none focus:border-sky-800"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Rencana Tindak Lanjut (Action Plan) *
                  </label>
                  <textarea
                    rows={3}
                    required
                    maxLength={1000}
                    value={form.actionPlan}
                    onChange={(e) => setForm({ ...form, actionPlan: e.target.value })}
                    className="w-full text-sm border border-slate-300 rounded-md px-3 py-2 focus:outline-none focus:border-sky-800"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingForm}
                  className="px-4 py-2 text-xs font-semibold text-white bg-sky-900 hover:bg-sky-800 disabled:opacity-60 rounded-md cursor-pointer"
                >
                  {savingForm ? 'Menyimpan...' : 'Simpan Finding'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Update Progress Modal */}
      {activeFinding && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <p className="text-xs font-mono text-slate-500">{activeFinding.findingCode}</p>
                <h3 className="text-base font-bold text-slate-900">Update Progres Finding</h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveFinding(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleUpdateProgress} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Status Penyelesaian
                </label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as FindingStatus)}
                  className="w-full text-sm border border-slate-300 rounded-md px-3 py-2 bg-white focus:outline-none focus:border-sky-800"
                >
                  {FINDING_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
                {editStatus === 'Selesai' && (
                  <p className="text-xs text-amber-700 mt-1.5">
                    Perhatian: Finding berstatus Selesai akan dikunci sebagai arsip audit final.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Realisasi Cost Saving (Rp)
                </label>
                <input
                  type="number"
                  min={0}
                  value={editSavedAmount}
                  onChange={(e) => setEditSavedAmount(Number(e.target.value))}
                  className="w-full text-sm font-mono border border-slate-300 rounded-md px-3 py-2 focus:outline-none focus:border-sky-800"
                />
                <p className="text-xs text-slate-500 mt-1 font-mono">
                  Total dampak awal: {formatIDR(activeFinding.financialImpact)}
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setActiveFinding(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingUpdate}
                  className="px-4 py-2 text-xs font-semibold text-white bg-sky-900 hover:bg-sky-800 disabled:opacity-60 rounded-md cursor-pointer"
                >
                  {savingUpdate ? 'Menyimpan...' : 'Simpan Progres'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
