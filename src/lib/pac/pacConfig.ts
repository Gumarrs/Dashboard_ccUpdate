export const PAC_DEFAULT_FOLDER_ID = '16K8_7r8BsbgOkNKIP5BkfbwQzo757HsK';

export const PAC_MONTH_DEFS = [
  { num: 1, label: 'Januari', short: 'Jan', keys: ['jan', 'januari', 'january'] },
  { num: 2, label: 'Februari', short: 'Feb', keys: ['feb', 'februari', 'february', 'peb'] },
  { num: 3, label: 'Maret', short: 'Mar', keys: ['mar', 'maret', 'march'] },
  { num: 4, label: 'April', short: 'Apr', keys: ['apr', 'april'] },
  { num: 5, label: 'Mei', short: 'Mei', keys: ['mei', 'may'] },
  { num: 6, label: 'Juni', short: 'Jun', keys: ['jun', 'juni', 'june'] },
  { num: 7, label: 'Juli', short: 'Jul', keys: ['jul', 'juli', 'july'] },
  {
    num: 8,
    label: 'Agustus',
    short: 'Ags',
    keys: ['ags', 'agu', 'agst', 'agustus', 'aug', 'august'],
  },
  { num: 9, label: 'September', short: 'Sep', keys: ['sep', 'sept', 'september'] },
  { num: 10, label: 'Oktober', short: 'Okt', keys: ['okt', 'oct', 'oktober', 'october'] },
  {
    num: 11,
    label: 'November',
    short: 'Nov',
    keys: ['nov', 'november', 'nop', 'nopember'],
  },
  { num: 12, label: 'Desember', short: 'Des', keys: ['des', 'dec', 'desember', 'december'] },
] as const;

export const PAC_SHORT_MONTHS = [
  { n: 1, s: 'Jan' },
  { n: 2, s: 'Feb' },
  { n: 3, s: 'Mar' },
  { n: 4, s: 'Apr' },
  { n: 5, s: 'Mei' },
  { n: 6, s: 'Jun' },
  { n: 7, s: 'Jul' },
  { n: 8, s: 'Agu' },
  { n: 9, s: 'Sep' },
  { n: 10, s: 'Okt' },
  { n: 11, s: 'Nov' },
  { n: 12, s: 'Des' },
] as const;

export const PAC_EXCLUDED_SHEETS = [
  'opening',
  'rekap',
  'summary',
  'master',
  'template',
  'db',
  'config',
  'referensi',
] as const;

export const PAC_ALL_STORES_ID = '__ALL__';

export interface PacStoreItem {
  id: string;
  storeName: string;
  originalFileName: string;
}

export type PacFilterInput =
  | { mode: 'all' }
  | { mode: 'months'; months: number[] }
  | { mode: 'range'; from: { m: number; d: number }; to: { m: number; d: number } };

export interface PacNormalizedFilter {
  mode: 'all' | 'months' | 'range';
  months: number[];
  from: { m: number; d: number } | null;
  to: { m: number; d: number } | null;
}

export interface PacExpenseRow {
  tanggal: string;
  rincian: string;
  ket: string;
  harga: number;
  qty: number;
  total: number;
  kategori: string;
  coreKey?: string;
  coreName?: string;
  kelompok?: string;
  kelompokGabungan?: string;
  store?: string;
  bulan?: string;
}

export interface PacGroupDetail {
  tanggal: string;
  originalName: string;
  ket: string;
  qty: number;
  total: number;
  bulan?: string;
}

export interface PacExpenseGroup {
  key: string;
  rincian: string;
  kategori?: string;
  total: number;
  totalQty?: number;
  frekuensi: number;
  details: PacGroupDetail[];
}

export interface PacMonthResult {
  monthNum: number;
  monthLabel: string;
  monthShort: string;
  originalSheetName: string;
  transactionCount: number;
  uniqueItemCount: number;
  totalPengeluaran: number;
  top3Grouped: PacExpenseGroup[];
  top3Transactions: PacExpenseRow[];
  allExpenses: PacExpenseRow[];
}

export interface PacStoreAnalysisResult {
  fileName: string;
  grandTotal: number;
  avgMonthly: number;
  activeMonthCount: number;
  peakMonth: { label: string; total: number } | null;
  highestGroupedItem: {
    rincian: string;
    frekuensi: number;
    monthLabel: string;
    total: number;
  } | null;
  months: PacMonthResult[];
  filter: PacNormalizedFilter;
  skippedSheets: string[];
}

export interface PacDashboardData {
  isAll: boolean;
  storeName: string;
  filterLabel: string;
  grandTotal: number;
  avgMonthly: number;
  activeMonthCount: number;
  peakMonth: { label: string; total: number } | null;
  highestGroupedItem: {
    rincian: string;
    frekuensi: number;
    monthLabel: string;
    total: number;
  } | null;
  months: PacMonthResult[];
  filter: PacNormalizedFilter;
  skippedSheets: string[];
  stores?: Array<{ storeName: string; result: PacStoreAnalysisResult }>;
  failedStores?: Array<{ storeName: string; message: string }>;
}
