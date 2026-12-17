export const DEFAULT_DATA_ANALYSIS_ROOT_ID = '1d6SIwk4rwlt5YeaQO-AVJEeni0y6Z3YB';
export const DEFAULT_FINDING_ROOT_ID = '1nSNdRVzE58lvDUgxU0iDFVWhW3DaUI-v';
export const DUE_DATE_OFFSET_DAYS = 2;
export const HIGHLIGHT_COLOR_HEX = '#ea4335';
export const HIGHLIGHT_COLOR_RGB = {
  red: 234 / 255,
  green: 67 / 255,
  blue: 53 / 255,
};
export const ADJUST_COLOR_RGB = {
  red: 1,
  green: 153 / 255,
  blue: 0,
};
export const LOCK_PREFIX = 'ARFI_LOCK';
export const EVIDENCE_FOLDER_NAME = 'Evidence Finding CC';

export type ArfiTargetMode = 'ALL' | 'BOTH' | 'PENYUSUTAN' | 'VARIANCE' | 'KITCHEN';
export type ArfiTargetSheet = 'AUTO' | 'REGION 1' | 'REGION 2';
export type ArfiLockAction = 'LOCK' | 'UNLOCK';
export type ArfiTabKey = 'RECAP' | 'FINDING' | 'STATUS' | 'LOCK' | 'ADJUST';

export const DEFAULT_DATA_SHEETS = [
  'Daily - SO',
  'In, TITO',
  'Waste - Management',
  'Penyusutan',
  'Variance - Usage',
  'Kitchen Supplies - SO',
] as const;

export const ARFI_MONTHS: ReadonlyArray<{
  value: number;
  name: string;
  aliases: string[];
}> = [
  { value: 1, name: 'Januari', aliases: ['JANUARI', 'JANUARY', 'JAN'] },
  { value: 2, name: 'Februari', aliases: ['FEBRUARI', 'FEBRUARY', 'FEB'] },
  { value: 3, name: 'Maret', aliases: ['MARET', 'MARCH', 'MAR'] },
  { value: 4, name: 'April', aliases: ['APRIL', 'APR'] },
  { value: 5, name: 'Mei', aliases: ['MEI', 'MAY'] },
  { value: 6, name: 'Juni', aliases: ['JUNI', 'JUNE', 'JUN'] },
  { value: 7, name: 'Juli', aliases: ['JULI', 'JULY', 'JUL'] },
  { value: 8, name: 'Agustus', aliases: ['AGUSTUS', 'AUGUST', 'AGU', 'AUG'] },
  { value: 9, name: 'September', aliases: ['SEPTEMBER', 'SEP', 'SEPT'] },
  { value: 10, name: 'Oktober', aliases: ['OKTOBER', 'OCTOBER', 'OKT', 'OCT'] },
  { value: 11, name: 'November', aliases: ['NOVEMBER', 'NOV'] },
  { value: 12, name: 'Desember', aliases: ['DESEMBER', 'DECEMBER', 'DES', 'DEC'] },
];

export const DEFAULT_QUICK_ADJUST_DROPDOWNS: ArfiQuickAdjustDropdowns = {
  klasifikasiList: [
    '-',
    'Tidak Ada Evidence Pendukung',
    'Kurang Input',
    'Qty Tidak Sesuai',
    'Kesalahan Penginputan',
    'System Minus',
    'Data Variance ±',
    'Tidak Input Data',
    'Penginputan Data Tidak Komprehensif',
    'Kesalahan Penginputan UOM',
    'Tidak Input Hasil',
    'Evidence Tidak Sesuai',
  ],
  findingSheetList: [
    '-',
    'Daily SO',
    'IN',
    'Penyusutan',
    'Process - Management',
    'Waste- Management',
    'Kitchen Supplies - SO',
    'Analysis - Usage',
    'TITO',
    'Cost Drivers',
  ],
  itemList: [],
  statusList: ['Clear', 'On Progress', 'Not Clear'],
  followUpList: [
    '-',
    'On Time',
    'No Follow Up',
    'Over Due',
    'Adjusment',
    'Need Confirm',
    'Follow Up',
  ],
};

export interface ArfiMonthOption {
  value: number;
  name: string;
  hasData: boolean;
  hasFinding: boolean;
}

export interface ArfiStoreOption {
  id: string;
  name: string;
  region: 'REGION 1' | 'REGION 2' | '';
  fileName: string;
  mimeType: string;
  matched: boolean;
  isGoogleSheet: boolean;
}

export interface ArfiAppOptions {
  years: string[];
  months: ArfiMonthOption[];
  selectedYear: string;
  selectedMonth: number;
  stores: ArfiStoreOption[];
  unmatchedHandle: string[];
  availableSheets: string[];
  findingFileName: string;
  findingFileId: string;
  warning: string;
  findingWarning: string;
  dataWarning: string;
}

export interface ArfiQuickAdjustDropdowns {
  klasifikasiList: string[];
  findingSheetList: string[];
  itemList: string[];
  statusList: string[];
  followUpList: string[];
}

export interface ArfiFindingItem {
  dataDate: number;
  klasifikasi: string;
  findingSheet: string;
  rawItem: string;
  category: string;
  uom?: string;
  status: string;
}

export interface DropdownLookup {
  strict: boolean;
  exactMap: Record<string, string>;
  list: string[];
  sourceConditionType?: 'ONE_OF_LIST' | 'ONE_OF_RANGE';
  sourceConditionValues?: Array<{ userEnteredValue: string }>;
}

export interface CellCoord {
  row: number; // 0-based
  col: number; // 0-based
}

export interface ArfiRecapResult {
  mode: 'RECAP';
  year: string;
  month: string;
  findingFileId: string;
  findingFileName: string;
  targetSheet: ArfiTargetSheet;
  processedCount: number;
  selectedCount: number;
  startDay: number;
  endDay: number;
  region1Added: number;
  region2Added: number;
  missingFiles: string[];
  newArrivalNotes: string[];
}

export interface ArfiHighlightResult {
  mode: 'FINDING';
  year: string;
  month: string;
  processedCount: number;
  selectedCount: number;
  startDay: number;
  endDay: number;
  varianceCells: number;
  penyusutanCells: number;
  kitchenCells: number;
  totalCells: number;
  varianceFindings: number;
  penyusutanFindings: number;
  kitchenFindings: number;
  storeDetails: string[];
  missingFiles: string[];
  newArrivalNotes: string[];
}

export interface ArfiStatusResult {
  mode: 'STATUS';
  year: string;
  month: string;
  findingFileId: string;
  findingFileName: string;
  processedCount: number;
  selectedCount: number;
  startDay: number;
  endDay: number;
  checkedRows: number;
  toNotClear: number;
  toClearOnTime: number;
  toClearOverdue: number;
  unchanged: number;
  totalChanged: number;
  storeDetails: string[];
  missingFiles: string[];
}

export interface ArfiLockResult {
  mode: 'LOCK';
  year: string;
  month: string;
  lockAction: ArfiLockAction;
  processedCount: number;
  selectedCount: number;
  startDay: number;
  endDay: number;
  sheetsAffected: number;
  rangesAffected: number;
  storeDetails: string[];
  missingFiles: string[];
}

export interface ArfiQuickAdjustResult {
  mode: 'ADJUST';
  findingFileId: string;
  findingFileName: string;
  region: 'REGION 1' | 'REGION 2';
  row: number;
  store: string;
  item: string;
  evidenceUrl: string;
  storeMarkNote: string;
}

export type ArfiActionResult =
  | ArfiRecapResult
  | ArfiHighlightResult
  | ArfiStatusResult
  | ArfiLockResult
  | ArfiQuickAdjustResult;
