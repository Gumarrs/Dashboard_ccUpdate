import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Download,
  FileUp,
  Plus,
  ScanLine,
  Search,
  Trash2,
  X,
  CheckCircle2,
  FileSpreadsheet,
} from 'lucide-react';
import {
  COST_CATEGORIES,
  DELIVERY_NOTE_STATUSES,
  type CostCategory,
  type DeliveryNote,
  type DeliveryNoteInput,
  type DeliveryNoteStatus,
} from '../types/costControl';
import {
  exportToCsv,
  formatIDR,
  formatNumber,
  parseDeliveryNotesCsv,
  todayISO,
} from '../lib/formatters';
import {
  batchCreateDeliveryNotes,
  createDeliveryNote,
  deleteDeliveryNote,
  updateDeliveryNoteFull,
  updateDeliveryNoteStatus,
} from '../lib/firestoreService';
import { DeliveryStatusLabel } from './StatusText';

interface DeliveryNotesViewProps {
  ownerId: string;
  defaultAnalyst: string;
  notes: DeliveryNote[];
  externalOpenFormTrigger: number;
  onCreateFindingFromNote: (note: DeliveryNote) => void;
}

const emptyForm = (analystName: string): DeliveryNoteInput => ({
  sjNumber: '',
  poNumber: '',
  date: todayISO(),
  poDate: todayISO(),
  vendor: '',
  project: '',
  itemName: '',
  category: 'Material',
  unit: 'Unit',
  poQty: 0,
  sjQty: 0,
  poUnitPrice: 0,
  sjUnitPrice: 0,
  analystName: analystName || 'Tim Cost Control',
  status: 'Perlu Cek',
  notes: '',
});

export function DeliveryNotesView({
  ownerId,
  defaultAnalyst,
  notes,
  externalOpenFormTrigger,
  onCreateFindingFromNote,
}: DeliveryNotesViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Semua' | DeliveryNoteStatus>('Semua');
  const [projectFilter, setProjectFilter] = useState<string>('Semua');

  const [selectedNote, setSelectedNote] = useState<DeliveryNote | null>(null);
  const [drawerNotes, setDrawerNotes] = useState('');
  const [drawerStatus, setDrawerStatus] = useState<DeliveryNoteStatus>('Perlu Cek');
  const [savingDrawer, setSavingDrawer] = useState(false);

  const [showFormModal, setShowFormModal] = useState(false);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [form, setForm] = useState<DeliveryNoteInput>(() => emptyForm(defaultAnalyst));
  const [savingForm, setSavingForm] = useState(false);

  // AI Document Extractor state
  const [showAiScanner, setShowAiScanner] = useState(false);
  const [aiRawText, setAiRawText] = useState('');
  const [aiFilePreviewName, setAiFilePreviewName] = useState('');
  const [aiFileBase64, setAiFileBase64] = useState<string | null>(null);
  const [aiFileMime, setAiFileMime] = useState<string | null>(null);
  const [scanningAi, setScanningAi] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const csvInputRef = useRef<HTMLInputElement | null>(null);
  const lastTriggerRef = useRef(externalOpenFormTrigger);

  if (externalOpenFormTrigger !== lastTriggerRef.current) {
    lastTriggerRef.current = externalOpenFormTrigger;
    setEditingNoteId(null);
    setForm(emptyForm(defaultAnalyst));
    setShowFormModal(true);
  }

  const projects = useMemo(() => {
    return Array.from(new Set(notes.map((n) => n.project))).sort();
  }, [notes]);

  const filteredNotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return notes.filter((n) => {
      if (statusFilter !== 'Semua' && n.status !== statusFilter) return false;
      if (projectFilter !== 'Semua' && n.project !== projectFilter) return false;
      if (!q) return true;
      return (
        n.sjNumber.toLowerCase().includes(q) ||
        n.poNumber.toLowerCase().includes(q) ||
        n.vendor.toLowerCase().includes(q) ||
        n.project.toLowerCase().includes(q) ||
        n.itemName.toLowerCase().includes(q) ||
        n.analystName.toLowerCase().includes(q)
      );
    });
  }, [notes, search, statusFilter, projectFilter]);

  function openNewForm() {
    setEditingNoteId(null);
    setForm(emptyForm(defaultAnalyst));
    setShowFormModal(true);
    setFeedback(null);
  }

  function openEditForm(note: DeliveryNote) {
    setEditingNoteId(note.id);
    setForm({
      sjNumber: note.sjNumber,
      poNumber: note.poNumber,
      date: note.date,
      poDate: note.poDate,
      vendor: note.vendor,
      project: note.project,
      itemName: note.itemName,
      category: note.category,
      unit: note.unit,
      poQty: note.poQty,
      sjQty: note.sjQty,
      poUnitPrice: note.poUnitPrice,
      sjUnitPrice: note.sjUnitPrice,
      analystName: note.analystName,
      status: note.status,
      notes: note.notes,
    });
    setShowFormModal(true);
    setSelectedNote(null);
  }

  function openDetail(note: DeliveryNote) {
    setSelectedNote(note);
    setDrawerNotes(note.notes);
    setDrawerStatus(note.status);
  }

  async function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.sjNumber.trim() || !form.vendor.trim()) {
      setFeedback({ type: 'error', text: 'Nomor Surat Jalan dan Vendor wajib diisi.' });
      return;
    }
    setSavingForm(true);
    setFeedback(null);
    try {
      if (editingNoteId) {
        await updateDeliveryNoteFull(editingNoteId, ownerId, form);
        setFeedback({ type: 'success', text: `Surat Jalan ${form.sjNumber} berhasil diperbarui.` });
      } else {
        await createDeliveryNote(ownerId, form);
        setFeedback({ type: 'success', text: `Surat Jalan ${form.sjNumber} berhasil disimpan.` });
      }
      setShowFormModal(false);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan surat jalan.',
      });
    } finally {
      setSavingForm(false);
    }
  }

  async function handleSaveDrawerStatus() {
    if (!selectedNote) return;
    setSavingDrawer(true);
    setFeedback(null);
    try {
      await updateDeliveryNoteStatus(selectedNote.id, drawerStatus, drawerNotes);
      setSelectedNote({ ...selectedNote, status: drawerStatus, notes: drawerNotes });
      setFeedback({
        type: 'success',
        text: `Status verifikasi ${selectedNote.sjNumber} diubah menjadi ${drawerStatus}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memperbarui status surat jalan.',
      });
    } finally {
      setSavingDrawer(false);
    }
  }

  async function handleDelete(note: DeliveryNote) {
    setFeedback(null);
    try {
      await deleteDeliveryNote(note.id);
      if (selectedNote?.id === note.id) setSelectedNote(null);
      setFeedback({ type: 'success', text: `Surat Jalan ${note.sjNumber} dihapus.` });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus surat jalan.',
      });
    }
  }

  function handleExportCsv() {
    exportToCsv(
      `vericost-surat-jalan-${todayISO()}.csv`,
      [
        'No SJ',
        'No PO',
        'Tanggal SJ',
        'Tanggal PO',
        'Vendor',
        'Proyek',
        'Item',
        'Kategori',
        'Satuan',
        'Qty PO',
        'Qty SJ',
        'Harga PO',
        'Harga SJ',
        'Total PO',
        'Total SJ',
        'Selisih',
        'Analyst',
        'Status',
        'Catatan',
      ],
      filteredNotes.map((n) => [
        n.sjNumber,
        n.poNumber,
        n.date,
        n.poDate,
        n.vendor,
        n.project,
        n.itemName,
        n.category,
        n.unit,
        n.poQty,
        n.sjQty,
        n.poUnitPrice,
        n.sjUnitPrice,
        n.poTotal,
        n.sjTotal,
        n.varianceAmount,
        n.analystName,
        n.status,
        n.notes,
      ])
    );
  }

  async function handleCsvUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFeedback(null);
    try {
      const text = await file.text();
      const parsed = parseDeliveryNotesCsv(text, defaultAnalyst);
      if (parsed.length === 0) {
        setFeedback({
          type: 'error',
          text: 'Format CSV tidak terbaca. Pastikan baris pertama adalah header kolom.',
        });
        return;
      }
      await batchCreateDeliveryNotes(ownerId, parsed);
      setFeedback({
        type: 'success',
        text: `${parsed.length} baris Surat Jalan berhasil diimpor dari ${file.name}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengimpor file CSV.',
      });
    } finally {
      e.target.value = '';
    }
  }

  function handleAiFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setAiFilePreviewName(file.name);
    setAiFileMime(file.type || 'image/jpeg');
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setAiFileBase64(reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleRunAiExtract(e: React.FormEvent) {
    e.preventDefault();
    if (!aiRawText.trim() && !aiFileBase64) {
      setFeedback({
        type: 'error',
        text: 'Unggah foto/PDF surat jalan atau tempel teks dokumen terlebih dahulu.',
      });
      return;
    }
    setScanningAi(true);
    setFeedback(null);
    try {
      const resp = await fetch('/api/ai/extract-surat-jalan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: aiRawText,
          fileBase64: aiFileBase64,
          mimeType: aiFileMime,
          defaultAnalyst,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Gagal mengekstrak dokumen surat jalan.');
      }

      const ex = data.extracted;
      setEditingNoteId(null);
      setForm({
        sjNumber: ex.sjNumber || '',
        poNumber: ex.poNumber || '',
        date: ex.date || todayISO(),
        poDate: ex.poDate || ex.date || todayISO(),
        vendor: ex.vendor || '',
        project: ex.project || '',
        itemName: ex.itemName || '',
        category: COST_CATEGORIES.includes(ex.category) ? (ex.category as CostCategory) : 'Material',
        unit: ex.unit || 'Unit',
        poQty: Number(ex.poQty) || 0,
        sjQty: Number(ex.sjQty) || 0,
        poUnitPrice: Number(ex.poUnitPrice) || 0,
        sjUnitPrice: Number(ex.sjUnitPrice) || 0,
        analystName: ex.analystName || defaultAnalyst || 'Tim Cost Control',
        status: DELIVERY_NOTE_STATUSES.includes(ex.status)
          ? (ex.status as DeliveryNoteStatus)
          : 'Perlu Cek',
        notes: ex.notes || '',
      });

      setShowAiScanner(false);
      setShowFormModal(true);
      setAiRawText('');
      setAiFileBase64(null);
      setAiFilePreviewName('');
      setFeedback({
        type: 'success',
        text: 'Ekstraksi AI selesai. Periksa angka hasil pembacaan lalu klik Simpan Surat Jalan.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menjalankan ekstraksi AI.',
      });
    } finally {
      setScanningAi(false);
    }
  }

  const formPoTotal = (Number(form.poQty) || 0) * (Number(form.poUnitPrice) || 0);
  const formSjTotal = (Number(form.sjQty) || 0) * (Number(form.sjUnitPrice) || 0);
  const formVariance = formSjTotal - formPoTotal;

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
            aria-label="Tutup pesan"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Action & Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari No. SJ, No. PO, vendor, item, atau analyst..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-800/20 focus:border-sky-800"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAiScanner(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-sky-900 bg-sky-50 border border-sky-200 hover:bg-sky-100 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <ScanLine className="w-3.5 h-3.5" />
              Scan Dokumen AI
            </button>

            <input
              ref={csvInputRef}
              type="file"
              accept=".csv,text/csv"
              onChange={handleCsvUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => csvInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileUp className="w-3.5 h-3.5" />
              Impor CSV
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredNotes.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Ekspor CSV
            </button>

            <button
              type="button"
              onClick={openNewForm}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-sky-900 hover:bg-sky-800 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Input Surat Jalan
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto">
            {(['Semua', ...DELIVERY_NOTE_STATUSES] as const).map((st) => (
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

          <div className="flex items-center gap-2">
            <label htmlFor="project-filter" className="text-xs text-slate-500 whitespace-nowrap">
              Proyek:
            </label>
            <select
              id="project-filter"
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              className="text-xs border border-slate-300 rounded-md px-2.5 py-1.5 bg-white text-slate-800 focus:outline-none focus:border-sky-800"
            >
              <option value="Semua">Semua Proyek ({projects.length})</option>
              {projects.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* High-Density Data Grid */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {filteredNotes.length === 0 ? (
          <div className="p-10 text-center">
            <FileSpreadsheet className="w-8 h-8 text-slate-300 mx-auto mb-3" />
            <p className="text-sm font-medium text-slate-800 mb-1">
              Tidak ada surat jalan yang cocok dengan filter
            </p>
            <p className="text-xs text-slate-500 mb-4">
              Ubah kata kunci pencarian atau tambahkan dokumen surat jalan baru untuk diperiksa.
            </p>
            <button
              type="button"
              onClick={openNewForm}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-sky-900 hover:bg-sky-800 rounded-md cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Tambah Surat Jalan
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4 whitespace-nowrap">No. SJ & Tanggal</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Vendor & Item</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Proyek</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Qty PO / SJ</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Nilai PO</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Realisasi SJ</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Selisih</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Analyst</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredNotes.map((n) => {
                  const qtyMismatch = n.sjQty !== n.poQty;
                  const priceMismatch = n.sjUnitPrice !== n.poUnitPrice;
                  return (
                    <tr
                      key={n.id}
                      onClick={() => openDetail(n)}
                      className={`hover:bg-slate-50 transition-colors cursor-pointer ${
                        selectedNote?.id === n.id ? 'bg-sky-50/50' : ''
                      }`}
                    >
                      <td className="py-3 px-4 whitespace-nowrap">
                        <p className="font-mono font-semibold text-slate-900">{n.sjNumber}</p>
                        <p className="font-mono text-slate-500">
                          {n.date} · {n.poNumber}
                        </p>
                      </td>
                      <td className="py-3 px-4 max-w-[220px]">
                        <p className="font-medium text-slate-900 truncate">{n.vendor}</p>
                        <p className="text-slate-500 truncate">
                          {n.itemName} · {n.category}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-slate-700 max-w-[160px] truncate">{n.project}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        <span className="text-slate-500">{formatNumber(n.poQty)}</span>
                        <span className="text-slate-400 mx-1">/</span>
                        <span className={qtyMismatch ? 'text-red-700 font-semibold' : 'text-slate-900'}>
                          {formatNumber(n.sjQty)}
                        </span>
                        <span className="text-slate-400 ml-1">{n.unit}</span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatIDR(n.poTotal)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        <span className={priceMismatch ? 'text-amber-700 font-semibold' : 'text-slate-900'}>
                          {formatIDR(n.sjTotal)}
                        </span>
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                          n.varianceAmount > 0
                            ? 'text-red-700'
                            : n.varianceAmount < 0
                            ? 'text-emerald-700'
                            : 'text-slate-500'
                        }`}
                      >
                        {n.varianceAmount > 0 ? '+' : ''}
                        {formatIDR(n.varianceAmount)}
                      </td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{n.analystName}</td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <DeliveryStatusLabel status={n.status} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Verification Side Drawer */}
      {selectedNote && (
        <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/30">
          <div className="w-full max-w-lg bg-white h-full border-l border-slate-200 flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <p className="text-xs text-slate-500">Lembar Verifikasi Surat Jalan</p>
                <h3 className="text-base font-bold text-slate-900 font-mono">
                  {selectedNote.sjNumber}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedNote(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
                aria-label="Tutup panel"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              <div className="grid grid-cols-2 gap-4 text-xs">
                <div>
                  <p className="text-slate-500 mb-0.5">Nomor PO</p>
                  <p className="font-mono font-semibold text-slate-900">{selectedNote.poNumber}</p>
                </div>
                <div>
                  <p className="text-slate-500 mb-0.5">Tanggal SJ / Tanggal PO</p>
                  <p
                    className={`font-mono font-medium ${
                      selectedNote.date < selectedNote.poDate ? 'text-red-700' : 'text-slate-900'
                    }`}
                  >
                    {selectedNote.date} / {selectedNote.poDate}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500 mb-0.5">Vendor</p>
                  <p className="font-medium text-slate-900">{selectedNote.vendor}</p>
                </div>
                <div>
                  <p className="text-slate-500 mb-0.5">Proyek / Site</p>
                  <p className="font-medium text-slate-900">{selectedNote.project}</p>
                </div>
                <div className="col-span-2">
                  <p className="text-slate-500 mb-0.5">Deskripsi Item & Kategori</p>
                  <p className="font-medium text-slate-900">
                    {selectedNote.itemName} · {selectedNote.category}
                  </p>
                </div>
              </div>

              <div className="border-t border-slate-200 pt-5">
                <h4 className="text-xs font-semibold text-slate-900 mb-3">
                  Rekonsiliasi Kuantitas & Harga
                </h4>
                <table className="w-full text-xs border border-slate-200 rounded">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <th className="py-2 px-3 text-left">Parameter</th>
                      <th className="py-2 px-3 text-right">Kontrak PO</th>
                      <th className="py-2 px-3 text-right">Surat Jalan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    <tr>
                      <td className="py-2 px-3 font-sans text-slate-600">Kuantitas</td>
                      <td className="py-2 px-3 text-right">
                        {formatNumber(selectedNote.poQty)} {selectedNote.unit}
                      </td>
                      <td
                        className={`py-2 px-3 text-right ${
                          selectedNote.sjQty !== selectedNote.poQty
                            ? 'text-red-700 font-semibold'
                            : 'text-slate-900'
                        }`}
                      >
                        {formatNumber(selectedNote.sjQty)} {selectedNote.unit}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2 px-3 font-sans text-slate-600">Harga Satuan</td>
                      <td className="py-2 px-3 text-right">{formatIDR(selectedNote.poUnitPrice)}</td>
                      <td
                        className={`py-2 px-3 text-right ${
                          selectedNote.sjUnitPrice > selectedNote.poUnitPrice
                            ? 'text-red-700 font-semibold'
                            : 'text-slate-900'
                        }`}
                      >
                        {formatIDR(selectedNote.sjUnitPrice)}
                      </td>
                    </tr>
                    <tr className="bg-slate-50 font-semibold">
                      <td className="py-2 px-3 font-sans text-slate-900">Total Nilai</td>
                      <td className="py-2 px-3 text-right text-slate-900">
                        {formatIDR(selectedNote.poTotal)}
                      </td>
                      <td className="py-2 px-3 text-right text-slate-900">
                        {formatIDR(selectedNote.sjTotal)}
                      </td>
                    </tr>
                  </tbody>
                </table>
                <div className="mt-3 flex items-center justify-between text-xs">
                  <span className="text-slate-600">Selisih Bersih (SJ - PO)</span>
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      selectedNote.varianceAmount > 0
                        ? 'text-red-700'
                        : selectedNote.varianceAmount < 0
                        ? 'text-emerald-700'
                        : 'text-slate-900'
                    }`}
                  >
                    {selectedNote.varianceAmount > 0 ? '+' : ''}
                    {formatIDR(selectedNote.varianceAmount)}
                  </span>
                </div>
              </div>

              <div className="border-t border-slate-200 pt-5 space-y-3">
                <h4 className="text-xs font-semibold text-slate-900">Keputusan Verifikasi Analyst</h4>
                {selectedNote.status === 'Ditolak' ? (
                  <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded p-3">
                    Surat jalan ini sudah berstatus Ditolak (terkunci). Hapus atau hubungi admin
                    untuk perubahan lebih lanjut.
                  </p>
                ) : (
                  <>
                    <div>
                      <label className="block text-xs text-slate-600 mb-1">Status Verifikasi</label>
                      <select
                        value={drawerStatus}
                        onChange={(e) => setDrawerStatus(e.target.value as DeliveryNoteStatus)}
                        className="w-full text-sm border border-slate-300 rounded-md px-3 py-2 bg-white focus:outline-none focus:border-sky-800"
                      >
                        {DELIVERY_NOTE_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-slate-600 mb-1">Catatan Pemeriksaan</label>
                      <textarea
                        rows={3}
                        value={drawerNotes}
                        onChange={(e) => setDrawerNotes(e.target.value)}
                        className="w-full text-sm border border-slate-300 rounded-md px-3 py-2 focus:outline-none focus:border-sky-800"
                        placeholder="Tuliskan hasil pengecekan fisik / dokumen..."
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleSaveDrawerStatus}
                      disabled={savingDrawer}
                      className="w-full py-2 px-4 text-xs font-semibold text-white bg-sky-900 hover:bg-sky-800 disabled:opacity-60 rounded-md cursor-pointer"
                    >
                      {savingDrawer ? 'Menyimpan...' : 'Simpan Keputusan Verifikasi'}
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {selectedNote.status !== 'Ditolak' && (
                  <button
                    type="button"
                    onClick={() => openEditForm(selectedNote)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md cursor-pointer"
                  >
                    Edit Data
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onCreateFindingFromNote(selectedNote);
                    setSelectedNote(null);
                  }}
                  className="px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-md cursor-pointer"
                >
                  Buat Finding Audit
                </button>
              </div>
              <button
                type="button"
                onClick={() => handleDelete(selectedNote)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:text-red-700 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Hapus
              </button>
            </div>
          </div>
        </div>
      )}

      {/* AI Document Scanner Modal */}
      {showAiScanner && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40">
          <div className="w-full max-w-xl bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Ekstraksi & Pengecekan Surat Jalan AI
                </h3>
                <p className="text-xs text-slate-500">
                  Unggah foto/PDF surat jalan atau tempel teks mentah untuk mengisi formulir otomatis.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAiScanner(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleRunAiExtract} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  File Dokumen Surat Jalan (JPG, PNG, atau PDF — Opsional)
                </label>
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  onChange={handleAiFileSelect}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-md file:border file:border-slate-300 file:text-xs file:font-medium file:bg-slate-50 file:text-slate-700 hover:file:bg-slate-100"
                />
                {aiFilePreviewName && (
                  <p className="text-xs text-emerald-700 mt-1">File siap diproses: {aiFilePreviewName}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Atau Tempel Teks Surat Jalan / Rincian PO
                </label>
                <textarea
                  rows={5}
                  value={aiRawText}
                  onChange={(e) => setAiRawText(e.target.value)}
                  placeholder="Contoh: SJ-2026-1209 tgl 15 Des 2026 dari PT Karya Baja untuk Proyek Cikarang. Ref PO-9901 tgl 10 Des 2026. Item: Besi H-Beam 200, Qty PO 40 batang @ Rp 2.100.000, Qty dikirim 45 batang @ Rp 2.250.000."
                  className="w-full text-sm border border-slate-300 rounded-md px-3 py-2 focus:outline-none focus:border-sky-800"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAiScanner(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={scanningAi}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-sky-900 hover:bg-sky-800 disabled:opacity-60 rounded-md cursor-pointer"
                >
                  <ScanLine className="w-3.5 h-3.5" />
                  {scanningAi ? 'Menganalisa Dokumen...' : 'Ekstrak & Analisa'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manual / Edit Delivery Note Modal */}
      {showFormModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 overflow-y-auto">
          <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-lg overflow-hidden my-8">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingNoteId ? 'Edit Data Surat Jalan' : 'Input Surat Jalan Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setShowFormModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleFormSubmit} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nomor Surat Jalan *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={64}
                    value={form.sjNumber}
                    onChange={(e) => setForm({ ...form, sjNumber: e.target.value })}
                    placeholder="SJ-2026-1201"
                    className="w-full text-sm font-mono border border-slate-300 rounded-md px-3 py-2 focus:outline-none focus:border-sky-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nomor PO Referensi *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={64}
                    value={form.poNumber}
                    onChange={(e) => setForm({ ...form, poNumber: e.target.value })}
                    placeholder="PO-KTR-8890"
                    className="w-full text-sm font-mono border border-slate-300 rounded-md px-3 py-2 focus:outline-none focus:border-sky-800"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tanggal Surat Jalan
                  </label>
                  <input
                    type="date"
                    required
                    value={form.date}
                    onChange={(e) => setForm({ ...form, date: e.target.value })}
                    className="w-full text-sm font-mono border border-slate-300 rounded-md px-3 py-2 focus:outline-none focus:border-sky-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tanggal Terbit PO
                  </label>
                  <input
                    type="date"
                    required
                    value={form.poDate}
                    onChange={(e) => setForm({ ...form, poDate: e.target.value })}
                    className="w-full text-sm font-mono border border-slate-300 rounded-md px-3 py-2 focus:outline-none focus:border-sky-800"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Vendor / Supplier *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={form.vendor}
                    onChange={(e) => setForm({ ...form, vendor: e.target.value })}
                    placeholder="PT Baja Nusantara"
                    className="w-full text-sm border border-slate-300 rounded-md px-3 py-2 focus:outline-none focus:border-sky-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Proyek / Lokasi Site *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={form.project}
                    onChange={(e) => setForm({ ...form, project: e.target.value })}
                    placeholder="Gedung Operasional Cikarang"
                    className="w-full text-sm border border-slate-300 rounded-md px-3 py-2 focus:outline-none focus:border-sky-800"
                  />
                </div>

                <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="sm:col-span-1">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Nama Item / Jasa *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={160}
                      value={form.itemName}
                      onChange={(e) => setForm({ ...form, itemName: e.target.value })}
                      placeholder="Besi Ulir D16"
                      className="w-full text-sm border border-slate-300 rounded-md px-3 py-2 focus:outline-none focus:border-sky-800"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Kategori</label>
                    <select
                      value={form.category}
                      onChange={(e) => setForm({ ...form, category: e.target.value as CostCategory })}
                      className="w-full text-sm border border-slate-300 rounded-md px-3 py-2 bg-white focus:outline-none focus:border-sky-800"
                    >
                      {COST_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Satuan</label>
                    <input
                      type="text"
                      required
                      maxLength={24}
                      value={form.unit}
                      onChange={(e) => setForm({ ...form, unit: e.target.value })}
                      placeholder="Batang / m3 / Jam"
                      className="w-full text-sm border border-slate-300 rounded-md px-3 py-2 focus:outline-none focus:border-sky-800"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Qty Kontrak PO</label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={form.poQty}
                    onChange={(e) => setForm({ ...form, poQty: Number(e.target.value) })}
                    className="w-full text-sm font-mono border border-slate-300 rounded-md px-3 py-2 focus:outline-none focus:border-sky-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Qty Realisasi Surat Jalan
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={form.sjQty}
                    onChange={(e) => setForm({ ...form, sjQty: Number(e.target.value) })}
                    className="w-full text-sm font-mono border border-slate-300 rounded-md px-3 py-2 focus:outline-none focus:border-sky-800"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Harga Satuan PO (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={form.poUnitPrice}
                    onChange={(e) => setForm({ ...form, poUnitPrice: Number(e.target.value) })}
                    className="w-full text-sm font-mono border border-slate-300 rounded-md px-3 py-2 focus:outline-none focus:border-sky-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Harga Satuan SJ / Tagihan (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={form.sjUnitPrice}
                    onChange={(e) => setForm({ ...form, sjUnitPrice: Number(e.target.value) })}
                    className="w-full text-sm font-mono border border-slate-300 rounded-md px-3 py-2 focus:outline-none focus:border-sky-800"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Data Analyst Pemeriksa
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
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Status Awal Verifikasi
                  </label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value as DeliveryNoteStatus })}
                    className="w-full text-sm border border-slate-300 rounded-md px-3 py-2 bg-white focus:outline-none focus:border-sky-800"
                  >
                    {DELIVERY_NOTE_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Catatan Audit
                  </label>
                  <textarea
                    rows={2}
                    maxLength={1000}
                    value={form.notes}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })}
                    className="w-full text-sm border border-slate-300 rounded-md px-3 py-2 focus:outline-none focus:border-sky-800"
                  />
                </div>
              </div>

              {/* Live Calculation Preview */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md grid grid-cols-3 gap-4 text-xs">
                <div>
                  <p className="text-slate-500">Total PO</p>
                  <p className="font-mono font-semibold text-slate-900 mt-0.5">
                    {formatIDR(formPoTotal)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Total SJ</p>
                  <p className="font-mono font-semibold text-slate-900 mt-0.5">
                    {formatIDR(formSjTotal)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Selisih (Variance)</p>
                  <p
                    className={`font-mono font-bold mt-0.5 ${
                      formVariance > 0
                        ? 'text-red-700'
                        : formVariance < 0
                        ? 'text-emerald-700'
                        : 'text-slate-900'
                    }`}
                  >
                    {formVariance > 0 ? '+' : ''}
                    {formatIDR(formVariance)}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowFormModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingForm}
                  className="px-4 py-2 text-xs font-semibold text-white bg-sky-900 hover:bg-sky-800 disabled:opacity-60 rounded-md cursor-pointer"
                >
                  {savingForm ? 'Menyimpan...' : editingNoteId ? 'Simpan Perubahan' : 'Simpan Surat Jalan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
