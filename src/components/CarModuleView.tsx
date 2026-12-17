import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  Download,
  ExternalLink,
  FolderCog,
  FolderOpen,
  Link2,
  Loader2,
  MessageSquareShare,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Square,
} from 'lucide-react';
import {
  DEFAULT_ROOT_FOLDER_ID,
  DEFAULT_WA_NUMBER,
  type CarAnomalyCostDriver,
  type CarAnomalyInTito,
  type CarAnomalyPenyusutan,
  type CarAnomalyProcess,
  type CarAnomalySO,
  type CarAnomalyVariance,
  type CarAuditResult,
  type CriticalStoreCheckResult,
  type DriveStoreEntry,
  type DriveYearNode,
} from '../lib/car/carConfig';
import { formatRupiah } from '../lib/car/carEngine';
import {
  fetchDriveTree,
  fetchStoresInMonth,
  runLiveCarAudit,
  runLiveCriticalStoreCheck,
  WorkspaceAuthExpiredError,
} from '../lib/car/googleWorkspaceApi';
import { GoogleSignInButton } from './AuthGate';

interface CarModuleViewProps {
  workspaceToken: string | null;
  onConnectWorkspace: () => Promise<void>;
  connectingWorkspace: boolean;
  onTokenExpired: () => void;
}

type CarSubPage = 'checker' | 'critical';
type CarCategoryTab = 'variance' | 'so' | 'penyusutan' | 'intito' | 'cd' | 'pm';
type SortMode = 'rp_desc' | 'date_asc' | 'date_desc' | 'count_desc' | 'name_asc';
type DirectionFilter = 'all' | 'over' | 'under';

const ROOT_FOLDER_STORAGE_KEY = 'vericost_car_root_folder_id';
const CHECKED_ITEMS_STORAGE_PREFIX = 'vericost_car_checked_';

function loadCheckedSet(spreadsheetId: string): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(CHECKED_ITEMS_STORAGE_PREFIX + spreadsheetId);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveCheckedSet(spreadsheetId: string, state: Record<string, boolean>) {
  try {
    localStorage.setItem(CHECKED_ITEMS_STORAGE_PREFIX + spreadsheetId, JSON.stringify(state));
  } catch {
    // ignore storage quota issues
  }
}

function csvCell(val: string | number): string {
  const str = String(val ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const lines = [
    headers.map(csvCell).join(','),
    ...rows.map((row) => row.map(csvCell).join(',')),
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function getWibTimeString(): string {
  try {
    const now = new Date();
    const parts = new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const h = parts.find((p) => p.type === 'hour')?.value || '00';
    const m = parts.find((p) => p.type === 'minute')?.value || '00';
    return `${h}:${m} WIB`;
  } catch {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} WIB`;
  }
}

export function CarModuleView({
  workspaceToken,
  onConnectWorkspace,
  connectingWorkspace,
  onTokenExpired,
}: CarModuleViewProps) {
  const [subPage, setSubPage] = useState<CarSubPage>('checker');

  // Drive configuration & navigation state
  const [rootFolderId, setRootFolderId] = useState<string>(() => {
    try {
      return localStorage.getItem(ROOT_FOLDER_STORAGE_KEY) || DEFAULT_ROOT_FOLDER_ID;
    } catch {
      return DEFAULT_ROOT_FOLDER_ID;
    }
  });
  const [folderSettingsOpen, setFolderSettingsOpen] = useState(false);
  const [folderIdDraft, setFolderIdDraft] = useState(rootFolderId);

  const [driveTree, setDriveTree] = useState<DriveYearNode[]>([]);
  const [loadingTree, setLoadingTree] = useState(false);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [selectedYear, setSelectedYear] = useState<number | ''>('');
  const [selectedMonthId, setSelectedMonthId] = useState<string>('');

  const [stores, setStores] = useState<DriveStoreEntry[]>([]);
  const [storeTotalFiles, setStoreTotalFiles] = useState(0);
  const [storeSampleNames, setStoreSampleNames] = useState<string[]>([]);
  const [loadingStores, setLoadingStores] = useState(false);
  const [storesError, setStoresError] = useState<string | null>(null);

  // Anomaly Checker state
  const [selectedStoreId, setSelectedStoreId] = useState<string>('');
  const [useManualLink, setUseManualLink] = useState(false);
  const [manualUrl, setManualUrl] = useState('');
  const [runningAudit, setRunningAudit] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditResult, setAuditResult] = useState<CarAuditResult | null>(null);

  // Anomaly Checker filter & review state
  const [activeCategory, setActiveCategory] = useState<CarCategoryTab>('variance');
  const [searchTerm, setSearchTerm] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>('rp_desc');
  const [directionFilter, setDirectionFilter] = useState<DirectionFilter>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [minRp, setMinRp] = useState<string>('');
  const [hideChecked, setHideChecked] = useState(false);
  const [checkedMap, setCheckedMap] = useState<Record<string, boolean>>({});

  // Critical Finding state
  const [targetDate, setTargetDate] = useState<number>(() => {
    const yesterday = new Date(Date.now() - 86400000).getDate();
    return Math.min(31, Math.max(1, yesterday));
  });
  const [scanningCritical, setScanningCritical] = useState(false);
  const [scanProgress, setScanProgress] = useState<{ done: number; total: number }>({
    done: 0,
    total: 0,
  });
  const [criticalResults, setCriticalResults] = useState<CriticalStoreCheckResult[]>([]);
  const [criticalScannedDate, setCriticalScannedDate] = useState<number | null>(null);
  const [selectedCriticalIds, setSelectedCriticalIds] = useState<Record<string, boolean>>({});
  const [waNumber, setWaNumber] = useState<string>(DEFAULT_WA_NUMBER);
  const [copiedFeedback, setCopiedFeedback] = useState<'report' | 'wa' | null>(null);
  const [showCompleteStores, setShowCompleteStores] = useState(false);
  const [showFailedStores, setShowFailedStores] = useState(true);
  const cancelScanRef = useRef(false);

  const handleWorkspaceError = useCallback(
    (err: unknown, fallbackMessage: string): string => {
      if (err instanceof WorkspaceAuthExpiredError) {
        setAuthNotice(err.message);
        onTokenExpired();
        return err.message;
      }
      return err instanceof Error ? err.message : fallbackMessage;
    },
    [onTokenExpired]
  );

  // Load Drive tree when token or rootFolderId changes
  const loadDriveTree = useCallback(
    async (forceRefresh = false) => {
      if (!workspaceToken) return;
      setLoadingTree(true);
      setTreeError(null);
      setAuthNotice(null);
      try {
        const tree = await fetchDriveTree(workspaceToken, rootFolderId, forceRefresh);
        setDriveTree(tree);
        if (tree.length > 0) {
          const currentYear = new Date().getFullYear();
          const currentMonth = new Date().getMonth() + 1;
          const preferredYear = tree.find((y) => y.year === currentYear) || tree[0];
          setSelectedYear(preferredYear.year);
          if (preferredYear.months.length > 0) {
            const preferredMonth =
              preferredYear.months.find((m) => m.num === currentMonth) ||
              preferredYear.months[preferredYear.months.length - 1];
            setSelectedMonthId(preferredMonth.id);
          } else {
            setSelectedMonthId('');
          }
        } else {
          setSelectedYear('');
          setSelectedMonthId('');
          setStores([]);
        }
      } catch (err) {
        setTreeError(handleWorkspaceError(err, 'Gagal membaca struktur folder Google Drive.'));
      } finally {
        setLoadingTree(false);
      }
    },
    [workspaceToken, rootFolderId, handleWorkspaceError]
  );

  useEffect(() => {
    if (workspaceToken) {
      loadDriveTree(false);
    }
  }, [workspaceToken, loadDriveTree]);

  // Available months for selected year
  const availableMonths = useMemo(() => {
    const yearNode = driveTree.find((y) => y.year === selectedYear);
    return yearNode ? yearNode.months : [];
  }, [driveTree, selectedYear]);

  // Load stores when selectedMonthId changes
  const loadStoresForMonth = useCallback(
    async (monthId: string) => {
      if (!workspaceToken || !monthId) {
        setStores([]);
        setStoreTotalFiles(0);
        setStoreSampleNames([]);
        return;
      }
      setLoadingStores(true);
      setStoresError(null);
      try {
        const res = await fetchStoresInMonth(workspaceToken, monthId);
        setStores(res.stores);
        setStoreTotalFiles(res.total);
        setStoreSampleNames(res.sample);
        const firstValid = res.stores.find((s) => s.ok);
        setSelectedStoreId(firstValid ? firstValid.id : '');
      } catch (err) {
        setStoresError(handleWorkspaceError(err, 'Gagal membaca daftar store pada bulan ini.'));
      } finally {
        setLoadingStores(false);
      }
    },
    [workspaceToken, handleWorkspaceError]
  );

  useEffect(() => {
    if (workspaceToken && selectedMonthId) {
      loadStoresForMonth(selectedMonthId);
    }
  }, [workspaceToken, selectedMonthId, loadStoresForMonth]);

  function handleYearChange(newYear: number) {
    setSelectedYear(newYear);
    const node = driveTree.find((y) => y.year === newYear);
    if (node && node.months.length > 0) {
      setSelectedMonthId(node.months[node.months.length - 1].id);
    } else {
      setSelectedMonthId('');
      setStores([]);
    }
  }

  function handleSaveRootFolder() {
    const trimmed = folderIdDraft.trim();
    if (!trimmed) return;
    // Allow pasting full Drive folder URL or raw ID
    const urlMatch = trimmed.match(/folders\/([-\w]{20,})/);
    const cleanId = urlMatch ? urlMatch[1] : trimmed;
    setRootFolderId(cleanId);
    setFolderIdDraft(cleanId);
    try {
      localStorage.setItem(ROOT_FOLDER_STORAGE_KEY, cleanId);
    } catch {
      // ignore
    }
    setFolderSettingsOpen(false);
  }

  function handleResetRootFolder() {
    setRootFolderId(DEFAULT_ROOT_FOLDER_ID);
    setFolderIdDraft(DEFAULT_ROOT_FOLDER_ID);
    try {
      localStorage.removeItem(ROOT_FOLDER_STORAGE_KEY);
    } catch {
      // ignore
    }
    setFolderSettingsOpen(false);
  }

  // Run Anomaly Checker
  async function handleRunAudit() {
    if (!workspaceToken) return;
    const target = useManualLink ? manualUrl.trim() : selectedStoreId;
    if (!target) {
      setAuditError(
        useManualLink
          ? 'Masukkan URL atau ID Google Spreadsheet terlebih dahulu.'
          : 'Pilih store yang valid terlebih dahulu.'
      );
      return;
    }

    setRunningAudit(true);
    setAuditError(null);
    try {
      const result = await runLiveCarAudit(workspaceToken, target);
      setAuditResult(result);
      setCheckedMap(loadCheckedSet(result.spreadsheetId));
      // Pick first non-empty tab automatically for immediate clarity
      if (result.anomaliesVar.length > 0) setActiveCategory('variance');
      else if (result.anomaliesSO.length > 0) setActiveCategory('so');
      else if (result.anomaliesPen.length > 0) setActiveCategory('penyusutan');
      else if (result.anomaliesInTito.length > 0) setActiveCategory('intito');
      else if (result.anomaliesCD.length > 0) setActiveCategory('cd');
      else if (result.anomaliesPM.length > 0) setActiveCategory('pm');
      else setActiveCategory('variance');
    } catch (err) {
      setAuditError(handleWorkspaceError(err, 'Gagal menganalisis spreadsheet store.'));
    } finally {
      setRunningAudit(false);
    }
  }

  function toggleCheckedRow(rowKey: string) {
    if (!auditResult) return;
    setCheckedMap((prev) => {
      const next = { ...prev, [rowKey]: !prev[rowKey] };
      if (!next[rowKey]) delete next[rowKey];
      saveCheckedSet(auditResult.spreadsheetId, next);
      return next;
    });
  }

  function handleResetFilters() {
    setSearchTerm('');
    setDirectionFilter('all');
    setDateFrom('');
    setDateTo('');
    setMinRp('');
    setHideChecked(false);
    setSortMode(activeCategory === 'variance' ? 'rp_desc' : 'date_asc');
  }

  // Derived filtered views for Anomaly Checker
  const dFrom = dateFrom ? parseInt(dateFrom, 10) : null;
  const dTo = dateTo ? parseInt(dateTo, 10) : null;
  const minRpNum = minRp ? parseFloat(minRp) : 0;
  const q = searchTerm.trim().toLowerCase();

  const filteredVariance = useMemo<Array<{ key: string; row: CarAnomalyVariance }>>(() => {
    if (!auditResult) return [];
    const list = auditResult.anomaliesVar
      .map((row, idx) => ({
        key: `var:${row.item}:${row.date}:${row.arahLabel}:${idx}`,
        row,
      }))
      .filter(({ key, row }) => {
        if (hideChecked && checkedMap[key]) return false;
        if (directionFilter === 'over' && !row.isOveruse) return false;
        if (directionFilter === 'under' && row.isOveruse) return false;
        if (dFrom !== null && row.date < dFrom) return false;
        if (dTo !== null && row.date > dTo) return false;
        if (minRpNum > 0 && row.lossRp < minRpNum) return false;
        if (q) {
          const hay = [
            row.item,
            row.category,
            `tgl ${row.date}`,
            row.arahLabel,
            row.uom,
            row.equivNote,
            row.priceDetail,
            ...row.causes,
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

    list.sort((a, b) => {
      if (sortMode === 'rp_desc') return b.row.lossRp - a.row.lossRp || a.row.date - b.row.date;
      if (sortMode === 'date_asc') return a.row.date - b.row.date || b.row.lossRp - a.row.lossRp;
      if (sortMode === 'date_desc') return b.row.date - a.row.date || b.row.lossRp - a.row.lossRp;
      if (sortMode === 'name_asc') return a.row.item.localeCompare(b.row.item) || a.row.date - b.row.date;
      return b.row.lossRp - a.row.lossRp;
    });
    return list;
  }, [auditResult, hideChecked, checkedMap, directionFilter, dFrom, dTo, minRpNum, q, sortMode]);

  const filteredSO = useMemo<
    Array<{ key: string; item: string; entries: CarAnomalySO[]; firstDate: number }>
  >(() => {
    if (!auditResult) return [];
    const grouped = new Map<string, CarAnomalySO[]>();
    for (const row of auditResult.anomaliesSO) {
      if (dFrom !== null && row.date < dFrom) continue;
      if (dTo !== null && row.date > dTo) continue;
      if (q) {
        const hay = `${row.item} tgl ${row.date} ${row.area} ${row.issue}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      const arr = grouped.get(row.item) || [];
      arr.push(row);
      grouped.set(row.item, arr);
    }

    const list = Array.from(grouped.entries())
      .map(([item, entries]) => {
        const sorted = [...entries].sort((a, b) => a.date - b.date);
        return {
          key: `so:${item}`,
          item,
          entries: sorted,
          firstDate: sorted[0]?.date ?? 99,
        };
      })
      .filter((g) => !(hideChecked && checkedMap[g.key]));

    list.sort((a, b) => {
      if (sortMode === 'count_desc') return b.entries.length - a.entries.length || a.item.localeCompare(b.item);
      if (sortMode === 'date_desc') return b.firstDate - a.firstDate;
      if (sortMode === 'name_asc') return a.item.localeCompare(b.item);
      return a.firstDate - b.firstDate || a.item.localeCompare(b.item);
    });
    return list;
  }, [auditResult, dFrom, dTo, q, hideChecked, checkedMap, sortMode]);

  const filteredPenyusutan = useMemo<Array<{ key: string; row: CarAnomalyPenyusutan }>>(() => {
    if (!auditResult) return [];
    const list = auditResult.anomaliesPen
      .map((row, idx) => ({ key: `pen:${row.item}:${row.date}:${idx}`, row }))
      .filter(({ key, row }) => {
        if (hideChecked && checkedMap[key]) return false;
        if (dFrom !== null && row.date < dFrom) return false;
        if (dTo !== null && row.date > dTo) return false;
        if (q) {
          const hay = `${row.item} tgl ${row.date} ${row.note}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    list.sort((a, b) => {
      if (sortMode === 'date_desc') return b.row.date - a.row.date;
      if (sortMode === 'name_asc') return a.row.item.localeCompare(b.row.item);
      return a.row.date - b.row.date || a.row.item.localeCompare(b.row.item);
    });
    return list;
  }, [auditResult, hideChecked, checkedMap, dFrom, dTo, q, sortMode]);

  const filteredInTito = useMemo<Array<{ key: string; row: CarAnomalyInTito }>>(() => {
    if (!auditResult) return [];
    const list = auditResult.anomaliesInTito
      .map((row, idx) => ({ key: `intito:${row.date}:${row.item}:${idx}`, row }))
      .filter(({ key, row }) => {
        if (hideChecked && checkedMap[key]) return false;
        if (dFrom !== null && row.date < dFrom) return false;
        if (dTo !== null && row.date > dTo) return false;
        if (q) {
          const hay = `${row.item} tgl ${row.date} ${row.kategori} ${row.issue}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    list.sort((a, b) => {
      if (sortMode === 'date_desc') return b.row.date - a.row.date;
      if (sortMode === 'name_asc') return a.row.item.localeCompare(b.row.item);
      return a.row.date - b.row.date || a.row.item.localeCompare(b.row.item);
    });
    return list;
  }, [auditResult, hideChecked, checkedMap, dFrom, dTo, q, sortMode]);

  const filteredCD = useMemo<Array<{ key: string; row: CarAnomalyCostDriver }>>(() => {
    if (!auditResult) return [];
    const list = auditResult.anomaliesCD
      .map((row, idx) => ({ key: `cd:${row.item}:${idx}`, row }))
      .filter(({ key, row }) => {
        if (hideChecked && checkedMap[key]) return false;
        if (q) {
          const hay = [
            row.item,
            row.fallbackNote,
            ...row.dailyDetails.map((d) => `tgl ${d.day} ${d.message}`),
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    list.sort((a, b) => {
      if (sortMode === 'name_asc') return a.row.item.localeCompare(b.row.item);
      return a.row.valActual - b.row.valActual;
    });
    return list;
  }, [auditResult, hideChecked, checkedMap, q, sortMode]);

  const filteredPM = useMemo<Array<{ key: string; row: CarAnomalyProcess }>>(() => {
    if (!auditResult) return [];
    const list = auditResult.anomaliesPM
      .map((row, idx) => ({ key: `pm:${row.process}:${row.item}:${idx}`, row }))
      .filter(({ key, row }) => {
        if (hideChecked && checkedMap[key]) return false;
        if (q) {
          const hay = `${row.process} ${row.item} ${row.issue}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    list.sort((a, b) => a.row.item.localeCompare(b.row.item));
    return list;
  }, [auditResult, hideChecked, checkedMap, q]);

  const totalFindingsCount = useMemo(() => {
    if (!auditResult) return 0;
    return (
      auditResult.anomaliesVar.length +
      auditResult.anomaliesSO.length +
      auditResult.anomaliesPen.length +
      auditResult.anomaliesInTito.length +
      auditResult.anomaliesCD.length +
      auditResult.anomaliesPM.length
    );
  }, [auditResult]);

  const checkedTotalCount = useMemo(() => Object.keys(checkedMap).length, [checkedMap]);

  function handleExportActiveCsv() {
    if (!auditResult) return;
    const safeStore = auditResult.storeName.replace(/[^a-z0-9-_]+/gi, '_');
    if (activeCategory === 'variance') {
      downloadCsv(
        `CAR_Variance_${safeStore}.csv`,
        ['Tanggal', 'Kategori', 'Item', 'Arah', 'Selisih', 'UOM', 'Ekuivalen', 'System', 'Actual', 'Persen', 'Estimasi Rp', 'Keterangan Harga', 'Indikasi Penyebab', 'Sudah Dicek'],
        filteredVariance.map(({ key, row }) => [
          row.date,
          row.category,
          row.item,
          row.arahLabel,
          row.absSel,
          row.uom,
          row.equivNote,
          row.sys,
          row.act,
          row.pctStr,
          Math.round(row.lossRp),
          row.priceDetail,
          row.causes.join(' | '),
          checkedMap[key] ? 'Ya' : 'Belum',
        ])
      );
    } else if (activeCategory === 'so') {
      downloadCsv(
        `CAR_DailySO_${safeStore}.csv`,
        ['Item', 'Tanggal', 'Area', 'Temuan', 'Sudah Dicek'],
        filteredSO.flatMap((g) =>
          g.entries.map((e) => [g.item, e.date, e.area, e.issue, checkedMap[g.key] ? 'Ya' : 'Belum'])
        )
      );
    } else if (activeCategory === 'penyusutan') {
      downloadCsv(
        `CAR_Penyusutan_${safeStore}.csv`,
        ['Tanggal', 'Item', 'System', 'Actual', 'Catatan', 'Sudah Dicek'],
        filteredPenyusutan.map(({ key, row }) => [
          row.date,
          row.item,
          row.sys,
          row.act,
          row.note,
          checkedMap[key] ? 'Ya' : 'Belum',
        ])
      );
    } else if (activeCategory === 'intito') {
      downloadCsv(
        `CAR_InTITO_${safeStore}.csv`,
        ['Tanggal', 'Kategori', 'Item', 'Temuan', 'Sudah Dicek'],
        filteredInTito.map(({ key, row }) => [
          row.date,
          row.kategori,
          row.item,
          row.issue,
          checkedMap[key] ? 'Ya' : 'Belum',
        ])
      );
    } else if (activeCategory === 'cd') {
      downloadCsv(
        `CAR_CostDrivers_${safeStore}.csv`,
        ['Item', 'Actual', 'Detail Harian', 'Sudah Dicek'],
        filteredCD.map(({ key, row }) => [
          row.item,
          row.valActual,
          row.dailyDetails.length > 0
            ? row.dailyDetails.map((d) => `Tgl ${d.day}: ${d.message}`).join(' | ')
            : row.fallbackNote,
          checkedMap[key] ? 'Ya' : 'Belum',
        ])
      );
    } else {
      downloadCsv(
        `CAR_ProcessMgmt_${safeStore}.csv`,
        ['Proses', 'Item', 'Temuan', 'Sudah Dicek'],
        filteredPM.map(({ key, row }) => [
          row.process,
          row.item,
          row.issue,
          checkedMap[key] ? 'Ya' : 'Belum',
        ])
      );
    }
  }

  // Run Critical Finding scan across all stores in the selected month (concurrency = 3)
  async function handleStartCriticalScan() {
    if (!workspaceToken || stores.length === 0 || scanningCritical) return;
    const cleanDate = Math.min(31, Math.max(1, Math.round(targetDate || 1)));
    setTargetDate(cleanDate);

    cancelScanRef.current = false;
    setScanningCritical(true);
    setCriticalResults([]);
    setSelectedCriticalIds({});
    setCriticalScannedDate(cleanDate);
    setScanProgress({ done: 0, total: stores.length });

    const results: CriticalStoreCheckResult[] = new Array(stores.length);
    let cursor = 0;
    let completed = 0;
    let authFailed = false;

    const worker = async () => {
      while (!cancelScanRef.current && !authFailed) {
        const idx = cursor;
        cursor += 1;
        if (idx >= stores.length) break;

        try {
          const res = await runLiveCriticalStoreCheck(workspaceToken, stores[idx], cleanDate);
          results[idx] = res;
        } catch (err) {
          if (err instanceof WorkspaceAuthExpiredError) {
            authFailed = true;
            setAuthNotice(err.message);
            onTokenExpired();
            break;
          }
          results[idx] = {
            store: stores[idx].name,
            spreadsheetId: stores[idx].id,
            success: false,
            missing: [],
            error: err instanceof Error ? err.message : 'Gagal membaca store.',
          };
        }

        completed += 1;
        const snapshot = results.filter((r): r is CriticalStoreCheckResult => Boolean(r));
        setScanProgress({ done: completed, total: stores.length });
        setCriticalResults([...snapshot]);
      }
    };

    const concurrency = Math.min(3, stores.length);
    await Promise.all(Array.from({ length: concurrency }, () => worker()));

    const finalList = results
      .filter((r): r is CriticalStoreCheckResult => Boolean(r))
      .sort((a, b) => a.store.localeCompare(b.store));

    setCriticalResults(finalList);

    // Pre-select all stores with missing sheets
    const initialSelected: Record<string, boolean> = {};
    finalList.forEach((r) => {
      if (r.success && r.missing.length > 0) {
        initialSelected[r.spreadsheetId] = true;
      }
    });
    setSelectedCriticalIds(initialSelected);
    setScanningCritical(false);
  }

  function handleStopCriticalScan() {
    cancelScanRef.current = true;
  }

  const missingStores = useMemo(
    () => criticalResults.filter((r) => r.success && r.missing.length > 0),
    [criticalResults]
  );
  const completeStores = useMemo(
    () => criticalResults.filter((r) => r.success && r.missing.length === 0),
    [criticalResults]
  );
  const failedStores = useMemo(
    () => criticalResults.filter((r) => !r.success),
    [criticalResults]
  );

  const selectedMissingStores = useMemo(
    () => missingStores.filter((r) => selectedCriticalIds[r.spreadsheetId]),
    [missingStores, selectedCriticalIds]
  );

  const allMissingSelected =
    missingStores.length > 0 && selectedMissingStores.length === missingStores.length;

  function toggleAllMissingStores() {
    if (allMissingSelected) {
      setSelectedCriticalIds({});
    } else {
      const next: Record<string, boolean> = {};
      missingStores.forEach((r) => {
        next[r.spreadsheetId] = true;
      });
      setSelectedCriticalIds(next);
    }
  }

  function toggleOneMissingStore(spreadsheetId: string) {
    setSelectedCriticalIds((prev) => {
      const next = { ...prev };
      if (next[spreadsheetId]) delete next[spreadsheetId];
      else next[spreadsheetId] = true;
      return next;
    });
  }

  const waMessageText = useMemo(() => {
    const timeStr = getWibTimeString();
    const lines = [
      'Selamat Siang kak, berikut store yang belum input aspek data analyst ya:',
      `terupdate pukul : ${timeStr}`,
      'Berikut item nya',
      '',
      ...selectedMissingStores.map(
        (s, idx) => `${idx + 1}. ${s.store} : ${s.missing.length} : ${s.missing.join(', ')}`
      ),
    ];
    return lines.join('\n');
  }, [selectedMissingStores]);

  const plainReportText = useMemo(() => {
    const monthLabel = availableMonths.find((m) => m.id === selectedMonthId)?.label || '';
    const header = `CRITICAL FINDING DATA ANALYST — Tgl ${criticalScannedDate ?? targetDate} ${monthLabel} ${selectedYear}`;
    const lines = [
      header,
      `Terupdate: ${getWibTimeString()}`,
      `Belum lengkap (${selectedMissingStores.length} store dipilih):`,
      ...selectedMissingStores.map(
        (s, idx) => `${idx + 1}. ${s.store} (${s.missing.length} sheet): ${s.missing.join(', ')}`
      ),
    ];
    return lines.join('\n');
  }, [
    availableMonths,
    selectedMonthId,
    criticalScannedDate,
    targetDate,
    selectedYear,
    selectedMissingStores,
  ]);

  const waHref = useMemo(() => {
    const cleanNum = waNumber.replace(/[^\d]/g, '') || DEFAULT_WA_NUMBER;
    return `https://wa.me/${cleanNum}?text=${encodeURIComponent(waMessageText)}`;
  }, [waNumber, waMessageText]);

  async function handleCopyText(text: string, type: 'report' | 'wa') {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedFeedback(type);
      setTimeout(() => setCopiedFeedback(null), 2200);
    } catch {
      // Clipboard fallback ignored if blocked by iframe policy
    }
  }

  const currentMonthMeta = availableMonths.find((m) => m.id === selectedMonthId);

  // If no Workspace token yet (e.g., after a browser refresh), show clean inline OAuth connect prompt
  if (!workspaceToken) {
    return (
      <div className="space-y-6">
        <div className="bg-white border border-slate-200 rounded-lg p-6 sm:p-8 max-w-2xl">
          <div className="flex items-start gap-3 mb-4">
            <FolderOpen className="w-5 h-5 text-sky-900 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Hubungkan Google Drive & Google Sheets untuk CAR
              </h2>
              <p className="text-sm text-slate-600 mt-1 leading-relaxed">
                Modul CAR (Comprehensive Anomaly Review) membaca struktur folder{' '}
                <span className="font-mono text-xs text-slate-800">
                  Tahun &gt; Bulan &gt; DATA ANALYSIS - NAMA STORE
                </span>{' '}
                secara langsung dengan izin hanya-baca (read-only). Token disimpan sementara di
                memori sesi browser demi keamanan.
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

          <p className="mt-4 text-xs text-slate-500">
            Folder root default:{' '}
            <span className="font-mono text-slate-700">{rootFolderId}</span>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Period & Drive Control Bar */}
      <section className="bg-white border border-slate-200 rounded-lg p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Sub-page Switcher */}
          <div className="inline-flex items-center bg-slate-100 p-1 rounded-md self-start">
            <button
              type="button"
              onClick={() => setSubPage('checker')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                subPage === 'checker'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Anomaly Checker (Per Store)
            </button>
            <button
              type="button"
              onClick={() => setSubPage('critical')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                subPage === 'critical'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Critical Finding (Lintas Store)
            </button>
          </div>

          {/* Drive Year / Month Selectors */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2">
              <label htmlFor="car-year" className="text-xs font-medium text-slate-600">
                Tahun
              </label>
              <select
                id="car-year"
                value={selectedYear}
                onChange={(e) => handleYearChange(Number(e.target.value))}
                disabled={loadingTree || driveTree.length === 0}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-900/20 focus:border-sky-900 disabled:bg-slate-100"
              >
                {driveTree.length === 0 ? (
                  <option value="">{loadingTree ? 'Memuat...' : 'Kosong'}</option>
                ) : (
                  driveTree.map((y) => (
                    <option key={y.id} value={y.year}>
                      {y.year}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="car-month" className="text-xs font-medium text-slate-600">
                Bulan
              </label>
              <select
                id="car-month"
                value={selectedMonthId}
                onChange={(e) => setSelectedMonthId(e.target.value)}
                disabled={loadingTree || availableMonths.length === 0}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-900/20 focus:border-sky-900 disabled:bg-slate-100"
              >
                {availableMonths.length === 0 ? (
                  <option value="">{loadingTree ? 'Memuat...' : 'Tidak ada bulan'}</option>
                ) : (
                  availableMonths.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label} ({m.folder})
                    </option>
                  ))
                )}
              </select>
            </div>

            <button
              type="button"
              onClick={() => loadDriveTree(true)}
              disabled={loadingTree}
              title="Muat ulang daftar folder Google Drive"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingTree ? 'animate-spin' : ''}`} />
              Segarkan Drive
            </button>

            <button
              type="button"
              onClick={() => {
                setFolderIdDraft(rootFolderId);
                setFolderSettingsOpen((v) => !v);
              }}
              title="Pengaturan ID Folder Root Drive"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors cursor-pointer"
            >
              <FolderCog className="w-3.5 h-3.5" />
              Folder Root
            </button>
          </div>
        </div>

        {/* Status / Metadata Strip */}
        <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <div>
            {loadingTree ? (
              <span className="inline-flex items-center gap-1.5 text-slate-500">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Membaca struktur folder Google Drive...
              </span>
            ) : loadingStores ? (
              <span className="inline-flex items-center gap-1.5 text-slate-500">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Memuat daftar store di {currentMonthMeta?.label || 'bulan terpilih'}...
              </span>
            ) : currentMonthMeta ? (
              <span>
                Periode{' '}
                <strong className="text-slate-900">
                  {currentMonthMeta.label} {selectedYear}
                </strong>{' '}
                ·{' '}
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {stores.length}
                </span>{' '}
                file DATA ANALYSIS ditemukan (dari {storeTotalFiles} file di folder).
              </span>
            ) : (
              <span>Pilih tahun dan bulan pada Google Drive atau gunakan link manual.</span>
            )}
          </div>
          {stores.length === 0 && storeSampleNames.length > 0 && !loadingStores && (
            <span className="text-amber-700">
              Contoh file di folder: {storeSampleNames.slice(0, 3).join(', ')}
            </span>
          )}
        </div>

        {/* Collapsible Root Folder Settings */}
        {folderSettingsOpen && (
          <div className="mt-3 pt-3 border-t border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-end gap-3 bg-slate-50 p-3 rounded-md">
            <div className="flex-1">
              <label
                htmlFor="car-root-id"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Google Drive Root Folder ID atau URL Folder
              </label>
              <input
                id="car-root-id"
                type="text"
                value={folderIdDraft}
                onChange={(e) => setFolderIdDraft(e.target.value)}
                placeholder={DEFAULT_ROOT_FOLDER_ID}
                className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-900/20 focus:border-sky-900"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSaveRootFolder}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-sky-900 hover:bg-sky-800 rounded-md cursor-pointer"
              >
                Simpan Folder
              </button>
              <button
                type="button"
                onClick={handleResetRootFolder}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
              >
                Default
              </button>
            </div>
          </div>
        )}

        {(treeError || storesError) && (
          <div className="mt-3 p-3 bg-red-50 border border-red-200 rounded-md flex items-start gap-2 text-xs text-red-800">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{treeError || storesError}</span>
          </div>
        )}
      </section>

      {/* ================================================================== */}
      {/* SUB-PAGE 1: ANOMALY CHECKER (PER STORE)                            */}
      {/* ================================================================== */}
      {subPage === 'checker' && (
        <div className="space-y-6">
          {/* Store Selection & Action Card */}
          <section className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="flex flex-col md:flex-row md:items-end gap-3">
              {!useManualLink ? (
                <div className="flex-1 min-w-0">
                  <label
                    htmlFor="car-store-select"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Pilih Store (DATA ANALYSIS)
                  </label>
                  <select
                    id="car-store-select"
                    value={selectedStoreId}
                    onChange={(e) => setSelectedStoreId(e.target.value)}
                    disabled={loadingStores || stores.length === 0}
                    className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-900/20 focus:border-sky-900 disabled:bg-slate-100"
                  >
                    {stores.length === 0 ? (
                      <option value="">
                        {loadingStores
                          ? 'Memuat daftar store...'
                          : 'Tidak ada file DATA ANALYSIS di folder bulan ini'}
                      </option>
                    ) : (
                      stores.map((s) => (
                        <option key={s.id + s.name} value={s.ok ? s.id : ''} disabled={!s.ok}>
                          {s.name}
                          {!s.ok ? ` (${s.note})` : ''}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              ) : (
                <div className="flex-1 min-w-0">
                  <label
                    htmlFor="car-manual-url"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    URL atau ID Google Spreadsheet Manual
                  </label>
                  <input
                    id="car-manual-url"
                    type="text"
                    value={manualUrl}
                    onChange={(e) => setManualUrl(e.target.value)}
                    placeholder="https://docs.google.com/spreadsheets/d/..."
                    className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-900/20 focus:border-sky-900"
                  />
                </div>
              )}

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setUseManualLink((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  {useManualLink ? 'Pilih dari Drive' : 'Link Manual'}
                </button>

                <button
                  type="button"
                  onClick={handleRunAudit}
                  disabled={runningAudit}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-sky-900 hover:bg-sky-800 disabled:opacity-60 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  {runningAudit ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Menganalisis 7 Sheet...
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" />
                      Cek Anomali
                    </>
                  )}
                </button>
              </div>
            </div>

            {auditError && (
              <div className="mt-4 p-3 bg-red-50 border border-red-200 rounded-md flex items-start gap-2 text-xs text-red-800">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{auditError}</span>
              </div>
            )}
          </section>

          {/* Audit Results Section */}
          {auditResult && (
            <div className="space-y-5">
              {/* Store Audit KPI Summary */}
              <section className="bg-white border border-slate-200 rounded-lg p-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                  <div>
                    <p className="text-xs font-medium text-slate-500">Hasil Audit CAR</p>
                    <div className="flex items-center gap-3 mt-0.5">
                      <h2 className="text-lg font-bold text-slate-900">{auditResult.storeName}</h2>
                      <a
                        href={`https://docs.google.com/spreadsheets/d/${auditResult.spreadsheetId}/edit`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-sky-800 hover:text-sky-950 underline underline-offset-2"
                      >
                        Buka Sheet
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleExportActiveCsv}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Ekspor CSV Tab Aktif
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-4">
                  <div>
                    <p className="text-xs text-slate-500">Total Temuan 6 Kategori</p>
                    <p className="text-xl font-bold font-mono text-slate-900 tabular-nums mt-0.5">
                      {totalFindingsCount}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {checkedTotalCount} item ditandai selesai dicek
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Overuse (Actual &gt; System)</p>
                    <p className="text-xl font-bold font-mono text-red-700 tabular-nums mt-0.5">
                      {formatRupiah(auditResult.varianceSummaryRp.overuseRp)}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">Estimasi potensi rugi COGS</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Underuse (Actual &lt; System)</p>
                    <p className="text-xl font-bold font-mono text-amber-700 tabular-nums mt-0.5">
                      {formatRupiah(auditResult.varianceSummaryRp.underuseRp)}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Selisih kurang catat / SO lebih
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Total Dampak Variance</p>
                    <p className="text-xl font-bold font-mono text-slate-900 tabular-nums mt-0.5">
                      {formatRupiah(auditResult.varianceSummaryRp.totalRp)}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {auditResult.anomaliesVar.length} baris variance memenuhi ambang
                    </p>
                  </div>
                </div>
              </section>

              {/* Category Tabs + Filter Toolbar */}
              <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                {/* 6 Category Tabs */}
                <div className="border-b border-slate-200 px-3 pt-2 flex items-center gap-1 overflow-x-auto">
                  {(
                    [
                      { key: 'variance', label: 'Variance - Usage', count: auditResult.anomaliesVar.length },
                      { key: 'so', label: 'Daily - SO', count: auditResult.anomaliesSO.length },
                      { key: 'penyusutan', label: 'Penyusutan', count: auditResult.anomaliesPen.length },
                      { key: 'intito', label: 'In, TITO', count: auditResult.anomaliesInTito.length },
                      { key: 'cd', label: 'Cost Drivers', count: auditResult.anomaliesCD.length },
                      { key: 'pm', label: 'Process Mgmt', count: auditResult.anomaliesPM.length },
                    ] as const
                  ).map((tab) => {
                    const active = activeCategory === tab.key;
                    return (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => {
                          setActiveCategory(tab.key);
                          if (tab.key === 'variance') setSortMode('rp_desc');
                          else if (tab.key === 'so') setSortMode('count_desc');
                          else setSortMode('date_asc');
                        }}
                        className={`px-3.5 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap flex items-center gap-2 ${
                          active
                            ? 'border-sky-900 text-sky-900'
                            : 'border-transparent text-slate-500 hover:text-slate-900'
                        }`}
                      >
                        <span>{tab.label}</span>
                        <span
                          className={`font-mono text-[11px] tabular-nums ${
                            active ? 'text-sky-900' : 'text-slate-400'
                          }`}
                        >
                          ({tab.count})
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Filter & Search Bar */}
                <div className="p-4 bg-slate-50/70 border-b border-slate-200 space-y-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="relative flex-1 min-w-[210px]">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        placeholder="Cari item, kategori, tanggal, atau indikasi..."
                        className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-900/20 focus:border-sky-900"
                      />
                    </div>

                    <select
                      value={sortMode}
                      onChange={(e) => setSortMode(e.target.value as SortMode)}
                      aria-label="Urutkan temuan"
                      className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-800 focus:outline-none focus:border-sky-900"
                    >
                      {activeCategory === 'variance' && (
                        <option value="rp_desc">Urut: Rp terbesar</option>
                      )}
                      {activeCategory === 'so' && (
                        <option value="count_desc">Urut: Temuan terbanyak</option>
                      )}
                      <option value="date_asc">Urut: Tanggal (1 → 31)</option>
                      <option value="date_desc">Urut: Tanggal (31 → 1)</option>
                      <option value="name_asc">Urut: Nama item (A–Z)</option>
                    </select>

                    {activeCategory === 'variance' && (
                      <>
                        <select
                          value={directionFilter}
                          onChange={(e) => setDirectionFilter(e.target.value as DirectionFilter)}
                          aria-label="Filter arah selisih"
                          className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-800 focus:outline-none focus:border-sky-900"
                        >
                          <option value="all">Semua Arah</option>
                          <option value="over">Lebih Pakai (Overuse)</option>
                          <option value="under">Kurang Pakai (Underuse)</option>
                        </select>

                        <input
                          type="number"
                          min={0}
                          step={10000}
                          value={minRp}
                          onChange={(e) => setMinRp(e.target.value)}
                          placeholder="Min Rp (cth: 50000)"
                          className="w-36 px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:border-sky-900"
                        />
                      </>
                    )}

                    {(activeCategory === 'variance' ||
                      activeCategory === 'so' ||
                      activeCategory === 'penyusutan' ||
                      activeCategory === 'intito') && (
                      <div className="flex items-center gap-1.5 text-xs text-slate-600">
                        <span>Tgl</span>
                        <input
                          type="number"
                          min={1}
                          max={31}
                          value={dateFrom}
                          onChange={(e) => setDateFrom(e.target.value)}
                          placeholder="1"
                          className="w-14 px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md text-center"
                        />
                        <span>–</span>
                        <input
                          type="number"
                          min={1}
                          max={31}
                          value={dateTo}
                          onChange={(e) => setDateTo(e.target.value)}
                          placeholder="31"
                          className="w-14 px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md text-center"
                        />
                      </div>
                    )}

                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer select-none ml-auto">
                      <input
                        type="checkbox"
                        checked={hideChecked}
                        onChange={(e) => setHideChecked(e.target.checked)}
                        className="rounded border-slate-300 text-sky-900 focus:ring-sky-900"
                      />
                      Sembunyikan yang sudah dicek
                    </label>

                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded-md cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Reset
                    </button>
                  </div>
                </div>

                {/* Tab Contents */}
                <div className="p-4 sm:p-5">
                  {/* TAB 1: VARIANCE - USAGE */}
                  {activeCategory === 'variance' && (
                    <div className="space-y-3">
                      {filteredVariance.length === 0 ? (
                        <EmptyTabState message="Tidak ada temuan Variance - Usage yang cocok dengan filter aktif." />
                      ) : (
                        filteredVariance.map(({ key, row }) => {
                          const done = Boolean(checkedMap[key]);
                          return (
                            <div
                              key={key}
                              className={`border border-slate-200 rounded-md p-4 transition-opacity ${
                                done ? 'opacity-55 bg-slate-50' : 'bg-white'
                              }`}
                            >
                              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                                <div className="flex items-start gap-3 min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={done}
                                    onChange={() => toggleCheckedRow(key)}
                                    aria-label={`Tandai ${row.item} tanggal ${row.date} sudah dicek`}
                                    className="mt-1 rounded border-slate-300 text-sky-900 focus:ring-sky-900 cursor-pointer"
                                  />
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                                      <span
                                        className={`text-sm font-bold text-slate-900 ${
                                          done ? 'line-through' : ''
                                        }`}
                                      >
                                        {row.item}
                                      </span>
                                      <span className="font-mono text-xs text-slate-500">
                                        Tgl {row.date}
                                      </span>
                                      {row.category && (
                                        <span className="text-[11px] font-medium text-slate-500 uppercase">
                                          · {row.category}
                                        </span>
                                      )}
                                    </div>
                                    <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                                      <span
                                        className={`font-semibold ${
                                          row.isOveruse ? 'text-red-700' : 'text-amber-700'
                                        }`}
                                      >
                                        {row.arahLabel}: {row.absSel} {row.uom}
                                        {row.equivNote ? ` ${row.equivNote}` : ''}
                                      </span>
                                      <span className="text-slate-600 font-mono tabular-nums">
                                        Sys {row.sys} → Act {row.act} ({row.pctStr})
                                      </span>
                                    </div>
                                  </div>
                                </div>

                                <div className="sm:text-right shrink-0 pl-7 sm:pl-0">
                                  <p
                                    className={`text-sm font-bold font-mono tabular-nums ${
                                      row.hasPrice
                                        ? row.isOveruse
                                          ? 'text-red-700'
                                          : 'text-amber-700'
                                        : 'text-slate-400'
                                    }`}
                                  >
                                    {row.hasPrice ? formatRupiah(row.lossRp) : 'Harga tdk ditemukan'}
                                  </p>
                                  {row.priceDetail && (
                                    <p className="text-[11px] text-slate-500 font-mono">
                                      {row.priceDetail}
                                    </p>
                                  )}
                                </div>
                              </div>

                              {row.causes.length > 0 && (
                                <ul className="mt-3 pt-3 border-t border-slate-100 pl-7 space-y-1 text-xs text-slate-700 list-disc list-inside">
                                  {row.causes.map((cause, cIdx) => (
                                    <li key={cIdx} className="leading-relaxed">
                                      {cause}
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}

                  {/* TAB 2: DAILY - SO (GROUPED BY ITEM) */}
                  {activeCategory === 'so' && (
                    <div className="space-y-3">
                      {filteredSO.length === 0 ? (
                        <EmptyTabState message="Tidak ada anomali Daily - SO yang cocok dengan filter aktif." />
                      ) : (
                        filteredSO.map((group) => {
                          const done = Boolean(checkedMap[group.key]);
                          return (
                            <div
                              key={group.key}
                              className={`border border-slate-200 rounded-md p-4 transition-opacity ${
                                done ? 'opacity-55 bg-slate-50' : 'bg-white'
                              }`}
                            >
                              <div className="flex items-start gap-3">
                                <input
                                  type="checkbox"
                                  checked={done}
                                  onChange={() => toggleCheckedRow(group.key)}
                                  aria-label={`Tandai ${group.item} sudah dicek`}
                                  className="mt-1 rounded border-slate-300 text-sky-900 focus:ring-sky-900 cursor-pointer"
                                />
                                <div className="flex-1 min-w-0">
                                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                                    <span
                                      className={`text-sm font-bold text-slate-900 ${
                                        done ? 'line-through' : ''
                                      }`}
                                    >
                                      {group.item}
                                    </span>
                                    <span className="font-mono text-xs text-slate-500 tabular-nums">
                                      {group.entries.length} temuan
                                    </span>
                                  </div>

                                  <div className="mt-2.5 divide-y divide-slate-100">
                                    {group.entries.map((entry, eIdx) => (
                                      <div
                                        key={`${entry.date}-${eIdx}`}
                                        className="py-1.5 flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-4 text-xs"
                                      >
                                        <span className="font-mono font-semibold text-slate-700 w-24 shrink-0">
                                          Tgl {entry.date} · {entry.area}
                                        </span>
                                        <span className="text-slate-700 leading-relaxed">
                                          {entry.issue}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}

                  {/* TAB 3: PENYUSUTAN */}
                  {activeCategory === 'penyusutan' && (
                    <div className="space-y-4">
                      {auditResult.newArrivalsPen.length > 0 && (
                        <div className="p-3.5 bg-sky-50/70 border border-sky-200 rounded-md">
                          <p className="text-xs font-semibold text-sky-950 mb-1.5">
                            Info Barang Baru Datang (Utuh) di Sheet Penyusutan
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-1 text-xs text-sky-900">
                            {auditResult.newArrivalsPen.map((na) => (
                              <div key={na.item} className="truncate">
                                <span className="font-medium">{na.item}:</span>{' '}
                                <span className="font-mono">
                                  Tgl {na.dates.join(', ')}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {filteredPenyusutan.length === 0 ? (
                        <EmptyTabState message="Tidak ada anomali Penyusutan yang cocok dengan filter aktif." />
                      ) : (
                        <div className="overflow-x-auto border border-slate-200 rounded-md">
                          <table className="w-full text-left text-xs">
                            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                              <tr>
                                <th className="py-2.5 px-3 w-10">Cek</th>
                                <th className="py-2.5 px-3 w-20">Tanggal</th>
                                <th className="py-2.5 px-3">Item</th>
                                <th className="py-2.5 px-3 text-right">System</th>
                                <th className="py-2.5 px-3 text-right">Actual</th>
                                <th className="py-2.5 px-3">Keterangan</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {filteredPenyusutan.map(({ key, row }) => {
                                const done = Boolean(checkedMap[key]);
                                return (
                                  <tr
                                    key={key}
                                    className={done ? 'opacity-55 bg-slate-50' : 'bg-white'}
                                  >
                                    <td className="py-2.5 px-3">
                                      <input
                                        type="checkbox"
                                        checked={done}
                                        onChange={() => toggleCheckedRow(key)}
                                        className="rounded border-slate-300 text-sky-900 cursor-pointer"
                                      />
                                    </td>
                                    <td className="py-2.5 px-3 font-mono text-slate-700">
                                      Tgl {row.date}
                                    </td>
                                    <td
                                      className={`py-2.5 px-3 font-semibold text-slate-900 ${
                                        done ? 'line-through' : ''
                                      }`}
                                    >
                                      {row.item}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                                      {row.sys}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-red-700">
                                      {row.act}
                                    </td>
                                    <td className="py-2.5 px-3 text-slate-700 leading-relaxed">
                                      {row.note}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}

                  {/* TAB 4: IN, TITO */}
                  {activeCategory === 'intito' && (
                    <div>
                      {filteredInTito.length === 0 ? (
                        <EmptyTabState message="Tidak ada anomali In, TITO yang cocok dengan filter aktif." />
                      ) : (
                        <div className="overflow-x-auto border border-slate-200 rounded-md">
                          <table className="w-full text-left text-xs">
                            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                              <tr>
                                <th className="py-2.5 px-3 w-10">Cek</th>
                                <th className="py-2.5 px-3 w-20">Tanggal</th>
                                <th className="py-2.5 px-3 w-28">Kategori</th>
                                <th className="py-2.5 px-3">Item</th>
                                <th className="py-2.5 px-3">Temuan</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {filteredInTito.map(({ key, row }) => {
                                const done = Boolean(checkedMap[key]);
                                return (
                                  <tr
                                    key={key}
                                    className={done ? 'opacity-55 bg-slate-50' : 'bg-white'}
                                  >
                                    <td className="py-2.5 px-3">
                                      <input
                                        type="checkbox"
                                        checked={done}
                                        onChange={() => toggleCheckedRow(key)}
                                        className="rounded border-slate-300 text-sky-900 cursor-pointer"
                                      />
                                    </td>
                                    <td className="py-2.5 px-3 font-mono text-slate-700">
                                      Tgl {row.date}
                                    </td>
                                    <td className="py-2.5 px-3 font-medium text-slate-700">
                                      {row.kategori}
                                    </td>
                                    <td
                                      className={`py-2.5 px-3 font-semibold text-slate-900 ${
                                        done ? 'line-through' : ''
                                      }`}
                                    >
                                      {row.item}
                                    </td>
                                    <td className="py-2.5 px-3 text-slate-700 leading-relaxed">
                                      {row.issue}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}

                  {/* TAB 5: COST DRIVERS */}
                  {activeCategory === 'cd' && (
                    <div className="space-y-3">
                      {filteredCD.length === 0 ? (
                        <EmptyTabState message="Tidak ada anomali Cost Drivers yang cocok dengan filter aktif." />
                      ) : (
                        filteredCD.map(({ key, row }) => {
                          const done = Boolean(checkedMap[key]);
                          return (
                            <div
                              key={key}
                              className={`border border-slate-200 rounded-md p-4 transition-opacity ${
                                done ? 'opacity-55 bg-slate-50' : 'bg-white'
                              }`}
                            >
                              <div className="flex items-start gap-3">
                                <input
                                  type="checkbox"
                                  checked={done}
                                  onChange={() => toggleCheckedRow(key)}
                                  className="mt-1 rounded border-slate-300 text-sky-900 cursor-pointer"
                                />
                                <div className="flex-1 min-w-0">
                                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                                    <span
                                      className={`text-sm font-bold text-slate-900 ${
                                        done ? 'line-through' : ''
                                      }`}
                                    >
                                      {row.item}
                                    </span>
                                    <span className="font-mono text-xs font-semibold text-red-700 tabular-nums">
                                      Actual: {row.valActual}
                                    </span>
                                  </div>
                                  {row.dailyDetails.length > 0 ? (
                                    <ul className="mt-2 space-y-1 text-xs text-slate-700 list-disc list-inside">
                                      {row.dailyDetails.map((d, i) => (
                                        <li key={i} className="leading-relaxed">
                                          <span className="font-mono font-semibold text-slate-800">
                                            Tgl {d.day}:
                                          </span>{' '}
                                          {d.message}
                                        </li>
                                      ))}
                                    </ul>
                                  ) : (
                                    <p className="mt-1.5 text-xs text-slate-600">
                                      {row.fallbackNote}
                                    </p>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}

                  {/* TAB 6: PROCESS - MANAGEMENT */}
                  {activeCategory === 'pm' && (
                    <div>
                      {filteredPM.length === 0 ? (
                        <EmptyTabState message="Tidak ada anomali Process - Management yang cocok dengan filter aktif." />
                      ) : (
                        <div className="overflow-x-auto border border-slate-200 rounded-md">
                          <table className="w-full text-left text-xs">
                            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                              <tr>
                                <th className="py-2.5 px-3 w-10">Cek</th>
                                <th className="py-2.5 px-3">Proses</th>
                                <th className="py-2.5 px-3">Item</th>
                                <th className="py-2.5 px-3">Temuan</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {filteredPM.map(({ key, row }) => {
                                const done = Boolean(checkedMap[key]);
                                return (
                                  <tr
                                    key={key}
                                    className={done ? 'opacity-55 bg-slate-50' : 'bg-white'}
                                  >
                                    <td className="py-2.5 px-3">
                                      <input
                                        type="checkbox"
                                        checked={done}
                                        onChange={() => toggleCheckedRow(key)}
                                        className="rounded border-slate-300 text-sky-900 cursor-pointer"
                                      />
                                    </td>
                                    <td className="py-2.5 px-3 font-medium text-slate-700">
                                      {row.process}
                                    </td>
                                    <td
                                      className={`py-2.5 px-3 font-semibold text-slate-900 ${
                                        done ? 'line-through' : ''
                                      }`}
                                    >
                                      {row.item}
                                    </td>
                                    <td className="py-2.5 px-3 text-slate-700 leading-relaxed">
                                      {row.issue}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </section>
            </div>
          )}
        </div>
      )}

      {/* ================================================================== */}
      {/* SUB-PAGE 2: CRITICAL FINDING (LINTAS STORE)                        */}
      {/* ================================================================== */}
      {subPage === 'critical' && (
        <div className="space-y-6">
          {/* Scan Control Card */}
          <section className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label
                    htmlFor="car-critical-date"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Tanggal Dicek (1–31)
                  </label>
                  <input
                    id="car-critical-date"
                    type="number"
                    min={1}
                    max={31}
                    value={targetDate}
                    onChange={(e) => setTargetDate(Number(e.target.value))}
                    disabled={scanningCritical}
                    className="w-28 px-3 py-2 text-sm font-mono text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-900/20 focus:border-sky-900"
                  />
                </div>

                {!scanningCritical ? (
                  <button
                    type="button"
                    onClick={handleStartCriticalScan}
                    disabled={stores.length === 0 || loadingStores}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-sky-900 hover:bg-sky-800 disabled:opacity-50 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Mulai Pengecekan ({stores.length} Store)
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleStopCriticalScan}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Square className="w-3.5 h-3.5" />
                    Hentikan Pengecekan
                  </button>
                )}
              </div>

              <div className="text-xs text-slate-500">
                Memeriksa 5 aspek: Daily - SO, Kitchen Supplies - SO, In/TITO, Waste/Penyusutan,
                Process - Management.
              </div>
            </div>

            {/* Live Progress Bar */}
            {(scanningCritical || scanProgress.total > 0) && (
              <div className="mt-4 pt-4 border-t border-slate-100">
                <div className="flex items-center justify-between text-xs text-slate-600 mb-1.5">
                  <span>
                    {scanningCritical
                      ? 'Sedang memindai store (3 paralel)...'
                      : 'Pengecekan selesai.'}
                  </span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {scanProgress.done} / {scanProgress.total} store
                  </span>
                </div>
                <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-sky-900 transition-all duration-200"
                    style={{
                      width: `${
                        scanProgress.total > 0
                          ? Math.round((scanProgress.done / scanProgress.total) * 100)
                          : 0
                      }%`,
                    }}
                  />
                </div>
              </div>
            )}
          </section>

          {/* Critical Finding Results */}
          {criticalResults.length > 0 && (
            <div className="space-y-5">
              {/* 4 KPI Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <p className="text-xs text-slate-500">Tanggal Dicek</p>
                  <p className="text-xl font-bold font-mono text-slate-900 tabular-nums mt-1">
                    Tgl {criticalScannedDate ?? targetDate}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <p className="text-xs text-slate-500">Ada yang Bolong</p>
                  <p className="text-xl font-bold font-mono text-red-700 tabular-nums mt-1">
                    {missingStores.length}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <p className="text-xs text-slate-500">Input Lengkap</p>
                  <p className="text-xl font-bold font-mono text-emerald-700 tabular-nums mt-1">
                    {completeStores.length}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <p className="text-xs text-slate-500">Gagal Dibaca</p>
                  <p className="text-xl font-bold font-mono text-amber-700 tabular-nums mt-1">
                    {failedStores.length}
                  </p>
                </div>
              </div>

              {/* Stores with Missing Inputs + Follow-Up Controls */}
              <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Store Belum Lengkap Input ({missingStores.length})
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Centang store yang ingin dimasukkan ke laporan & pesan follow-up WhatsApp.
                    </p>
                  </div>

                  {missingStores.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex items-center gap-1.5">
                        <label htmlFor="car-wa-num" className="text-xs text-slate-500">
                          WA:
                        </label>
                        <input
                          id="car-wa-num"
                          type="text"
                          value={waNumber}
                          onChange={(e) => setWaNumber(e.target.value)}
                          className="w-36 px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => handleCopyText(plainReportText, 'report')}
                        disabled={selectedMissingStores.length === 0}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-md cursor-pointer"
                      >
                        {copiedFeedback === 'report' ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-700" />
                            Tersalin
                          </>
                        ) : (
                          <>
                            <ClipboardCopy className="w-3.5 h-3.5" />
                            Salin Laporan
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleCopyText(waMessageText, 'wa')}
                        disabled={selectedMissingStores.length === 0}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-md cursor-pointer"
                      >
                        {copiedFeedback === 'wa' ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-700" />
                            Pesan WA Tersalin
                          </>
                        ) : (
                          <>
                            <ClipboardCopy className="w-3.5 h-3.5" />
                            Salin Pesan WA
                          </>
                        )}
                      </button>

                      {selectedMissingStores.length > 0 ? (
                        <a
                          href={waHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md transition-colors whitespace-nowrap"
                        >
                          <MessageSquareShare className="w-3.5 h-3.5" />
                          Kirim WA ({selectedMissingStores.length})
                        </a>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-slate-400 bg-slate-100 rounded-md">
                          <MessageSquareShare className="w-3.5 h-3.5" />
                          Kirim WA (0)
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {missingStores.length === 0 ? (
                  <div className="p-8 text-center">
                    <CheckCircle2 className="w-6 h-6 text-emerald-600 mx-auto mb-2" />
                    <p className="text-sm font-semibold text-slate-900">
                      Semua store yang berhasil dibaca sudah lengkap inputnya.
                    </p>
                  </div>
                ) : (
                  <div>
                    <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                      <label className="inline-flex items-center gap-2 font-medium text-slate-700 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={allMissingSelected}
                          onChange={toggleAllMissingStores}
                          className="rounded border-slate-300 text-sky-900"
                        />
                        Pilih semua store ({selectedMissingStores.length}/{missingStores.length}{' '}
                        dipilih)
                      </label>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {missingStores.map((s) => {
                        const checked = Boolean(selectedCriticalIds[s.spreadsheetId]);
                        return (
                          <div
                            key={s.spreadsheetId + s.store}
                            className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50/70"
                          >
                            <label className="flex items-start gap-3 cursor-pointer flex-1 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleOneMissingStore(s.spreadsheetId)}
                                className="mt-0.5 rounded border-slate-300 text-sky-900"
                              />
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-slate-900">{s.store}</p>
                                <p className="text-xs text-red-700 mt-0.5">
                                  Belum input ({s.missing.length}): {s.missing.join(', ')}
                                </p>
                              </div>
                            </label>
                            <a
                              href={`https://docs.google.com/spreadsheets/d/${s.spreadsheetId}/edit`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-medium text-sky-800 hover:text-sky-950 pl-7 sm:pl-0 shrink-0"
                            >
                              Buka Sheet
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>

              {/* Failed Stores Collapsible */}
              {failedStores.length > 0 && (
                <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowFailedStores((v) => !v)}
                    className="w-full px-4 py-3 flex items-center justify-between text-xs font-semibold text-amber-900 bg-amber-50/60 hover:bg-amber-50 cursor-pointer"
                  >
                    <span>Store Gagal Dibaca ({failedStores.length})</span>
                    {showFailedStores ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </button>
                  {showFailedStores && (
                    <div className="divide-y divide-slate-100">
                      {failedStores.map((s) => (
                        <div
                          key={s.spreadsheetId + s.store}
                          className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs"
                        >
                          <span className="font-semibold text-slate-900">{s.store}</span>
                          <span className="text-amber-800">{s.error || 'Gagal diakses'}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* Complete Stores Collapsible */}
              {completeStores.length > 0 && (
                <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowCompleteStores((v) => !v)}
                    className="w-full px-4 py-3 flex items-center justify-between text-xs font-semibold text-emerald-900 bg-emerald-50/50 hover:bg-emerald-50 cursor-pointer"
                  >
                    <span>Store Input Lengkap ({completeStores.length})</span>
                    {showCompleteStores ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </button>
                  {showCompleteStores && (
                    <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs text-slate-700">
                      {completeStores.map((s) => (
                        <div key={s.spreadsheetId + s.store} className="flex items-center gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span className="truncate">{s.store}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function EmptyTabState({ message }: { message: string }) {
  return (
    <div className="py-10 text-center text-xs text-slate-500">
      <p>{message}</p>
    </div>
  );
}
