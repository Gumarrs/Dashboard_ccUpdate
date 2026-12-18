import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  ExternalLink,
  FolderCog,
  FolderOpen,
  Highlighter,
  ImagePlus,
  Link2,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Unlock,
  X,
} from 'lucide-react';
import {
  DEFAULT_DATA_ANALYSIS_ROOT_ID,
  DEFAULT_FINDING_ROOT_ID,
  DEFAULT_QUICK_ADJUST_DROPDOWNS,
  type ArfiActionResult,
  type ArfiAppOptions,
  type ArfiLockAction,
  type ArfiQuickAdjustDropdowns,
  type ArfiTabKey,
  type ArfiTargetMode,
  type ArfiTargetSheet,
} from '../lib/arfi/arfiConfig';
import {
  executeArfiAutoHighlight,
  executeArfiAutoLock,
  executeArfiAutoRecap,
  executeArfiAutoUpdateStatus,
  executeArfiQuickAdjust,
  fetchArfiAppOptions,
  fetchArfiQuickAdjustDropdowns,
  type ArfiProgressEvent,
} from '../lib/arfi/arfiWorkspaceApi';
import { WorkspaceAuthExpiredError } from '../lib/car/googleWorkspaceApi';
import { GoogleSignInButton } from './AuthGate';

interface ArfiModuleViewProps {
  workspaceToken: string | null;
  userEmail?: string | null;
  onConnectWorkspace: () => Promise<void>;
  connectingWorkspace: boolean;
  onTokenExpired: () => void;
  isActive?: boolean;
}

const DATA_ROOT_STORAGE_KEY = 'vericost_arfi_data_root_id';
const FINDING_ROOT_STORAGE_KEY = 'vericost_arfi_finding_root_id';

const ARFI_TABS: Array<{ key: ArfiTabKey; idx: string; label: string }> = [
  { key: 'RECAP', idx: '01', label: 'Auto Recap' },
  { key: 'FINDING', idx: '02', label: 'Auto Highlight' },
  { key: 'STATUS', idx: '03', label: 'Auto Update Status' },
  { key: 'LOCK', idx: '04', label: 'Auto Lock' },
  { key: 'ADJUST', idx: '05', label: 'Quick Adjust' },
];

function validateImgurUrl(raw: string): {
  valid: boolean;
  normalized: string;
  error?: string;
  isDirectImage: boolean;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, normalized: '', error: 'Link Imgur Evidence wajib diisi.', isDirectImage: false };
  }
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProto);
    const host = parsed.hostname.toLowerCase();
    const isImgurHost = host === 'imgur.com' || host.endsWith('.imgur.com');
    const hasPath = Boolean(parsed.pathname && parsed.pathname !== '/');
    if (!isImgurHost || !hasPath) {
      return {
        valid: false,
        normalized: withProto,
        error: 'Evidence harus berupa link Imgur yang valid (contoh: https://imgur.com/... atau https://i.imgur.com/...).',
        isDirectImage: false,
      };
    }
    const isDirectImage =
      host === 'i.imgur.com' && /\.(png|jpe?g|gif|webp)$/i.test(parsed.pathname);
    return { valid: true, normalized: parsed.toString(), isDirectImage };
  } catch {
    return {
      valid: false,
      normalized: withProto,
      error: 'Format URL tidak valid. Masukkan link Imgur seperti https://imgur.com/...',
      isDirectImage: false,
    };
  }
}

const MODE_OPTIONS: Array<{ value: ArfiTargetMode; title: string; desc: string }> = [
  {
    value: 'ALL',
    title: 'Semua',
    desc: 'Variance usage, penyusutan, dan kitchen supplies',
  },
  {
    value: 'BOTH',
    title: 'Penyusutan & Variance Usage',
    desc: 'Periksa keduanya sekaligus',
  },
  {
    value: 'PENYUSUTAN',
    title: 'Penyusutan',
    desc: 'Sheet Penyusutan',
  },
  {
    value: 'VARIANCE',
    title: 'Variance Usage',
    desc: 'Sheet Variance - Usage',
  },
  {
    value: 'KITCHEN',
    title: 'Kitchen Supplies - SO',
    desc: 'Sheet Kitchen Supplies - SO (usage minus)',
  },
];

interface PendingConfirmation {
  title: string;
  summary: string;
  details: string[];
  affectedItems?: string[];
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<void>;
}

/**
 * Pure React Google-Sheets-style searchable combobox (keyboard + multi-token filter, zero raw HTML).
 */
function SearchableCombo({
  id,
  value,
  onChange,
  options,
  placeholder,
}: {
  id: string;
  value: string;
  onChange: (val: string) => void;
  options: string[];
  placeholder: string;
}) {
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
        setActiveIdx(-1);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const filtered = useMemo(() => {
    const q = value.trim().toLowerCase();
    const isExact = options.some((o) => o.toLowerCase() === q);
    if (!q || isExact) return options.slice(0, 120);
    const tokens = q.split(/\s+/).filter(Boolean);
    return options
      .filter((opt) => {
        const low = opt.toLowerCase();
        return tokens.every((tk) => low.includes(tk));
      })
      .slice(0, 120);
  }, [options, value]);

  return (
    <div ref={wrapRef} className="relative">
      <div className="relative flex items-center">
        <input
          id={id}
          type="text"
          value={value}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
            setActiveIdx(-1);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setOpen(true);
              setActiveIdx((prev) => Math.min(filtered.length - 1, prev + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActiveIdx((prev) => Math.max(0, prev - 1));
            } else if (e.key === 'Enter' && open && activeIdx >= 0 && filtered[activeIdx]) {
              e.preventDefault();
              onChange(filtered[activeIdx]);
              setOpen(false);
              setActiveIdx(-1);
            } else if (e.key === 'Escape') {
              setOpen(false);
              setActiveIdx(-1);
            }
          }}
          placeholder={placeholder}
          autoComplete="off"
          className="w-full pl-3 pr-14 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-900/20 focus:border-sky-900"
        />
        <div className="absolute right-1.5 flex items-center gap-0.5">
          {value && (
            <button
              type="button"
              tabIndex={-1}
              onClick={() => {
                onChange('');
                setOpen(true);
              }}
              className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
              aria-label="Hapus pilihan"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            tabIndex={-1}
            onClick={() => setOpen((v) => !v)}
            className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
            aria-label="Tampilkan daftar pilihan"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {open && (
        <div
          role="listbox"
          className="absolute z-40 mt-1 w-full max-h-56 overflow-y-auto bg-white border border-slate-200 rounded-md shadow-lg py-1"
        >
          {filtered.length === 0 ? (
            <div className="px-3 py-2 text-xs text-slate-500 text-center">
              {options.length > 0 ? 'Tidak ada pilihan yang cocok' : 'Belum ada daftar dropdown'}
            </div>
          ) : (
            filtered.map((opt, idx) => {
              const selected = opt.toLowerCase() === value.trim().toLowerCase();
              return (
                <button
                  key={opt}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onChange(opt);
                    setOpen(false);
                    setActiveIdx(-1);
                  }}
                  className={`w-full text-left px-3 py-1.5 text-xs transition-colors cursor-pointer ${
                    idx === activeIdx
                      ? 'bg-sky-50 text-sky-900 font-semibold'
                      : selected
                      ? 'bg-slate-100 text-slate-900 font-semibold'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {opt}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

export function ArfiModuleView({
  workspaceToken,
  userEmail,
  onConnectWorkspace,
  connectingWorkspace,
  onTokenExpired,
  isActive = true,
}: ArfiModuleViewProps) {
  const [activeTab, setActiveTab] = useState<ArfiTabKey>('RECAP');

  // Folder IDs config
  const [dataRootId, setDataRootId] = useState<string>(() => {
    try {
      return localStorage.getItem(DATA_ROOT_STORAGE_KEY) || DEFAULT_DATA_ANALYSIS_ROOT_ID;
    } catch {
      return DEFAULT_DATA_ANALYSIS_ROOT_ID;
    }
  });
  const [findingRootId, setFindingRootId] = useState<string>(() => {
    try {
      return localStorage.getItem(FINDING_ROOT_STORAGE_KEY) || DEFAULT_FINDING_ROOT_ID;
    } catch {
      return DEFAULT_FINDING_ROOT_ID;
    }
  });
  const [folderSettingsOpen, setFolderSettingsOpen] = useState(false);
  const [dataRootDraft, setDataRootDraft] = useState(dataRootId);
  const [findingRootDraft, setFindingRootDraft] = useState(findingRootId);

  // Loaded options state
  const [options, setOptions] = useState<ArfiAppOptions | null>(null);
  const [loadingOptions, setLoadingOptions] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  // Controls for Tabs 1-4
  const [targetMode, setTargetMode] = useState<ArfiTargetMode>('ALL');
  const [targetSheet, setTargetSheet] = useState<ArfiTargetSheet>('AUTO');
  const [lockAction, setLockAction] = useState<ArfiLockAction>('LOCK');
  const [startDay, setStartDay] = useState<number>(1);
  const [endDay, setEndDay] = useState<number>(1);
  const [storeSearch, setStoreSearch] = useState('');
  const [selectedStoreNames, setSelectedStoreNames] = useState<Record<string, boolean>>({});
  const [selectedLockSheets, setSelectedLockSheets] = useState<Record<string, boolean>>({});
  const [showUnmatched, setShowUnmatched] = useState(false);

  // Quick Adjust (Tab 5) state
  const [qaDropdowns, setQaDropdowns] = useState<ArfiQuickAdjustDropdowns>(
    DEFAULT_QUICK_ADJUST_DROPDOWNS
  );
  const [adjStore, setAdjStore] = useState('');
  const [adjTargetSheet, setAdjTargetSheet] = useState<ArfiTargetSheet>('AUTO');
  const [adjDataDate, setAdjDataDate] = useState<string>(() =>
    String(Math.max(1, new Date().getDate() - 1))
  );
  const [adjDateConfirm, setAdjDateConfirm] = useState<string>(() =>
    String(new Date().getDate())
  );
  const [adjFindingSheet, setAdjFindingSheet] = useState('Process - Management');
  const [adjKlasifikasi, setAdjKlasifikasi] = useState('');
  const [adjItem, setAdjItem] = useState('');
  const [adjStatus, setAdjStatus] = useState('Clear');
  const [adjFollowUp, setAdjFollowUp] = useState('Adjusment');
  const [adjImgurUrl, setAdjImgurUrl] = useState('');
  const [adjImgPreviewFailed, setAdjImgPreviewFailed] = useState(false);
  const [uploadingImgur, setUploadingImgur] = useState(false);
  const [imgurUploadError, setImgurUploadError] = useState<string | null>(null);
  const [adjMarkStore, setAdjMarkStore] = useState(false);
  const imgurFileInputRef = useRef<HTMLInputElement>(null);

  // Execution, confirmation & result modal state
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmation | null>(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<ArfiProgressEvent | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<ArfiActionResult | null>(null);
  const [resultModalOpen, setResultModalOpen] = useState(false);

  const reqSeqRef = useRef(0);

  const handleWorkspaceErr = useCallback(
    (err: unknown, fallback: string): string => {
      if (err instanceof WorkspaceAuthExpiredError) {
        setAuthNotice(err.message);
        onTokenExpired();
        return err.message;
      }
      return err instanceof Error ? err.message : fallback;
    },
    [onTokenExpired]
  );

  const loadPeriodOptions = useCallback(
    async (reqYear?: string, reqMonth?: number) => {
      if (!workspaceToken) return;
      const seq = ++reqSeqRef.current;
      setLoadingOptions(true);
      setLoadError(null);
      setActionError(null);
      setAuthNotice(null);

      try {
        const res = await fetchArfiAppOptions(
          workspaceToken,
          { dataAnalysisRootId: dataRootId, findingRootId },
          reqYear,
          reqMonth
        );
        if (seq !== reqSeqRef.current) return;

        setOptions(res);
        setSelectedStoreNames({});

        // Update default date range based on selected period
        const yNum = Number(res.selectedYear);
        const mNum = Number(res.selectedMonth);
        const maxD = new Date(yNum, mNum, 0).getDate();
        const now = new Date();
        const isCurrent = yNum === now.getFullYear() && mNum === now.getMonth() + 1;
        if (isCurrent) {
          const yest = Math.max(1, now.getDate() - 1);
          setStartDay(yest);
          setEndDay(yest);
        } else {
          setStartDay(1);
          setEndDay(maxD);
        }

        // Preserve any still-available selected lock sheets
        setSelectedLockSheets((prev) => {
          const next: Record<string, boolean> = {};
          res.availableSheets.forEach((sh) => {
            if (prev[sh]) next[sh] = true;
          });
          return next;
        });

        // Load Quick Adjust dropdowns in background when Finding file exists
        if (res.findingFileId) {
          fetchArfiQuickAdjustDropdowns(workspaceToken, res.findingFileId)
            .then((dd) => {
              if (seq !== reqSeqRef.current) return;
              setQaDropdowns(dd);
              setAdjKlasifikasi((cur) => {
                if (cur && dd.klasifikasiList.includes(cur)) return cur;
                return (
                  dd.klasifikasiList.find((v) => v.toLowerCase().includes('uom')) ||
                  dd.klasifikasiList[0] ||
                  ''
                );
              });
              setAdjFindingSheet((cur) => {
                if (cur && dd.findingSheetList.includes(cur)) return cur;
                return dd.findingSheetList.includes('Process - Management')
                  ? 'Process - Management'
                  : dd.findingSheetList[0] || 'Process - Management';
              });
              setAdjFollowUp((cur) => {
                if (cur && dd.followUpList.includes(cur)) return cur;
                return dd.followUpList.includes('Adjusment')
                  ? 'Adjusment'
                  : dd.followUpList[0] || 'Adjusment';
              });
            })
            .catch(() => {
              // fallback defaults already set
            });
        } else {
          setQaDropdowns(DEFAULT_QUICK_ADJUST_DROPDOWNS);
        }
      } catch (err) {
        if (seq !== reqSeqRef.current) return;
        setLoadError(handleWorkspaceErr(err, 'Gagal memuat daftar periode & store dari Google Drive.'));
      } finally {
        if (seq === reqSeqRef.current) setLoadingOptions(false);
      }
    },
    [workspaceToken, dataRootId, findingRootId, handleWorkspaceErr]
  );

  useEffect(() => {
    if (workspaceToken) {
      loadPeriodOptions();
    }
  }, [workspaceToken, loadPeriodOptions]);

  const uploadScreenshotToImgur = useCallback(async (base64DataUrl: string) => {
    setUploadingImgur(true);
    setImgurUploadError(null);
    try {
      const res = await fetch('/api/imgur/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: base64DataUrl }),
      });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        throw new Error(data.error || `Gagal mengunggah ke Imgur (HTTP ${res.status}).`);
      }
      setAdjImgurUrl(data.url);
      setAdjImgPreviewFailed(false);
    } catch (err) {
      setImgurUploadError(err instanceof Error ? err.message : 'Gagal mengunggah gambar ke Imgur.');
    } finally {
      setUploadingImgur(false);
    }
  }, []);

  // Global Ctrl+V image paste handler while Quick Adjust tab is active
  useEffect(() => {
    if (!isActive || activeTab !== 'ADJUST') return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i += 1) {
        if (items[i].type.includes('image')) {
          const file = items[i].getAsFile();
          if (!file) continue;
          const reader = new FileReader();
          reader.onload = (ev) => {
            if (typeof ev.target?.result === 'string') {
              void uploadScreenshotToImgur(ev.target.result);
            }
          };
          reader.readAsDataURL(file);
          e.preventDefault();
          break;
        }
      }
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [isActive, activeTab, uploadScreenshotToImgur]);

  function handleSaveFolderIds() {
    const clean = (raw: string, fallback: string) => {
      const t = raw.trim();
      if (!t) return fallback;
      const m = t.match(/folders\/([-\w]{20,})/);
      return m ? m[1] : t;
    };
    const nextData = clean(dataRootDraft, DEFAULT_DATA_ANALYSIS_ROOT_ID);
    const nextFinding = clean(findingRootDraft, DEFAULT_FINDING_ROOT_ID);
    setDataRootId(nextData);
    setFindingRootId(nextFinding);
    setDataRootDraft(nextData);
    setFindingRootDraft(nextFinding);
    try {
      localStorage.setItem(DATA_ROOT_STORAGE_KEY, nextData);
      localStorage.setItem(FINDING_ROOT_STORAGE_KEY, nextFinding);
    } catch {
      // ignore
    }
    setFolderSettingsOpen(false);
  }

  function handleResetFolderIds() {
    setDataRootId(DEFAULT_DATA_ANALYSIS_ROOT_ID);
    setFindingRootId(DEFAULT_FINDING_ROOT_ID);
    setDataRootDraft(DEFAULT_DATA_ANALYSIS_ROOT_ID);
    setFindingRootDraft(DEFAULT_FINDING_ROOT_ID);
    try {
      localStorage.removeItem(DATA_ROOT_STORAGE_KEY);
      localStorage.removeItem(FINDING_ROOT_STORAGE_KEY);
    } catch {
      // ignore
    }
    setFolderSettingsOpen(false);
  }

  const allStores = options?.stores || [];
  const daysInSelectedMonth = useMemo(() => {
    if (!options) return 31;
    return new Date(Number(options.selectedYear), Number(options.selectedMonth), 0).getDate();
  }, [options]);

  const isCurrentPeriod = useMemo(() => {
    if (!options) return false;
    const now = new Date();
    return (
      Number(options.selectedYear) === now.getFullYear() &&
      Number(options.selectedMonth) === now.getMonth() + 1
    );
  }, [options]);

  const r1Count = useMemo(
    () => allStores.filter((s) => s.region === 'REGION 1').length,
    [allStores]
  );
  const r2Count = useMemo(
    () => allStores.filter((s) => s.region === 'REGION 2').length,
    [allStores]
  );

  const visibleStores = useMemo(() => {
    const q = storeSearch.trim().toUpperCase();
    if (!q) return allStores;
    return allStores.filter((s) => s.name.toUpperCase().includes(q));
  }, [allStores, storeSearch]);

  const selectedStores = useMemo(
    () => allStores.filter((s) => selectedStoreNames[s.name]),
    [allStores, selectedStoreNames]
  );

  const selectedSheetsList = useMemo(
    () => (options?.availableSheets || []).filter((sh) => selectedLockSheets[sh]),
    [options, selectedLockSheets]
  );

  const selectedNoRegionCount = useMemo(
    () => selectedStores.filter((s) => !s.region).length,
    [selectedStores]
  );

  const matchedAdjStore = useMemo(() => {
    const clean = adjStore.trim().toUpperCase();
    if (!clean) return undefined;
    return allStores.find((s) => s.name.toUpperCase() === clean);
  }, [allStores, adjStore]);

  function selectStoresByFilter(mode: 'ALL' | 'REGION 1' | 'REGION 2' | 'NONE') {
    const next: Record<string, boolean> = {};
    if (mode !== 'NONE') {
      allStores.forEach((s) => {
        if (mode === 'ALL' || s.region === mode) next[s.name] = true;
      });
    }
    setSelectedStoreNames(next);
  }

  function toggleStore(name: string) {
    setSelectedStoreNames((prev) => {
      const next = { ...prev };
      if (next[name]) delete next[name];
      else next[name] = true;
      return next;
    });
  }

  function toggleLockSheet(sheetName: string) {
    setSelectedLockSheets((prev) => {
      const next = { ...prev };
      if (next[sheetName]) delete next[sheetName];
      else next[sheetName] = true;
      return next;
    });
  }

  function setAllLockSheets(checked: boolean) {
    const next: Record<string, boolean> = {};
    if (checked && options) {
      options.availableSheets.forEach((sh) => {
        next[sh] = true;
      });
    }
    setSelectedLockSheets(next);
  }

  function validateDateRange(): boolean {
    if (
      Number.isNaN(startDay) ||
      Number.isNaN(endDay) ||
      startDay < 1 ||
      endDay > daysInSelectedMonth ||
      startDay > endDay
    ) {
      setActionError(
        `Rentang tanggal tidak valid. Bulan terpilih memiliki ${daysInSelectedMonth} hari.`
      );
      return false;
    }
    return true;
  }

  async function runConfirmedTask(task: () => Promise<ArfiActionResult>) {
    setPendingConfirm(null);
    setRunning(true);
    setActionError(null);
    setProgress(null);
    try {
      const res = await task();
      setLastResult(res);
      setResultModalOpen(true);
    } catch (err) {
      setActionError(handleWorkspaceErr(err, 'Gagal menjalankan operasi ARFI.'));
    } finally {
      setRunning(false);
      setProgress(null);
    }
  }

  // Trigger Confirmation Modal for Tabs 1–4
  function requestTabAction() {
    if (!workspaceToken || !options || running) return;
    setActionError(null);

    if (selectedStores.length === 0) {
      setActionError('Pilih minimal 1 store terlebih dahulu.');
      return;
    }
    if (!validateDateRange()) return;

    const monthName =
      options.months.find((m) => m.value === options.selectedMonth)?.name ||
      String(options.selectedMonth);
    const dateSpanLabel = startDay === endDay ? `Tanggal ${startDay}` : `Tanggal ${startDay}–${endDay}`;
    const storeNames = selectedStores.map((s) => s.name);

    if (activeTab === 'RECAP') {
      if (!options.findingFileId) {
        setActionError('File Finding bulanan belum ditemukan untuk periode ini.');
        return;
      }
      setPendingConfirm({
        title: 'Konfirmasi Auto Recap ke Master Finding',
        summary: `Menulis temuan baru ke "${options.findingFileName}" dari ${selectedStores.length} store (${dateSpanLabel}, ${monthName} ${options.selectedYear}).`,
        details: [
          `Mode pemeriksaan: ${MODE_OPTIONS.find((m) => m.value === targetMode)?.title || targetMode}`,
          `Sheet tujuan: ${targetSheet === 'AUTO' ? 'Otomatis (REGION 1 / REGION 2 sesuai STORE HANDLE)' : targetSheet}`,
          'Baris duplikat otomatis dilewati; baris kosong yatim di bagian bawah dibersihkan.',
        ],
        affectedItems: storeNames,
        confirmLabel: 'Konfirmasi & Tulis Finding',
        onConfirm: () =>
          runConfirmedTask(() =>
            executeArfiAutoRecap(workspaceToken, {
              year: options.selectedYear,
              month: options.selectedMonth,
              findingFileId: options.findingFileId,
              findingFileName: options.findingFileName,
              stores: selectedStores,
              startDay,
              endDay,
              targetMode,
              targetSheet,
              onProgress: setProgress,
            })
          ),
      });
    } else if (activeTab === 'FINDING') {
      setPendingConfirm({
        title: 'Konfirmasi Auto Highlight (#ea4335)',
        summary: `Mewarnai sel temuan merah (#ea4335) langsung pada ${selectedStores.length} file Data Analysis store (${dateSpanLabel}, ${monthName} ${options.selectedYear}).`,
        details: [
          `Mode pemeriksaan: ${MODE_OPTIONS.find((m) => m.value === targetMode)?.title || targetMode}`,
          'Target warna: Variance (QTY), Penyusutan (QTY & %), Kitchen SO (USAGE minus).',
          'File berformat .xlsx otomatis dilewati dengan catatan peringatan.',
        ],
        affectedItems: storeNames,
        confirmLabel: 'Konfirmasi & Highlight Sel',
        onConfirm: () =>
          runConfirmedTask(() =>
            executeArfiAutoHighlight(workspaceToken, {
              year: options.selectedYear,
              month: options.selectedMonth,
              stores: selectedStores,
              startDay,
              endDay,
              targetMode,
              onProgress: setProgress,
            })
          ),
      });
    } else if (activeTab === 'STATUS') {
      if (!options.findingFileId) {
        setActionError('File Finding bulanan belum ditemukan untuk periode ini.');
        return;
      }
      setPendingConfirm({
        title: 'Konfirmasi Auto Update Status Finding',
        summary: `Memeriksa ulang baris berstatus On Progress / Not Clear pada "${options.findingFileName}" dan memperbarui kolom STATUS & FOLLOW UP untuk ${selectedStores.length} store (${dateSpanLabel}).`,
        details: [
          'Masih masuk threshold -> Not Clear.',
          'Sudah bersih sebelum/pada due date -> Clear + On Time.',
          'Sudah bersih setelah due date -> Clear + Over Due.',
          'Highlight merah #ea4335 pada file Data Analysis store juga dipertahankan (termasuk membersihkan Conditional Formatting putih yang menimpa).',
        ],
        affectedItems: storeNames,
        confirmLabel: 'Konfirmasi & Update Status',
        onConfirm: () =>
          runConfirmedTask(() =>
            executeArfiAutoUpdateStatus(workspaceToken, {
              year: options.selectedYear,
              month: options.selectedMonth,
              findingFileId: options.findingFileId,
              findingFileName: options.findingFileName,
              stores: selectedStores,
              startDay,
              endDay,
              targetMode,
              onProgress: setProgress,
            })
          ),
      });
    } else if (activeTab === 'LOCK') {
      if (selectedSheetsList.length === 0) {
        setActionError('Pilih minimal 1 sheet Data Analysis terlebih dahulu.');
        return;
      }
      const isLock = lockAction === 'LOCK';
      setPendingConfirm({
        title: isLock ? 'Konfirmasi Kunci Rentang Tanggal' : 'Konfirmasi Buka Kunci ARFI',
        summary: `${isLock ? 'Mengunci' : 'Membuka kunci ARFI pada'} ${dateSpanLabel} di ${selectedSheetsList.length} sheet pada ${selectedStores.length} file store (${monthName} ${options.selectedYear}).`,
        details: [
          `Sheet target: ${selectedSheetsList.join(', ')}`,
          isLock
            ? `Hanya akun Anda (${userEmail || 'Owner'}) yang diizinkan mengedit sel terkunci.`
            : 'Hanya proteksi dengan awalan ARFI_LOCK pada tanggal terpilih yang akan dihapus.',
        ],
        affectedItems: storeNames,
        confirmLabel: isLock ? 'Konfirmasi & Kunci Sheet' : 'Konfirmasi & Buka Kunci',
        danger: !isLock,
        onConfirm: () =>
          runConfirmedTask(() =>
            executeArfiAutoLock(workspaceToken, {
              year: options.selectedYear,
              month: options.selectedMonth,
              stores: selectedStores,
              sheetNames: selectedSheetsList,
              startDay,
              endDay,
              lockAction,
              userEmail,
              onProgress: setProgress,
            })
          ),
      });
    }
  }

  // Trigger Confirmation Modal for Tab 5 (Quick Adjust)
  function requestQuickAdjust() {
    if (!workspaceToken || !options || running) return;
    setActionError(null);

    const storeVal = adjStore.trim().toUpperCase();
    const dDate = parseInt(adjDataDate, 10);
    const dConfirm = parseInt(adjDateConfirm, 10) || new Date().getDate();
    const sheetVal = adjFindingSheet.trim();
    const klasVal = adjKlasifikasi.trim();
    const itemVal = adjItem.trim();

    if (!options.findingFileId) {
      setActionError('File Finding bulanan belum ditemukan untuk periode ini.');
      return;
    }
    if (!storeVal) {
      setActionError('Nama Store wajib diisi.');
      return;
    }
    if (Number.isNaN(dDate) || dDate < 1 || dDate > daysInSelectedMonth) {
      setActionError(`Data Date harus antara 1 s.d. ${daysInSelectedMonth}.`);
      return;
    }
    if (!sheetVal) {
      setActionError('Finding Sheet wajib diisi.');
      return;
    }
    if (!klasVal) {
      setActionError('Klasifikasi wajib dipilih.');
      return;
    }
    if (!itemVal) {
      setActionError('Nama Item wajib diisi.');
      return;
    }

    const imgurCheck = validateImgurUrl(adjImgurUrl);
    if (!imgurCheck.valid) {
      setActionError(imgurCheck.error || 'Link Imgur Evidence tidak valid.');
      return;
    }

    const regionLabel =
      adjTargetSheet !== 'AUTO'
        ? adjTargetSheet
        : matchedAdjStore?.region || 'Otomatis sesuai STORE HANDLE';

    const details = [
      `Store: ${storeVal} (${regionLabel})`,
      `Tgl Data: ${dDate} · Tgl Konfirmasi: ${dConfirm}`,
      `Sheet & Klasifikasi: ${sheetVal} — ${klasVal}`,
      `Item: ${itemVal} (${adjStatus} / ${adjFollowUp})`,
      `Evidence Link Imgur: ${imgurCheck.normalized} (ditulis ke kolom J)`,
    ];
    if (adjMarkStore) {
      details.push('Baris terkait di file Data Analysis store juga akan ditandai ADJUST BY CC (oranye #ff9900).');
    }

    setPendingConfirm({
      title: 'Konfirmasi Kirim Quick Adjust',
      summary: `Menambahkan 1 baris finding adjust baru ke "${options.findingFileName}".`,
      details,
      confirmLabel: 'Konfirmasi & Kirim',
      onConfirm: () =>
        runConfirmedTask(async () => {
          const res = await executeArfiQuickAdjust(workspaceToken, {
            year: options.selectedYear,
            month: options.selectedMonth,
            findingFileId: options.findingFileId,
            findingFileName: options.findingFileName,
            storeName: storeVal,
            storeEntry: matchedAdjStore,
            dataDate: dDate,
            dateConfirm: dConfirm,
            findingSheet: sheetVal,
            klasifikasi: klasVal,
            item: itemVal,
            status: adjStatus,
            followUp: adjFollowUp,
            targetSheet: adjTargetSheet,
            evidenceUrl: imgurCheck.normalized,
            autoMarkStoreSheet: adjMarkStore,
          });
          setAdjImgurUrl('');
          setAdjImgPreviewFailed(false);
          setAdjItem('');
          return res;
        }),
    });
  }

  async function handlePasteImgurFromClipboard() {
    setActionError(null);
    setImgurUploadError(null);
    try {
      const clipText = await navigator.clipboard.readText();
      if (clipText && clipText.trim()) {
        setAdjImgurUrl(clipText.trim());
        setAdjImgPreviewFailed(false);
      } else {
        setActionError('Clipboard kosong. Salin link Imgur terlebih dahulu lalu klik Tempel.');
      }
    } catch {
      setActionError('Browser memblokir akses clipboard otomatis. Tempel langsung dengan Ctrl + V di kolom Link Imgur.');
    }
  }

  function handleImgurFileSelect(file: File | null | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      if (typeof ev.target?.result === 'string') {
        void uploadScreenshotToImgur(ev.target.result);
      }
    };
    reader.readAsDataURL(file);
  }

  const noticeMessage = useMemo(() => {
    if (!options) return '';
    return activeTab === 'RECAP' || activeTab === 'STATUS' || activeTab === 'ADJUST'
      ? options.warning
      : options.dataWarning;
  }, [options, activeTab]);

  // Signed-out / token-expired connect state
  if (!workspaceToken) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-6 sm:p-8 max-w-2xl">
        <div className="flex items-start gap-3 mb-4">
          <FolderOpen className="w-5 h-5 text-sky-900 shrink-0 mt-0.5" />
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Hubungkan Google Drive &amp; Google Sheets untuk ARFI
            </h2>
            <p className="text-sm text-slate-600 mt-1 leading-relaxed">
              Modul ARFI (Auto Recap Findings Identification) membaca folder Data Analysis store dan
              memperbarui file Master Finding (Region 1 &amp; Region 2), highlight temuan, status,
              kunci tanggal, serta unggah bukti Quick Adjust dengan konfirmasi di setiap aksi.
            </p>
          </div>
        </div>

        {authNotice && (
          <div className="mb-5 p-3 bg-amber-50 border border-amber-200 rounded-md flex items-start gap-2 text-xs text-amber-900">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{authNotice}</span>
          </div>
        )}

        <div className="max-w-xs">
          <GoogleSignInButton
            onClick={onConnectWorkspace}
            loading={connectingWorkspace}
            label="Hubungkan Google Drive & Sheets"
          />
        </div>
      </div>
    );
  }

  const primaryActionLabel =
    activeTab === 'FINDING'
      ? 'Highlight Temuan'
      : activeTab === 'STATUS'
      ? 'Update Status'
      : activeTab === 'LOCK'
      ? lockAction === 'LOCK'
        ? 'Kunci Sheet'
        : 'Buka Kunci'
      : 'Tulis Finding';

  const primaryActionDisabled =
    running ||
    loadingOptions ||
    !options ||
    selectedStores.length === 0 ||
    (activeTab === 'LOCK' && selectedSheetsList.length === 0) ||
    ((activeTab === 'RECAP' || activeTab === 'STATUS') && !options.findingFileId);

  return (
    <div className="space-y-6">
      {/* Top Sub-Tab & Period Control Card */}
      <section className="bg-white border border-slate-200 rounded-lg p-4 sm:p-5">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          {/* 5 ARFI Tabs */}
          <div className="inline-flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-md self-start">
            {ARFI_TABS.map((tab) => {
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  disabled={running}
                  onClick={() => {
                    setActiveTab(tab.key);
                    setActionError(null);
                  }}
                  className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                    active
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span className="font-mono text-[11px] text-slate-400 mr-1">{tab.idx}</span>
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Year, Month, Refresh & Folder Config */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5">
              <label htmlFor="arfi-year" className="text-xs font-medium text-slate-600">
                Tahun
              </label>
              <select
                id="arfi-year"
                value={options?.selectedYear || ''}
                onChange={(e) => loadPeriodOptions(e.target.value, options?.selectedMonth)}
                disabled={loadingOptions || running || !options?.years.length}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-sky-900 disabled:bg-slate-100"
              >
                {!options?.years.length ? (
                  <option value="">{loadingOptions ? 'Memuat...' : 'Kosong'}</option>
                ) : (
                  options.years.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <label htmlFor="arfi-month" className="text-xs font-medium text-slate-600">
                Bulan
              </label>
              <select
                id="arfi-month"
                value={options?.selectedMonth || ''}
                onChange={(e) =>
                  loadPeriodOptions(options?.selectedYear, Number(e.target.value))
                }
                disabled={loadingOptions || running || !options}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-sky-900 disabled:bg-slate-100"
              >
                {!options ? (
                  <option value="">Memuat...</option>
                ) : (
                  options.months.map((m) => {
                    let suffix = '';
                    if (!m.hasData && !m.hasFinding) suffix = ' (belum ada)';
                    else if (!m.hasData) suffix = ' (data belum ada)';
                    else if (!m.hasFinding) suffix = ' (file Finding belum ada)';
                    return (
                      <option key={m.value} value={m.value}>
                        {m.name}
                        {suffix}
                      </option>
                    );
                  })
                )}
              </select>
            </div>

            <button
              type="button"
              onClick={() => loadPeriodOptions(options?.selectedYear, options?.selectedMonth)}
              disabled={loadingOptions || running}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingOptions ? 'animate-spin' : ''}`} />
              Segarkan
            </button>

            <button
              type="button"
              onClick={() => {
                setDataRootDraft(dataRootId);
                setFindingRootDraft(findingRootId);
                setFolderSettingsOpen((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer"
            >
              <FolderCog className="w-3.5 h-3.5" />
              Folder Root
            </button>
          </div>
        </div>

        {/* Period Status Metadata Line */}
        <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <div>
            {loadingOptions ? (
              <span className="inline-flex items-center gap-1.5 text-slate-500">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Membaca folder Data Analysis &amp; Master Finding...
              </span>
            ) : options ? (
              <span>
                <strong className="font-mono text-slate-900 tabular-nums">
                  {options.stores.length}
                </strong>{' '}
                file store ditemukan · Master Finding:{' '}
                {options.findingFileId ? (
                  <a
                    href={`https://docs.google.com/spreadsheets/d/${options.findingFileId}/edit`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-sky-900 hover:underline"
                  >
                    {options.findingFileName}
                    <ExternalLink className="w-3 h-3" />
                  </a>
                ) : (
                  <span className="text-amber-800 font-medium">Belum tersedia</span>
                )}
              </span>
            ) : (
              <span>Memuat periode ARFI...</span>
            )}
          </div>
          {lastResult && !running && (
            <button
              type="button"
              onClick={() => setResultModalOpen(true)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 hover:text-emerald-950 cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Lihat hasil terakhir
            </button>
          )}
        </div>

        {/* Collapsible Root Folder Settings */}
        {folderSettingsOpen && (
          <div className="mt-3 pt-3 border-t border-slate-200 bg-slate-50 p-3.5 rounded-md space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Data Analysis Root Folder ID / URL
                </label>
                <input
                  type="text"
                  value={dataRootDraft}
                  onChange={(e) => setDataRootDraft(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Master Finding Root Folder ID / URL
                </label>
                <input
                  type="text"
                  value={findingRootDraft}
                  onChange={(e) => setFindingRootDraft(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md"
                />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSaveFolderIds}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-sky-900 hover:bg-sky-800 rounded-md cursor-pointer"
              >
                Simpan Folder
              </button>
              <button
                type="button"
                onClick={handleResetFolderIds}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
              >
                Reset Default
              </button>
            </div>
          </div>
        )}

        {noticeMessage && !loadError && (
          <div className="mt-3 p-3 bg-amber-50 border border-amber-200 rounded-md flex items-start gap-2 text-xs text-amber-900">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{noticeMessage}</span>
          </div>
        )}

        {(loadError || actionError) && (
          <div className="mt-3 p-3 bg-red-50 border border-red-200 rounded-md flex flex-wrap items-start justify-between gap-2 text-xs text-red-800">
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{loadError || actionError}</span>
            </div>
            {/403|permission|izin/i.test(loadError || actionError || '') && (
              <button
                type="button"
                onClick={onConnectWorkspace}
                disabled={connectingWorkspace}
                className="shrink-0 px-3 py-1.5 text-xs font-semibold text-red-900 bg-white border border-red-300 hover:bg-red-100 rounded-md cursor-pointer disabled:opacity-50"
              >
                {connectingWorkspace ? 'Menghubungkan...' : 'Hubungkan Ulang & Cek Izin'}
              </button>
            )}
          </div>
        )}
      </section>

      {/* Live Execution Progress Bar */}
      {running && (
        <section className="bg-white border border-sky-200 rounded-lg p-4">
          <div className="flex items-center justify-between text-xs mb-2">
            <span className="inline-flex items-center gap-2 font-semibold text-sky-950">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-800" />
              {progress?.label
                ? `Memproses: ${progress.label}`
                : 'Sedang memproses ke Google Sheets & Drive...'}
            </span>
            {progress && progress.total > 0 && (
              <span className="font-mono font-semibold text-slate-800 tabular-nums">
                {progress.done} / {progress.total}
              </span>
            )}
          </div>
          <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-sky-900 transition-all duration-200"
              style={{
                width:
                  progress && progress.total > 0
                    ? `${Math.min(100, Math.round((progress.done / progress.total) * 100))}%`
                    : '35%',
              }}
            />
          </div>
        </section>
      )}

      {/* Main 2-Column Content */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN: Configuration Controls */}
        <div className="lg:col-span-4 space-y-4">
          {/* Tabs 1-3: Target Mode Selector */}
          {(activeTab === 'RECAP' || activeTab === 'FINDING' || activeTab === 'STATUS') && (
            <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Jenis Pemeriksaan</h3>
                <p className="text-xs text-slate-500">Pilih sheet &amp; aturan analisis</p>
              </div>
              <div className="space-y-2">
                {MODE_OPTIONS.map((opt) => {
                  const checked = targetMode === opt.value;
                  return (
                    <label
                      key={opt.value}
                      className={`block p-2.5 rounded-md border cursor-pointer transition-colors ${
                        checked
                          ? 'border-sky-900 bg-sky-50/60'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <input
                          type="radio"
                          name="arfi-mode"
                          checked={checked}
                          onChange={() => setTargetMode(opt.value)}
                          className="mt-0.5 text-sky-900 focus:ring-sky-900"
                        />
                        <div className="min-w-0">
                          <span className="block text-xs font-semibold text-slate-900">
                            {opt.title}
                          </span>
                          <span className="block text-[11px] text-slate-500">{opt.desc}</span>
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </section>
          )}

          {/* Tab 1 only: Target Sheet Selector */}
          {activeTab === 'RECAP' && (
            <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Sheet Tujuan Finding</h3>
                <p className="text-xs text-slate-500">Otomatis mengikuti sheet STORE HANDLE</p>
              </div>
              <div className="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-md">
                {(
                  [
                    { val: 'AUTO', label: 'Otomatis' },
                    { val: 'REGION 1', label: 'Region 1' },
                    { val: 'REGION 2', label: 'Region 2' },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.val}
                    type="button"
                    onClick={() => setTargetSheet(s.val)}
                    className={`py-1.5 text-xs font-semibold rounded transition-colors cursor-pointer ${
                      targetSheet === s.val
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Tab 4 only: Lock Sheets + Lock/Unlock Action */}
          {activeTab === 'LOCK' && (
            <>
              <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Pilih Sheet</h3>
                    <p className="text-xs text-slate-500">Sheet pada file Data Analysis</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setAllLockSheets(true)}
                      className="text-[11px] font-semibold text-sky-900 hover:underline cursor-pointer"
                    >
                      Semua
                    </button>
                    <span className="text-slate-300">·</span>
                    <button
                      type="button"
                      onClick={() => setAllLockSheets(false)}
                      className="text-[11px] font-medium text-slate-500 hover:underline cursor-pointer"
                    >
                      Kosongkan
                    </button>
                  </div>
                </div>
                <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                  {(options?.availableSheets || []).map((sh) => {
                    const checked = Boolean(selectedLockSheets[sh]);
                    return (
                      <label
                        key={sh}
                        className={`flex items-center gap-2.5 px-2.5 py-2 rounded-md border text-xs cursor-pointer transition-colors ${
                          checked
                            ? 'border-sky-900 bg-sky-50/60 text-slate-900 font-semibold'
                            : 'border-slate-200 hover:border-slate-300 text-slate-700'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleLockSheet(sh)}
                          className="rounded border-slate-300 text-sky-900"
                        />
                        <span className="truncate">{sh}</span>
                      </label>
                    );
                  })}
                </div>
              </section>

              <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Aksi Kunci</h3>
                  <p className="text-xs text-slate-500">
                    {lockAction === 'LOCK'
                      ? 'Kunci baris/kolom tanggal agar tidak bisa diedit tim store.'
                      : 'Buka proteksi ARFI pada tanggal terpilih.'}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-md">
                  <button
                    type="button"
                    onClick={() => setLockAction('LOCK')}
                    className={`inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-semibold rounded cursor-pointer ${
                      lockAction === 'LOCK'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Lock
                  </button>
                  <button
                    type="button"
                    onClick={() => setLockAction('UNLOCK')}
                    className={`inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-semibold rounded cursor-pointer ${
                      lockAction === 'UNLOCK'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Unlock className="w-3.5 h-3.5" />
                    Unlock
                  </button>
                </div>
              </section>
            </>
          )}

          {/* Tabs 1-4: Date Range Card */}
          {activeTab !== 'ADJUST' && (
            <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Rentang Tanggal</h3>
                <p className="text-xs text-slate-500">
                  {activeTab === 'LOCK'
                    ? 'Tanggal yang akan dikunci atau dibuka'
                    : 'Rentang tanggal data yang dipindai'}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="arfi-start-day" className="block text-xs font-medium text-slate-600 mb-1">
                    Dari
                  </label>
                  <input
                    id="arfi-start-day"
                    type="number"
                    min={1}
                    max={daysInSelectedMonth}
                    value={startDay}
                    onChange={(e) => setStartDay(Number(e.target.value))}
                    className="w-full px-3 py-1.5 text-sm font-mono text-slate-900 bg-white border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label htmlFor="arfi-end-day" className="block text-xs font-medium text-slate-600 mb-1">
                    Sampai
                  </label>
                  <input
                    id="arfi-end-day"
                    type="number"
                    min={1}
                    max={daysInSelectedMonth}
                    value={endDay}
                    onChange={(e) => setEndDay(Number(e.target.value))}
                    className="w-full px-3 py-1.5 text-sm font-mono text-slate-900 bg-white border border-slate-300 rounded-md"
                  />
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!isCurrentPeriod}
                  onClick={() => {
                    const y = Math.max(1, new Date().getDate() - 1);
                    setStartDay(y);
                    setEndDay(y);
                  }}
                  className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-45 rounded cursor-pointer"
                >
                  Kemarin
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStartDay(1);
                    setEndDay(daysInSelectedMonth);
                  }}
                  className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                >
                  Seluruh Bulan (1–{daysInSelectedMonth})
                </button>
              </div>
            </section>
          )}

          {/* Tab 5 only: Quick Adjust Guide + Manual Region Override */}
          {activeTab === 'ADJUST' && (
            <>
              <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5">
                <h3 className="text-sm font-bold text-slate-900">Alur Cepat Quick Adjust</h3>
                <ol className="list-decimal list-inside space-y-1.5 text-xs text-slate-600 leading-relaxed">
                  <li>
                    Lakukan adjust pada sheet store lalu ambil screenshot (
                    <span className="font-mono text-slate-800">Win+Shift+S</span> /{' '}
                    <span className="font-mono text-slate-800">Cmd+Shift+4</span>).
                  </li>
                  <li>
                    Tekan <span className="font-mono text-slate-800">Ctrl + V</span> atau pilih file
                    untuk upload otomatis ke Imgur (atau tempel manual Link Imgur).
                  </li>
                  <li>
                    Kirim langsung ke <strong className="text-slate-800">REGION 1 / REGION 2</strong>{' '}
                    lengkap dengan tautan Imgur di kolom J.
                  </li>
                </ol>
              </section>

              <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Tujuan Sheet Master Finding</h3>
                  <p className="text-xs text-slate-500">
                    Biarkan Otomatis jika store terdaftar di STORE HANDLE
                  </p>
                </div>
                <div className="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-md">
                  {(
                    [
                      { val: 'AUTO', label: 'Otomatis' },
                      { val: 'REGION 1', label: 'Region 1' },
                      { val: 'REGION 2', label: 'Region 2' },
                    ] as const
                  ).map((s) => (
                    <button
                      key={s.val}
                      type="button"
                      onClick={() => setAdjTargetSheet(s.val)}
                      className={`py-1.5 text-xs font-semibold rounded cursor-pointer ${
                        adjTargetSheet === s.val
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </section>
            </>
          )}
        </div>

        {/* RIGHT COLUMN: Store Grid (Tabs 1-4) OR Quick Adjust Form (Tab 5) */}
        <div className="lg:col-span-8">
          {activeTab !== 'ADJUST' ? (
            <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              {/* Store Selector Header */}
              <div className="p-4 sm:p-5 border-b border-slate-200 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">Pilih Store</h2>
                    <p className="text-xs text-slate-500">
                      Dari folder Data Analysis bulan terpilih
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="text-lg font-bold font-mono text-sky-900 tabular-nums">
                      {selectedStores.length}
                    </span>
                    <span className="text-xs text-slate-500 ml-1">dipilih</span>
                  </div>
                </div>

                {/* Contextual Mode Note */}
                {activeTab === 'FINDING' && (
                  <div className="p-2.5 bg-red-50/70 border border-red-200 rounded-md flex items-center gap-2.5 text-xs text-red-900">
                    <span
                      className="w-3.5 h-3.5 rounded-xs shrink-0"
                      style={{ backgroundColor: '#ea4335' }}
                    />
                    <span>
                      Sel temuan di file Data Analysis akan diwarnai <strong>#ea4335</strong>{' '}
                      (Variance: QTY · Penyusutan: QTY &amp; % · Kitchen SO: USAGE minus).
                    </span>
                  </div>
                )}

                {activeTab === 'STATUS' && (
                  <div className="p-2.5 bg-sky-50/70 border border-sky-200 rounded-md text-xs text-sky-950 leading-relaxed">
                    <strong>Auto Update Status</strong> memeriksa ulang baris{' '}
                    <em>On Progress / Not Clear</em> pada REGION 1 &amp; 2 terhadap data store
                    terbaru: masih temuan → <strong>Not Clear</strong>; sudah bersih sebelum/saat
                    due date → <strong>Clear + On Time</strong>; lewat due date →{' '}
                    <strong>Clear + Over Due</strong>. Highlight merah #ea4335 tetap dipertahankan.
                  </div>
                )}

                {activeTab === 'LOCK' && (
                  <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-700 leading-relaxed">
                    <strong>Auto Lock</strong> mendeteksi otomatis kolom tanggal horizontal maupun
                    baris tanggal vertikal pada sheet yang dipilih. Proteksi diberi label{' '}
                    <span className="font-mono">ARFI_LOCK</span> sehingga mudah dibuka kembali.
                  </div>
                )}

                {/* Search & Region Filter Buttons */}
                <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={storeSearch}
                      onChange={(e) => setStoreSearch(e.target.value)}
                      placeholder="Cari nama store..."
                      className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-sky-900"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => selectStoresByFilter('ALL')}
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
                    >
                      Semua ({allStores.length})
                    </button>
                    {r1Count > 0 && (
                      <button
                        type="button"
                        onClick={() => selectStoresByFilter('REGION 1')}
                        className="px-2.5 py-1.5 text-xs font-medium text-sky-900 bg-white border border-slate-300 hover:bg-sky-50 rounded-md cursor-pointer"
                      >
                        Region 1 ({r1Count})
                      </button>
                    )}
                    {r2Count > 0 && (
                      <button
                        type="button"
                        onClick={() => selectStoresByFilter('REGION 2')}
                        className="px-2.5 py-1.5 text-xs font-medium text-amber-900 bg-white border border-slate-300 hover:bg-amber-50 rounded-md cursor-pointer"
                      >
                        Region 2 ({r2Count})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => selectStoresByFilter('NONE')}
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-500 bg-white border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer"
                    >
                      Kosongkan
                    </button>
                  </div>
                </div>
              </div>

              {/* Store Tiles Grid */}
              <div className="p-4 sm:p-5">
                {loadingOptions ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
                    {Array.from({ length: 6 }).map((_, idx) => (
                      <div
                        key={idx}
                        className="h-14 rounded-md bg-slate-100 animate-pulse border border-slate-200"
                      />
                    ))}
                  </div>
                ) : visibleStores.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500">
                    {allStores.length > 0
                      ? 'Tidak ada store yang cocok dengan pencarian.'
                      : 'Tidak ada file store ditemukan untuk periode ini.'}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5 max-h-[420px] overflow-y-auto pr-1">
                    {visibleStores.map((st) => {
                      const isOn = Boolean(selectedStoreNames[st.name]);
                      return (
                        <label
                          key={st.id + st.name}
                          title={st.fileName}
                          className={`flex items-start justify-between gap-2 p-3 rounded-md border cursor-pointer transition-colors ${
                            isOn
                              ? 'border-sky-900 bg-sky-50/70'
                              : 'border-slate-200 hover:border-slate-300 bg-white'
                          }`}
                        >
                          <div className="min-w-0">
                            <span className="block text-xs font-semibold text-slate-900 truncate">
                              {st.name}
                            </span>
                            <span
                              className={`block text-[11px] mt-0.5 ${
                                st.region === 'REGION 1'
                                  ? 'text-sky-800'
                                  : st.region === 'REGION 2'
                                  ? 'text-amber-800'
                                  : 'text-slate-500'
                              }`}
                            >
                              {st.region || 'Belum di STORE HANDLE'}
                              {!st.isGoogleSheet ? ' · XLSX' : ''}
                            </span>
                          </div>
                          <input
                            type="checkbox"
                            checked={isOn}
                            onChange={() => toggleStore(st.name)}
                            className="mt-0.5 rounded border-slate-300 text-sky-900 shrink-0"
                          />
                        </label>
                      );
                    })}
                  </div>
                )}

                {activeTab === 'RECAP' && targetSheet === 'AUTO' && selectedNoRegionCount > 0 && (
                  <div className="mt-4 p-3 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-900">
                    {selectedNoRegionCount} store terpilih belum ada di STORE HANDLE sehingga akan
                    dilewati pada mode Otomatis. Pilih Region 1 / Region 2 manual jika tetap ingin
                    direkap.
                  </div>
                )}

                {activeTab === 'RECAP' &&
                  options &&
                  options.unmatchedHandle.length > 0 &&
                  allStores.length > 0 && (
                    <div className="mt-4 border-t border-slate-100 pt-3">
                      <button
                        type="button"
                        onClick={() => setShowUnmatched((v) => !v)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                      >
                        {showUnmatched ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                        {options.unmatchedHandle.length} store di STORE HANDLE belum memiliki file
                        Data Analysis bulan ini
                      </button>
                      {showUnmatched && (
                        <p className="mt-2 text-xs text-slate-500 leading-relaxed">
                          {options.unmatchedHandle.join(', ')}
                        </p>
                      )}
                    </div>
                  )}
              </div>

              {/* Action Footer */}
              <div className="px-4 sm:px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs text-slate-600">
                  <strong className="text-slate-900">
                    {selectedStores.length > 0
                      ? `${selectedStores.length} store dipilih`
                      : 'Pilih minimal 1 store'}
                  </strong>
                  {activeTab === 'LOCK' && (
                    <span> · {selectedSheetsList.length} sheet dipilih</span>
                  )}
                  <span>
                    {' '}
                    · Tgl {startDay}
                    {startDay === endDay ? '' : `–${endDay}`}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={primaryActionDisabled}
                  onClick={requestTabAction}
                  className={`inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white rounded-md transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap ${
                    activeTab === 'FINDING'
                      ? 'bg-red-700 hover:bg-red-800'
                      : activeTab === 'STATUS'
                      ? 'bg-emerald-700 hover:bg-emerald-800'
                      : 'bg-sky-900 hover:bg-sky-800'
                  }`}
                >
                  {activeTab === 'FINDING' ? (
                    <Highlighter className="w-3.5 h-3.5" />
                  ) : activeTab === 'LOCK' ? (
                    lockAction === 'LOCK' ? (
                      <Lock className="w-3.5 h-3.5" />
                    ) : (
                      <Unlock className="w-3.5 h-3.5" />
                    )
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  {primaryActionLabel}
                </button>
              </div>
            </section>
          ) : (
            /* TAB 5: QUICK ADJUST FORM */
            <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="pb-3 border-b border-slate-100">
                <h2 className="text-sm font-bold text-slate-900">
                  Quick Input Finding (Adjust)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tempel screenshot (Ctrl+V) atau pilih file gambar lalu kirim langsung ke Master
                  Finding
                </p>
              </div>

              {/* Store */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="qa-store" className="text-xs font-semibold text-slate-700">
                    Store
                  </label>
                  {adjStore.trim() && (
                    <span
                      className={`text-[11px] font-semibold ${
                        matchedAdjStore?.region === 'REGION 1'
                          ? 'text-sky-800'
                          : matchedAdjStore?.region === 'REGION 2'
                          ? 'text-amber-800'
                          : 'text-slate-500'
                      }`}
                    >
                      {matchedAdjStore?.region
                        ? `Tujuan: ${matchedAdjStore.region}`
                        : 'Belum terpetakan di STORE HANDLE'}
                    </span>
                  )}
                </div>
                <SearchableCombo
                  id="qa-store"
                  value={adjStore}
                  onChange={setAdjStore}
                  options={allStores.map((s) => s.name)}
                  placeholder="Ketik atau pilih nama store (contoh: CIKARANG)"
                />
              </div>

              {/* Dates */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="qa-data-date" className="block text-xs font-semibold text-slate-700 mb-1">
                    Data Date (Tgl Data)
                  </label>
                  <input
                    id="qa-data-date"
                    type="number"
                    min={1}
                    max={daysInSelectedMonth}
                    value={adjDataDate}
                    onChange={(e) => setAdjDataDate(e.target.value)}
                    placeholder={`1–${daysInSelectedMonth}`}
                    className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-sky-900"
                  />
                </div>
                <div>
                  <label htmlFor="qa-confirm-date" className="block text-xs font-semibold text-slate-700 mb-1">
                    Date Confirm
                  </label>
                  <input
                    id="qa-confirm-date"
                    type="number"
                    min={1}
                    max={daysInSelectedMonth}
                    value={adjDateConfirm}
                    onChange={(e) => setAdjDateConfirm(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-sky-900"
                  />
                </div>
              </div>

              {/* Finding Sheet & Klasifikasi */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="qa-sheet" className="block text-xs font-semibold text-slate-700 mb-1">
                    Finding Sheet
                  </label>
                  <SearchableCombo
                    id="qa-sheet"
                    value={adjFindingSheet}
                    onChange={setAdjFindingSheet}
                    options={qaDropdowns.findingSheetList}
                    placeholder="Pilih Finding Sheet"
                  />
                </div>
                <div>
                  <label htmlFor="qa-klasifikasi" className="block text-xs font-semibold text-slate-700 mb-1">
                    Klasifikasi
                  </label>
                  <SearchableCombo
                    id="qa-klasifikasi"
                    value={adjKlasifikasi}
                    onChange={setAdjKlasifikasi}
                    options={qaDropdowns.klasifikasiList}
                    placeholder="Pilih Klasifikasi"
                  />
                </div>
              </div>

              {/* Item */}
              <div>
                <label htmlFor="qa-item" className="block text-xs font-semibold text-slate-700 mb-1">
                  Item
                </label>
                <SearchableCombo
                  id="qa-item"
                  value={adjItem}
                  onChange={setAdjItem}
                  options={qaDropdowns.itemList}
                  placeholder="Ketik atau pilih item (contoh: Gula Kuning (Kg))"
                />
              </div>

              {/* Status & Follow Up */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="qa-status" className="block text-xs font-semibold text-slate-700 mb-1">
                    Status
                  </label>
                  <select
                    id="qa-status"
                    value={adjStatus}
                    onChange={(e) => setAdjStatus(e.target.value)}
                    className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-sky-900"
                  >
                    {qaDropdowns.statusList.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="qa-followup" className="block text-xs font-semibold text-slate-700 mb-1">
                    Follow Up
                  </label>
                  <SearchableCombo
                    id="qa-followup"
                    value={adjFollowUp}
                    onChange={setAdjFollowUp}
                    options={qaDropdowns.followUpList}
                    placeholder="Pilih Follow Up"
                  />
                </div>
              </div>

              {/* Upload Otomatis ke Imgur + Tempel Link Imgur */}
              {(() => {
                const imgurStatus = adjImgurUrl.trim() ? validateImgurUrl(adjImgurUrl) : null;
                return (
                  <div className="space-y-3">
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span className="block text-xs font-semibold text-slate-700">
                          Upload Langsung ke Imgur (Tanpa Pindah Tab)
                        </span>
                        <a
                          href="https://imgur.com/upload"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-900 hover:underline whitespace-nowrap shrink-0"
                        >
                          Buka imgur.com/upload
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                      <input
                        ref={imgurFileInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          handleImgurFileSelect(e.target.files?.[0]);
                          e.target.value = '';
                        }}
                      />
                      <div className="border border-dashed border-slate-300 rounded-md p-3.5 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {uploadingImgur ? (
                            <Loader2 className="w-4 h-4 text-sky-900 animate-spin shrink-0" />
                          ) : (
                            <ImagePlus className="w-4 h-4 text-slate-500 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-slate-800">
                              {uploadingImgur
                                ? 'Mengunggah screenshot ke Imgur...'
                                : 'Tekan Ctrl + V di halaman ini atau pilih gambar'}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              Link Imgur akan terisi otomatis ke kolom di bawah
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={uploadingImgur}
                          onClick={() => imgurFileInputRef.current?.click()}
                          className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-60 rounded-md cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <ImagePlus className="w-3.5 h-3.5" />
                          Pilih Gambar
                        </button>
                      </div>
                      {imgurUploadError && (
                        <p className="mt-1.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded px-2.5 py-1.5">
                          {imgurUploadError}
                        </p>
                      )}
                    </div>

                    <label
                      htmlFor="qa-imgur-url"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Tempel Link Imgur *
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <div className="relative flex-1">
                        <Link2 className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="qa-imgur-url"
                          type="url"
                          value={adjImgurUrl}
                          onChange={(e) => {
                            setAdjImgurUrl(e.target.value);
                            setAdjImgPreviewFailed(false);
                          }}
                          placeholder="https://imgur.com/... atau https://i.imgur.com/..."
                          className={`w-full pl-8 pr-8 py-2 text-xs bg-white border rounded-md focus:outline-none focus:ring-2 ${
                            imgurStatus && !imgurStatus.valid
                              ? 'border-red-300 focus:ring-red-500/20 focus:border-red-600'
                              : imgurStatus?.valid
                              ? 'border-emerald-300 focus:ring-emerald-500/20 focus:border-emerald-600'
                              : 'border-slate-300 focus:ring-sky-900/20 focus:border-sky-900'
                          }`}
                        />
                        {adjImgurUrl && (
                          <button
                            type="button"
                            onClick={() => {
                              setAdjImgurUrl('');
                              setAdjImgPreviewFailed(false);
                            }}
                            aria-label="Hapus link Imgur"
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={handlePasteImgurFromClipboard}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <ClipboardPaste className="w-3.5 h-3.5" />
                        Tempel Link
                      </button>
                    </div>

                    {imgurStatus ? (
                      imgurStatus.valid ? (
                        <div className="border border-emerald-200 bg-emerald-50/70 rounded-md p-3 space-y-2.5">
                          <div className="flex items-center justify-between gap-3">
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              Link Imgur valid · siap ditulis ke kolom J
                            </span>
                            <a
                              href={imgurStatus.normalized}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-medium text-sky-900 hover:underline whitespace-nowrap shrink-0"
                            >
                              Buka Link
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                          {imgurStatus.isDirectImage && !adjImgPreviewFailed && (
                            <img
                              src={imgurStatus.normalized}
                              alt="Pratinjau Evidence Imgur"
                              referrerPolicy="no-referrer"
                              onError={() => setAdjImgPreviewFailed(true)}
                              className="w-full max-h-48 object-contain rounded bg-white border border-slate-200"
                            />
                          )}
                        </div>
                      ) : (
                        <p className="text-xs text-red-700">{imgurStatus.error}</p>
                      )
                    ) : (
                      <p className="text-[11px] text-slate-500">
                        Evidence wajib berupa tautan Imgur (misalnya{' '}
                        <span className="font-mono text-slate-700">https://imgur.com/...</span> atau{' '}
                        <span className="font-mono text-slate-700">https://i.imgur.com/...</span>)
                        dan langsung ditulis ke kolom J Master Finding.
                      </p>
                    )}
                  </div>
                );
              })()}

              {/* Optional ADJUST BY CC checkbox */}
              <label className="flex items-start gap-2.5 p-3 rounded-md border border-slate-200 bg-slate-50/60 cursor-pointer">
                <input
                  type="checkbox"
                  checked={adjMarkStore}
                  onChange={(e) => setAdjMarkStore(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-sky-900"
                />
                <div>
                  <span className="block text-xs font-semibold text-slate-900">
                    Otomatis tandai ADJUST BY CC di file Data Analysis store
                  </span>
                  <span className="block text-[11px] text-slate-500">
                    Menulis ADJUST BY CC dengan warna oranye (#ff9900) pada kolom Color Indicator
                  </span>
                </div>
              </label>

              {/* Submit Button */}
              <div className="pt-2 flex justify-end">
                <button
                  type="button"
                  disabled={running || !options?.findingFileId}
                  onClick={requestQuickAdjust}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-sky-900 hover:bg-sky-800 disabled:opacity-50 rounded-md transition-colors cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  Kirim ke Master Finding
                </button>
              </div>
            </section>
          )}
        </div>
      </div>

      {/* ================================================================== */}
      {/* MANDATORY USER CONFIRMATION MODAL (ALL MUTATING OPERATIONS)        */}
      {/* ================================================================== */}
      {pendingConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="arfi-confirm-title"
            className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-6 shadow-xl space-y-4"
          >
            <div className="flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <h3 id="arfi-confirm-title" className="text-base font-bold text-slate-900">
                  {pendingConfirm.title}
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  {pendingConfirm.summary}
                </p>
              </div>
            </div>

            <ul className="space-y-1.5 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-md p-3.5 list-disc list-inside">
              {pendingConfirm.details.map((line, i) => (
                <li key={i} className="leading-relaxed">
                  {line}
                </li>
              ))}
            </ul>

            {pendingConfirm.affectedItems && pendingConfirm.affectedItems.length > 0 && (
              <div className="text-xs text-slate-600">
                <span className="font-semibold text-slate-800">
                  Store terdampak ({pendingConfirm.affectedItems.length}):
                </span>{' '}
                <span>
                  {pendingConfirm.affectedItems.slice(0, 10).join(', ')}
                  {pendingConfirm.affectedItems.length > 10
                    ? `, +${pendingConfirm.affectedItems.length - 10} lainnya`
                    : ''}
                </span>
              </div>
            )}

            <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setPendingConfirm(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => pendingConfirm.onConfirm()}
                className={`px-4 py-2 text-xs font-semibold text-white rounded-md cursor-pointer ${
                  pendingConfirm.danger
                    ? 'bg-red-700 hover:bg-red-800'
                    : 'bg-sky-900 hover:bg-sky-800'
                }`}
              >
                {pendingConfirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* STRUCTURED RESULT SUMMARY MODAL                                    */}
      {/* ================================================================== */}
      {resultModalOpen && lastResult && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="bg-white border border-slate-200 rounded-lg max-w-lg w-full max-h-[88vh] overflow-y-auto p-6 shadow-xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {lastResult.mode === 'RECAP' &&
                      `${lastResult.region1Added + lastResult.region2Added} Temuan Baru Ditulis`}
                    {lastResult.mode === 'FINDING' &&
                      `${lastResult.totalCells} Sel Berhasil Di-highlight`}
                    {lastResult.mode === 'STATUS' &&
                      `${lastResult.totalChanged} Status Berhasil Diperbarui`}
                    {lastResult.mode === 'LOCK' &&
                      `${lastResult.rangesAffected} Rentang Berhasil ${
                        lastResult.lockAction === 'LOCK' ? 'Dikunci' : 'Dibuka'
                      }`}
                    {lastResult.mode === 'ADJUST' && 'Finding Adjust Tersimpan'}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {lastResult.mode === 'ADJUST'
                      ? `${lastResult.store} · ${lastResult.item} · ${lastResult.findingFileName}`
                      : `${lastResult.month} ${lastResult.year} · Tgl ${lastResult.startDay}${
                          lastResult.startDay === lastResult.endDay ? '' : `–${lastResult.endDay}`
                        }`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setResultModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Tutup ringkasan"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Result KPI Grid */}
            {lastResult.mode === 'RECAP' && (
              <div className="grid grid-cols-3 gap-3">
                <ResultStat
                  label="Store Dipindai"
                  value={`${lastResult.processedCount}/${lastResult.selectedCount}`}
                />
                <ResultStat label="Ke Region 1" value={`+${lastResult.region1Added}`} />
                <ResultStat label="Ke Region 2" value={`+${lastResult.region2Added}`} />
              </div>
            )}

            {lastResult.mode === 'FINDING' && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <ResultStat
                  label="Store"
                  value={`${lastResult.processedCount}/${lastResult.selectedCount}`}
                />
                <ResultStat label="Sel Variance" value={String(lastResult.varianceCells)} />
                <ResultStat label="Sel Penyusutan" value={String(lastResult.penyusutanCells)} />
                <ResultStat label="Sel Kitchen SO" value={String(lastResult.kitchenCells)} />
              </div>
            )}

            {lastResult.mode === 'STATUS' && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <ResultStat label="Not Clear" value={String(lastResult.toNotClear)} />
                <ResultStat label="Clear On Time" value={String(lastResult.toClearOnTime)} />
                <ResultStat label="Clear Over Due" value={String(lastResult.toClearOverdue)} />
                <ResultStat label="Tetap Not Clear" value={String(lastResult.unchanged)} />
              </div>
            )}

            {lastResult.mode === 'LOCK' && (
              <div className="grid grid-cols-3 gap-3">
                <ResultStat
                  label="Store Diproses"
                  value={`${lastResult.processedCount}/${lastResult.selectedCount}`}
                />
                <ResultStat label="Sheet Diproses" value={String(lastResult.sheetsAffected)} />
                <ResultStat
                  label={lastResult.lockAction === 'LOCK' ? 'Rentang Dikunci' : 'Rentang Dibuka'}
                  value={String(lastResult.rangesAffected)}
                />
              </div>
            )}

            {lastResult.mode === 'ADJUST' && (
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-3">
                  <ResultStat label="Sheet Tujuan" value={lastResult.region} />
                  <ResultStat label="Nomor Baris" value={String(lastResult.row)} />
                  <ResultStat
                    label="Evidence"
                    value={lastResult.evidenceUrl ? 'Link Imgur' : 'Tidak ada'}
                  />
                </div>
                {lastResult.evidenceUrl && (
                  <a
                    href={lastResult.evidenceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-900 hover:underline break-all"
                  >
                    Buka Evidence di Imgur
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                )}
                {lastResult.storeMarkNote && (
                  <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md p-2.5">
                    {lastResult.storeMarkNote}
                  </p>
                )}
              </div>
            )}

            {/* Warnings & Per-Store Details */}
            {'missingFiles' in lastResult && lastResult.missingFiles.length > 0 && (
              <div className="bg-amber-50 border border-amber-200 rounded-md p-3 space-y-1">
                <p className="text-xs font-semibold text-amber-900">
                  Perlu Diperiksa ({lastResult.missingFiles.length})
                </p>
                <ul className="list-disc list-inside text-xs text-amber-900 max-h-36 overflow-y-auto space-y-0.5">
                  {lastResult.missingFiles.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            {'storeDetails' in lastResult && lastResult.storeDetails.length > 0 && (
              <div className="bg-slate-50 border border-slate-200 rounded-md p-3 space-y-1">
                <p className="text-xs font-semibold text-slate-800">
                  Rincian per Store ({lastResult.storeDetails.length})
                </p>
                <ul className="list-disc list-inside text-xs text-slate-700 max-h-36 overflow-y-auto space-y-0.5">
                  {lastResult.storeDetails.map((d, i) => (
                    <li key={i}>{d}</li>
                  ))}
                </ul>
              </div>
            )}

            {'newArrivalNotes' in lastResult && lastResult.newArrivalNotes.length > 0 && (
              <div className="bg-sky-50 border border-sky-200 rounded-md p-3 space-y-1">
                <p className="text-xs font-semibold text-sky-950">
                  Indikasi Barang Baru Datang — Tidak Ditulis ({lastResult.newArrivalNotes.length})
                </p>
                <ul className="list-disc list-inside text-xs text-sky-900 max-h-32 overflow-y-auto space-y-0.5">
                  {lastResult.newArrivalNotes.map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="pt-2 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100">
              {'findingFileId' in lastResult && lastResult.findingFileId && (
                <a
                  href={`https://docs.google.com/spreadsheets/d/${lastResult.findingFileId}/edit`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-900 hover:bg-sky-800 rounded-md"
                >
                  Buka File Finding
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
              <button
                type="button"
                onClick={() => setResultModalOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ResultStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-slate-50 border border-slate-200 rounded-md p-3 text-center">
      <p className="text-base font-bold font-mono text-slate-900 tabular-nums">{value}</p>
      <p className="text-[11px] text-slate-500 mt-0.5">{label}</p>
    </div>
  );
}
