export interface ItemMetaEntry {
  pack: number;
  portion: number[];
  tol: number;
  processed: boolean;
}

// Kamus Konversi Kemasan & Porsi Resep (Variance - Usage) — verbatim dari Config.gs
export const ITEM_META: Record<string, ItemMetaEntry> = {
  'pisang frozen': { pack: 40, portion: [10], tol: 2, processed: false },
  'roti sari roti': { pack: 17, portion: [2], tol: 1, processed: false },
  'otak otak': { pack: 10, portion: [8, 4], tol: 1, processed: false },
  singkong: { pack: 700, portion: [175, 87.5], tol: 15, processed: false },
  cireng: { pack: 20, portion: [8, 4], tol: 2, processed: false },
  'kentang goreng': { pack: 2000, portion: [200], tol: 25, processed: false },
  'combro pedas': { pack: 10, portion: [5, 1], tol: 1, processed: false },
  'sosis solo': { pack: 6, portion: [3, 1], tol: 1, processed: false },
  'risol mayo': { pack: 10, portion: [3, 1], tol: 1, processed: false },
  'kulit kebab 22cm': { pack: 20, portion: [1], tol: 1, processed: false },
  pempek: { pack: 10, portion: [5, 4, 3, 1], tol: 1, processed: false },
  kurma: { pack: 500, portion: [1], tol: 10, processed: true },
  'air kelapa': { pack: 1000, portion: [60], tol: 50, processed: false },
  'daging kelapa': { pack: 0.5, portion: [0.05], tol: 0.05, processed: false },
  bakmie: { pack: 10, portion: [1], tol: 1, processed: false },
  bakso: { pack: 50, portion: [5, 2], tol: 2, processed: false },
  'tahu walik': { pack: 18, portion: [9, 6, 3], tol: 1, processed: false },
};

export const FROZEN_UOM_EXEMPTIONS: string[] = [
  'sirsak',
  'strawberry',
  'raspberry',
  'blackberry',
  'mix berry',
  'durian',
  'markisa',
  'mangga frozen',
  'daging kelapa',
];

export const DEFAULT_ROOT_FOLDER_ID = '1d6SIwk4rwlt5YeaQO-AVJEeni0y6Z3YB';
export const FILE_PREFIX = 'DATA ANALYSIS';
export const DEFAULT_WA_NUMBER = '6289656676683';

export const MONTH_LABELS = [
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
];

export const MONTH_PREFIX: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  mei: 5,
  may: 5,
  jun: 6,
  jul: 7,
  agu: 8,
  aug: 8,
  sep: 9,
  okt: 10,
  oct: 10,
  nov: 11,
  des: 12,
  dec: 12,
};

export interface DriveMonthNode {
  id: string;
  num: number;
  label: string;
  folder: string;
}

export interface DriveYearNode {
  year: number;
  id: string;
  months: DriveMonthNode[];
}

export interface DriveStoreEntry {
  id: string;
  name: string;
  ok: boolean;
  note: string;
}

export interface DriveStoresResult {
  stores: DriveStoreEntry[];
  total: number;
  sample: string[];
}

export interface SheetMergeRange {
  startRowIndex: number;
  endRowIndex: number;
  startColumnIndex: number;
  endColumnIndex: number;
}

export interface CarAnomalySO {
  item: string;
  date: number;
  area: string;
  issue: string;
}

export interface CarAnomalyVariance {
  item: string;
  category: string;
  date: number;
  lossRp: number;
  isOveruse: boolean;
  arahLabel: 'LEBIH PAKAI' | 'KURANG PAKAI';
  absSel: number;
  uom: string;
  equivNote: string;
  sys: number;
  act: number;
  pctStr: string;
  hasPrice: boolean;
  priceDetail: string;
  causes: string[];
}

export interface CarAnomalyPenyusutan {
  item: string;
  date: number;
  sys: number;
  act: number;
  note: string;
}

export interface CarNewArrival {
  item: string;
  dates: number[];
}

export interface CarAnomalyInTito {
  date: number;
  item: string;
  kategori: string;
  issue: string;
}

export interface CarAnomalyCostDriver {
  item: string;
  valActual: number;
  dailyDetails: Array<{ day: number; message: string }>;
  fallbackNote: string;
}

export interface CarAnomalyProcess {
  process: string;
  item: string;
  issue: string;
}

export interface CarAuditResult {
  success: boolean;
  error?: string;
  storeName: string;
  spreadsheetId: string;
  anomaliesSO: CarAnomalySO[];
  anomaliesVar: CarAnomalyVariance[];
  varianceSummaryRp: {
    overuseRp: number;
    underuseRp: number;
    totalRp: number;
  };
  anomaliesPen: CarAnomalyPenyusutan[];
  newArrivalsPen: CarNewArrival[];
  anomaliesInTito: CarAnomalyInTito[];
  anomaliesCD: CarAnomalyCostDriver[];
  anomaliesPM: CarAnomalyProcess[];
}

export interface CriticalStoreCheckResult {
  store: string;
  spreadsheetId: string;
  success: boolean;
  missing: string[];
  error?: string;
}
