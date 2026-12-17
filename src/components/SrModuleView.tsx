import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  Download,
  FileDown,
  FileText,
  FolderCog,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Square,
} from 'lucide-react';
import {
  SR_DEFAULT_DATA_ROOT_ID,
  SR_DEFAULT_FINDING_ROOT_ID,
  SR_DEFAULT_LOGO_FOLDER_ID,
  type SrAspectKey,
  type SrFilters,
  type SrMonthEntry,
  type SrMonthStoresResult,
  type SrPeriodMode,
  type SrStatementResult,
} from '../lib/sr/srConfig';
import { composeSrStatementText, srFormatRupiah } from '../lib/sr/srEngine';
import {
  fetchSrFindingPack,
  fetchSrLogoDataUri,
  fetchSrMonths,
  fetchSrStoresInMonth,
  fetchSrYears,
  generateLiveSrStatement,
} from '../lib/sr/srWorkspaceApi';
import {
  downloadSrPdf,
  downloadSrTxt,
  downloadSrWord,
  getSrExportBaseName,
} from '../lib/sr/srExport';
import { WorkspaceAuthExpiredError } from '../lib/car/googleWorkspaceApi';
import { GoogleSignInButton } from './AuthGate';

interface SrModuleViewProps {
  workspaceToken: string | null;
  onConnectWorkspace: () => Promise<void>;
  connectingWorkspace: boolean;
  onTokenExpired: () => void;
}

const DATA_ROOT_KEY = 'vericost_sr_data_root_id';
const FINDING_ROOT_KEY = 'vericost_sr_finding_root_id';
const LOGO_ROOT_KEY = 'vericost_sr_logo_folder_id';

const DEFAULT_FILTERS: SrFilters = {
  inTito: true,
  waste: true,
  process: true,
  variance: true,
  penyusutan: true,
  kitchen: true,
  finding: true,
};

type PeriodPresetKey = 'w1' | 'w2' | 'w3' | 'w4' | 'month' | 'custom';

const PERIOD_PRESETS: Array<{
  key: Exclude<PeriodPresetKey, 'custom'>;
  label: string;
  start: number;
  end: number;
  mode: SrPeriodMode;
}> = [
  { key: 'w1', label: 'Week 1 (1–7)', start: 1, end: 7, mode: 'weekly' },
  { key: 'w2', label: 'Week 2 (8–14)', start: 8, end: 14, mode: 'weekly' },
  { key: 'w3', label: 'Week 3 (15–21)', start: 15, end: 21, mode: 'weekly' },
  { key: 'w4', label: 'Week 4 (22–31)', start: 22, end: 31, mode: 'weekly' },
  { key: 'month', label: '1 Bulan (1–31)', start: 1, end: 31, mode: 'monthly' },
];

const ASPECT_OPTIONS: Array<{ key: SrAspectKey; label: string }> = [
  { key: 'inTito', label: 'In, TITO' },
  { key: 'waste', label: 'Waste' },
  { key: 'process', label: 'Process' },
  { key: 'variance', label: 'Variance Usage' },
  { key: 'penyusutan', label: 'Penyusutan' },
  { key: 'kitchen', label: 'Kitchen SO' },
  { key: 'finding', label: 'Finding' },
];

function loadStorageString(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function saveStorageString(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore storage errors
  }
}

function composeBatchStatementText(results: SrStatementResult[], filters: SrFilters): string {
  return results
    .map((r) => composeSrStatementText(r, filters))
    .join('\n\n##################################################################\n\n');
}

export function SrModuleView({
  workspaceToken,
  onConnectWorkspace,
  connectingWorkspace,
  onTokenExpired,
}: SrModuleViewProps) {
  // Folder Root Settings
  const [dataRootId, setDataRootId] = useState(() =>
    loadStorageString(DATA_ROOT_KEY, SR_DEFAULT_DATA_ROOT_ID)
  );
  const [findingRootId, setFindingRootId] = useState(() =>
    loadStorageString(FINDING_ROOT_KEY, SR_DEFAULT_FINDING_ROOT_ID)
  );
  const [logoFolderId, setLogoFolderId] = useState(() =>
    loadStorageString(LOGO_ROOT_KEY, SR_DEFAULT_LOGO_FOLDER_ID)
  );
  const [folderSettingsOpen, setFolderSettingsOpen] = useState(false);
  const [draftDataRoot, setDraftDataRoot] = useState(dataRootId);
  const [draftFindingRoot, setDraftFindingRoot] = useState(findingRootId);
  const [draftLogoRoot, setDraftLogoRoot] = useState(logoFolderId);

  // Navigation dropdowns
  const [years, setYears] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedYearId, setSelectedYearId] = useState('');
  const [months, setMonths] = useState<SrMonthEntry[]>([]);
  const [selectedMonthId, setSelectedMonthId] = useState('');
  const [storesResult, setStoresResult] = useState<SrMonthStoresResult | null>(null);
  const [selectedStoreId, setSelectedStoreId] = useState('');
  const [showDiagnostics, setShowDiagnostics] = useState(false);

  const [loadingYears, setLoadingYears] = useState(false);
  const [loadingMonths, setLoadingMonths] = useState(false);
  const [loadingStores, setLoadingStores] = useState(false);
  const [navError, setNavError] = useState<string | null>(null);

  // Period selection
  const [periodPreset, setPeriodPreset] = useState<PeriodPresetKey>('w1');
  const [startDay, setStartDay] = useState(1);
  const [endDay, setEndDay] = useState(7);
  const [periodMode, setPeriodMode] = useState<SrPeriodMode>('weekly');

  // Execution & Progress
  const [running, setRunning] = useState(false);
  const [isBatchMode, setIsBatchMode] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [progressDone, setProgressDone] = useState(0);
  const [progressTotal, setProgressTotal] = useState(0);
  const [confirmLargeBatch, setConfirmLargeBatch] = useState(false);
  const cancelBatchRef = useRef(false);

  // Results & Statement Editor
  const [results, setResults] = useState<SrStatementResult[]>([]);
  const [inspectStoreIdx, setInspectStoreIdx] = useState(0);
  const [filters, setFilters] = useState<SrFilters>(DEFAULT_FILTERS);
  const [pendingFilters, setPendingFilters] = useState<SrFilters | null>(null);
  const [statementText, setStatementText] = useState('');
  const [isDirty, setIsDirty] = useState(false);
  const [activeEvidenceTab, setActiveEvidenceTab] = useState<SrAspectKey>('variance');

  // Export feedback & logo cache
  const [copied, setCopied] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingWord, setExportingWord] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [logoDataUri, setLogoDataUri] = useState('');

  const selectedYear = useMemo(
    () => years.find((y) => y.id === selectedYearId) || null,
    [years, selectedYearId]
  );
  const selectedMonth = useMemo(
    () => months.find((m) => m.id === selectedMonthId) || null,
    [months, selectedMonthId]
  );
  const stores = storesResult?.stores || [];
  const selectedStore = useMemo(
    () => stores.find((s) => s.id === selectedStoreId) || null,
    [stores, selectedStoreId]
  );

  const periodLabel = useMemo(() => {
    const mName = selectedMonth?.label || '';
    const yName = selectedYear?.name || '';
    const suffix = [mName, yName].filter(Boolean).join(' ');
    const join = (prefix: string) => (suffix ? `${prefix} - ${suffix}` : prefix);
    if (periodPreset === 'w1') return join('Week 1');
    if (periodPreset === 'w2') return join('Week 2');
    if (periodPreset === 'w3') return join('Week 3');
    if (periodPreset === 'w4') return join('Week 4');
    if (periodPreset === 'month') return join('Bulanan');
    const range = startDay === endDay ? `Tanggal ${startDay}` : `Tanggal ${startDay} s.d. ${endDay}`;
    return join(range);
  }, [periodPreset, startDay, endDay, selectedMonth, selectedYear]);

  // Load Years
  const loadYears = useCallback(
    async (rootIdOverride?: string) => {
      if (!workspaceToken) return;
      setLoadingYears(true);
      setNavError(null);
      try {
        const list = await fetchSrYears(workspaceToken, rootIdOverride || dataRootId);
        setYears(list);
        if (list.length > 0) {
          setSelectedYearId((prev) => (list.some((y) => y.id === prev) ? prev : list[0].id));
        } else {
          setSelectedYearId('');
          setMonths([]);
          setSelectedMonthId('');
          setStoresResult(null);
          setSelectedStoreId('');
        }
      } catch (err) {
        if (err instanceof WorkspaceAuthExpiredError) {
          onTokenExpired();
        } else {
          setNavError(err instanceof Error ? err.message : 'Gagal memuat folder tahun.');
        }
      } finally {
        setLoadingYears(false);
      }
    },
    [workspaceToken, dataRootId, onTokenExpired]
  );

  useEffect(() => {
    if (workspaceToken) {
      loadYears();
    }
  }, [workspaceToken, loadYears]);

  // Load Months when year changes
  useEffect(() => {
    if (!workspaceToken || !selectedYearId) {
      setMonths([]);
      setSelectedMonthId('');
      return;
    }
    let cancelled = false;
    setLoadingMonths(true);
    setNavError(null);
    fetchSrMonths(workspaceToken, selectedYearId)
      .then((list) => {
        if (cancelled) return;
        setMonths(list);
        if (list.length > 0) {
          setSelectedMonthId((prev) =>
            list.some((m) => m.id === prev) ? prev : list[list.length - 1].id
          );
        } else {
          setSelectedMonthId('');
          setStoresResult(null);
          setSelectedStoreId('');
        }
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof WorkspaceAuthExpiredError) onTokenExpired();
        else setNavError(err instanceof Error ? err.message : 'Gagal memuat folder bulan.');
      })
      .finally(() => {
        if (!cancelled) setLoadingMonths(false);
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceToken, selectedYearId, onTokenExpired]);

  // Load Stores when month changes
  const loadStores = useCallback(async () => {
    if (!workspaceToken || !selectedMonthId) {
      setStoresResult(null);
      setSelectedStoreId('');
      return;
    }
    setLoadingStores(true);
    setNavError(null);
    try {
      const res = await fetchSrStoresInMonth(workspaceToken, selectedMonthId);
      setStoresResult(res);
      if (res.stores.length > 0) {
        setSelectedStoreId((prev) =>
          res.stores.some((s) => s.id === prev) ? prev : res.stores[0].id
        );
      } else {
        setSelectedStoreId('');
      }
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) onTokenExpired();
      else setNavError(err instanceof Error ? err.message : 'Gagal memuat daftar store.');
    } finally {
      setLoadingStores(false);
    }
  }, [workspaceToken, selectedMonthId, onTokenExpired]);

  useEffect(() => {
    loadStores();
  }, [loadStores]);

  // Period preset handlers
  function handleSelectPreset(preset: (typeof PERIOD_PRESETS)[number]) {
    setPeriodPreset(preset.key);
    setStartDay(preset.start);
    setEndDay(preset.end);
    setPeriodMode(preset.mode);
  }

  function handleManualDayChange(which: 'start' | 'end', val: number) {
    const clamped = Math.max(1, Math.min(31, Number.isFinite(val) ? val : 1));
    if (which === 'start') setStartDay(clamped);
    else setEndDay(clamped);
    setPeriodPreset('custom');
    const s = which === 'start' ? clamped : startDay;
    const e = which === 'end' ? clamped : endDay;
    setPeriodMode(s === 1 && e >= 28 ? 'monthly' : 'weekly');
  }

  // Apply filter changes (with dirty-edit guard)
  function applyFiltersNow(next: SrFilters) {
    setFilters(next);
    setPendingFilters(null);
    if (results.length > 0) {
      setStatementText(composeBatchStatementText(results, next));
      setIsDirty(false);
      if (!next[activeEvidenceTab]) {
        const firstEnabled = ASPECT_OPTIONS.find((o) => next[o.key])?.key;
        if (firstEnabled) setActiveEvidenceTab(firstEnabled);
      }
    }
  }

  function requestFilterChange(next: SrFilters) {
    if (results.length > 0 && isDirty) {
      setPendingFilters(next);
      return;
    }
    applyFiltersNow(next);
  }

  function handleToggleAspect(key: SrAspectKey) {
    requestFilterChange({ ...filters, [key]: !filters[key] });
  }

  function handleFilterPreset(mode: 'all' | 'varpen' | 'variance' | 'penyusutan') {
    if (mode === 'all') {
      requestFilterChange({ ...DEFAULT_FILTERS });
    } else if (mode === 'varpen') {
      requestFilterChange({
        inTito: false,
        waste: false,
        process: false,
        variance: true,
        penyusutan: true,
        kitchen: false,
        finding: false,
      });
    } else if (mode === 'variance') {
      requestFilterChange({
        inTito: false,
        waste: false,
        process: false,
        variance: true,
        penyusutan: false,
        kitchen: false,
        finding: false,
      });
    } else {
      requestFilterChange({
        inTito: false,
        waste: false,
        process: false,
        variance: false,
        penyusutan: true,
        kitchen: false,
        finding: false,
      });
    }
  }

  // Validate date range
  const safeStart = Math.min(startDay, endDay);
  const safeEnd = Math.max(startDay, endDay);

  // Execute Single Store Statement
  async function handleGenerateSingle() {
    if (!workspaceToken || !selectedStore || !selectedYear || !selectedMonth || running) return;
    setRunning(true);
    setIsBatchMode(false);
    setConfirmLargeBatch(false);
    setExportError(null);
    setProgressDone(0);
    setProgressTotal(2);
    setProgressText(`Membaca Master Finding ${selectedMonth.label} ${selectedYear.name}...`);

    try {
      let findingPack = null;
      let findingError = '';
      try {
        findingPack = await fetchSrFindingPack(
          workspaceToken,
          findingRootId,
          selectedYear.name,
          selectedMonth.order
        );
      } catch (err) {
        if (err instanceof WorkspaceAuthExpiredError) throw err;
        findingError = err instanceof Error ? err.message : 'Gagal membaca Master Finding.';
      }

      setProgressDone(1);
      setProgressText(`Menganalisis Data Analysis ${selectedStore.label}...`);

      const res = await generateLiveSrStatement(workspaceToken, {
        store: selectedStore,
        startDay: safeStart,
        endDay: safeEnd,
        periodLabel,
        mode: periodMode,
        findingPack,
        findingError,
      });

      setProgressDone(2);
      setResults([res]);
      setInspectStoreIdx(0);
      setStatementText(composeSrStatementText(res, filters));
      setIsDirty(false);
      setPendingFilters(null);

      // Pick first enabled tab with issues if available
      const firstIssueTab = ASPECT_OPTIONS.find(
        (o) => filters[o.key] && (res.counts?.[o.key] || 0) > 0
      )?.key;
      if (firstIssueTab) setActiveEvidenceTab(firstIssueTab);
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) onTokenExpired();
      else setNavError(err instanceof Error ? err.message : 'Gagal menghasilkan statement.');
    } finally {
      setRunning(false);
      setProgressText('');
    }
  }

  // Execute Batch Statement (concurrency = 4)
  async function executeBatchAllStores() {
    if (!workspaceToken || !selectedYear || !selectedMonth || stores.length === 0 || running) return;
    setConfirmLargeBatch(false);
    setRunning(true);
    setIsBatchMode(true);
    setExportError(null);
    cancelBatchRef.current = false;

    const total = stores.length;
    setProgressDone(0);
    setProgressTotal(total);
    setProgressText(`Menyiapkan Master Finding ${selectedMonth.label} ${selectedYear.name}...`);

    try {
      let findingPack = null;
      let findingError = '';
      try {
        findingPack = await fetchSrFindingPack(
          workspaceToken,
          findingRootId,
          selectedYear.name,
          selectedMonth.order
        );
      } catch (err) {
        if (err instanceof WorkspaceAuthExpiredError) throw err;
        findingError = err instanceof Error ? err.message : 'Gagal membaca Master Finding.';
      }

      const out: SrStatementResult[] = new Array(total);
      let cursor = 0;
      let completed = 0;
      let authExpired = false;

      const worker = async () => {
        while (!cancelBatchRef.current && !authExpired) {
          const idx = cursor++;
          if (idx >= total) break;
          const st = stores[idx];
          setProgressText(`Menganalisis ${st.label} (${completed + 1}/${total})...`);
          try {
            out[idx] = await generateLiveSrStatement(workspaceToken, {
              store: st,
              startDay: safeStart,
              endDay: safeEnd,
              periodLabel,
              mode: periodMode,
              findingPack,
              findingError,
            });
          } catch (err) {
            if (err instanceof WorkspaceAuthExpiredError) {
              authExpired = true;
              throw err;
            }
            out[idx] = {
              success: false,
              storeName: st.label,
              error: err instanceof Error ? err.message : 'Gagal memproses store.',
            };
          }
          completed += 1;
          setProgressDone(completed);
        }
      };

      const concurrency = Math.min(4, total);
      await Promise.all(Array.from({ length: concurrency }, () => worker()));

      const finalResults = out.filter(Boolean);
      setResults(finalResults);
      setInspectStoreIdx(0);
      setStatementText(composeBatchStatementText(finalResults, filters));
      setIsDirty(false);
      setPendingFilters(null);
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) onTokenExpired();
      else setNavError(err instanceof Error ? err.message : 'Proses batch gagal.');
    } finally {
      setRunning(false);
      setProgressText('');
    }
  }

  function handleBatchClick() {
    if (stores.length > 15 && !confirmLargeBatch) {
      setConfirmLargeBatch(true);
      return;
    }
    executeBatchAllStores();
  }

  // Ensure Logo loaded before Word/PDF export
  async function ensureLogo(): Promise<string> {
    if (logoDataUri || !workspaceToken) return logoDataUri;
    try {
      const uri = await fetchSrLogoDataUri(workspaceToken, logoFolderId);
      if (uri) setLogoDataUri(uri);
      return uri;
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) onTokenExpired();
      return '';
    }
  }

  async function handleCopy() {
    if (!statementText) return;
    try {
      await navigator.clipboard.writeText(statementText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setExportError('Gagal menyalin ke clipboard browser.');
    }
  }

  function handleDownloadTxt() {
    if (!statementText) return;
    const base = getSrExportBaseName(results, periodLabel);
    downloadSrTxt(statementText, base);
  }

  async function handleDownloadWord() {
    if (!statementText || exportingWord) return;
    setExportingWord(true);
    setExportError(null);
    try {
      const logo = await ensureLogo();
      const base = getSrExportBaseName(results, periodLabel);
      downloadSrWord(statementText, results, filters, logo, base, base);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Gagal membuat file Word.');
    } finally {
      setExportingWord(false);
    }
  }

  async function handleDownloadPdf() {
    if (!statementText || exportingPdf) return;
    setExportingPdf(true);
    setExportError(null);
    try {
      const logo = await ensureLogo();
      const base = getSrExportBaseName(results, periodLabel);
      await downloadSrPdf(statementText, results, filters, logo, base);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Gagal membuat file PDF.');
    } finally {
      setExportingPdf(false);
    }
  }

  function handleSaveFolderSettings() {
    const nextData = draftDataRoot.trim() || SR_DEFAULT_DATA_ROOT_ID;
    const nextFinding = draftFindingRoot.trim() || SR_DEFAULT_FINDING_ROOT_ID;
    const nextLogo = draftLogoRoot.trim() || SR_DEFAULT_LOGO_FOLDER_ID;
    setDataRootId(nextData);
    setFindingRootId(nextFinding);
    setLogoFolderId(nextLogo);
    setLogoDataUri('');
    saveStorageString(DATA_ROOT_KEY, nextData);
    saveStorageString(FINDING_ROOT_KEY, nextFinding);
    saveStorageString(LOGO_ROOT_KEY, nextLogo);
    setFolderSettingsOpen(false);
    loadYears(nextData);
  }

  function handleResetFolderSettings() {
    setDraftDataRoot(SR_DEFAULT_DATA_ROOT_ID);
    setDraftFindingRoot(SR_DEFAULT_FINDING_ROOT_ID);
    setDraftLogoRoot(SR_DEFAULT_LOGO_FOLDER_ID);
    setDataRootId(SR_DEFAULT_DATA_ROOT_ID);
    setFindingRootId(SR_DEFAULT_FINDING_ROOT_ID);
    setLogoFolderId(SR_DEFAULT_LOGO_FOLDER_ID);
    setLogoDataUri('');
    saveStorageString(DATA_ROOT_KEY, SR_DEFAULT_DATA_ROOT_ID);
    saveStorageString(FINDING_ROOT_KEY, SR_DEFAULT_FINDING_ROOT_ID);
    saveStorageString(LOGO_ROOT_KEY, SR_DEFAULT_LOGO_FOLDER_ID);
    loadYears(SR_DEFAULT_DATA_ROOT_ID);
  }

  async function handleRefreshAll() {
    if (!workspaceToken) return;
    if (selectedYear && selectedMonth) {
      fetchSrFindingPack(
        workspaceToken,
        findingRootId,
        selectedYear.name,
        selectedMonth.order,
        true
      ).catch(() => {});
    }
    await loadYears();
    await loadStores();
  }

  // Unconnected Workspace View
  if (!workspaceToken) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 max-w-xl mx-auto mt-8 text-center">
        <div className="w-12 h-12 rounded-lg bg-sky-50 border border-sky-200 text-sky-900 flex items-center justify-center mx-auto mb-4">
          <ScrollText className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-bold text-slate-900">
          Hubungkan Google Drive &amp; Sheets untuk Modul SR
        </h2>
        <p className="text-sm text-slate-600 mt-2 mb-6 leading-relaxed">
          Modul <strong>SR (Statement Report)</strong> membaca file Data Analysis per store,
          rekap Master Finding bulanan, serta logo Kop Surat secara langsung (hanya baca) untuk
          menyusun draf Statement Cost Control beserta ekspor Word dan PDF.
        </p>
        <div className="flex justify-center">
          <GoogleSignInButton onClick={onConnectWorkspace} loading={connectingWorkspace} />
        </div>
      </div>
    );
  }

  const inspectedResult = results[inspectStoreIdx] || results[0] || null;
  const visibleEvidenceTabs = ASPECT_OPTIONS.filter((o) => filters[o.key]);
  const diagnosticsCount =
    (storesResult?.copies.length || 0) +
    (storesResult?.duplicates.length || 0) +
    (storesResult?.skipped.length || 0);

  const successCount = results.filter((r) => r.success).length;
  const findingFileLabel = results.find((r) => r.findingFile)?.findingFile || '';

  return (
    <div className="space-y-5">
      {/* Top Bar Info + Folder Config Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg px-5 py-3.5">
        <div>
          <p className="text-sm font-semibold text-slate-900">
            Statement Cost Control Generator (Weekly &amp; Monthly)
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            Otomatis membaca 7 aspek (In/TITO, Waste, Process, Variance, Penyusutan, Kitchen SO,
            Finding) dan ekspor ke Word / PDF berkop surat.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleRefreshAll}
            disabled={loadingYears || loadingMonths || loadingStores || running}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loadingYears || loadingStores ? 'animate-spin' : ''}`}
            />
            Segarkan
          </button>
          <button
            type="button"
            onClick={() => setFolderSettingsOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
          >
            <FolderCog className="w-3.5 h-3.5" />
            Folder Root
            {folderSettingsOpen ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Collapsible Folder Root Settings */}
      {folderSettingsOpen && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Folder ID Data Analysis (Root)
              </label>
              <input
                type="text"
                value={draftDataRoot}
                onChange={(e) => setDraftDataRoot(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-800/20 focus:border-sky-800"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Folder ID Master Finding (Root)
              </label>
              <input
                type="text"
                value={draftFindingRoot}
                onChange={(e) => setDraftFindingRoot(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-800/20 focus:border-sky-800"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Folder ID Logo Kop Surat
              </label>
              <input
                type="text"
                value={draftLogoRoot}
                onChange={(e) => setDraftLogoRoot(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-800/20 focus:border-sky-800"
              />
            </div>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleResetFolderSettings}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Default
            </button>
            <button
              type="button"
              onClick={handleSaveFolderSettings}
              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-sky-900 rounded-md hover:bg-sky-950 cursor-pointer"
            >
              Terapkan &amp; Muat Ulang
            </button>
          </div>
        </div>
      )}

      {navError && (
        <div className="bg-red-50 border border-red-200 text-red-800 rounded-lg px-4 py-3 text-xs flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{navError}</span>
        </div>
      )}

      {/* 3-Column Control Card */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Step 1: Location & Store */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            1. Sumber Data Store
          </h3>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Tahun</label>
              <select
                value={selectedYearId}
                onChange={(e) => setSelectedYearId(e.target.value)}
                disabled={loadingYears || running}
                className="w-full px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:border-sky-800"
              >
                {years.length === 0 && <option value="">{loadingYears ? 'Memuat...' : 'Kosong'}</option>}
                {years.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Bulan</label>
              <select
                value={selectedMonthId}
                onChange={(e) => setSelectedMonthId(e.target.value)}
                disabled={loadingMonths || running || months.length === 0}
                className="w-full px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:border-sky-800"
              >
                {months.length === 0 && (
                  <option value="">{loadingMonths ? 'Memuat...' : 'Kosong'}</option>
                )}
                {months.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Store ({loadingStores ? 'memindai...' : `${stores.length} ditemukan`})
            </label>
            <select
              value={selectedStoreId}
              onChange={(e) => setSelectedStoreId(e.target.value)}
              disabled={loadingStores || running || stores.length === 0}
              className="w-full px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:border-sky-800"
            >
              {stores.length === 0 && (
                <option value="">{loadingStores ? 'Memindai folder...' : 'Tidak ada file Data Analysis'}</option>
              )}
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>

          {diagnosticsCount > 0 && storesResult && (
            <div className="pt-1 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowDiagnostics((v) => !v)}
                className="text-[11px] font-medium text-slate-500 hover:text-slate-800 inline-flex items-center gap-1 cursor-pointer"
              >
                Info pemindaian: {storesResult.copies.length} salinan, {storesResult.duplicates.length} duplikat, {storesResult.skipped.length} dilewati
                {showDiagnostics ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              </button>
              {showDiagnostics && (
                <div className="mt-2 p-2.5 bg-slate-50 border border-slate-200 rounded text-[11px] text-slate-600 space-y-1 max-h-32 overflow-y-auto">
                  {storesResult.copies.length > 0 && (
                    <p>
                      <strong>Salinan dilewati:</strong> {storesResult.copies.join(', ')}
                    </p>
                  )}
                  {storesResult.duplicates.length > 0 && (
                    <p>
                      <strong>Duplikat lama diabaikan:</strong> {storesResult.duplicates.join(', ')}
                    </p>
                  )}
                  {storesResult.skipped.length > 0 && (
                    <p>
                      <strong>Bukan Data Analysis:</strong> {storesResult.skipped.join(', ')}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Step 2: Period Selection */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            2. Periode Evaluasi
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-1.5">
            {PERIOD_PRESETS.map((p) => {
              const active = periodPreset === p.key;
              return (
                <button
                  key={p.key}
                  type="button"
                  disabled={running}
                  onClick={() => handleSelectPreset(p)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md border text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-sky-900 text-white border-sky-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  } ${p.key === 'month' ? 'col-span-2 sm:col-span-1 lg:col-span-2' : ''}`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Tgl Dari</label>
              <input
                type="number"
                min={1}
                max={31}
                value={startDay}
                disabled={running}
                onChange={(e) => handleManualDayChange('start', parseInt(e.target.value, 10))}
                className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:border-sky-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Sampai Tgl</label>
              <input
                type="number"
                min={1}
                max={31}
                value={endDay}
                disabled={running}
                onChange={(e) => handleManualDayChange('end', parseInt(e.target.value, 10))}
                className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:border-sky-800"
              />
            </div>
          </div>
        </div>

        {/* Step 3: Execute */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between space-y-3.5">
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              3. Eksekusi Statement
            </h3>
            <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-md px-3 py-2 space-y-0.5">
              <p>
                Mode Judul:{' '}
                <strong className="text-slate-900">
                  {periodMode === 'monthly' ? 'MONTHLY' : 'WEEKLY'} EVALUATION REPORT
                </strong>
              </p>
              <p>
                Periode: <strong className="text-slate-900">{periodLabel || '-'}</strong> (Tgl{' '}
                <span className="font-mono">{safeStart}–{safeEnd}</span>)
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <button
              type="button"
              onClick={handleGenerateSingle}
              disabled={!selectedStore || running}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-sky-900 hover:bg-sky-950 rounded-md disabled:opacity-50 transition-colors cursor-pointer"
            >
              {running && !isBatchMode ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Play className="w-4 h-4" />
              )}
              Generate Statement (1 Store)
            </button>

            {running && isBatchMode ? (
              <button
                type="button"
                onClick={() => {
                  cancelBatchRef.current = true;
                }}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-md cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" />
                Hentikan Batch
              </button>
            ) : (
              <button
                type="button"
                onClick={handleBatchClick}
                disabled={stores.length === 0 || running}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md disabled:opacity-50 transition-colors cursor-pointer"
              >
                Generate Semua Store ({stores.length} Store)
              </button>
            )}

            {confirmLargeBatch && !running && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-900 space-y-2">
                <p>
                  Proses batch akan membaca <strong>{stores.length} store</strong> sekaligus (4
                  paralel). Lanjutkan?
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={executeBatchAllStores}
                    className="px-3 py-1 bg-amber-700 text-white font-semibold rounded hover:bg-amber-800 cursor-pointer"
                  >
                    Ya, Lanjutkan
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmLargeBatch(false)}
                    className="px-3 py-1 bg-white border border-amber-300 text-amber-900 font-medium rounded hover:bg-amber-100 cursor-pointer"
                  >
                    Batal
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Live Progress Bar */}
      {running && (
        <div className="bg-white border border-slate-200 rounded-lg px-5 py-4 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-700 flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-900" />
              {progressText || 'Memproses data...'}
            </span>
            <span className="font-mono text-slate-500 tabular-nums">
              {progressDone} / {progressTotal}
            </span>
          </div>
          <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-sky-900 transition-all duration-300"
              style={{
                width: `${progressTotal > 0 ? Math.min(100, (progressDone / progressTotal) * 100) : 10}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Statement Draft + Filter + Export */}
      {results.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                {results.length === 1
                  ? `Draf Statement — ${results[0].storeName}`
                  : `Draf Statement Batch — ${successCount}/${results.length} Store Berhasil`}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Periode: {periodLabel}
                {findingFileLabel ? ` • Sumber Finding: ${findingFileLabel}` : ''}
                {results.length === 1 && results[0].elapsedSec !== undefined
                  ? ` • ${results[0].elapsedSec} dtk`
                  : ''}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <ClipboardCopy className="w-3.5 h-3.5" />}
                {copied ? 'Tersalin' : 'Salin'}
              </button>
              <button
                type="button"
                onClick={handleDownloadTxt}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                .TXT
              </button>
              <button
                type="button"
                onClick={handleDownloadWord}
                disabled={exportingWord}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-sky-900 bg-sky-50 border border-sky-200 rounded-md hover:bg-sky-100 disabled:opacity-50 cursor-pointer"
              >
                {exportingWord ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FileText className="w-3.5 h-3.5" />
                )}
                Export Word
              </button>
              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={exportingPdf}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-sky-900 rounded-md hover:bg-sky-950 disabled:opacity-50 cursor-pointer"
              >
                {exportingPdf ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FileDown className="w-3.5 h-3.5" />
                )}
                Export PDF
              </button>
            </div>
          </div>

          {exportError && (
            <div className="mx-5 mt-3 bg-red-50 border border-red-200 text-red-800 rounded-md px-3 py-2 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{exportError}</span>
            </div>
          )}

          {/* Aspect Filter Bar */}
          <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mr-1">
                  Preset Filter:
                </span>
                <button
                  type="button"
                  onClick={() => handleFilterPreset('all')}
                  className="px-2.5 py-1 text-xs font-medium bg-white border border-slate-200 rounded hover:bg-slate-100 text-slate-700 cursor-pointer"
                >
                  Semua
                </button>
                <button
                  type="button"
                  onClick={() => handleFilterPreset('varpen')}
                  className="px-2.5 py-1 text-xs font-medium bg-white border border-slate-200 rounded hover:bg-slate-100 text-slate-700 cursor-pointer"
                >
                  Hanya Variance + Penyusutan
                </button>
                <button
                  type="button"
                  onClick={() => handleFilterPreset('variance')}
                  className="px-2.5 py-1 text-xs font-medium bg-white border border-slate-200 rounded hover:bg-slate-100 text-slate-700 cursor-pointer"
                >
                  Hanya Variance
                </button>
                <button
                  type="button"
                  onClick={() => handleFilterPreset('penyusutan')}
                  className="px-2.5 py-1 text-xs font-medium bg-white border border-slate-200 rounded hover:bg-slate-100 text-slate-700 cursor-pointer"
                >
                  Hanya Penyusutan
                </button>
              </div>
              {isDirty && (
                <button
                  type="button"
                  onClick={() => applyFiltersNow(filters)}
                  className="text-xs font-medium text-amber-800 hover:underline cursor-pointer"
                >
                  Reset Editan Manual
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              {ASPECT_OPTIONS.map((opt) => (
                <label
                  key={opt.key}
                  className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer select-none"
                >
                  <input
                    type="checkbox"
                    checked={filters[opt.key]}
                    onChange={() => handleToggleAspect(opt.key)}
                    className="rounded border-slate-300 text-sky-900 focus:ring-sky-900"
                  />
                  <span>{opt.label}</span>
                </label>
              ))}
            </div>

            {pendingFilters && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-md flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
                <span>
                  Draf statement sudah diedit manual. Terapkan filter baru dan timpa editan manual?
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => applyFiltersNow(pendingFilters)}
                    className="px-3 py-1 bg-amber-700 text-white font-semibold rounded hover:bg-amber-800 cursor-pointer"
                  >
                    Ya, Timpa Draf
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingFilters(null)}
                    className="px-3 py-1 bg-white border border-amber-300 text-amber-900 font-medium rounded hover:bg-amber-100 cursor-pointer"
                  >
                    Batal
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Monospace Editable Textarea */}
          <div className="p-5">
            <textarea
              value={statementText}
              onChange={(e) => {
                setStatementText(e.target.value);
                setIsDirty(true);
              }}
              spellCheck={false}
              rows={20}
              className="w-full font-mono text-xs sm:text-[13px] leading-relaxed text-slate-900 bg-slate-50/70 border border-slate-200 rounded-lg p-4 focus:outline-none focus:ring-2 focus:ring-sky-900/15 focus:border-sky-800 resize-y"
            />
          </div>
        </div>
      )}

      {/* Batch Summary Table (when multiple stores) */}
      {results.length > 1 && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              Ringkasan Batch ({results.length} Store) — Klik baris untuk lihat tabel bukti
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Store</th>
                  <th className="px-3 py-2.5 font-semibold text-right">In/TITO</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Waste</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Process</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Variance</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Susut</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Kitchen</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Finding</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Est. Variance</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {results.map((r, idx) => {
                  const selected = idx === inspectStoreIdx;
                  return (
                    <tr
                      key={`${r.storeName}-${idx}`}
                      onClick={() => setInspectStoreIdx(idx)}
                      className={`cursor-pointer transition-colors ${
                        selected ? 'bg-sky-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="px-4 py-2.5 font-semibold text-slate-900">{r.storeName}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {r.counts?.inTito ?? '-'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {r.counts?.waste ?? '-'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {r.counts?.process ?? '-'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {r.counts?.variance ?? '-'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {r.counts?.penyusutan ?? '-'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {r.counts?.kitchen ?? '-'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {r.counts?.finding ?? '-'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-red-700 font-semibold">
                        {r.details ? srFormatRupiah(r.details.varianceTotals.totalLossRp) : '-'}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {r.success ? (
                          <span className="text-emerald-700 font-medium">
                            OK ({r.elapsedSec ?? 0}s)
                          </span>
                        ) : (
                          <span className="text-red-700 font-medium" title={r.error}>
                            Gagal
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 7-Tab Evidence Viewer */}
      {inspectedResult?.success && inspectedResult.details && visibleEvidenceTabs.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">
              Tabel Rincian Bukti — {inspectedResult.storeName}
            </h3>
            <span className="text-xs text-slate-500">
              Menampilkan aspek yang aktif pada filter statement
            </span>
          </div>

          <div className="border-b border-slate-200 bg-slate-50 px-4 flex overflow-x-auto gap-1">
            {visibleEvidenceTabs.map((tab) => {
              const count = inspectedResult.counts?.[tab.key] || 0;
              const active = activeEvidenceTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveEvidenceTab(tab.key)}
                  className={`px-3.5 py-2.5 text-xs font-semibold whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                    active
                      ? 'border-sky-900 text-sky-900 bg-white'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}{' '}
                  <span className="font-mono text-[11px] tabular-nums ml-1 text-slate-500">
                    ({count})
                  </span>
                </button>
              );
            })}
          </div>

          <div className="overflow-x-auto">
            {activeEvidenceTab === 'inTito' && (
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Tgl</th>
                    <th className="px-4 py-2.5 font-semibold">Kategori</th>
                    <th className="px-4 py-2.5 font-semibold">Source</th>
                    <th className="px-4 py-2.5 font-semibold">Item</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Qty</th>
                    <th className="px-4 py-2.5 font-semibold">Status</th>
                    <th className="px-4 py-2.5 font-semibold">Masalah</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Est. Nilai</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {inspectedResult.details.inTito.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-6 text-center text-slate-500">
                        Tidak ada temuan In, TITO pada periode ini.
                      </td>
                    </tr>
                  ) : (
                    inspectedResult.details.inTito.map((x, i) => (
                      <tr key={i} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-mono tabular-nums">{x.date}</td>
                        <td className="px-4 py-2.5">{x.kategori || '-'}</td>
                        <td className="px-4 py-2.5">{x.source || '-'}</td>
                        <td className="px-4 py-2.5 font-medium text-slate-900">{x.item}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {x.qty} {x.uom}
                        </td>
                        <td className="px-4 py-2.5 font-semibold text-amber-800">{x.status}</td>
                        <td className="px-4 py-2.5 text-slate-600">{x.issue}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-red-700 font-semibold">
                          {x.estValue > 0 ? srFormatRupiah(x.estValue) : '-'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}

            {activeEvidenceTab === 'waste' && (
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Tgl</th>
                    <th className="px-4 py-2.5 font-semibold">Kategori</th>
                    <th className="px-4 py-2.5 font-semibold">Item</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Qty</th>
                    <th className="px-4 py-2.5 font-semibold">Remark</th>
                    <th className="px-4 py-2.5 font-semibold">Status</th>
                    <th className="px-4 py-2.5 font-semibold">Masalah</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {inspectedResult.details.waste.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                        Tidak ada temuan Waste pada periode ini.
                      </td>
                    </tr>
                  ) : (
                    inspectedResult.details.waste.map((x, i) => (
                      <tr key={i} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-mono tabular-nums">{x.date}</td>
                        <td className="px-4 py-2.5">{x.kategori || '-'}</td>
                        <td className="px-4 py-2.5 font-medium text-slate-900">{x.item}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {x.qty} {x.uom}
                        </td>
                        <td className="px-4 py-2.5">{x.remark}</td>
                        <td className="px-4 py-2.5 font-semibold text-amber-800">{x.status}</td>
                        <td className="px-4 py-2.5 text-slate-600">{x.issue}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}

            {activeEvidenceTab === 'process' && (
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Tgl</th>
                    <th className="px-4 py-2.5 font-semibold">Kategori</th>
                    <th className="px-4 py-2.5 font-semibold">Item</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Qty Proses</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Qty Hasil</th>
                    <th className="px-4 py-2.5 font-semibold">Status</th>
                    <th className="px-4 py-2.5 font-semibold">Masalah</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {inspectedResult.details.process.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                        Tidak ada temuan Process - Management pada periode ini.
                      </td>
                    </tr>
                  ) : (
                    inspectedResult.details.process.map((x, i) => (
                      <tr key={i} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-mono tabular-nums">{x.date}</td>
                        <td className="px-4 py-2.5">{x.kategori || '-'}</td>
                        <td className="px-4 py-2.5 font-medium text-slate-900">{x.item}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {x.procQty} {x.uom}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {x.hasilQty} {x.uom2}
                        </td>
                        <td className="px-4 py-2.5 font-semibold text-amber-800">{x.status}</td>
                        <td className="px-4 py-2.5 text-slate-600">{x.issue}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}

            {activeEvidenceTab === 'variance' && (
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Kategori</th>
                    <th className="px-4 py-2.5 font-semibold">Item</th>
                    <th className="px-4 py-2.5 font-semibold">Temuan</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Total Selisih</th>
                    <th className="px-4 py-2.5 font-semibold">Harga COGS</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Estimasi Kerugian</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {inspectedResult.details.variance.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                        Tidak ada temuan Variance Usage pada periode ini.
                      </td>
                    </tr>
                  ) : (
                    inspectedResult.details.variance.map((x, i) => (
                      <tr key={i} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 text-slate-600">{x.category || '-'}</td>
                        <td className="px-4 py-2.5 font-medium text-slate-900">{x.item}</td>
                        <td className="px-4 py-2.5">
                          {x.redDays.length}x (Tgl: {x.redDays.join(', ')})
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {x.totalVariance.toFixed(2)} {x.uom}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600">{x.priceLabel}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-red-700">
                          {x.priceFound
                            ? x.uomWarning
                              ? x.uomWarning
                              : srFormatRupiah(x.totalLossRp)
                            : '-'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                {inspectedResult.details.variance.length > 0 && (
                  <tfoot className="bg-slate-50 border-t border-slate-200 font-semibold text-slate-800">
                    <tr>
                      <td colSpan={5} className="px-4 py-2 text-right">
                        Total Lebih Pakai (Overuse)
                      </td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums text-red-700">
                        {srFormatRupiah(inspectedResult.details.varianceTotals.overuseRp)}
                      </td>
                    </tr>
                    <tr>
                      <td colSpan={5} className="px-4 py-2 text-right">
                        Total Selisih Sistem (Underuse)
                      </td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-700">
                        {srFormatRupiah(inspectedResult.details.varianceTotals.underuseRp)}
                      </td>
                    </tr>
                    <tr className="bg-sky-50 text-sky-950 border-t border-sky-200">
                      <td colSpan={5} className="px-4 py-2.5 text-right">
                        TOTAL ESTIMASI KERUGIAN / SELISIH
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-red-700">
                        {srFormatRupiah(inspectedResult.details.varianceTotals.totalLossRp)}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            )}

            {activeEvidenceTab === 'penyusutan' && (
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Item Buah Potong</th>
                    <th className="px-4 py-2.5 font-semibold">Temuan</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Total Susut</th>
                    <th className="px-4 py-2.5 font-semibold">Harga COGS</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Estimasi Nilai</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {inspectedResult.details.penyusutan.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                        Tidak ada temuan Penyusutan pada periode ini.
                      </td>
                    </tr>
                  ) : (
                    inspectedResult.details.penyusutan.map((x, i) => (
                      <tr key={i} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-medium text-slate-900">{x.item}</td>
                        <td className="px-4 py-2.5">
                          {x.redDays.length}x (Tgl: {x.redDays.join(', ')})
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {x.totalShrinkageQty.toFixed(2)} {x.uom}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600">{x.priceLabel}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-red-700">
                          {x.priceFound
                            ? x.uomWarning
                              ? x.uomWarning
                              : srFormatRupiah(x.totalLossRp)
                            : '-'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                {inspectedResult.details.penyusutan.length > 0 && (
                  <tfoot className="bg-sky-50 border-t border-sky-200 font-semibold text-sky-950">
                    <tr>
                      <td colSpan={4} className="px-4 py-2.5 text-right">
                        TOTAL ESTIMASI NILAI PENYUSUTAN
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-red-700">
                        {srFormatRupiah(inspectedResult.details.penyusutanTotals.totalLossRp)}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            )}

            {activeEvidenceTab === 'kitchen' && (
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Tgl</th>
                    <th className="px-4 py-2.5 font-semibold">Item</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Ending Stock</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Usage</th>
                    <th className="px-4 py-2.5 font-semibold">Anomali</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {inspectedResult.details.kitchen.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                        Tidak ada anomali Kitchen Supplies pada periode ini.
                      </td>
                    </tr>
                  ) : (
                    inspectedResult.details.kitchen.map((x, i) => (
                      <tr key={i} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-mono tabular-nums">{x.date}</td>
                        <td className="px-4 py-2.5 font-medium text-slate-900">{x.item}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {x.endStock} {x.uom}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {x.usage} {x.uom}
                        </td>
                        <td className="px-4 py-2.5 text-red-700">{x.issue}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}

            {activeEvidenceTab === 'finding' && (
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Data Date</th>
                    <th className="px-4 py-2.5 font-semibold">Due Date</th>
                    <th className="px-4 py-2.5 font-semibold">Finding Sheet</th>
                    <th className="px-4 py-2.5 font-semibold">Klasifikasi</th>
                    <th className="px-4 py-2.5 font-semibold">Item</th>
                    <th className="px-4 py-2.5 font-semibold">Status</th>
                    <th className="px-4 py-2.5 font-semibold">Follow Up</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {inspectedResult.details.finding.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                        Tidak ada temuan Finding berstatus CLEAR - ADJUSTMENT maupun NOT CLEAR
                        pada periode ini.
                      </td>
                    </tr>
                  ) : (
                    inspectedResult.details.finding.map((x, i) => (
                      <tr key={i} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-mono tabular-nums">{x.date}</td>
                        <td className="px-4 py-2.5 font-mono tabular-nums">{x.dueDate}</td>
                        <td className="px-4 py-2.5">{x.sheet}</td>
                        <td className="px-4 py-2.5">{x.klasifikasi}</td>
                        <td className="px-4 py-2.5 font-medium text-slate-900">{x.item}</td>
                        <td className="px-4 py-2.5 font-semibold text-amber-800">{x.status}</td>
                        <td className="px-4 py-2.5 text-slate-600">{x.followUp || '-'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
