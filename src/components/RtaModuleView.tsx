import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FolderCog,
  ImageOff,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  RTA_DEFAULT_SHEET_ID,
  RTA_DEFAULT_SHEET_NAME,
  type RtaRow,
  type RtaTabFilter,
} from '../lib/rta/rtaConfig';
import {
  computeRtaAgeDays,
  formatRtaDisplayDate,
  formatRtaMonthLabel,
} from '../lib/rta/rtaEngine';
import { fetchRtaData, fetchRtaDriveImage } from '../lib/rta/rtaWorkspaceApi';
import { WorkspaceAuthExpiredError } from '../lib/car/googleWorkspaceApi';
import { GoogleSignInButton } from './AuthGate';

interface RtaModuleViewProps {
  workspaceToken: string | null;
  onConnectWorkspace: () => Promise<void>;
  connectingWorkspace: boolean;
  onTokenExpired: () => void;
  isActive?: boolean;
}

const SHEET_ID_STORAGE_KEY = 'cia_rta_sheet_id';
const SHEET_NAME_STORAGE_KEY = 'cia_rta_sheet_name';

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

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function isoLocal(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function driveOpenUrl(id: string): string {
  return `https://drive.google.com/open?id=${encodeURIComponent(id)}`;
}

/* ---------- Lazy Authenticated Drive Image ---------- */

function DriveImageThumb({
  fileId,
  accessToken,
  alt,
  className,
  fallback,
  lazy = true,
}: {
  fileId: string;
  accessToken: string;
  alt: string;
  className?: string;
  fallback?: React.ReactNode;
  lazy?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [shouldLoad, setShouldLoad] = useState(!lazy);
  const [status, setStatus] = useState<'idle' | 'loading' | 'loaded' | 'error'>('idle');
  const [src, setSrc] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>('');

  useEffect(() => {
    setStatus('idle');
    setSrc(null);
    setErrorMsg('');
    if (!lazy) {
      setShouldLoad(true);
      return;
    }
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setShouldLoad(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setShouldLoad(true);
          observer.disconnect();
        }
      },
      { rootMargin: '120px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [fileId, lazy]);

  useEffect(() => {
    if (!shouldLoad || !fileId || !accessToken) return;
    let cancelled = false;
    setStatus('loading');
    fetchRtaDriveImage(accessToken, fileId)
      .then((res) => {
        if (cancelled) return;
        if (res.ok && res.objectUrl) {
          setSrc(res.objectUrl);
          setStatus('loaded');
        } else {
          setErrorMsg(res.error || 'Gagal memuat');
          setStatus('error');
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat');
        setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [shouldLoad, fileId, accessToken]);

  return (
    <div ref={containerRef} className="w-full h-full flex items-center justify-center">
      {status === 'loaded' && src ? (
        <img src={src} alt={alt} className={className} />
      ) : status === 'error' ? (
        fallback || (
          <div className="flex flex-col items-center justify-center text-center p-2 text-[10px] text-slate-400">
            <ImageOff className="w-3.5 h-3.5 mb-0.5" />
            <span className="line-clamp-2">{errorMsg || 'no img'}</span>
          </div>
        )
      ) : (
        <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" />
      )}
    </div>
  );
}

/* ---------- Searchable Combobox ---------- */

interface ComboOption {
  value: string;
  count: number;
}

function SearchCombobox({
  id,
  label,
  placeholder,
  value,
  options,
  onChange,
}: {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  options: ComboOption[];
  onChange: (next: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const q = value.toLowerCase().trim();
  const filtered = useMemo(() => {
    const list = options.filter((o) => !q || o.value.toLowerCase().includes(q));
    if (q) {
      return [...list].sort((a, b) => {
        const sa = a.value.toLowerCase().startsWith(q) ? 0 : 1;
        const sb = b.value.toLowerCase().startsWith(q) ? 0 : 1;
        return sa - sb || a.value.localeCompare(b.value);
      });
    }
    return list;
  }, [options, q]);

  useEffect(() => {
    setActiveIndex(filtered.length > 0 && q ? 0 : -1);
  }, [filtered.length, q]);

  function renderHighlighted(text: string) {
    if (!q) return text;
    const idx = text.toLowerCase().indexOf(q);
    if (idx < 0) return text;
    return (
      <>
        {text.slice(0, idx)}
        <mark className="bg-transparent text-sky-700 font-semibold">
          {text.slice(idx, idx + q.length)}
        </mark>
        {text.slice(idx + q.length)}
      </>
    );
  }

  return (
    <div className="relative">
      <label htmlFor={id} className="block text-[11px] font-medium text-slate-600 mb-1">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type="text"
          value={value}
          placeholder={placeholder}
          autoComplete="off"
          role="combobox"
          aria-expanded={open}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onChange={(e) => {
            onChange(e.target.value);
            if (!open) setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              if (!open) setOpen(true);
              else if (filtered.length > 0) {
                setActiveIndex((prev) => (prev + 1) % filtered.length);
              }
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              if (filtered.length > 0) {
                setActiveIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
              }
            } else if (e.key === 'Enter' && open && activeIndex >= 0 && filtered[activeIndex]) {
              e.preventDefault();
              onChange(filtered[activeIndex].value);
              setOpen(false);
            } else if (e.key === 'Escape') {
              setOpen(false);
            }
          }}
          className="w-full px-2.5 py-1.5 pr-12 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500/20 focus:border-sky-500"
        />
        {value && (
          <button
            type="button"
            aria-label={`Hapus ${label}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onChange('')}
            className="absolute right-6 top-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center text-[10px] cursor-pointer"
          >
            ✕
          </button>
        )}
        <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-slate-400 pointer-events-none">
          ▾
        </span>
      </div>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 right-0 top-[calc(100%+4px)] z-50 bg-white border border-slate-200 rounded-lg shadow-lg max-h-64 overflow-auto p-1 min-w-[220px]"
        >
          {filtered.length === 0 ? (
            <div className="py-4 text-center text-xs text-slate-500">Tidak ada yang cocok</div>
          ) : (
            <>
              <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 sticky top-0 bg-white">
                {filtered.length} pilihan
              </div>
              {filtered.map((opt, idx) => (
                <div
                  key={opt.value}
                  role="option"
                  aria-selected={opt.value === value}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-xs cursor-pointer ${
                    idx === activeIndex ? 'bg-sky-50 text-sky-900' : 'hover:bg-slate-50 text-slate-800'
                  }`}
                >
                  <span className="truncate flex items-center gap-1">
                    {opt.value === value && <Check className="w-3 h-3 text-emerald-600 shrink-0" />}
                    <span className="truncate">{renderHighlighted(opt.value)}</span>
                  </span>
                  <span className="text-[11px] font-mono text-slate-500 bg-slate-100 px-1.5 rounded-full tabular-nums shrink-0">
                    {opt.count}
                  </span>
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------- Main RTA Module Component ---------- */

export function RtaModuleView({
  workspaceToken,
  onConnectWorkspace,
  connectingWorkspace,
  onTokenExpired,
  isActive = true,
}: RtaModuleViewProps) {
  const [sheetId, setSheetId] = useState(() =>
    loadStorageString(SHEET_ID_STORAGE_KEY, RTA_DEFAULT_SHEET_ID)
  );
  const [sheetName, setSheetName] = useState(() =>
    loadStorageString(SHEET_NAME_STORAGE_KEY, RTA_DEFAULT_SHEET_NAME)
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sheetIdDraft, setSheetIdDraft] = useState(sheetId);
  const [sheetNameDraft, setSheetNameDraft] = useState(sheetName);

  const [allRows, setAllRows] = useState<RtaRow[]>([]);
  const [updatedAt, setUpdatedAt] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  // Filter states
  const [activeTab, setActiveTab] = useState<RtaTabFilter>('Perlu Tindakan');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [searchQ, setSearchQ] = useState('');
  const [outletFilter, setOutletFilter] = useState('');
  const [itemFilter, setItemFilter] = useState('');
  const [jenisFilter, setJenisFilter] = useState('');
  const [periodFilter, setPeriodFilter] = useState('');
  const [dayFilter, setDayFilter] = useState('');
  const [fromFilter, setFromFilter] = useState('');
  const [toFilter, setToFilter] = useState('');
  const [areaFilter, setAreaFilter] = useState('');
  const [kategoriFilter, setKategoriFilter] = useState('');
  const [kIssueFilter, setKIssueFilter] = useState('');
  const [fuFilter, setFuFilter] = useState('');
  const [advOpen, setAdvOpen] = useState(false);

  const [shownCount, setShownCount] = useState(40);
  const [selectedRowNum, setSelectedRowNum] = useState<number | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);

  // Image viewer & lightbox state
  const [imgIdx, setImgIdx] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const [lightboxLoading, setLightboxLoading] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const detailScrollRef = useRef<HTMLDivElement | null>(null);

  const loadData = useCallback(
    async (targetId = sheetId, targetTab = sheetName) => {
      if (!workspaceToken) return;
      setLoading(true);
      setErrorMsg(null);
      setAuthNotice(null);
      try {
        const res = await fetchRtaData(workspaceToken, targetId, targetTab);
        setAllRows(res.rows);
        setUpdatedAt(res.updatedAt);
      } catch (err) {
        if (err instanceof WorkspaceAuthExpiredError) {
          setAuthNotice(err.message);
          onTokenExpired();
        } else {
          setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat data RTA.');
        }
      } finally {
        setLoading(false);
      }
    },
    [workspaceToken, sheetId, sheetName, onTokenExpired]
  );

  useEffect(() => {
    if (workspaceToken) {
      loadData();
    }
  }, [workspaceToken, loadData]);

  // Dynamic filter option lists
  const {
    jenisOptions,
    areaOptions,
    kategoriOptions,
    kIssueOptions,
    fuOptions,
    outletCombos,
    itemCombos,
    monthOptions,
  } = useMemo(() => {
    const uniqSorted = (getter: (r: RtaRow) => string) => {
      const s = new Set<string>();
      allRows.forEach((r) => {
        const v = getter(r);
        if (v) s.add(v);
      });
      return Array.from(s).sort((a, b) => a.localeCompare(b));
    };

    const countMap = (getter: (r: RtaRow) => string): ComboOption[] => {
      const map = new Map<string, number>();
      allRows.forEach((r) => {
        const v = getter(r);
        if (v) map.set(v, (map.get(v) || 0) + 1);
      });
      return Array.from(map.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([value, count]) => ({ value, count }));
    };

    const ms = new Set<string>();
    allRows.forEach((r) => {
      const m = (r.timestamp || '').slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(m)) ms.add(m);
    });

    return {
      jenisOptions: uniqSorted((r) => r.jenis),
      areaOptions: uniqSorted((r) => r.area),
      kategoriOptions: uniqSorted((r) => r.kategori),
      kIssueOptions: uniqSorted((r) => r.kategoriIssue),
      fuOptions: uniqSorted((r) => r.followUp),
      outletCombos: countMap((r) => r.outlet),
      itemCombos: countMap((r) => r.item),
      monthOptions: Array.from(ms).sort().reverse(),
    };
  }, [allRows]);

  const periodRange = useMemo(() => {
    if (!periodFilter) return null;
    const now = new Date();
    if (periodFilter === 'today') {
      const d = isoLocal(now);
      return { from: d, to: d };
    }
    if (periodFilter === 'yesterday') {
      const a = new Date(now);
      a.setDate(a.getDate() - 1);
      const d = isoLocal(a);
      return { from: d, to: d };
    }
    if (periodFilter === '7d') {
      const a = new Date(now);
      a.setDate(a.getDate() - 6);
      return { from: isoLocal(a), to: isoLocal(now) };
    }
    if (periodFilter === '30d') {
      const a = new Date(now);
      a.setDate(a.getDate() - 29);
      return { from: isoLocal(a), to: isoLocal(now) };
    }
    if (periodFilter === 'mtd') {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      return { from: isoLocal(start), to: isoLocal(now) };
    }
    if (periodFilter.startsWith('m:')) {
      const m = periodFilter.slice(2);
      return { from: `${m}-01`, to: `${m}-31` };
    }
    if (periodFilter === 'day') {
      return dayFilter ? { from: dayFilter, to: dayFilter } : null;
    }
    if (periodFilter === 'range') {
      return fromFilter || toFilter ? { from: fromFilter, to: toFilter } : null;
    }
    return null;
  }, [periodFilter, dayFilter, fromFilter, toFilter]);

  const baseFiltered = useMemo(() => {
    const q = searchQ.toLowerCase().trim();
    const outQ = outletFilter.toLowerCase().trim();
    const itmQ = itemFilter.toLowerCase().trim();

    return allRows.filter((r) => {
      if (outQ && !r.outlet.toLowerCase().includes(outQ)) return false;
      if (itmQ && !r.item.toLowerCase().includes(itmQ)) return false;
      if (jenisFilter && r.jenis !== jenisFilter) return false;
      if (areaFilter && r.area !== areaFilter) return false;
      if (kategoriFilter && r.kategori !== kategoriFilter) return false;
      if (kIssueFilter && r.kategoriIssue !== kIssueFilter) return false;
      if (fuFilter && r.followUp !== fuFilter) return false;

      if (periodRange) {
        const d = (r.timestamp || '').slice(0, 10);
        if (periodRange.from && d < periodRange.from) return false;
        if (periodRange.to && d > periodRange.to) return false;
      }

      if (q) {
        const hay = [
          r.outlet,
          r.pic,
          r.item,
          r.alasanRetur,
          r.alasanDetail,
          r.deskripsi,
          r.kategoriIssue,
          r.followUp,
          r.jabatan,
          r.progress,
          r.area,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [
    allRows,
    searchQ,
    outletFilter,
    itemFilter,
    jenisFilter,
    areaFilter,
    kategoriFilter,
    kIssueFilter,
    fuFilter,
    periodRange,
  ]);

  const tabCounts = useMemo(() => {
    const c: Record<RtaTabFilter, number> = {
      '': baseFiltered.length,
      'Perlu Tindakan': 0,
      'Belum Follow Up': 0,
      'Menunggu Approval': 0,
      Approved: 0,
    };
    baseFiltered.forEach((r) => {
      c[r.status] += 1;
      if (!r.approved) c['Perlu Tindakan'] += 1;
    });
    return c;
  }, [baseFiltered]);

  const viewRows = useMemo(() => {
    const filtered = !activeTab
      ? baseFiltered
      : baseFiltered.filter((r) =>
          activeTab === 'Perlu Tindakan' ? !r.approved : r.status === activeTab
        );
    const dir = sortOrder === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (a.timestamp < b.timestamp) return -1 * dir;
      if (a.timestamp > b.timestamp) return 1 * dir;
      return (a.row - b.row) * dir;
    });
  }, [baseFiltered, activeTab, sortOrder]);

  useEffect(() => {
    if (selectedRowNum !== null && !viewRows.some((r) => r.row === selectedRowNum)) {
      setSelectedRowNum(null);
      setMobileDetailOpen(false);
    }
  }, [viewRows, selectedRowNum]);

  const selectedIndex = useMemo(() => {
    if (selectedRowNum === null) return -1;
    return viewRows.findIndex((r) => r.row === selectedRowNum);
  }, [viewRows, selectedRowNum]);

  const selectedRow = selectedIndex >= 0 ? viewRows[selectedIndex] : null;

  const detailImages = useMemo(() => {
    if (!selectedRow) return [] as Array<{ id: string; label: string }>;
    const list: Array<{ id: string; label: string }> = [];
    const seen = new Set<string>();
    const groups: Array<[string[], string]> = [
      [selectedRow.fotoIds, 'Foto buah + timbangan'],
      [selectedRow.buktiReturIds, 'Bukti pendukung (retur)'],
      [selectedRow.buktiIssueIds, 'Bukti pendukung (issue)'],
    ];
    for (const [ids, label] of groups) {
      for (const id of ids) {
        if (!seen.has(id)) {
          seen.add(id);
          list.push({ id, label });
        }
      }
    }
    return list;
  }, [selectedRow]);

  useEffect(() => {
    setImgIdx(0);
    setLightboxOpen(false);
    if (detailScrollRef.current) {
      detailScrollRef.current.scrollTop = 0;
    }
  }, [selectedRowNum]);

  // Load lightbox full image when lightbox opens or index changes
  useEffect(() => {
    if (!lightboxOpen || !workspaceToken || detailImages.length === 0) return;
    const cur = detailImages[imgIdx];
    if (!cur) return;
    let cancelled = false;
    setLightboxLoading(true);
    setLightboxSrc(null);
    fetchRtaDriveImage(workspaceToken, cur.id)
      .then((res) => {
        if (!cancelled) {
          setLightboxSrc(res.ok && res.objectUrl ? res.objectUrl : null);
          setLightboxLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLightboxLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [lightboxOpen, imgIdx, detailImages, workspaceToken]);

  const selectRow = useCallback((rowNum: number, openMobile = true) => {
    setSelectedRowNum(rowNum);
    if (openMobile && window.innerWidth < 1024) {
      setMobileDetailOpen(true);
    }
  }, []);

  const moveSelection = useCallback(
    (delta: number) => {
      if (viewRows.length === 0) return;
      if (selectedIndex < 0) {
        selectRow(viewRows[0].row, false);
        return;
      }
      const nextIdx = selectedIndex + delta;
      if (nextIdx < 0 || nextIdx >= viewRows.length) return;
      if (nextIdx >= shownCount) {
        setShownCount(nextIdx + 20);
      }
      selectRow(viewRows[nextIdx].row, false);
    },
    [viewRows, selectedIndex, shownCount, selectRow]
  );

  const stepImage = useCallback(
    (delta: number) => {
      if (detailImages.length === 0) return;
      setImgIdx((prev) => (prev + delta + detailImages.length) % detailImages.length);
    },
    [detailImages.length]
  );

  // Global keyboard shortcuts matching Index.html
  useEffect(() => {
    if (!isActive || !workspaceToken) return;
    function onKeyDown(e: KeyboardEvent) {
      const activeEl = document.activeElement as HTMLElement | null;
      const typing = activeEl ? /^(INPUT|SELECT|TEXTAREA)$/.test(activeEl.tagName) : false;

      if (e.key === '/' && !typing) {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }
      if (e.key === 'Escape') {
        if (lightboxOpen) {
          setLightboxOpen(false);
        } else if (typing && activeEl) {
          activeEl.blur();
        } else if (mobileDetailOpen) {
          setMobileDetailOpen(false);
        }
        return;
      }
      if (typing) return;

      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        moveSelection(1);
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        moveSelection(-1);
      } else if (e.key === 'ArrowRight') {
        stepImage(1);
      } else if (e.key === 'ArrowLeft') {
        stepImage(-1);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActive, workspaceToken, lightboxOpen, mobileDetailOpen, moveSelection, stepImage]);

  function resetAllFilters() {
    setSearchQ('');
    setOutletFilter('');
    setItemFilter('');
    setJenisFilter('');
    setPeriodFilter('');
    setDayFilter('');
    setFromFilter('');
    setToFilter('');
    setAreaFilter('');
    setKategoriFilter('');
    setKIssueFilter('');
    setFuFilter('');
    setActiveTab('Perlu Tindakan');
    setSortOrder('desc');
    setShownCount(40);
  }

  function handleSaveSheetSettings() {
    const cleanId = sheetIdDraft.trim() || RTA_DEFAULT_SHEET_ID;
    const cleanName = sheetNameDraft.trim() || RTA_DEFAULT_SHEET_NAME;
    setSheetId(cleanId);
    setSheetName(cleanName);
    setSheetIdDraft(cleanId);
    setSheetNameDraft(cleanName);
    saveStorageString(SHEET_ID_STORAGE_KEY, cleanId);
    saveStorageString(SHEET_NAME_STORAGE_KEY, cleanName);
    setSettingsOpen(false);
    loadData(cleanId, cleanName);
  }

  function handleResetSheetSettings() {
    setSheetId(RTA_DEFAULT_SHEET_ID);
    setSheetName(RTA_DEFAULT_SHEET_NAME);
    setSheetIdDraft(RTA_DEFAULT_SHEET_ID);
    setSheetNameDraft(RTA_DEFAULT_SHEET_NAME);
    saveStorageString(SHEET_ID_STORAGE_KEY, RTA_DEFAULT_SHEET_ID);
    saveStorageString(SHEET_NAME_STORAGE_KEY, RTA_DEFAULT_SHEET_NAME);
    setSettingsOpen(false);
    loadData(RTA_DEFAULT_SHEET_ID, RTA_DEFAULT_SHEET_NAME);
  }

  const advCount = [areaFilter, kategoriFilter, kIssueFilter, fuFilter].filter(Boolean).length;

  const periodChipText = useMemo(() => {
    if (!periodFilter) return '';
    if (periodFilter === 'today') return 'Hari ini';
    if (periodFilter === 'yesterday') return 'Kemarin';
    if (periodFilter === '7d') return '7 hari terakhir';
    if (periodFilter === '30d') return '30 hari terakhir';
    if (periodFilter === 'mtd') return 'Bulan ini';
    if (periodFilter.startsWith('m:')) return formatRtaMonthLabel(periodFilter.slice(2));
    if (periodFilter === 'day') {
      return dayFilter ? `Tanggal ${formatRtaDisplayDate(dayFilter)}` : '';
    }
    if (periodFilter === 'range') {
      return fromFilter || toFilter
        ? `Periode ${fromFilter ? formatRtaDisplayDate(fromFilter) : '…'} – ${
            toFilter ? formatRtaDisplayDate(toFilter) : '…'
          }`
        : '';
    }
    return '';
  }, [periodFilter, dayFilter, fromFilter, toFilter]);

  const activeChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; clear: () => void }> = [];
    if (jenisFilter) {
      chips.push({ key: 'jenis', label: `Jenis: ${jenisFilter}`, clear: () => setJenisFilter('') });
    }
    if (areaFilter) {
      chips.push({ key: 'area', label: `Area: ${areaFilter}`, clear: () => setAreaFilter('') });
    }
    if (kategoriFilter) {
      chips.push({
        key: 'kategori',
        label: `Kategori: ${kategoriFilter}`,
        clear: () => setKategoriFilter(''),
      });
    }
    if (kIssueFilter) {
      chips.push({
        key: 'kissue',
        label: `Issue: ${kIssueFilter}`,
        clear: () => setKIssueFilter(''),
      });
    }
    if (fuFilter) {
      chips.push({ key: 'fu', label: `Follow up: ${fuFilter}`, clear: () => setFuFilter('') });
    }
    if (outletFilter) {
      chips.push({
        key: 'outlet',
        label: `Outlet: ${outletFilter}`,
        clear: () => setOutletFilter(''),
      });
    }
    if (itemFilter) {
      chips.push({ key: 'item', label: `Buah: ${itemFilter}`, clear: () => setItemFilter('') });
    }
    if (periodChipText) {
      chips.push({
        key: 'period',
        label: periodChipText,
        clear: () => {
          setPeriodFilter('');
          setDayFilter('');
          setFromFilter('');
          setToFilter('');
        },
      });
    }
    return chips;
  }, [
    jenisFilter,
    areaFilter,
    kategoriFilter,
    kIssueFilter,
    fuFilter,
    outletFilter,
    itemFilter,
    periodChipText,
  ]);

  if (!workspaceToken) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 max-w-xl mx-auto mt-8 text-center">
        <div className="w-12 h-12 rounded-lg bg-sky-50 border border-sky-200 text-sky-900 flex items-center justify-center mx-auto mb-4">
          <RotateCcw className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-bold text-slate-900">
          Hubungkan Google Drive &amp; Sheets untuk Modul RTA
        </h2>
        <p className="text-sm text-slate-600 mt-2 mb-6 leading-relaxed">
          Modul <strong>RTA (Return Tracking Approval)</strong> membaca daftar pengajuan retur
          buah &amp; issue kualitas dari spreadsheet{' '}
          <span className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">
            2. Response Retur &gt; RETUR BUAH
          </span>{' '}
          serta menampilkan bukti foto langsung dari Google Drive.
        </p>
        {authNotice && (
          <div className="mb-5 p-3 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-900 flex items-center gap-2 justify-center">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{authNotice}</span>
          </div>
        )}
        <div className="flex justify-center">
          <GoogleSignInButton onClick={onConnectWorkspace} loading={connectingWorkspace} />
        </div>
      </div>
    );
  }

  function statusBadgeClasses(status: RtaRow['status']): string {
    if (status === 'Approved') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    if (status === 'Menunggu Approval') return 'bg-amber-50 text-amber-700 border-amber-200';
    return 'bg-red-50 text-red-700 border-red-200';
  }

  function statusStripeColor(status: RtaRow['status']): string {
    if (status === 'Approved') return 'bg-emerald-500';
    if (status === 'Menunggu Approval') return 'bg-amber-500';
    return 'bg-red-500';
  }

  function renderAgeBadge(r: RtaRow) {
    const n = computeRtaAgeDays(r.timestamp);
    if (n === null) return null;
    if (!r.approved && n >= 3) {
      return <span className="text-[11px] font-semibold text-red-600">Tertunda {n} hari</span>;
    }
    const label = n <= 0 ? 'hari ini' : n === 1 ? 'kemarin' : `${n} hari lalu`;
    return <span className="text-[11px] text-slate-500">{label}</span>;
  }

  const TAB_DEFS: Array<{ key: RtaTabFilter; label: string; dotColor?: string }> = [
    { key: 'Perlu Tindakan', label: 'Perlu Tindakan', dotColor: 'bg-sky-600' },
    { key: 'Belum Follow Up', label: 'Belum Follow Up', dotColor: 'bg-red-500' },
    { key: 'Menunggu Approval', label: 'Menunggu Approval', dotColor: 'bg-amber-500' },
    { key: 'Approved', label: 'Approved', dotColor: 'bg-emerald-500' },
    { key: '', label: 'Semua' },
  ];

  const renderDetailPanelContent = (row: RtaRow) => {
    const hasFU = Boolean(row.followUp);
    const itemText = row.item || row.kategoriIssue || '(item tidak diisi)';
    const currentImage = detailImages[imgIdx];

    const kv = (k: string, v: string) => (
      <div>
        <div className="text-[11px] text-slate-500">{k}</div>
        <div className="text-xs font-medium text-slate-900 break-words mt-0.5">{v || '-'}</div>
      </div>
    );

    const noteBox = (k: string, v: string) =>
      v ? (
        <div className="bg-slate-50 border border-slate-200 rounded-md px-3 py-2 text-xs text-slate-800 whitespace-pre-wrap break-words">
          <span className="block text-[11px] font-medium text-slate-500 mb-0.5">{k}</span>
          {v}
        </div>
      ) : null;

    const hasNotes = Boolean(
      row.alasanRetur || row.alasanDetail || row.kategoriIssue || row.deskripsi
    );

    return (
      <>
        <div className="px-4 py-3.5 border-b border-slate-200">
          <div className="flex items-center flex-wrap gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusBadgeClasses(
                row.status
              )}`}
            >
              {row.approved && '✔ '}
              {row.status}
            </span>
            <span className="text-[11px] bg-slate-100 text-slate-700 rounded px-2 py-0.5 font-medium">
              {row.jenis}
            </span>
            {renderAgeBadge(row)}
          </div>
          <h2 className="mt-2.5 text-lg font-bold text-slate-900 leading-snug">
            {row.outlet || '-'}
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            {itemText}
            {row.qty ? ` · ${row.qty}` : ''}
          </p>
        </div>

        <div className="p-4 space-y-6">
          {/* Tracking */}
          <section>
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-3">
              Tracking
            </h3>
            <div className="grid grid-cols-3 gap-2">
              {/* Step 1: Diajukan */}
              <div className="text-center relative">
                <div className="w-7 h-7 rounded-full mx-auto mb-1.5 flex items-center justify-center text-xs font-semibold bg-emerald-600 text-white">
                  ✓
                </div>
                <div className="text-xs font-semibold text-slate-900">Diajukan</div>
                <div className="text-[11px] text-slate-500 break-words">
                  {formatRtaDisplayDate(row.timestamp)}
                </div>
              </div>

              {/* Step 2: Follow up */}
              <div className="text-center relative">
                <div
                  className={`w-7 h-7 rounded-full mx-auto mb-1.5 flex items-center justify-center text-xs font-semibold border-2 ${
                    hasFU
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'bg-amber-50 border-amber-500 text-amber-700'
                  }`}
                >
                  {hasFU ? '✓' : '2'}
                </div>
                <div className="text-xs font-semibold text-slate-900">Follow up</div>
                <div className="text-[11px] text-slate-500 break-words">
                  {row.followUp || 'Belum ada'}
                </div>
              </div>

              {/* Step 3: Approval */}
              <div className="text-center relative">
                <div
                  className={`w-7 h-7 rounded-full mx-auto mb-1.5 flex items-center justify-center text-xs font-semibold border-2 ${
                    row.approved
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : hasFU
                      ? 'bg-amber-50 border-amber-500 text-amber-700'
                      : 'bg-white border-slate-200 text-slate-400'
                  }`}
                >
                  {row.approved ? '✓' : '3'}
                </div>
                <div className="text-xs font-semibold text-slate-900">Approval</div>
                <div className="text-[11px] text-slate-500">
                  {row.approved ? 'Disetujui' : 'Menunggu'}
                </div>
              </div>
            </div>
            {row.progress && (
              <div className="mt-3 bg-slate-50 border border-slate-200 rounded-md px-3 py-2 text-xs text-slate-800 whitespace-pre-wrap">
                <span className="block text-[11px] font-medium text-slate-500 mb-0.5">
                  Progress status
                </span>
                {row.progress}
              </div>
            )}
          </section>

          {/* Bukti */}
          <section>
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2.5">
              Bukti ({detailImages.length})
            </h3>
            {detailImages.length === 0 ? (
              <div className="bg-slate-50 border border-dashed border-slate-200 rounded-lg py-6 px-4 text-center text-xs text-slate-500">
                Tidak ada bukti terlampir
              </div>
            ) : (
              <div>
                <div
                  onClick={() => setLightboxOpen(true)}
                  className="relative aspect-4/3 rounded-lg bg-slate-950 overflow-hidden cursor-zoom-in border border-slate-200"
                >
                  {currentImage && (
                    <DriveImageThumb
                      fileId={currentImage.id}
                      accessToken={workspaceToken}
                      alt={currentImage.label}
                      lazy={false}
                      className="w-full h-full object-contain"
                      fallback={
                        <div className="text-center text-xs text-slate-300 px-4">
                          <p>Preview tidak tersedia</p>
                          <a
                            href={driveOpenUrl(currentImage.id)}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 mt-1.5 text-amber-400 hover:underline"
                          >
                            Buka di Drive <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      }
                    />
                  )}
                  {currentImage && (
                    <>
                      <span className="absolute left-2.5 top-2.5 bg-black/70 text-white text-[11px] px-2.5 py-0.5 rounded-full">
                        {currentImage.label} · {imgIdx + 1}/{detailImages.length}
                      </span>
                      <a
                        href={driveOpenUrl(currentImage.id)}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="absolute right-2.5 top-2.5 bg-black/70 hover:bg-black/90 text-white text-[11px] px-2.5 py-0.5 rounded-full inline-flex items-center gap-1"
                      >
                        Drive <ExternalLink className="w-3 h-3" />
                      </a>
                    </>
                  )}
                </div>

                {detailImages.length > 1 && (
                  <div className="flex gap-2 mt-2 overflow-x-auto pb-1">
                    {detailImages.map((img, idx) => (
                      <button
                        key={img.id}
                        type="button"
                        onClick={() => setImgIdx(idx)}
                        className={`w-14 h-14 rounded-md overflow-hidden border-2 shrink-0 bg-slate-100 cursor-pointer transition-opacity ${
                          idx === imgIdx
                            ? 'border-sky-600 opacity-100'
                            : 'border-transparent opacity-60 hover:opacity-90'
                        }`}
                      >
                        <DriveImageThumb
                          fileId={img.id}
                          accessToken={workspaceToken}
                          alt={img.label}
                          lazy={false}
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Alasan & permasalahan */}
          <section>
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2.5">
              Alasan &amp; permasalahan
            </h3>
            {hasNotes ? (
              <div className="space-y-2">
                {noteBox('Alasan retur', row.alasanRetur)}
                {noteBox('Alasan detail buah diretur', row.alasanDetail)}
                {noteBox('Kategori issue', row.kategoriIssue)}
                {noteBox('Deskripsi permasalahan', row.deskripsi)}
              </div>
            ) : (
              <div className="bg-slate-50 border border-slate-200 rounded-md px-3 py-2 text-xs text-slate-500">
                -
              </div>
            )}
          </section>

          {/* Informasi pengajuan */}
          <section>
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2.5">
              Informasi pengajuan
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3">
              {kv('Area', row.area)}
              {kv('Kategori pengajuan', row.kategori)}
              {kv('PIC', row.pic)}
              {kv('Jabatan', row.jabatan)}
              {kv('Tanggal PO', formatRtaDisplayDate(row.tglPO))}
              {kv('Tanggal kedatangan', formatRtaDisplayDate(row.tglDatang))}
              {kv('Qty', row.qty)}
              {kv('Qty retur sebelumnya', row.qtySebelumnya)}
              {kv('Baris di sheet', `#${row.row}`)}
            </div>
          </section>
        </div>
      </>
    );
  };

  return (
    <div className="space-y-4">
      {/* Top Info + Controls */}
      <div className="bg-white border border-slate-200 rounded-lg px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-slate-900">
            RTA — Return Tracking &amp; Approval
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            {updatedAt
              ? `Update ${updatedAt} · ${allRows.length} data`
              : 'Membaca spreadsheet 2. Response Retur (tab RETUR BUAH)'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => loadData()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setSettingsOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
          >
            <FolderCog className="w-3.5 h-3.5" />
            Pengaturan Sheet
          </button>
        </div>
      </div>

      {/* Collapsible Sheet Settings */}
      {settingsOpen && (
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-900">
              Sumber Spreadsheet Google Sheets RTA
            </h3>
            <button
              type="button"
              onClick={handleResetSheetSettings}
              className="text-xs text-sky-700 hover:underline cursor-pointer"
            >
              Kembalikan ke Default
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Spreadsheet ID atau URL
              </label>
              <input
                type="text"
                value={sheetIdDraft}
                onChange={(e) => setSheetIdDraft(e.target.value)}
                placeholder={RTA_DEFAULT_SHEET_ID}
                className="w-full px-3 py-1.5 text-xs font-mono border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Nama Tab Sheet
              </label>
              <input
                type="text"
                value={sheetNameDraft}
                onChange={(e) => setSheetNameDraft(e.target.value)}
                placeholder={RTA_DEFAULT_SHEET_NAME}
                className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-md"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="px-3 py-1.5 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleSaveSheetSettings}
              className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer"
            >
              Simpan &amp; Muat
            </button>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 text-xs text-red-800 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Gagal memuat data RTA</p>
            <p className="mt-0.5">{errorMsg}</p>
          </div>
        </div>
      )}

      {/* Status Tabs */}
      <div className="flex flex-wrap gap-2">
        {TAB_DEFS.map((t) => {
          const active = activeTab === t.key;
          return (
            <button
              key={t.key || 'all'}
              type="button"
              onClick={() => {
                setActiveTab(t.key);
                setShownCount(40);
              }}
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-full border transition-colors cursor-pointer ${
                active
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {t.dotColor && (
                <span className={`w-2 h-2 rounded-full ${t.dotColor} shrink-0`} />
              )}
              <span>{t.label}</span>
              <span
                className={`font-mono text-[11px] px-1.5 rounded-full tabular-nums ${
                  active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {tabCounts[t.key]}
              </span>
            </button>
          );
        })}
      </div>

      {/* Search & Filter Card */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-visible">
        <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-3">
          <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
            <Search className="w-3.5 h-3.5 text-slate-400" />
            Cari &amp; filter
          </span>
          <div className="flex items-center gap-2.5">
            <span className="hidden sm:inline text-[11px] text-slate-400">
              tekan{' '}
              <kbd className="px-1.5 py-0.5 text-[10px] font-mono bg-slate-100 border border-slate-200 rounded">
                /
              </kbd>{' '}
              untuk cari
            </span>
            <button
              type="button"
              onClick={resetAllFilters}
              className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded cursor-pointer"
            >
              Reset
            </button>
          </div>
        </div>

        <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
          <div className="lg:col-span-3">
            <label htmlFor="rta-q" className="block text-[11px] font-medium text-slate-600 mb-1">
              Cari bebas
            </label>
            <input
              ref={searchInputRef}
              id="rta-q"
              type="search"
              value={searchQ}
              onChange={(e) => {
                setSearchQ(e.target.value);
                setShownCount(40);
              }}
              placeholder="outlet, PIC, buah, alasan…"
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500/20 focus:border-sky-500"
            />
          </div>

          <div className="lg:col-span-3">
            <SearchCombobox
              id="rta-outlet"
              label="Outlet"
              placeholder="Semua outlet — ketik / pilih"
              value={outletFilter}
              options={outletCombos}
              onChange={(v) => {
                setOutletFilter(v);
                setShownCount(40);
              }}
            />
          </div>

          <div className="lg:col-span-2">
            <SearchCombobox
              id="rta-item"
              label="Buah / bahan baku"
              placeholder="Semua buah — ketik / pilih"
              value={itemFilter}
              options={itemCombos}
              onChange={(v) => {
                setItemFilter(v);
                setShownCount(40);
              }}
            />
          </div>

          <div className="lg:col-span-2">
            <label htmlFor="rta-jenis" className="block text-[11px] font-medium text-slate-600 mb-1">
              Jenis
            </label>
            <select
              id="rta-jenis"
              value={jenisFilter}
              onChange={(e) => {
                setJenisFilter(e.target.value);
                setShownCount(40);
              }}
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
            >
              <option value="">Semua</option>
              {jenisOptions.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2 flex items-end gap-2">
            <div className="flex-1 min-w-0">
              <label
                htmlFor="rta-period"
                className="block text-[11px] font-medium text-slate-600 mb-1"
              >
                Periode
              </label>
              <select
                id="rta-period"
                value={periodFilter}
                onChange={(e) => {
                  const v = e.target.value;
                  setPeriodFilter(v);
                  if (v !== 'day') setDayFilter('');
                  if (v !== 'range') {
                    setFromFilter('');
                    setToFilter('');
                  }
                  setShownCount(40);
                }}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              >
                <option value="">Semua waktu</option>
                <optgroup label="Cepat">
                  <option value="today">Hari ini</option>
                  <option value="yesterday">Kemarin</option>
                  <option value="7d">7 hari terakhir</option>
                  <option value="30d">30 hari terakhir</option>
                  <option value="mtd">Bulan ini</option>
                </optgroup>
                {monthOptions.length > 0 && (
                  <optgroup label="Per bulan">
                    {monthOptions.map((m) => (
                      <option key={m} value={`m:${m}`}>
                        {formatRtaMonthLabel(m)}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Lainnya">
                  <option value="day">Tanggal tertentu…</option>
                  <option value="range">Rentang custom…</option>
                </optgroup>
              </select>
            </div>
            <button
              type="button"
              onClick={() => setAdvOpen((v) => !v)}
              className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border cursor-pointer ${
                advCount > 0 || advOpen
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Lainnya{advCount > 0 ? ` (${advCount})` : ''}</span>
            </button>
          </div>
        </div>

        {(periodFilter === 'day' || periodFilter === 'range') && (
          <div className="px-3.5 pb-3 flex flex-wrap gap-3">
            {periodFilter === 'day' && (
              <div className="w-44">
                <label htmlFor="rta-day" className="block text-[11px] font-medium text-slate-600 mb-1">
                  Tanggal
                </label>
                <input
                  id="rta-day"
                  type="date"
                  value={dayFilter}
                  onChange={(e) => {
                    setDayFilter(e.target.value);
                    setShownCount(40);
                  }}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                />
              </div>
            )}
            {periodFilter === 'range' && (
              <>
                <div className="w-44">
                  <label
                    htmlFor="rta-from"
                    className="block text-[11px] font-medium text-slate-600 mb-1"
                  >
                    Dari
                  </label>
                  <input
                    id="rta-from"
                    type="date"
                    value={fromFilter}
                    onChange={(e) => {
                      setFromFilter(e.target.value);
                      setShownCount(40);
                    }}
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                  />
                </div>
                <div className="w-44">
                  <label htmlFor="rta-to" className="block text-[11px] font-medium text-slate-600 mb-1">
                    Sampai
                  </label>
                  <input
                    id="rta-to"
                    type="date"
                    value={toFilter}
                    onChange={(e) => {
                      setToFilter(e.target.value);
                      setShownCount(40);
                    }}
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                  />
                </div>
              </>
            )}
          </div>
        )}

        {advOpen && (
          <div className="p-3.5 border-t border-slate-200 bg-slate-50 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label htmlFor="rta-area" className="block text-[11px] font-medium text-slate-600 mb-1">
                Area
              </label>
              <select
                id="rta-area"
                value={areaFilter}
                onChange={(e) => {
                  setAreaFilter(e.target.value);
                  setShownCount(40);
                }}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              >
                <option value="">Semua</option>
                {areaOptions.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="rta-kategori"
                className="block text-[11px] font-medium text-slate-600 mb-1"
              >
                Kategori pengajuan
              </label>
              <select
                id="rta-kategori"
                value={kategoriFilter}
                onChange={(e) => {
                  setKategoriFilter(e.target.value);
                  setShownCount(40);
                }}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              >
                <option value="">Semua</option>
                {kategoriOptions.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="rta-kissue"
                className="block text-[11px] font-medium text-slate-600 mb-1"
              >
                Kategori issue
              </label>
              <select
                id="rta-kissue"
                value={kIssueFilter}
                onChange={(e) => {
                  setKIssueFilter(e.target.value);
                  setShownCount(40);
                }}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              >
                <option value="">Semua</option>
                {kIssueOptions.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="rta-fu" className="block text-[11px] font-medium text-slate-600 mb-1">
                Follow up purchasing
              </label>
              <select
                id="rta-fu"
                value={fuFilter}
                onChange={(e) => {
                  setFuFilter(e.target.value);
                  setShownCount(40);
                }}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              >
                <option value="">Semua</option>
                {fuOptions.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {activeChips.length > 0 && (
          <div className="px-3.5 pb-3 flex flex-wrap gap-1.5">
            {activeChips.map((chip) => (
              <span
                key={chip.key}
                className="inline-flex items-center gap-1 bg-sky-50 text-sky-800 border border-sky-200 rounded-full px-2.5 py-0.5 text-[11px] font-medium"
              >
                <span>{chip.label}</span>
                <button
                  type="button"
                  onClick={chip.clear}
                  aria-label="Hapus filter"
                  className="hover:text-sky-950 ml-0.5 cursor-pointer"
                >
                  ✕
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Master-Detail Split Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left: Submission List */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col lg:h-[calc(100vh-310px)] lg:min-h-[460px]">
          <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0 bg-white">
            <span className="text-xs font-semibold text-slate-700">Daftar pengajuan</span>
            <div className="flex items-center gap-2.5">
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                {viewRows.length} dari {allRows.length}
              </span>
              <select
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value as 'desc' | 'asc')}
                aria-label="Urutan"
                className="px-2 py-1 text-xs bg-white border border-slate-200 rounded-md"
              >
                <option value="desc">Terbaru</option>
                <option value="asc">Terlama</option>
              </select>
            </div>
          </div>

          <div className="overflow-auto flex-1">
            {loading && allRows.length === 0 ? (
              <div className="py-16 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
                <Loader2 className="w-5 h-5 animate-spin text-slate-400" />
                <span>Memuat data RTA…</span>
              </div>
            ) : viewRows.length === 0 ? (
              <div className="py-14 px-5 text-center">
                <p className="text-sm font-semibold text-slate-900">Tidak ada data</p>
                <p className="text-xs text-slate-500 mt-1">
                  Coba ubah filter atau kata pencarian.
                </p>
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="mt-4 px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
                >
                  Reset filter
                </button>
              </div>
            ) : (
              <div>
                {viewRows.slice(0, shownCount).map((r) => {
                  const isSelected = r.row === selectedRowNum;
                  const alasan = r.deskripsi || r.alasanRetur || r.alasanDetail || '';
                  const itemLabel = r.item || r.kategoriIssue || '(item tidak diisi)';

                  return (
                    <div
                      key={r.row}
                      onClick={() => selectRow(r.row)}
                      className={`relative grid grid-cols-[52px_minmax(0,1fr)_auto] gap-3 items-center px-4 py-3 border-b border-slate-100 cursor-pointer transition-colors ${
                        isSelected ? 'bg-sky-50/80' : 'hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className={`absolute left-0 top-0 bottom-0 w-1 ${statusStripeColor(
                          r.status
                        )}`}
                      />

                      {/* Thumbnail */}
                      <div className="w-13 h-13 rounded-md bg-slate-100 border border-slate-200 relative overflow-hidden flex items-center justify-center text-[10px] text-slate-400 text-center leading-tight">
                        {r.images.length > 0 ? (
                          <>
                            <DriveImageThumb
                              fileId={r.images[0]}
                              accessToken={workspaceToken}
                              alt={itemLabel}
                              className="w-full h-full object-cover"
                              fallback={<span>img</span>}
                            />
                            {r.images.length > 1 && (
                              <span className="absolute right-0.5 bottom-0.5 bg-black/75 text-white text-[9px] px-1.5 rounded-full font-mono">
                                {r.images.length}
                              </span>
                            )}
                          </>
                        ) : (
                          <span>
                            no
                            <br />
                            img
                          </span>
                        )}
                      </div>

                      {/* Main body */}
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <b className="text-[13px] font-semibold text-slate-900 truncate">
                            {r.outlet || '-'}
                          </b>
                          <span className="text-[10px] bg-slate-100 text-slate-600 rounded px-1.5 py-0.5 font-medium">
                            {r.jenis}
                          </span>
                        </div>
                        <div className="text-xs text-slate-800 truncate mt-0.5">
                          <b className="font-medium">{itemLabel}</b>
                          {r.qty ? ` · ${r.qty}` : ''}
                          {alasan ? <span className="text-slate-500"> — {alasan}</span> : null}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate mt-0.5">
                          {formatRtaDisplayDate(r.timestamp)} · {r.pic || '-'}
                          {r.followUp ? ` · FU: ${r.followUp}` : ''}
                        </div>
                      </div>

                      {/* Status & Age */}
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${statusBadgeClasses(
                            r.status
                          )}`}
                        >
                          {r.approved && '✔ '}
                          {r.status}
                        </span>
                        <div className="hidden sm:block">{renderAgeBadge(r)}</div>
                      </div>
                    </div>
                  );
                })}

                {viewRows.length > shownCount && (
                  <div className="py-3 text-center">
                    <button
                      type="button"
                      onClick={() => setShownCount((c) => c + 40)}
                      className="px-4 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
                    >
                      Muat {Math.min(40, viewRows.length - shownCount)} lagi (
                      {viewRows.length - shownCount} tersisa)
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Right: Docked Detail Panel (Desktop) */}
        <aside className="hidden lg:flex lg:flex-col lg:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden lg:h-[calc(100vh-310px)] lg:min-h-[460px]">
          <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0 bg-white">
            <span className="text-xs font-semibold text-slate-700">
              {selectedRow ? `Detail #${selectedRow.row}` : 'Detail'}
            </span>
            {selectedRow && (
              <div className="flex items-center gap-1.5 text-xs">
                <button
                  type="button"
                  disabled={selectedIndex <= 0}
                  onClick={() => moveSelection(-1)}
                  aria-label="Sebelumnya"
                  className="px-2 py-0.5 text-[11px] border border-slate-200 rounded hover:bg-slate-50 disabled:opacity-35 cursor-pointer"
                >
                  ◀
                </button>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {selectedIndex + 1}/{viewRows.length}
                </span>
                <button
                  type="button"
                  disabled={selectedIndex >= viewRows.length - 1}
                  onClick={() => moveSelection(1)}
                  aria-label="Berikutnya"
                  className="px-2 py-0.5 text-[11px] border border-slate-200 rounded hover:bg-slate-50 disabled:opacity-35 cursor-pointer"
                >
                  ▶
                </button>
              </div>
            )}
          </div>

          <div ref={detailScrollRef} className="overflow-auto flex-1">
            {!selectedRow ? (
              <div className="py-16 px-6 text-center text-xs text-slate-500">
                <p className="font-medium text-slate-700">Pilih satu pengajuan dari daftar</p>
                <p className="mt-1">
                  Bukti &amp; status tampil di sini. Pakai{' '}
                  <kbd className="px-1 py-0.5 text-[10px] font-mono bg-slate-100 border border-slate-200 rounded">
                    ↑
                  </kbd>{' '}
                  <kbd className="px-1 py-0.5 text-[10px] font-mono bg-slate-100 border border-slate-200 rounded">
                    ↓
                  </kbd>{' '}
                  untuk pindah cepat.
                </p>
              </div>
            ) : (
              renderDetailPanelContent(selectedRow)
            )}
          </div>
        </aside>
      </div>

      {/* Mobile Slide-over Detail Drawer */}
      {mobileDetailOpen && selectedRow && (
        <div className="fixed inset-0 z-50 lg:hidden flex justify-end">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileDetailOpen(false)}
          />
          <aside className="relative z-10 w-full max-w-lg bg-white h-full flex flex-col shadow-2xl">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800">
                Detail #{selectedRow.row}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={selectedIndex <= 0}
                  onClick={() => moveSelection(-1)}
                  className="px-2 py-0.5 text-xs border border-slate-200 rounded disabled:opacity-35"
                >
                  ◀
                </button>
                <span className="font-mono text-[11px] text-slate-500">
                  {selectedIndex + 1}/{viewRows.length}
                </span>
                <button
                  type="button"
                  disabled={selectedIndex >= viewRows.length - 1}
                  onClick={() => moveSelection(1)}
                  className="px-2 py-0.5 text-xs border border-slate-200 rounded disabled:opacity-35"
                >
                  ▶
                </button>
                <button
                  type="button"
                  onClick={() => setMobileDetailOpen(false)}
                  className="ml-2 px-2 py-0.5 text-xs border border-slate-200 rounded text-slate-700"
                >
                  ✕ Tutup
                </button>
              </div>
            </div>
            <div className="overflow-auto flex-1">{renderDetailPanelContent(selectedRow)}</div>
          </aside>
        </div>
      )}

      {/* Fullscreen Lightbox */}
      {lightboxOpen && detailImages[imgIdx] && (
        <div
          onClick={() => setLightboxOpen(false)}
          className="fixed inset-0 z-[120] bg-black/90 flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setLightboxOpen(false);
            }}
            aria-label="Tutup lightbox"
            className="absolute right-4 top-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>

          {detailImages.length > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  stepImage(-1);
                }}
                aria-label="Gambar sebelumnya"
                className="absolute left-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  stepImage(1);
                }}
                aria-label="Gambar berikutnya"
                className="absolute right-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </>
          )}

          <div onClick={(e) => e.stopPropagation()} className="max-w-[92vw] max-h-[86vh] flex items-center justify-center">
            {lightboxLoading ? (
              <Loader2 className="w-8 h-8 animate-spin text-white" />
            ) : lightboxSrc ? (
              <img
                src={lightboxSrc}
                alt={detailImages[imgIdx].label}
                className="max-w-[92vw] max-h-[84vh] rounded-lg object-contain"
              />
            ) : (
              <div className="text-center text-sm text-slate-300">
                <p>Gambar tidak dapat dimuat langsung.</p>
                <a
                  href={driveOpenUrl(detailImages[imgIdx].id)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 mt-2 text-amber-400 hover:underline"
                >
                  Buka di Google Drive <ExternalLink className="w-4 h-4" />
                </a>
              </div>
            )}
          </div>

          <div className="absolute bottom-4 left-0 right-0 text-center text-xs text-slate-300">
            {detailImages[imgIdx].label} · {imgIdx + 1}/{detailImages.length}
          </div>
        </div>
      )}
    </div>
  );
}
