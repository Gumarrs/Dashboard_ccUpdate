export const SR_DEFAULT_DATA_ROOT_ID = '1d6SIwk4rwlt5YeaQO-AVJEeni0y6Z3YB';
export const SR_DEFAULT_FINDING_ROOT_ID = '1nSNdRVzE58lvDUgxU0iDFVWhW3DaUI-v';
export const SR_DEFAULT_LOGO_FOLDER_ID = '1hBk4y9QBeW9YkpbPK-pogoH3AZki7Qib';
export const SR_FINDING_SHEETS = ['REGION 1', 'REGION 2'] as const;
export const SR_LD_SUFFIX = ' (L&D)';

export const SR_MONTH_LABEL = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

export const SR_MONTH_ALIAS: ReadonlyArray<ReadonlyArray<string>> = [
  ['JANUARI', 'JANUARY'],
  ['FEBRUARI', 'FEBRUARY'],
  ['MARET', 'MARCH'],
  ['APRIL'],
  ['MEI', 'MAY'],
  ['JUNI', 'JUNE'],
  ['JULI', 'JULY'],
  ['AGUSTUS', 'AUGUST'],
  ['SEPTEMBER'],
  ['OKTOBER', 'OCTOBER'],
  ['NOVEMBER'],
  ['DESEMBER', 'DECEMBER'],
];

export const SR_MONTH_SHORT: ReadonlyArray<ReadonlyArray<string>> = [
  ['JAN'],
  ['FEB', 'PEB'],
  ['MAR', 'MRT'],
  ['APR'],
  ['MEI', 'MAY'],
  ['JUN'],
  ['JUL'],
  ['AGU', 'AGS', 'AGT', 'AUG'],
  ['SEP', 'SEPT'],
  ['OKT', 'OCT'],
  ['NOV'],
  ['DES', 'DEC'],
];

export interface SrPriceInfo {
  name: string;
  price: number;
  uom: string;
  rawUom: string;
}

export const SR_FALLBACK_UNIT_PRICES: Record<string, SrPriceInfo> = {
  'RISOL MAYO': { name: 'Risol Mayo', price: 2450, uom: 'PCS', rawUom: 'Pcs' },
  BAKMIE: { name: 'Bakmie', price: 10000, uom: 'PCS', rawUom: 'Pcs' },
  'SOSIS SOLO': { name: 'Sosis Solo', price: 3000, uom: 'PCS', rawUom: 'Pcs' },
  'MIX BERRY': { name: 'Mix Berry', price: 53500, uom: 'KG', rawUom: 'Kg' },
  MIXBERRY: { name: 'Mix Berry', price: 53500, uom: 'KG', rawUom: 'Kg' },
};

export const SR_PACK_SIZES_PCS: Record<string, number> = {
  PISANG: 40,
  'KULIT KEBAB': 20,
  'TAHU WALIK': 18,
  ROTI: 17,
  BAKSO: 50,
  CIRENG: 20,
  'COMBRO PEDAS': 12,
  'OTAK OTAK': 10,
  PEMPEK: 10,
  'RISOL MAYO': 10,
  BAKMIE: 10,
  'SOSIS SOLO': 6,
};

export const SR_PACK_SIZES_GRAM: Record<string, number> = {
  SINGKONG: 700,
  'KENTANG GORENG': 2000,
  'DAGING KELAPA': 500,
  SIRSAK: 1000,
  STRAWBERRY: 1000,
  RASPBERRY: 1000,
  BLACKBERRY: 1000,
  'MIX BERRY': 1000,
  DURIAN: 1000,
  MARKISA: 1000,
  'MANGGA FROZEN': 1000,
};

export type SrPeriodMode = 'weekly' | 'monthly';
export type SrVarpenMode = 'both' | 'variance' | 'penyusutan';
export type SrAspectKey =
  | 'inTito'
  | 'waste'
  | 'process'
  | 'variance'
  | 'penyusutan'
  | 'kitchen'
  | 'finding';

export interface SrFilters {
  inTito: boolean;
  waste: boolean;
  process: boolean;
  variance: boolean;
  penyusutan: boolean;
  kitchen: boolean;
  finding: boolean;
}

export interface SrMonthEntry {
  id: string;
  label: string;
  order: number;
}

export interface SrStoreIndexEntry {
  id: string;
  name: string;
  store: string;
  label: string;
  ld: boolean;
}

export interface SrMonthStoresResult {
  stores: SrStoreIndexEntry[];
  skipped: string[];
  copies: string[];
  duplicates: string[];
}

export interface SrInTitoIssue {
  date: number;
  kategori: string;
  source: string;
  item: string;
  uom: string;
  qty: number | string;
  status: string;
  issue: string;
  estValue: number;
}

export interface SrWasteIssue {
  date: number;
  kategori: string;
  item: string;
  uom: string;
  qty: number | string;
  remark: string;
  status: string;
  issue: string;
}

export interface SrProcessIssue {
  date: number;
  kategori: string;
  item: string;
  uom: string;
  procQty: number | string;
  uom2: string;
  hasilQty: number | string;
  status: string;
  issue: string;
}

export interface SrVarianceItem {
  category: string;
  item: string;
  uom: string;
  redDays: number[];
  totalVariance: number;
  totalLossRp: number;
  overuseRp: number;
  underuseRp: number;
  priceFound: boolean;
  priceLabel: string;
  uomWarning: string;
}

export interface SrPenyusutanItem {
  item: string;
  uom: string;
  redDays: number[];
  totalShrinkageQty: number;
  totalLossRp: number;
  priceFound: boolean;
  priceLabel: string;
  uomWarning: string;
}

export interface SrKitchenIssue {
  date: number;
  item: string;
  uom: string;
  endStock: number | string;
  usage: number | string;
  issue: string;
}

export interface SrFindingRow {
  store: string;
  date: number | string;
  dueDate: number | string;
  sheet: string;
  klasifikasi: string;
  item: string;
  status: string;
  followUp: string;
  type: 'ADJUSTMENT' | 'NOT_CLEAR';
}

export interface SrFindingPack {
  rows: SrFindingRow[];
  notes: string[];
  file: string;
  sheetsRead: string[];
}

export interface SrFindingItemView {
  date: number | string;
  dueDate: number | string;
  sheet: string;
  klasifikasi: string;
  item: string;
  status: string;
  followUp: string;
}

export interface SrSectionBlock {
  title: string;
  lines: string[];
}

export interface SrRcaBlock {
  points: Array<{ keys: SrAspectKey[]; hasIssue: boolean; text: string }>;
  finance: string;
  none: string;
}

export interface SrRekomItem {
  keys: SrAspectKey[];
  text: string;
}

export interface SrStatementResult {
  success: boolean;
  storeName: string;
  error?: string;
  findingFile?: string;
  elapsedSec?: number;
  meta?: {
    storeName: string;
    periodLabel: string;
    startDay: number;
    endDay: number;
    mode: SrPeriodMode;
  };
  sections?: Record<SrAspectKey, SrSectionBlock>;
  rca?: SrRcaBlock;
  rekom?: SrRekomItem[];
  details?: {
    inTito: SrInTitoIssue[];
    waste: SrWasteIssue[];
    process: SrProcessIssue[];
    processTotals: { total: number; adjustment: number; notClear: number };
    variance: SrVarianceItem[];
    varianceTotals: { totalLossRp: number; overuseRp: number; underuseRp: number };
    penyusutan: SrPenyusutanItem[];
    penyusutanTotals: { totalLossRp: number };
    kitchen: SrKitchenIssue[];
    finding: SrFindingItemView[];
    findingStats: { total: number; adjustment: number; notClear: number };
  };
  counts?: Record<SrAspectKey, number>;
}
