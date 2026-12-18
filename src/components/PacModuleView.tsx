import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FolderCog,
  Loader2,
  Play,
  RefreshCw,
  Wallet,
  X,
} from 'lucide-react';
import {
  PAC_ALL_STORES_ID,
  PAC_DEFAULT_FOLDER_ID,
  PAC_SHORT_MONTHS,
  type PacDashboardData,
  type PacExpenseGroup,
  type PacExpenseRow,
  type PacFilterInput,
  type PacStoreAnalysisResult,
  type PacStoreItem,
} from '../lib/pac/pacConfig';
import {
  combinePacStores,
  normalizePacFilter,
  pacDayOf,
  pacDaysInMonth,
  pacFilterLabel,
  pacFormatRp,
  pacFormatShortRp,
  pacPad2,
  groupPacExpenses,
} from '../lib/pac/pacEngine';
import {
  downloadPacExcel,
  downloadPacPdf,
  getPacAverageInfo,
  getPacGroupMeta,
  getPacTxMeta,
  type PacCardItem,
  type PacChartBarItem,
} from '../lib/pac/pacExport';
import { fetchAndAnalyzePacStore, fetchPacStoreList } from '../lib/pac/pacWorkspaceApi';
import { WorkspaceAuthExpiredError } from '../lib/car/googleWorkspaceApi';
import { GoogleSignInButton } from './AuthGate';

interface PacModuleViewProps {
  workspaceToken: string | null;
  onConnectWorkspace: () => Promise<void>;
  connectingWorkspace: boolean;
  onTokenExpired: () => void;
  isActive?: boolean;
}

type PresetKey = 'all' | 'q1' | 'q2' | 'q3' | 'q4' | 'custom';

const PRESET_MONTHS: Record<'q1' | 'q2' | 'q3' | 'q4', number[]> = {
  q1: [1, 2, 3],
  q2: [4, 5, 6],
  q3: [7, 8, 9],
  q4: [10, 11, 12],
};
const ALL_MONTH_NUMS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const PARALLEL_STORES = 3;
const FOLDER_STORAGE_KEY = 'cia_pac_folder_id';

function loadFolderId(): string {
  try {
    return localStorage.getItem(FOLDER_STORAGE_KEY) || PAC_DEFAULT_FOLDER_ID;
  } catch {
    return PAC_DEFAULT_FOLDER_ID;
  }
}

export function PacModuleView({
  workspaceToken,
  onConnectWorkspace,
  connectingWorkspace,
  onTokenExpired,
  isActive = true,
}: PacModuleViewProps) {
  const [folderId, setFolderId] = useState(loadFolderId);
  const [folderSettingsOpen, setFolderSettingsOpen] = useState(false);
  const [folderDraft, setFolderDraft] = useState(folderId);

  const [storeList, setStoreList] = useState<PacStoreItem[]>([]);
  const [loadingStores, setLoadingStores] = useState(false);
  const [selectedStoreId, setSelectedStoreId] = useState('');
  const [selectedMonthFilter, setSelectedMonthFilter] = useState('ALL');

  // Period selector state
  const [preset, setPreset] = useState<PresetKey>('all');
  const [customTab, setCustomTab] = useState<'months' | 'range'>('months');
  const [customMonths, setCustomMonths] = useState<number[]>([]);
  const [fromDay, setFromDay] = useState(0);
  const [fromMonth, setFromMonth] = useState(0);
  const [toDay, setToDay] = useState(0);
  const [toMonth, setToMonth] = useState(0);

  // Analysis state
  const [analyzing, setAnalyzing] = useState(false);
  const [loaderTitle, setLoaderTitle] = useState('Memindai seluruh sheet bulan...');
  const [loaderText, setLoaderText] = useState(
    'Mengelompokkan barang sejenis & menyusun peringkat Top 3.'
  );
  const [currentData, setCurrentData] = useState<PacDashboardData | null>(null);
  const [rankMode, setRankMode] = useState<'group' | 'tx'>('group');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [exportingExcel, setExportingExcel] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [modalCardIdx, setModalCardIdx] = useState<number | null>(null);

  const loadStores = useCallback(
    async (forceRefresh = false, targetFolder = folderId) => {
      if (!workspaceToken) return;
      setLoadingStores(true);
      setErrorMsg(null);
      setAuthNotice(null);
      try {
        const list = await fetchPacStoreList(workspaceToken, targetFolder, forceRefresh);
        setStoreList(list);
      } catch (err) {
        if (err instanceof WorkspaceAuthExpiredError) {
          setAuthNotice(err.message);
          onTokenExpired();
        } else {
          setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat daftar store PAC.');
        }
      } finally {
        setLoadingStores(false);
      }
    },
    [workspaceToken, folderId, onTokenExpired]
  );

  useEffect(() => {
    if (workspaceToken) {
      loadStores(false);
    }
  }, [workspaceToken, loadStores]);

  useEffect(() => {
    if (!isActive || modalCardIdx === null) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setModalCardIdx(null);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActive, modalCardIdx]);

  const currentFilter = useMemo<PacFilterInput>(() => {
    if (preset === 'all') return { mode: 'all' };
    if (preset === 'q1' || preset === 'q2' || preset === 'q3' || preset === 'q4') {
      return { mode: 'months', months: [...PRESET_MONTHS[preset]] };
    }
    if (customTab === 'range') {
      return {
        mode: 'range',
        from: { m: fromMonth, d: fromDay },
        to: { m: toMonth, d: toDay },
      };
    }
    const sorted = [...customMonths].sort((a, b) => a - b);
    if (sorted.length === 12) return { mode: 'all' };
    return { mode: 'months', months: sorted };
  }, [preset, customTab, customMonths, fromMonth, fromDay, toMonth, toDay]);

  const filterValid = useMemo(() => {
    if (currentFilter.mode === 'months') return currentFilter.months.length > 0;
    if (currentFilter.mode === 'range') {
      return Boolean(
        currentFilter.from.m && currentFilter.from.d && currentFilter.to.m && currentFilter.to.d
      );
    }
    return true;
  }, [currentFilter]);

  function handleSelectPreset(next: Exclude<PresetKey, 'custom'>) {
    setPreset(next);
    setCustomMonths([]);
    setFromDay(0);
    setFromMonth(0);
    setToDay(0);
    setToMonth(0);
  }

  function handleToggleMonth(n: number) {
    setPreset('custom');
    setCustomTab('months');
    setCustomMonths((prev) =>
      prev.includes(n) ? prev.filter((x) => x !== n) : [...prev, n].sort((a, b) => a - b)
    );
  }

  function handleRangeChange(field: 'fromD' | 'fromM' | 'toD' | 'toM', val: number) {
    setPreset('custom');
    setCustomTab('range');
    if (field === 'fromD') setFromDay(val);
    if (field === 'fromM') setFromMonth(val);
    if (field === 'toD') setToDay(val);
    if (field === 'toM') setToMonth(val);
  }

  async function handleRunAnalysis() {
    if (!workspaceToken || !selectedStoreId || !filterValid || analyzing) return;
    const isAll = selectedStoreId === PAC_ALL_STORES_ID;
    const storeItem = storeList.find((s) => s.id === selectedStoreId);
    const storeName = isAll ? 'All Store' : storeItem?.storeName || selectedStoreId;
    const filterSnapshot: PacFilterInput = JSON.parse(JSON.stringify(currentFilter));
    const labelSnapshot = pacFilterLabel(filterSnapshot);

    setAnalyzing(true);
    setErrorMsg(null);
    setAuthNotice(null);
    setCurrentData(null);
    setSelectedMonthFilter('ALL');
    setLoaderTitle('Memindai seluruh sheet bulan...');
    setLoaderText('Mengelompokkan barang sejenis & menyusun peringkat Top 3.');

    try {
      if (!isAll) {
        const res = await fetchAndAnalyzePacStore(workspaceToken, selectedStoreId, filterSnapshot);
        setCurrentData({
          isAll: false,
          storeName,
          filterLabel: labelSnapshot,
          ...res,
        });
      } else {
        const list = storeList.slice();
        const ok: Array<{ storeName: string; result: PacStoreAnalysisResult } | undefined> =
          new Array(list.length);
        const failed: Array<{ storeName: string; message: string }> = [];
        let next = 0;
        let done = 0;

        const updateProgress = () => {
          setLoaderTitle(`Memindai semua store... ${done} / ${list.length}`);
          setLoaderText(
            `Jangan tutup halaman ini.${
              failed.length ? ` ${failed.length} store gagal dibaca.` : ''
            }`
          );
        };
        updateProgress();

        const worker = async () => {
          while (next < list.length) {
            const i = next++;
            const s = list[i];
            try {
              let res: PacStoreAnalysisResult;
              try {
                res = await fetchAndAnalyzePacStore(workspaceToken, s.id, filterSnapshot);
              } catch (firstErr) {
                if (firstErr instanceof WorkspaceAuthExpiredError) throw firstErr;
                res = await fetchAndAnalyzePacStore(workspaceToken, s.id, filterSnapshot);
              }
              ok[i] = { storeName: s.storeName, result: res };
            } catch (err) {
              if (err instanceof WorkspaceAuthExpiredError) throw err;
              failed.push({
                storeName: s.storeName,
                message: err instanceof Error ? err.message : String(err),
              });
            }
            done += 1;
            updateProgress();
          }
        };

        await Promise.all(
          Array.from({ length: Math.min(PARALLEL_STORES, list.length) }, () => worker())
        );

        const validStores = ok.filter(
          (x): x is { storeName: string; result: PacStoreAnalysisResult } => Boolean(x)
        );
        if (validStores.length === 0) {
          throw new Error(failed[0]?.message || 'Tidak ada store yang berhasil dibaca.');
        }

        const combined = combinePacStores(
          validStores,
          failed,
          normalizePacFilter(filterSnapshot),
          labelSnapshot
        );
        setCurrentData(combined);
      }
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) {
        setAuthNotice(err.message);
        onTokenExpired();
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal menganalisis data PAC.');
      }
    } finally {
      setAnalyzing(false);
    }
  }

  function handleSaveFolder() {
    const clean = folderDraft.trim() || PAC_DEFAULT_FOLDER_ID;
    setFolderId(clean);
    setFolderDraft(clean);
    try {
      localStorage.setItem(FOLDER_STORAGE_KEY, clean);
    } catch {
      // ignore
    }
    setFolderSettingsOpen(false);
    loadStores(true, clean);
  }

  function handleResetFolder() {
    setFolderId(PAC_DEFAULT_FOLDER_ID);
    setFolderDraft(PAC_DEFAULT_FOLDER_ID);
    try {
      localStorage.setItem(FOLDER_STORAGE_KEY, PAC_DEFAULT_FOLDER_ID);
    } catch {
      // ignore
    }
    setFolderSettingsOpen(false);
    loadStores(true, PAC_DEFAULT_FOLDER_ID);
  }

  const storeRanking = useMemo(() => {
    if (!currentData || !currentData.isAll || !currentData.stores) {
      return { rows: [] as Array<{ name: string; trx: number; total: number; months: PacStoreAnalysisResult['months'] }>, label: '' };
    }
    const sel =
      selectedMonthFilter === 'ALL' ? null : currentData.months[Number(selectedMonthFilter)];
    const rows = currentData.stores
      .map((s) => {
        const months = s.result.months.filter(
          (m) =>
            !sel ||
            (sel.monthNum < 99 ? m.monthNum === sel.monthNum : m.monthLabel === sel.monthLabel)
        );
        return {
          months,
          name: s.storeName,
          trx: months.reduce((t, m) => t + m.transactionCount, 0),
          total: months.reduce((t, m) => t + m.totalPengeluaran, 0),
        };
      })
      .sort((a, b) => b.total - a.total);
    return { rows, label: sel ? sel.monthLabel : currentData.filterLabel };
  }, [currentData, selectedMonthFilter]);

  const cards = useMemo<PacCardItem[]>(() => {
    if (!currentData) return [];
    if (!currentData.isAll) {
      return currentData.months
        .filter((_, i) => selectedMonthFilter === 'ALL' || String(i) === selectedMonthFilter)
        .map((m) => ({
          ...m,
          no: m.monthNum < 99 ? pacPad2(m.monthNum) : '#',
          title: m.monthLabel,
          fileName: m.originalSheetName,
        }));
    }

    return storeRanking.rows.map((r, i) => {
      const expenses: PacExpenseRow[] = [];
      r.months.forEach((m) =>
        m.allExpenses.forEach((e) => expenses.push({ ...e, bulan: m.monthShort }))
      );
      expenses.sort((a, b) => b.total - a.total);
      const groups = groupPacExpenses(expenses);
      return {
        no: pacPad2(i + 1),
        title: r.name,
        fileName: r.name,
        periode: storeRanking.label,
        transactionCount: expenses.length,
        uniqueItemCount: groups.length,
        totalPengeluaran: r.total,
        top3Grouped: groups.slice(0, 3),
        top3Transactions: expenses.slice(0, 3),
        allExpenses: expenses,
      };
    });
  }, [currentData, selectedMonthFilter, storeRanking]);

  const chartModel = useMemo(() => {
    if (!currentData) {
      return {
        title: '',
        hint: '',
        mode: 'month' as 'month' | 'week' | 'day' | 'store',
        bars: [] as Array<PacChartBarItem & { idx: number; tip: string; many: boolean }>,
      };
    }

    if (currentData.isAll) {
      return {
        title: `Peringkat Pengeluaran Store · ${storeRanking.label}`,
        hint: `${storeRanking.rows.length} store · terbesar → terkecil · klik untuk lihat Top 3`,
        mode: 'store' as const,
        bars: [],
      };
    }

    const f = currentData.filter;
    const daily = f && f.mode === 'range' && f.from && f.to;
    const weekly = !daily && f && f.mode === 'months' && f.months && f.months.length === 1;

    let rawItems: Array<{
      val: number;
      idx: number;
      label: string;
      sub: string;
      tip: string;
      many: boolean;
    }> = [];
    let title = 'Tren Pengeluaran per Bulan';
    let hint = 'klik batang untuk lompat ke bulan';

    if (daily && f.from && f.to) {
      const sum: Record<number, number> = {};
      const monthIdx: Record<number, number> = {};
      let unread = 0;
      currentData.months.forEach((mo, idx) => {
        if (mo.monthNum > 12) return;
        monthIdx[mo.monthNum] = idx;
        mo.allExpenses.forEach((e) => {
          const d = pacDayOf(e.tanggal);
          if (d === null) {
            unread += 1;
            return;
          }
          const k = mo.monthNum * 100 + d;
          sum[k] = (sum[k] || 0) + e.total;
        });
      });

      const series: Array<{ m: number; d: number; total: number; idx: number }> = [];
      const endKey = f.to.m * 100 + f.to.d;
      let m = f.from.m;
      let d = f.from.d;
      for (let guard = 0; guard < 400; guard++) {
        if (d <= pacDaysInMonth(m)) {
          series.push({ m, d, total: sum[m * 100 + d] || 0, idx: monthIdx[m] ?? 0 });
        }
        if (m * 100 + d === endKey) break;
        d += 1;
        if (d > 31) {
          d = 1;
          m = (m % 12) + 1;
        }
      }

      const many = series.length > 20;
      title = 'Tren Pengeluaran per Tanggal';
      hint =
        'klik batang untuk lompat ke bulan' +
        (many ? ' · arahkan kursor untuk nominal' : '') +
        (unread ? ` · ${unread} transaksi tanpa tanggal terbaca tidak ikut grafik` : '');
      rawItems = series.map((p, i) => ({
        val: p.total,
        idx: p.idx,
        label: String(p.d),
        sub: i === 0 || p.d === 1 ? PAC_SHORT_MONTHS[p.m - 1]?.s || '' : '',
        tip: `${p.d} ${PAC_SHORT_MONTHS[p.m - 1]?.s || ''} · ${pacFormatRp(p.total)}`,
        many,
      }));
    } else if (weekly) {
      const mn = f.months[0];
      const mIdx = currentData.months.findIndex((x) => x.monthNum === mn);
      const mo = mIdx >= 0 ? currentData.months[mIdx] : null;
      const dim = pacDaysInMonth(mn);
      const mname = PAC_SHORT_MONTHS[mn - 1]?.s || '';
      const buckets: Array<{ w: number; st: number; en: number; total: number }> = [];
      for (let w = 0; w < 5; w++) {
        const st = w * 7 + 1;
        if (st > dim) break;
        buckets.push({ w: w + 1, st, en: Math.min(st + 6, dim), total: 0 });
      }
      let unreadW = 0;
      if (mo) {
        mo.allExpenses.forEach((x) => {
          const d = pacDayOf(x.tanggal);
          if (d === null) {
            unreadW += 1;
            return;
          }
          const bIdx = Math.min(Math.floor((d - 1) / 7), buckets.length - 1);
          buckets[bIdx].total += x.total;
        });
      }
      title = `Tren Pengeluaran per Minggu · ${mo ? mo.monthLabel : mname}`;
      hint =
        'minggu = blok 7 hari (1–7, 8–14, …) · klik batang untuk lompat ke bulan' +
        (unreadW ? ` · ${unreadW} transaksi tanpa tanggal terbaca tidak ikut grafik` : '');
      rawItems = buckets.map((b) => ({
        val: b.total,
        idx: mIdx >= 0 ? mIdx : 0,
        label: `Minggu ${b.w}`,
        sub: `${b.st}–${b.en} ${mname}`,
        tip: `Minggu ${b.w} (${b.st}–${b.en} ${mname}) · ${pacFormatRp(b.total)}`,
        many: false,
      }));
    } else {
      rawItems = currentData.months.map((m, idx) => ({
        val: m.totalPengeluaran,
        idx,
        label: m.monthShort,
        sub: '',
        tip: `${m.monthLabel} · ${pacFormatRp(m.totalPengeluaran)}`,
        many: false,
      }));
    }

    const maxVal = Math.max(...rawItems.map((x) => x.val), 1);
    const bars = rawItems.map((it) => ({
      ...it,
      valLabel: it.many ? '' : pacFormatShortRp(it.val),
      pct: Math.round((it.val / maxVal) * 100),
    }));

    return {
      title,
      hint,
      mode: daily ? ('day' as const) : weekly ? ('week' as const) : ('month' as const),
      bars,
    };
  }, [currentData, storeRanking]);

  const kpiCards = useMemo<Array<[string, string, string]>>(() => {
    if (!currentData) return [];
    const avg = getPacAverageInfo(currentData);
    const singleTx =
      currentData.months.length === 1 && currentData.months[0].allExpenses?.[0]
        ? currentData.months[0].allExpenses[0]
        : null;

    let peakTitle = 'BULAN TERTINGGI';
    let peakVal = '-';
    let peakSub = 'Rp 0';
    if (singleTx) {
      peakTitle = 'TRANSAKSI TERTINGGI';
      peakVal = pacFormatRp(singleTx.total);
      peakSub = `${singleTx.rincian} · ${singleTx.tanggal}`;
    } else if (currentData.peakMonth) {
      peakVal = currentData.peakMonth.label;
      peakSub = pacFormatRp(currentData.peakMonth.total);
    }

    const h = currentData.highestGroupedItem;
    return [
      [
        'TOTAL PENGELUARAN',
        pacFormatRp(currentData.grandTotal),
        `${currentData.activeMonthCount} bulan memiliki pengeluaran`,
      ],
      [avg.label.toUpperCase(), pacFormatRp(avg.value), avg.sub],
      [peakTitle, peakVal, peakSub],
      [
        'ITEM TERBESAR',
        h ? pacFormatRp(h.total) : 'Rp 0',
        h ? `${h.rincian} · ${h.frekuensi}x · ${h.monthLabel}` : '-',
      ],
    ];
  }, [currentData]);

  function scrollToCard(idx: number) {
    const el = document.getElementById(`pac-card-${idx}`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  async function handleDownloadExcel() {
    if (!currentData || exportingExcel) return;
    setExportingExcel(true);
    try {
      await downloadPacExcel(currentData);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat file Excel.');
    } finally {
      setExportingExcel(false);
    }
  }

  function handleDownloadPdf() {
    if (!currentData || exportingPdf) return;
    setExportingPdf(true);
    try {
      downloadPacPdf({
        data: currentData,
        rankMode,
        cards,
        chartTitle: chartModel.title,
        bars: chartModel.bars,
        storeRankingRows: storeRanking.rows,
        kpiCards,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat file PDF.');
    } finally {
      setExportingPdf(false);
    }
  }

  if (!workspaceToken) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 max-w-xl mx-auto mt-8 text-center">
        <div className="w-12 h-12 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center justify-center mx-auto mb-4">
          <Wallet className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-bold text-slate-900">
          Hubungkan Google Drive &amp; Sheets untuk Modul PAC
        </h2>
        <p className="text-sm text-slate-600 mt-2 mb-6 leading-relaxed">
          Modul <strong>PAC (Petty cash Analytics &amp; Control)</strong> membaca laporan cash
          seluruh store dari folder Google Drive, mengecualikan Cash, Setoran &amp; Selisih Kasir
          secara otomatis, serta menyusun Top 3 pengeluaran dan ekspor Excel / PDF.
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

  const modalCard = modalCardIdx !== null ? cards[modalCardIdx] : null;
  const storeSum = storeRanking.rows.reduce((t, r) => t + r.total, 0);

  return (
    <div className="space-y-4">
      {/* Header & Controls Card */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              PAC — Petty cash Analytics &amp; Control
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Monitoring pengeluaran cash store · Top 3 per bulan · Cash, Setoran &amp; Selisih
              Kasir otomatis dikecualikan
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => loadStores(true)}
              disabled={loadingStores || analyzing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingStores ? 'animate-spin' : ''}`} />
              Refresh Store
            </button>
            <button
              type="button"
              onClick={() => setFolderSettingsOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              <FolderCog className="w-3.5 h-3.5" />
              Folder Drive
            </button>
          </div>
        </div>

        {folderSettingsOpen && (
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800">
                Folder Google Drive Laporan Cash Store
              </span>
              <button
                type="button"
                onClick={handleResetFolder}
                className="text-xs text-sky-700 hover:underline cursor-pointer"
              >
                Kembalikan ke Default
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={folderDraft}
                onChange={(e) => setFolderDraft(e.target.value)}
                placeholder={PAC_DEFAULT_FOLDER_ID}
                className="flex-1 min-w-[220px] px-3 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-md"
              />
              <button
                type="button"
                onClick={handleSaveFolder}
                className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer"
              >
                Simpan &amp; Muat
              </button>
            </div>
          </div>
        )}

        {/* Store Selector + Month Filter */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className={currentData ? 'md:col-span-8' : 'md:col-span-12'}>
            <label
              htmlFor="pac-store"
              className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1"
            >
              Pilih Store
            </label>
            <select
              id="pac-store"
              value={selectedStoreId}
              disabled={loadingStores || analyzing}
              onChange={(e) => setSelectedStoreId(e.target.value)}
              className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-md"
            >
              {loadingStores ? (
                <option value="">Memuat daftar store...</option>
              ) : (
                <>
                  <option value="">
                    -- Pilih Store ({storeList.length} tersedia) --
                  </option>
                  {storeList.length > 0 && (
                    <option value={PAC_ALL_STORES_ID}>
                      ★ ALL STORE ({storeList.length} store)
                    </option>
                  )}
                  {storeList.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.storeName}
                    </option>
                  ))}
                </>
              )}
            </select>
          </div>

          {currentData && (
            <div className="md:col-span-4">
              <label
                htmlFor="pac-month-filter"
                className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1"
              >
                Tampilkan Bulan
              </label>
              <select
                id="pac-month-filter"
                value={selectedMonthFilter}
                onChange={(e) => setSelectedMonthFilter(e.target.value)}
                className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-md"
              >
                <option value="ALL">Semua Bulan ({currentData.months.length})</option>
                {currentData.months.map((m, idx) => (
                  <option key={`${m.monthNum}-${m.originalSheetName}`} value={String(idx)}>
                    {m.monthLabel} ({pacFormatShortRp(m.totalPengeluaran)})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Periode Analisis */}
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                Periode Analisis
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['all', 'Semua Bulan', ''],
                    ['q1', 'Q1', 'Jan–Mar'],
                    ['q2', 'Q2', 'Apr–Jun'],
                    ['q3', 'Q3', 'Jul–Sep'],
                    ['q4', 'Q4', 'Okt–Des'],
                  ] as const
                ).map(([k, label, sub]) => {
                  const active = preset === k;
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => handleSelectPreset(k)}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors cursor-pointer ${
                        active
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-500'
                      }`}
                    >
                      {label}
                      {sub && (
                        <span
                          className={`ml-1 text-[10px] font-normal ${
                            active ? 'text-emerald-100' : 'text-slate-400'
                          }`}
                        >
                          {sub}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-7">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                Custom · pilih manual
              </div>
              <div
                className={`p-3 bg-white rounded-md border ${
                  preset === 'custom'
                    ? 'border-emerald-600 border-solid'
                    : 'border-slate-300 border-dashed'
                }`}
              >
                <div className="inline-flex border border-slate-200 rounded-md overflow-hidden mb-2.5">
                  <button
                    type="button"
                    onClick={() => setCustomTab('months')}
                    className={`px-3 py-1 text-xs font-semibold cursor-pointer ${
                      customTab === 'months'
                        ? 'bg-emerald-700 text-white'
                        : 'bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    Pilih Bulan
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomTab('range')}
                    className={`px-3 py-1 text-xs font-semibold border-l border-slate-200 cursor-pointer ${
                      customTab === 'range'
                        ? 'bg-emerald-700 text-white'
                        : 'bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    Rentang Tanggal
                  </button>
                </div>

                {customTab === 'months' ? (
                  <div>
                    <div className="grid grid-cols-6 gap-1.5">
                      {PAC_SHORT_MONTHS.map((m) => {
                        const on = customMonths.includes(m.n);
                        return (
                          <button
                            key={m.n}
                            type="button"
                            onClick={() => handleToggleMonth(m.n)}
                            className={`py-1.5 text-xs font-semibold rounded border cursor-pointer transition-colors ${
                              on
                                ? 'bg-emerald-700 text-white border-emerald-700'
                                : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-emerald-400'
                            }`}
                          >
                            {m.s}
                          </button>
                        );
                      })}
                    </div>
                    <div className="mt-2 flex items-center gap-2 text-[11px] text-slate-500">
                      <button
                        type="button"
                        onClick={() => {
                          setPreset('custom');
                          setCustomTab('months');
                          setCustomMonths([...ALL_MONTH_NUMS]);
                        }}
                        className="text-emerald-700 font-semibold hover:underline cursor-pointer"
                      >
                        Pilih semua
                      </button>
                      <span>·</span>
                      <button
                        type="button"
                        onClick={() => {
                          setPreset('custom');
                          setCustomTab('months');
                          setCustomMonths([]);
                        }}
                        className="text-emerald-700 font-semibold hover:underline cursor-pointer"
                      >
                        Kosongkan
                      </button>
                    </div>
                  </div>
                ) : (
                  <div>
                    <div className="flex flex-wrap items-end gap-3">
                      <div>
                        <span className="block text-[10px] font-semibold uppercase text-slate-500 mb-1">
                          Dari
                        </span>
                        <div className="flex gap-1.5">
                          <select
                            value={fromDay || ''}
                            onChange={(e) => handleRangeChange('fromD', Number(e.target.value) || 0)}
                            className="px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                          >
                            <option value="">Tgl</option>
                            {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                              <option key={d} value={d}>
                                {d}
                              </option>
                            ))}
                          </select>
                          <select
                            value={fromMonth || ''}
                            onChange={(e) => handleRangeChange('fromM', Number(e.target.value) || 0)}
                            className="px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                          >
                            <option value="">Bulan</option>
                            {PAC_SHORT_MONTHS.map((m) => (
                              <option key={m.n} value={m.n}>
                                {m.s}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <span className="text-emerald-700 font-bold pb-1.5">→</span>
                      <div>
                        <span className="block text-[10px] font-semibold uppercase text-slate-500 mb-1">
                          Sampai
                        </span>
                        <div className="flex gap-1.5">
                          <select
                            value={toDay || ''}
                            onChange={(e) => handleRangeChange('toD', Number(e.target.value) || 0)}
                            className="px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                          >
                            <option value="">Tgl</option>
                            {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                              <option key={d} value={d}>
                                {d}
                              </option>
                            ))}
                          </select>
                          <select
                            value={toMonth || ''}
                            onChange={(e) => handleRangeChange('toM', Number(e.target.value) || 0)}
                            className="px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                          >
                            <option value="">Bulan</option>
                            {PAC_SHORT_MONTHS.map((m) => (
                              <option key={m.n} value={m.n}>
                                {m.s}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>
                    <p className="mt-2 text-[11px] text-slate-500 leading-relaxed">
                      Tahun diabaikan. Bulan mengikuti nama tab sheet, tanggal mengikuti kolom
                      Tanggal (mendukung lintas tahun, mis. 20 Nov → 10 Feb).
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div
            className={`text-xs font-semibold ${
              filterValid ? 'text-amber-700' : 'text-red-600'
            }`}
          >
            {!filterValid
              ? currentFilter.mode === 'range'
                ? '⚠ Lengkapi tanggal & bulan pada "Dari" dan "Sampai".'
                : '⚠ Pilih minimal satu bulan.'
              : `◉ Akan dianalisis: ${pacFilterLabel(currentFilter)}`}
          </div>
        </div>

        {/* Action Buttons + Mode Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleRunAnalysis}
              disabled={!selectedStoreId || !filterValid || analyzing || loadingStores}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded-md disabled:opacity-45 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              Jalankan Analisis
            </button>
            <button
              type="button"
              onClick={handleDownloadExcel}
              disabled={!currentData || analyzing || exportingExcel}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-md disabled:opacity-45 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
              {exportingExcel ? 'Menyiapkan Excel...' : 'Download Excel'}
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={!currentData || analyzing || exportingPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-md disabled:opacity-45 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-sky-700" />
              {exportingPdf ? 'Menyiapkan PDF...' : 'Download PDF'}
            </button>
          </div>

          <div className="inline-flex border border-slate-200 rounded-md overflow-hidden">
            <button
              type="button"
              onClick={() => setRankMode('group')}
              className={`px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                rankMode === 'group'
                  ? 'bg-slate-900 text-white'
                  : 'bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              Top 3 Akumulasi Item
            </button>
            <button
              type="button"
              onClick={() => setRankMode('tx')}
              className={`px-3 py-1.5 text-xs font-semibold border-l border-slate-200 cursor-pointer ${
                rankMode === 'tx'
                  ? 'bg-slate-900 text-white'
                  : 'bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              Top 3 Per Transaksi
            </button>
          </div>
        </div>

        {currentData && (
          <div className="text-xs font-semibold text-amber-700 pt-1 border-t border-slate-100">
            ● STORE: {currentData.storeName} &nbsp;|&nbsp; PERIODE: {currentData.filterLabel}
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 text-xs text-red-800 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Empty / Loader / Dashboard */}
      {analyzing ? (
        <div className="bg-white border border-dashed border-slate-300 rounded-lg py-16 px-6 text-center">
          <Loader2 className="w-7 h-7 animate-spin text-emerald-700 mx-auto mb-3" />
          <h3 className="text-sm font-bold text-slate-900">{loaderTitle}</h3>
          <p className="text-xs text-slate-500 mt-1">{loaderText}</p>
        </div>
      ) : !currentData ? (
        <div className="bg-white border border-dashed border-slate-300 rounded-lg py-16 px-6 text-center">
          <BarChart3 className="w-8 h-8 text-emerald-700 mx-auto mb-3" />
          <h3 className="text-sm font-bold text-slate-900">Pilih store untuk memulai</h3>
          <p className="text-xs text-slate-500 mt-1">
            Pilih store di atas, tentukan periode, lalu klik <strong>Jalankan Analisis</strong>.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Warnings Notice */}
          {((currentData.failedStores && currentData.failedStores.length > 0) ||
            (currentData.skippedSheets && currentData.skippedSheets.length > 0)) && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 text-xs text-amber-900 space-y-1">
              {currentData.failedStores && currentData.failedStores.length > 0 && (
                <p>
                  <strong>⚠ TOTAL BELUM LENGKAP.</strong> Store gagal dibaca:{' '}
                  {currentData.failedStores
                    .map((f) => `${f.storeName} (${f.message})`)
                    .join(', ')}
                </p>
              )}
              {currentData.skippedSheets && currentData.skippedSheets.length > 0 && (
                <p>
                  ⚠ Tab dilewati karena bulannya tidak terdeteksi:{' '}
                  {currentData.skippedSheets.join(', ')}
                </p>
              )}
            </div>
          )}

          {/* KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {kpiCards.map(([label, value, sub], idx) => (
              <div
                key={label}
                className={`rounded-lg border p-4 ${
                  idx === 0
                    ? 'bg-emerald-50/70 border-emerald-200'
                    : 'bg-white border-slate-200'
                }`}
              >
                <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">
                  {label}
                </div>
                <div
                  className={`text-lg font-bold mt-1.5 font-mono tabular-nums ${
                    idx === 0 ? 'text-emerald-800' : 'text-slate-900'
                  }`}
                >
                  {value}
                </div>
                <div className="text-[11px] text-slate-500 mt-1 truncate" title={sub}>
                  {sub}
                </div>
              </div>
            ))}
          </div>

          {/* Chart Panel */}
          <section className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h3 className="text-xs font-bold text-slate-900">{chartModel.title}</h3>
              <span className="text-[11px] text-slate-500">{chartModel.hint}</span>
            </div>

            {currentData.isAll ? (
              <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                {(() => {
                  const max = Math.max(...storeRanking.rows.map((x) => x.total), 1);
                  return storeRanking.rows.map((x, i) => (
                    <div
                      key={x.name}
                      onClick={() => scrollToCard(i)}
                      title={`${x.name} · ${pacFormatRp(x.total)}`}
                      className="grid grid-cols-[28px_minmax(0,180px)_minmax(0,1fr)_120px] gap-3 items-center py-1 cursor-pointer group"
                    >
                      <span className="text-[11px] text-slate-400 font-mono text-right">
                        {i + 1}
                      </span>
                      <span className="text-xs font-semibold text-slate-800 truncate">
                        {x.name}
                      </span>
                      <div className="h-3.5 bg-slate-100 rounded-r overflow-hidden">
                        <div
                          className="h-full bg-emerald-600 group-hover:bg-amber-500 transition-colors rounded-r"
                          style={{ width: `${(x.total / max) * 100}%` }}
                        />
                      </div>
                      <span className="text-xs font-bold font-mono text-slate-900 text-right tabular-nums">
                        {pacFormatRp(x.total)}
                      </span>
                    </div>
                  ));
                })()}
              </div>
            ) : (
              <div className="flex items-end gap-2.5 h-40 overflow-x-auto pt-4 pb-1">
                {chartModel.bars.map((b, i) => (
                  <div
                    key={`${b.label}-${i}`}
                    title={b.tip}
                    onClick={() => scrollToCard(selectedMonthFilter === 'ALL' ? b.idx : 0)}
                    style={{
                      minWidth:
                        chartModel.mode === 'day'
                          ? b.many
                            ? '20px'
                            : '34px'
                          : chartModel.mode === 'week'
                          ? '84px'
                          : '48px',
                    }}
                    className="flex-1 h-full flex flex-col justify-end items-center cursor-pointer group"
                  >
                    <span className="text-[10px] text-slate-500 mb-1 whitespace-nowrap font-mono">
                      {b.valLabel}
                    </span>
                    <div
                      className={`w-full max-w-[36px] rounded-t transition-colors ${
                        b.val === 0
                          ? 'bg-slate-200 h-1'
                          : 'bg-emerald-600 group-hover:bg-amber-500'
                      }`}
                      style={
                        b.val > 0 ? { height: `${Math.max(b.pct, 6)}%` } : undefined
                      }
                    />
                    <span className="mt-1.5 text-[11px] font-semibold text-slate-700">
                      {b.label}
                    </span>
                    {(chartModel.mode === 'day' || chartModel.mode === 'week') && (
                      <span className="text-[9.5px] text-sky-700 min-h-[12px] whitespace-nowrap">
                        {b.sub}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Store Ranking Table (All Store only) */}
          {currentData.isAll && (
            <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
                <h3 className="text-xs font-bold text-slate-900">Peringkat Store</h3>
                <span className="text-[11px] text-slate-500">
                  {storeRanking.rows.length} store · {storeRanking.label}
                </span>
              </div>
              <div className="max-h-80 overflow-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 sticky top-0">
                    <tr>
                      <th className="text-left px-4 py-2 font-semibold text-slate-600">#</th>
                      <th className="text-left px-4 py-2 font-semibold text-slate-600">Store</th>
                      <th className="text-right px-4 py-2 font-semibold text-slate-600">
                        Transaksi
                      </th>
                      <th className="text-right px-4 py-2 font-semibold text-slate-600">Total</th>
                      <th className="text-right px-4 py-2 font-semibold text-slate-600">Porsi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {storeRanking.rows.map((r, i) => {
                      const share = storeSum > 0 ? (r.total / storeSum) * 100 : 0;
                      return (
                        <tr key={r.name} className="hover:bg-slate-50">
                          <td className="px-4 py-2 font-mono text-slate-500">{i + 1}</td>
                          <td className="px-4 py-2 font-semibold text-slate-900">{r.name}</td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums">{r.trx}</td>
                          <td className="px-4 py-2 text-right font-mono font-bold text-amber-700 tabular-nums">
                            {pacFormatRp(r.total)}
                          </td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums">
                            {share.toFixed(1)}%
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Top 3 Cards Grid */}
          {currentData.isAll && (
            <div className="flex items-center justify-between pt-1">
              <h3 className="text-xs font-bold text-slate-900">Top 3 per Store</h3>
              <span className="text-[11px] text-slate-500">
                {cards.length} store · {cards[0]?.periode || ''}
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {cards.map((m, cardIdx) => {
              const items = rankMode === 'group' ? m.top3Grouped : m.top3Transactions;
              return (
                <article
                  key={`${m.no}-${m.title}`}
                  id={`pac-card-${cardIdx}`}
                  className="bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col"
                >
                  <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-[11px] text-slate-500 font-mono">
                    <span>{m.fileName.toLowerCase().replace(/\s+/g, '_')}.dat</span>
                    <span>#{m.no}</span>
                  </div>

                  <div className="px-4 pt-3.5 pb-2.5 flex items-end justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-baseline gap-2">
                        <span className="text-xs font-bold font-mono text-emerald-700">
                          {m.no}
                        </span>
                        <h4 className="text-base font-bold text-slate-900 truncate">{m.title}</h4>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {m.transactionCount} transaksi · {m.uniqueItemCount} kelompok item
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="block text-[10px] uppercase tracking-wider text-slate-400">
                        Total
                      </span>
                      <strong className="text-base font-bold font-mono text-amber-700 tabular-nums">
                        {pacFormatRp(m.totalPengeluaran)}
                      </strong>
                    </div>
                  </div>

                  <div className="px-4 pb-3 space-y-2 flex-1">
                    {!items || items.length === 0 ? (
                      <div className="py-6 text-center text-xs text-slate-400">
                        Belum ada transaksi pengeluaran di periode ini.
                      </div>
                    ) : rankMode === 'group' ? (
                      (items as PacExpenseGroup[]).map((it, i) => {
                        const share =
                          m.totalPengeluaran > 0
                            ? Math.round((it.total / m.totalPengeluaran) * 100)
                            : 0;
                        const meta = getPacGroupMeta(it);
                        const rankCls =
                          i === 0
                            ? 'bg-amber-50 text-amber-800 border-amber-300'
                            : i === 1
                            ? 'bg-slate-100 text-slate-700 border-slate-300'
                            : 'bg-orange-50 text-orange-800 border-orange-300';

                        return (
                          <details
                            key={`${it.key}-${i}`}
                            className="border border-slate-200 rounded-md bg-slate-50/40 group"
                          >
                            <summary className="list-none cursor-pointer p-2.5 select-none">
                              <div className="grid grid-cols-[24px_minmax(0,1fr)_auto] gap-2.5 items-center">
                                <span
                                  className={`w-6 h-6 rounded border text-xs font-bold flex items-center justify-center ${rankCls}`}
                                >
                                  {i + 1}
                                </span>
                                <div className="min-w-0 flex items-center gap-1.5">
                                  <span
                                    className="text-xs font-bold text-slate-900 truncate"
                                    title={it.rincian}
                                  >
                                    {it.rincian}
                                  </span>
                                  <span className="text-[11px] font-mono font-semibold text-emerald-700 shrink-0">
                                    ×{it.frekuensi}
                                  </span>
                                </div>
                                <div className="text-right shrink-0">
                                  <div className="text-xs font-bold font-mono text-slate-900 tabular-nums">
                                    {pacFormatRp(it.total)}
                                  </div>
                                  <div className="text-[10px] text-slate-500">
                                    {share}% dari total
                                  </div>
                                </div>
                              </div>
                              <div className="mt-2 ml-8 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-emerald-600 rounded-full"
                                  style={{ width: `${Math.max(share, 2)}%` }}
                                />
                              </div>
                              <div className="mt-1.5 ml-8 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                                <span className="truncate">{meta.join(' · ') || '\u00A0'}</span>
                                {it.frekuensi > 1 && (
                                  <span className="text-slate-400 group-open:text-emerald-700 shrink-0 inline-flex items-center gap-0.5">
                                    <ChevronRight className="w-3 h-3 transition-transform group-open:rotate-90" />
                                    detail
                                  </span>
                                )}
                              </div>
                            </summary>

                            {it.frekuensi > 1 && (
                              <div className="px-3 pb-2.5 pt-2 pl-10 border-t border-dashed border-slate-200">
                                <div className="flex flex-wrap gap-1.5 max-h-36 overflow-auto">
                                  {it.details.map((d, dIdx) => {
                                    const dy = pacDayOf(d.tanggal);
                                    const dateLabel =
                                      dy !== null
                                        ? `${pacPad2(dy)}${d.bulan ? ` ${d.bulan}` : ''}`
                                        : d.tanggal;
                                    return (
                                      <span
                                        key={dIdx}
                                        className="text-[11px] px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700 font-mono"
                                      >
                                        <b className="text-sky-700 mr-1">{dateLabel}</b>
                                        {pacFormatShortRp(d.total)}
                                      </span>
                                    );
                                  })}
                                </div>
                                <p className="mt-1.5 text-[10.5px] text-slate-400">
                                  Angka biru = tanggal, diikuti nominal.
                                </p>
                              </div>
                            )}
                          </details>
                        );
                      })
                    ) : (
                      (items as PacExpenseRow[]).map((it, i) => {
                        const share =
                          m.totalPengeluaran > 0
                            ? Math.round((it.total / m.totalPengeluaran) * 100)
                            : 0;
                        const meta = getPacTxMeta(it);
                        const rankCls =
                          i === 0
                            ? 'bg-amber-50 text-amber-800 border-amber-300'
                            : i === 1
                            ? 'bg-slate-100 text-slate-700 border-slate-300'
                            : 'bg-orange-50 text-orange-800 border-orange-300';

                        return (
                          <div
                            key={`${it.rincian}-${i}`}
                            className="border border-slate-200 rounded-md p-2.5 bg-slate-50/40"
                          >
                            <div className="grid grid-cols-[24px_minmax(0,1fr)_auto] gap-2.5 items-center">
                              <span
                                className={`w-6 h-6 rounded border text-xs font-bold flex items-center justify-center ${rankCls}`}
                              >
                                {i + 1}
                              </span>
                              <span
                                className="text-xs font-bold text-slate-900 truncate"
                                title={it.rincian}
                              >
                                {it.rincian}
                              </span>
                              <div className="text-right shrink-0">
                                <div className="text-xs font-bold font-mono text-slate-900 tabular-nums">
                                  {pacFormatRp(it.total)}
                                </div>
                                <div className="text-[10px] text-slate-500">
                                  {share}% dari total
                                </div>
                              </div>
                            </div>
                            <div className="mt-2 ml-8 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-emerald-600 rounded-full"
                                style={{ width: `${Math.max(share, 2)}%` }}
                              />
                            </div>
                            <div className="mt-1.5 ml-8 text-[11px] text-slate-500 truncate">
                              {meta.join(' · ')}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500">
                    <span>
                      {rankMode === 'group'
                        ? 'Urut: akumulasi item terbesar'
                        : 'Urut: transaksi tunggal terbesar'}
                    </span>
                    {m.transactionCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setModalCardIdx(cardIdx)}
                        className="text-emerald-700 font-semibold hover:underline cursor-pointer"
                      >
                        Lihat semua ({m.transactionCount}) →
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* Detail Modal */}
      {modalCard && currentData && (
        <div
          onClick={() => setModalCardIdx(null)}
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl max-h-[85vh] bg-white border border-slate-200 rounded-lg shadow-xl flex flex-col overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4 bg-slate-50">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {currentData.isAll
                    ? `${modalCard.title} — ${modalCard.periode}`
                    : `${currentData.storeName} — ${modalCard.title}`}
                </h3>
                <p className="text-xs font-mono text-amber-700 mt-0.5">
                  {pacFormatRp(modalCard.totalPengeluaran)} · {modalCard.transactionCount} trx
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalCardIdx(null)}
                aria-label="Tutup modal"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-200/60 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-auto flex-1">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 sticky top-0">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold text-slate-600">#</th>
                    <th className="text-left px-4 py-2.5 font-semibold text-slate-600">Tanggal</th>
                    <th className="text-left px-4 py-2.5 font-semibold text-slate-600">Rincian</th>
                    <th className="text-left px-4 py-2.5 font-semibold text-slate-600">Ket</th>
                    <th className="text-right px-4 py-2.5 font-semibold text-slate-600">Qty</th>
                    <th className="text-right px-4 py-2.5 font-semibold text-slate-600">Nominal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {modalCard.allExpenses.map((it, idx) => (
                    <tr key={`${it.tanggal}-${it.rincian}-${idx}`} className="hover:bg-slate-50">
                      <td className="px-4 py-2 font-mono text-slate-400">{idx + 1}</td>
                      <td className="px-4 py-2 whitespace-nowrap font-mono">{it.tanggal}</td>
                      <td className="px-4 py-2 font-semibold text-slate-900">{it.rincian}</td>
                      <td className="px-4 py-2 text-slate-600">{it.ket}</td>
                      <td className="px-4 py-2 text-right font-mono">{it.qty}</td>
                      <td className="px-4 py-2 text-right font-mono font-bold text-amber-700 whitespace-nowrap">
                        {pacFormatRp(it.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
