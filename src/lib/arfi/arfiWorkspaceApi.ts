import {
  ADJUST_COLOR_RGB,
  ARFI_MONTHS,
  DEFAULT_DATA_ANALYSIS_ROOT_ID,
  DEFAULT_DATA_SHEETS,
  DEFAULT_FINDING_ROOT_ID,
  DEFAULT_QUICK_ADJUST_DROPDOWNS,
  DUE_DATE_OFFSET_DAYS,
  EVIDENCE_FOLDER_NAME,
  HIGHLIGHT_COLOR_RGB,
  LOCK_PREFIX,
  type ArfiAppOptions,
  type ArfiHighlightResult,
  type ArfiLockAction,
  type ArfiLockResult,
  type ArfiQuickAdjustDropdowns,
  type ArfiQuickAdjustResult,
  type ArfiRecapResult,
  type ArfiStatusResult,
  type ArfiStoreOption,
  type ArfiTargetMode,
  type ArfiTargetSheet,
  type CellCoord,
  type DropdownLookup,
} from './arfiConfig';
import {
  buildRemoveOverlappingWhiteCfRequests,
  buildStoreEntries,
  buildStoreRegionMap,
  collectStoreFindings,
  columnToLetter,
  detectSheetDateLayout,
  findLastFilledDataRow,
  findOrphanBlankItemRows,
  findSheetTitleFlexible,
  folderMatchesMonth,
  getExistingFindingKeys,
  monthLabel,
  monthTextMatches,
  normalizeFolderName,
  normalizeKey,
  parseSheetDayValue,
  resolveColumnValue,
  resolveDropdownItem,
  rowHasAdjustByCC,
  serialNumberToUtcDate,
  sortRowsByDate,
  type RawDriveFileEntry,
  type SheetsConditionalFormatRule,
} from './arfiRules';
import type { SheetMergeRange } from '../car/carConfig';
import type { SheetMatrix } from '../car/carEngine';
import { WorkspaceAuthExpiredError } from '../car/googleWorkspaceApi';

export interface ArfiFolderConfig {
  dataAnalysisRootId: string;
  findingRootId: string;
}

export interface ArfiProgressEvent {
  done: number;
  total: number;
  label: string;
}

interface DriveApiFile {
  id: string;
  name: string;
  mimeType: string;
  shortcutDetails?: {
    targetId?: string;
    targetMimeType?: string;
  };
}

interface DriveFilesResponse {
  files?: DriveApiFile[];
  nextPageToken?: string;
}

interface SheetProtectedRange {
  protectedRangeId?: number;
  range?: {
    sheetId?: number;
    startRowIndex?: number;
    endRowIndex?: number;
    startColumnIndex?: number;
    endColumnIndex?: number;
  };
  description?: string;
  editors?: {
    users?: string[];
    groups?: string[];
    domainUsersCanEdit?: boolean;
  };
}

interface SheetDataValidationRule {
  condition?: {
    type?: string;
    values?: Array<{ userEnteredValue?: string }>;
  };
  strict?: boolean;
  showCustomUi?: boolean;
}

interface SheetMetaEntry {
  properties?: {
    sheetId?: number;
    title?: string;
    hidden?: boolean;
    gridProperties?: {
      rowCount?: number;
      columnCount?: number;
    };
  };
  merges?: SheetMergeRange[];
  protectedRanges?: SheetProtectedRange[];
  conditionalFormats?: SheetsConditionalFormatRule[];
  data?: Array<{
    rowData?: Array<{
      values?: Array<{
        dataValidation?: SheetDataValidationRule;
      }>;
    }>;
  }>;
}

interface SpreadsheetMetaResponse {
  properties?: { title?: string };
  sheets?: SheetMetaEntry[];
}

interface BatchValuesResponse {
  valueRanges?: Array<{
    range?: string;
    values?: SheetMatrix;
  }>;
}

const EXCEL_MIME_TYPES = new Set([
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
]);

function isSpreadsheetMime(mime: string): boolean {
  return mime === 'application/vnd.google-apps.spreadsheet' || EXCEL_MIME_TYPES.has(mime);
}

function escapeSheetTitle(title: string): string {
  return `'${title.replace(/'/g, "''")}'`;
}

async function googleFetchJson<T>(
  url: string,
  accessToken: string,
  init?: RequestInit
): Promise<T> {
  const headers = new Headers(init?.headers || {});
  headers.set('Authorization', `Bearer ${accessToken}`);

  const res = await fetch(url, { ...init, headers });

  if (res.status === 401) {
    throw new WorkspaceAuthExpiredError(
      'Sesi Google Drive & Sheets berakhir. Silakan hubungkan ulang akun Google Anda.'
    );
  }

  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const apiMsg: string = body?.error?.message || `Permintaan Google API gagal (HTTP ${res.status}).`;
    const reason: string = body?.error?.errors?.[0]?.reason || '';
    const statusText: string = body?.error?.status || '';
    if (
      res.status === 403 &&
      (reason === 'insufficientPermissions' ||
        (statusText === 'PERMISSION_DENIED' &&
          /insufficient authentication scopes|insufficient permission/i.test(apiMsg)))
    ) {
      throw new WorkspaceAuthExpiredError(
        'Izin tulis Google Sheets/Drive belum aktif pada sesi ini. Silakan klik Hubungkan Ulang untuk menyetujui akses edit.'
      );
    }
    if (res.status === 403 && /caller does not have permission/i.test(apiMsg)) {
      throw new Error(
        'Akses tulis ditolak (403 — The caller does not have permission). Pastikan akun Google Anda memiliki akses Editor (bukan Viewer) pada file Master Finding / sheet tujuan dan rentangnya tidak terkunci, atau klik "Hubungkan Ulang & Cek Izin" untuk memastikan izin edit Google Sheets sudah dicentang.'
      );
    }
    throw new Error(apiMsg);
  }
  return body as T;
}

async function listDriveChildren(
  accessToken: string,
  parentFolderId: string,
  onlyFolders: boolean
): Promise<DriveApiFile[]> {
  const results: DriveApiFile[] = [];
  let pageToken = '';

  do {
    const qParts = [`'${parentFolderId}' in parents`, 'trashed = false'];
    if (onlyFolders) {
      qParts.push("mimeType = 'application/vnd.google-apps.folder'");
    }
    const params = new URLSearchParams({
      q: qParts.join(' and '),
      fields: 'nextPageToken,files(id,name,mimeType,shortcutDetails)',
      pageSize: '200',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    });
    if (pageToken) params.set('pageToken', pageToken);

    const data = await googleFetchJson<DriveFilesResponse>(
      `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
      accessToken
    );
    if (data.files) {
      for (const f of data.files) {
        if (f.mimeType === 'application/vnd.google-apps.shortcut' && f.shortcutDetails?.targetId) {
          results.push({
            id: f.shortcutDetails.targetId,
            name: f.name,
            mimeType: f.shortcutDetails.targetMimeType || f.mimeType,
          });
        } else {
          results.push(f);
        }
      }
    }
    pageToken = data.nextPageToken || '';
  } while (pageToken);

  return results;
}

async function findChildFolderByName(
  accessToken: string,
  parentId: string,
  name: string
): Promise<DriveApiFile | null> {
  const folders = await listDriveChildren(accessToken, parentId, true);
  const target = normalizeFolderName(name);
  return folders.find((f) => normalizeFolderName(f.name) === target) || null;
}

async function findMonthFolders(
  accessToken: string,
  rootId: string,
  year: string,
  month: number
): Promise<DriveApiFile[]> {
  const yearFolder = await findChildFolderByName(accessToken, rootId, year);
  if (!yearFolder) return [];
  const children = await listDriveChildren(accessToken, yearFolder.id, true);
  return children.filter((f) => folderMatchesMonth(f.name, month));
}

async function collectFilesDeep(
  accessToken: string,
  folder: DriveApiFile,
  depth: number,
  files: RawDriveFileEntry[],
  seen: Set<string>,
  skipped: string[],
  folderNames: string[]
): Promise<void> {
  const items = await listDriveChildren(accessToken, folder.id, false);
  const subFolders: DriveApiFile[] = [];

  for (const item of items) {
    if (item.mimeType === 'application/vnd.google-apps.folder') {
      subFolders.push(item);
      continue;
    }
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    if (isSpreadsheetMime(item.mimeType)) {
      files.push({ id: item.id, name: item.name, mimeType: item.mimeType });
    } else {
      skipped.push(
        `${item.name} [${item.mimeType.replace('application/vnd.google-apps.', 'gdrive:')}]`
      );
    }
  }

  if (depth <= 0) return;
  for (const sub of subFolders) {
    folderNames.push(`${folder.name}/${sub.name}`);
    await collectFilesDeep(accessToken, sub, depth - 1, files, seen, skipped, folderNames);
  }
}

async function readMonthFolders(
  accessToken: string,
  monthFolders: DriveApiFile[]
): Promise<{ files: RawDriveFileEntry[]; skipped: string[]; folderNames: string[] }> {
  const files: RawDriveFileEntry[] = [];
  const seen = new Set<string>();
  const skipped: string[] = [];
  const folderNames: string[] = [];

  for (const mf of monthFolders) {
    folderNames.push(mf.name);
    await collectFilesDeep(accessToken, mf, 2, files, seen, skipped, folderNames);
  }
  return { files, skipped, folderNames };
}

async function findMonthlyFindingFile(
  accessToken: string,
  findingRootId: string,
  year: string,
  month: number
): Promise<{ id: string; name: string } | null> {
  const yearFolder = await findChildFolderByName(accessToken, findingRootId, year);
  if (!yearFolder) return null;

  const children = await listDriveChildren(accessToken, yearFolder.id, false);
  let candidates: DriveApiFile[] = children.filter(
    (f) =>
      f.mimeType === 'application/vnd.google-apps.spreadsheet' &&
      monthTextMatches(f.name.replace(/\.xlsx?$/i, ''), month)
  );

  const monthSubFolders = children.filter(
    (f) =>
      f.mimeType === 'application/vnd.google-apps.folder' && folderMatchesMonth(f.name, month)
  );
  for (const mf of monthSubFolders) {
    const subItems = await listDriveChildren(accessToken, mf.id, false);
    candidates = candidates.concat(
      subItems.filter((f) => f.mimeType === 'application/vnd.google-apps.spreadsheet')
    );
  }

  if (candidates.length === 0) return null;
  if (candidates.length > 1) {
    const named = candidates.filter((f) => normalizeKey(f.name).indexOf('FINDING') > -1);
    if (named.length > 0) candidates = named;
  }
  if (candidates.length > 1) {
    throw new Error(
      `Nama file Finding bulan ${monthLabel(month)} ${year} ambigu (${candidates.length} file cocok). Pastikan hanya ada satu file yang mencantumkan bulan tersebut.`
    );
  }
  return { id: candidates[0].id, name: candidates[0].name };
}

async function getSpreadsheetMeta(
  accessToken: string,
  spreadsheetId: string,
  fields: string,
  ranges?: string[]
): Promise<SpreadsheetMetaResponse> {
  const params = new URLSearchParams({ fields });
  if (ranges) {
    ranges.forEach((r) => params.append('ranges', r));
  }
  return googleFetchJson<SpreadsheetMetaResponse>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}?${params.toString()}`,
    accessToken
  );
}

async function batchGetValues(
  accessToken: string,
  spreadsheetId: string,
  ranges: string[],
  valueRenderOption: 'UNFORMATTED_VALUE' | 'FORMATTED_VALUE' = 'UNFORMATTED_VALUE'
): Promise<SheetMatrix[]> {
  if (ranges.length === 0) return [];
  const params = new URLSearchParams({ valueRenderOption });
  if (valueRenderOption === 'UNFORMATTED_VALUE') {
    params.set('dateTimeRenderOption', 'SERIAL_NUMBER');
  }
  ranges.forEach((r) => params.append('ranges', r));
  const res = await googleFetchJson<BatchValuesResponse>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchGet?${params.toString()}`,
    accessToken
  );
  const vr = res.valueRanges || [];
  return ranges.map((_, idx) => vr[idx]?.values || []);
}

async function spreadsheetBatchUpdate(
  accessToken: string,
  spreadsheetId: string,
  requests: Array<Record<string, unknown>>
): Promise<void> {
  if (requests.length === 0) return;
  await googleFetchJson<unknown>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests }),
    }
  );
}

async function batchUpdateValues(
  accessToken: string,
  spreadsheetId: string,
  data: Array<{ range: string; values: Array<Array<string | number>> }>
): Promise<void> {
  if (data.length === 0) return;
  await googleFetchJson<unknown>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data,
      }),
    }
  );
}

async function clearValuesRanges(
  accessToken: string,
  spreadsheetId: string,
  ranges: string[]
): Promise<void> {
  if (ranges.length === 0) return;
  await googleFetchJson<unknown>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchClear`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ranges }),
    }
  );
}

async function openTempSheetIfExcel(
  accessToken: string,
  store: ArfiStoreOption
): Promise<{ spreadsheetId: string; tempId: string | null }> {
  if (store.isGoogleSheet) {
    return { spreadsheetId: store.id, tempId: null };
  }
  const copied = await googleFetchJson<{ id: string }>(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      store.id
    )}/copy?supportsAllDrives=true&fields=id`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: `[TEMP] ${store.fileName}`,
        mimeType: 'application/vnd.google-apps.spreadsheet',
      }),
    }
  );
  return { spreadsheetId: copied.id, tempId: copied.id };
}

async function trashTempFile(accessToken: string, fileId: string | null): Promise<void> {
  if (!fileId) return;
  try {
    await googleFetchJson<unknown>(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
      accessToken,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trashed: true }),
      }
    );
  } catch {
    // ignore cleanup failure
  }
}

async function extractDropdownFromValidationRule(
  accessToken: string,
  spreadsheetId: string,
  rule?: SheetDataValidationRule
): Promise<DropdownLookup | null> {
  if (!rule?.condition?.type) return null;
  const type = rule.condition.type;
  const rawVals = rule.condition.values || [];

  let list: string[] = [];
  if (type === 'ONE_OF_LIST') {
    list = rawVals
      .map((v) => String(v.userEnteredValue ?? '').trim())
      .filter(Boolean);
  } else if (type === 'ONE_OF_RANGE') {
    const formula = String(rawVals[0]?.userEnteredValue ?? '').replace(/^=/, '').trim();
    if (!formula) return null;
    try {
      const [matrix] = await batchGetValues(accessToken, spreadsheetId, [formula], 'FORMATTED_VALUE');
      list = matrix
        .flat()
        .map((v) => String(v ?? '').trim())
        .filter(Boolean);
    } catch {
      return null;
    }
  } else {
    return null;
  }

  if (list.length === 0) return null;
  const exactMap: Record<string, string> = {};
  list.forEach((v) => {
    exactMap[normalizeKey(v)] = v;
  });

  return {
    strict: rule.strict !== false,
    exactMap,
    list,
    sourceConditionType: type === 'ONE_OF_RANGE' ? 'ONE_OF_RANGE' : 'ONE_OF_LIST',
    sourceConditionValues: rawVals
      .filter((v) => v.userEnteredValue !== undefined)
      .map((v) => ({ userEnteredValue: String(v.userEnteredValue) })),
  };
}

/**
 * Reads dropdown data validations for columns E..I (indices 4..8) on a Finding sheet
 * by probing `targetRow`, `lastDataRow`, row 10, and row 2.
 */
async function readFindingSheetDropdowns(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string,
  lastDataRow: number,
  maxRows: number
): Promise<Record<'E' | 'F' | 'G' | 'H' | 'I', DropdownLookup>> {
  const empty = (): DropdownLookup => ({ strict: false, exactMap: {}, list: [] });
  const result: Record<'E' | 'F' | 'G' | 'H' | 'I', DropdownLookup> = {
    E: empty(),
    F: empty(),
    G: empty(),
    H: empty(),
    I: empty(),
  };

  const probeRows = Array.from(
    new Set(
      [Math.min(lastDataRow + 1, maxRows), Math.max(2, lastDataRow), 10, 2].filter(
        (r) => r >= 2 && r <= maxRows
      )
    )
  );
  if (probeRows.length === 0) return result;

  const ranges = probeRows.map((r) => `${escapeSheetTitle(sheetTitle)}!E${r}:I${r}`);
  const meta = await getSpreadsheetMeta(
    accessToken,
    spreadsheetId,
    'sheets(data.rowData.values.dataValidation)',
    ranges
  );
  const dataBlocks = meta.sheets?.[0]?.data || [];
  const colKeys: Array<'E' | 'F' | 'G' | 'H' | 'I'> = ['E', 'F', 'G', 'H', 'I'];

  for (let colIdx = 0; colIdx < colKeys.length; colIdx += 1) {
    const key = colKeys[colIdx];
    for (let b = 0; b < dataBlocks.length; b += 1) {
      const rule = dataBlocks[b]?.rowData?.[0]?.values?.[colIdx]?.dataValidation;
      const parsed = await extractDropdownFromValidationRule(accessToken, spreadsheetId, rule);
      if (parsed && parsed.list.length > 0) {
        result[key] = parsed;
        break;
      }
    }
  }

  return result;
}

/**
 * ============================================================================
 * 1. FETCH APP OPTIONS (YEARS, MONTHS, STORES, REGION MAP, AVAILABLE SHEETS)
 * ============================================================================
 */
export async function fetchArfiAppOptions(
  accessToken: string,
  folders: ArfiFolderConfig,
  requestedYear?: string,
  requestedMonth?: number
): Promise<ArfiAppOptions> {
  const dataRootId = folders.dataAnalysisRootId || DEFAULT_DATA_ANALYSIS_ROOT_ID;
  const findingRootId = folders.findingRootId || DEFAULT_FINDING_ROOT_ID;

  // 1. Available years from both roots
  const [dataYearFolders, findingYearFolders] = await Promise.all([
    listDriveChildren(accessToken, dataRootId, true).catch(() => [] as DriveApiFile[]),
    listDriveChildren(accessToken, findingRootId, true).catch(() => [] as DriveApiFile[]),
  ]);

  const yearSet = new Set<string>();
  [...dataYearFolders, ...findingYearFolders].forEach((f) => {
    const name = f.name.trim();
    if (/^20\d{2}$/.test(name)) yearSet.add(name);
  });
  const years = Array.from(yearSet).sort();

  const now = new Date();
  let selectedYear = String(requestedYear || '').trim();
  if (!selectedYear) {
    selectedYear = years.includes(String(now.getFullYear()))
      ? String(now.getFullYear())
      : years.length
      ? years[years.length - 1]
      : String(now.getFullYear());
  }

  // 2. Month availability for selectedYear
  const availability: Record<number, { data: boolean; finding: boolean }> = {};
  ARFI_MONTHS.forEach((m) => {
    availability[m.value] = { data: false, finding: false };
  });

  const matchedDataYear = dataYearFolders.find(
    (f) => normalizeFolderName(f.name) === normalizeFolderName(selectedYear)
  );
  const matchedFindingYear = findingYearFolders.find(
    (f) => normalizeFolderName(f.name) === normalizeFolderName(selectedYear)
  );

  const [dataMonthFoldersAll, findingYearItems] = await Promise.all([
    matchedDataYear
      ? listDriveChildren(accessToken, matchedDataYear.id, true)
      : Promise.resolve([] as DriveApiFile[]),
    matchedFindingYear
      ? listDriveChildren(accessToken, matchedFindingYear.id, false)
      : Promise.resolve([] as DriveApiFile[]),
  ]);

  const dataMonthNames = dataMonthFoldersAll.map((f) => f.name);
  const findingSheetNames = findingYearItems
    .filter((f) => f.mimeType === 'application/vnd.google-apps.spreadsheet')
    .map((f) => f.name.replace(/\.xlsx?$/i, ''));
  const findingSubFolderNames = findingYearItems
    .filter((f) => f.mimeType === 'application/vnd.google-apps.folder')
    .map((f) => f.name);

  ARFI_MONTHS.forEach((m) => {
    availability[m.value].data = dataMonthNames.some((n) => folderMatchesMonth(n, m.value));
    availability[m.value].finding =
      findingSheetNames.some((n) => monthTextMatches(n, m.value)) ||
      findingSubFolderNames.some((n) => folderMatchesMonth(n, m.value));
  });

  let selectedMonth = Number(requestedMonth || 0);
  if (!selectedMonth) {
    selectedMonth = Number(selectedYear) === now.getFullYear() ? now.getMonth() + 1 : 12;
    const curAvail = availability[selectedMonth];
    if (!(curAvail && (curAvail.data || curAvail.finding))) {
      for (let m = 12; m >= 1; m -= 1) {
        if (availability[m].data && availability[m].finding) {
          selectedMonth = m;
          break;
        }
      }
      if (!availability[selectedMonth]?.data) {
        for (let m = 12; m >= 1; m -= 1) {
          if (availability[m].data) {
            selectedMonth = m;
            break;
          }
        }
      }
    }
  }

  const monthsOut = ARFI_MONTHS.map((m) => ({
    value: m.value,
    name: m.name,
    hasData: availability[m.value].data,
    hasFinding: availability[m.value].finding,
  }));

  const base: ArfiAppOptions = {
    years,
    months: monthsOut,
    selectedYear,
    selectedMonth,
    stores: [],
    unmatchedHandle: [],
    availableSheets: [...DEFAULT_DATA_SHEETS],
    findingFileName: '',
    findingFileId: '',
    warning: '',
    findingWarning: '',
    dataWarning: '',
  };

  // 3. Monthly Finding file + STORE HANDLE map
  let findingInfo: { id: string; name: string } | null = null;
  let regionMap: Record<string, 'REGION 1' | 'REGION 2'> = {};
  try {
    findingInfo = await findMonthlyFindingFile(accessToken, findingRootId, selectedYear, selectedMonth);
  } catch (err) {
    base.findingWarning = err instanceof Error ? err.message : String(err);
  }

  if (findingInfo) {
    base.findingFileName = findingInfo.name;
    base.findingFileId = findingInfo.id;
    try {
      const [handleData] = await batchGetValues(
        accessToken,
        findingInfo.id,
        [escapeSheetTitle('STORE HANDLE')],
        'UNFORMATTED_VALUE'
      );
      regionMap = buildStoreRegionMap(handleData);
    } catch (err) {
      base.findingWarning =
        err instanceof Error
          ? err.message
          : "Sheet 'STORE HANDLE' tidak ditemukan di file Master Finding.";
    }
  } else if (!base.findingWarning) {
    base.findingWarning = `File Finding ${monthLabel(selectedMonth)} ${selectedYear} belum ditemukan di folder Finding/${selectedYear} (harus Google Sheets dan memuat nama bulan).`;
  }

  // 4. Data Analysis month folders & store files
  const sourceMonthFolders = dataMonthFoldersAll.filter((f) =>
    folderMatchesMonth(f.name, selectedMonth)
  );
  if (sourceMonthFolders.length === 0) {
    base.dataWarning = `Folder Data Analysis untuk ${monthLabel(selectedMonth)} ${selectedYear} belum ditemukan (struktur: Tahun > Bulan).`;
    base.warning = [base.findingWarning, base.dataWarning].filter(Boolean).join(' ');
    return base;
  }

  const readMonth = await readMonthFolders(accessToken, sourceMonthFolders);
  const built = buildStoreEntries(readMonth.files, regionMap);
  base.stores = built.entries;
  base.unmatchedHandle = findingInfo ? built.unmatchedHandle : [];

  // 5. Sample visible sheets for Auto Lock selector
  const sampleGs = built.entries.find((e) => e.isGoogleSheet);
  if (sampleGs) {
    try {
      const meta = await getSpreadsheetMeta(
        accessToken,
        sampleGs.id,
        'sheets(properties(title,hidden))'
      );
      const visibleSheets = (meta.sheets || [])
        .filter((s) => !s.properties?.hidden && s.properties?.title)
        .map((s) => s.properties!.title!);
      if (visibleSheets.length > 0) base.availableSheets = visibleSheets;
    } catch {
      // keep default sheet list
    }
  }

  if (base.stores.length === 0) {
    base.dataWarning = `Tidak ada file spreadsheet di folder ${monthLabel(selectedMonth)} ${selectedYear}.`;
  }
  if (readMonth.folderNames.length > 1) {
    base.dataWarning = `${base.dataWarning ? base.dataWarning + ' ' : ''}${readMonth.folderNames.length} folder cocok bulan ini dan semuanya dibaca: ${readMonth.folderNames.join('; ')}.`;
  }
  if (readMonth.skipped.length > 0) {
    base.dataWarning = `${base.dataWarning ? base.dataWarning + ' ' : ''}${readMonth.skipped.length} item di folder bulan ini tidak terbaca sebagai file store: ${readMonth.skipped.slice(0, 6).join('; ')}${readMonth.skipped.length > 6 ? '; ...' : ''}.`;
  }

  base.warning = [base.findingWarning, base.dataWarning].filter(Boolean).join(' ');
  return base;
}

/**
 * ============================================================================
 * 1B. FETCH QUICK ADJUST DROPDOWNS FROM MASTER FINDING DATA VALIDATIONS
 * ============================================================================
 */
export async function fetchArfiQuickAdjustDropdowns(
  accessToken: string,
  findingFileId: string
): Promise<ArfiQuickAdjustDropdowns> {
  const out: ArfiQuickAdjustDropdowns = {
    klasifikasiList: [...DEFAULT_QUICK_ADJUST_DROPDOWNS.klasifikasiList],
    findingSheetList: [...DEFAULT_QUICK_ADJUST_DROPDOWNS.findingSheetList],
    itemList: [],
    statusList: [...DEFAULT_QUICK_ADJUST_DROPDOWNS.statusList],
    followUpList: [...DEFAULT_QUICK_ADJUST_DROPDOWNS.followUpList],
  };
  if (!findingFileId) return out;

  try {
    const meta = await getSpreadsheetMeta(
      accessToken,
      findingFileId,
      'sheets(properties(title,gridProperties))'
    );
    const refSheet =
      meta.sheets?.find((s) => s.properties?.title === 'REGION 2') ||
      meta.sheets?.find((s) => s.properties?.title === 'REGION 1');
    if (!refSheet?.properties?.title) return out;

    const title = refSheet.properties.title;
    const maxRows = refSheet.properties.gridProperties?.rowCount || 1000;
    const [vals] = await batchGetValues(
      accessToken,
      findingFileId,
      [`${escapeSheetTitle(title)}!A1:G`],
      'UNFORMATTED_VALUE'
    );
    const lastDataRow = findLastFilledDataRow(vals);
    const dd = await readFindingSheetDropdowns(
      accessToken,
      findingFileId,
      title,
      lastDataRow,
      maxRows
    );

    if (dd.E.list.length) out.klasifikasiList = dd.E.list;
    if (dd.F.list.length) out.findingSheetList = dd.F.list;
    if (dd.G.list.length) out.itemList = dd.G.list;
    if (dd.H.list.length) out.statusList = dd.H.list;
    if (dd.I.list.length) out.followUpList = dd.I.list;
  } catch (err) {
    if (err instanceof WorkspaceAuthExpiredError) throw err;
  }
  return out;
}

async function fetchStoreSheetsForScan(
  accessToken: string,
  spreadsheetId: string,
  targetMode: ArfiTargetMode
): Promise<{
  penTitle: string | null;
  varTitle: string | null;
  kitTitle: string | null;
  penSheetId: number | null;
  varSheetId: number | null;
  kitSheetId: number | null;
  penData: SheetMatrix | null;
  penDisplay: SheetMatrix | null;
  varData: SheetMatrix | null;
  kitData: SheetMatrix | null;
  sheetsMeta: SheetMetaEntry[];
}> {
  const meta = await getSpreadsheetMeta(
    accessToken,
    spreadsheetId,
    'sheets(properties(sheetId,title),conditionalFormats)'
  );
  const sheetsMeta = meta.sheets || [];
  const titles = sheetsMeta.map((s) => s.properties?.title || '').filter(Boolean);

  const checkPen = targetMode === 'ALL' || targetMode === 'BOTH' || targetMode === 'PENYUSUTAN';
  const checkVar = targetMode === 'ALL' || targetMode === 'BOTH' || targetMode === 'VARIANCE';
  const checkKit = targetMode === 'ALL' || targetMode === 'KITCHEN';

  const penTitle = checkPen ? findSheetTitleFlexible(titles, 'Penyusutan') : null;
  const varTitle = checkVar ? findSheetTitleFlexible(titles, 'Variance - Usage') : null;
  const kitTitle = checkKit ? findSheetTitleFlexible(titles, 'Kitchen Supplies - SO') : null;

  const sheetIdOf = (t: string | null) =>
    t ? sheetsMeta.find((s) => s.properties?.title === t)?.properties?.sheetId ?? null : null;

  const ranges: string[] = [];
  if (penTitle) ranges.push(escapeSheetTitle(penTitle));
  if (varTitle) ranges.push(escapeSheetTitle(varTitle));
  if (kitTitle) ranges.push(escapeSheetTitle(kitTitle));

  const [rawList, penDispList] = await Promise.all([
    batchGetValues(accessToken, spreadsheetId, ranges, 'UNFORMATTED_VALUE'),
    penTitle
      ? batchGetValues(accessToken, spreadsheetId, [escapeSheetTitle(penTitle)], 'FORMATTED_VALUE')
      : Promise.resolve([] as SheetMatrix[]),
  ]);

  let cursor = 0;
  const penData = penTitle ? rawList[cursor++] || [] : null;
  const varData = varTitle ? rawList[cursor++] || [] : null;
  const kitData = kitTitle ? rawList[cursor++] || [] : null;
  const penDisplay = penTitle ? penDispList[0] || [] : null;

  return {
    penTitle,
    varTitle,
    kitTitle,
    penSheetId: sheetIdOf(penTitle),
    varSheetId: sheetIdOf(varTitle),
    kitSheetId: sheetIdOf(kitTitle),
    penData,
    penDisplay,
    varData,
    kitData,
    sheetsMeta,
  };
}

/**
 * ============================================================================
 * 2. TAB 1 — AUTO RECAP (TULIS TEMUAN KE MASTER FINDING REGION 1 & REGION 2)
 * ============================================================================
 */
export async function executeArfiAutoRecap(
  accessToken: string,
  params: {
    year: string;
    month: number;
    findingFileId: string;
    findingFileName: string;
    stores: ArfiStoreOption[];
    startDay: number;
    endDay: number;
    targetMode: ArfiTargetMode;
    targetSheet: ArfiTargetSheet;
    onProgress?: (ev: ArfiProgressEvent) => void;
  }
): Promise<ArfiRecapResult> {
  const {
    year,
    month,
    findingFileId,
    findingFileName,
    stores,
    startDay,
    endDay,
    targetMode,
    targetSheet,
    onProgress,
  } = params;

  if (!findingFileId) {
    throw new Error(`File Finding ${monthLabel(month)} ${year} belum ditemukan.`);
  }
  if (stores.length === 0) {
    throw new Error('Pilih minimal 1 store terlebih dahulu.');
  }

  // 1. Read Master Finding metadata & REGION 1 / REGION 2 values
  const masterMeta = await getSpreadsheetMeta(
    accessToken,
    findingFileId,
    'sheets(properties(sheetId,title,gridProperties))'
  );
  const shR1 = masterMeta.sheets?.find((s) => s.properties?.title === 'REGION 1');
  const shR2 = masterMeta.sheets?.find((s) => s.properties?.title === 'REGION 2');
  if (
    !shR1 ||
    !shR2 ||
    shR1.properties?.sheetId === undefined ||
    shR2.properties?.sheetId === undefined
  ) {
    throw new Error("File Finding harus memiliki sheet 'REGION 1' dan 'REGION 2'.");
  }

  const [r1Vals, r2Vals] = await batchGetValues(
    accessToken,
    findingFileId,
    [`${escapeSheetTitle('REGION 1')}!A1:J`, `${escapeSheetTitle('REGION 2')}!A1:J`],
    'UNFORMATTED_VALUE'
  );

  // Clean orphan blank item rows at bottom of REGION 1 & REGION 2
  const orphanRanges: string[] = [];
  findOrphanBlankItemRows(r1Vals).forEach((rowNum) => {
    orphanRanges.push(`${escapeSheetTitle('REGION 1')}!A${rowNum}:J${rowNum}`);
  });
  findOrphanBlankItemRows(r2Vals).forEach((rowNum) => {
    orphanRanges.push(`${escapeSheetTitle('REGION 2')}!A${rowNum}:J${rowNum}`);
  });
  if (orphanRanges.length > 0) {
    await clearValuesRanges(accessToken, findingFileId, orphanRanges);
  }

  const lastRowByRegion: Record<'REGION 1' | 'REGION 2', number> = {
    'REGION 1': findLastFilledDataRow(r1Vals),
    'REGION 2': findLastFilledDataRow(r2Vals),
  };
  const maxRowByRegion: Record<'REGION 1' | 'REGION 2', number> = {
    'REGION 1': shR1.properties?.gridProperties?.rowCount || 1000,
    'REGION 2': shR2.properties?.gridProperties?.rowCount || 1000,
  };
  const sheetIdByRegion: Record<'REGION 1' | 'REGION 2', number> = {
    'REGION 1': shR1.properties!.sheetId!,
    'REGION 2': shR2.properties!.sheetId!,
  };

  const [ddR1, ddR2] = await Promise.all([
    readFindingSheetDropdowns(
      accessToken,
      findingFileId,
      'REGION 1',
      lastRowByRegion['REGION 1'],
      maxRowByRegion['REGION 1']
    ),
    readFindingSheetDropdowns(
      accessToken,
      findingFileId,
      'REGION 2',
      lastRowByRegion['REGION 2'],
      maxRowByRegion['REGION 2']
    ),
  ]);

  const ddByRegion = { 'REGION 1': ddR1, 'REGION 2': ddR2 };
  const existingKeys: Record<'REGION 1' | 'REGION 2', Record<string, boolean>> = {
    'REGION 1': getExistingFindingKeys(r1Vals),
    'REGION 2': getExistingFindingKeys(r2Vals),
  };

  const today = new Date();
  const confirmDay = today.getDate();
  const daysInSelectedMonth = new Date(Number(year), Number(month), 0).getDate();
  const dueDay = Math.min(confirmDay + DUE_DATE_OFFSET_DAYS, daysInSelectedMonth);

  const newRows: Record<'REGION 1' | 'REGION 2', Array<Array<string | number>>> = {
    'REGION 1': [],
    'REGION 2': [],
  };
  const warnings: string[] = [];
  const newArrivalNotes: string[] = [];
  let scannedCount = 0;

  for (let i = 0; i < stores.length; i += 1) {
    const store = stores[i];
    onProgress?.({ done: i, total: stores.length, label: store.name });

    const targetRegion: 'REGION 1' | 'REGION 2' | '' =
      targetSheet === 'AUTO' ? store.region : targetSheet;
    if (!targetRegion) {
      warnings.push(
        `${store.name} (tidak terdaftar di STORE HANDLE; pilih sheet tujuan manual)`
      );
      continue;
    }

    let tempId: string | null = null;
    try {
      const opened = await openTempSheetIfExcel(accessToken, store);
      tempId = opened.tempId;
      const scanSheets = await fetchStoreSheetsForScan(accessToken, opened.spreadsheetId, targetMode);
      scannedCount += 1;

      const scanOut = collectStoreFindings({
        storeName: store.name,
        startDay,
        endDay,
        targetMode,
        penData: scanSheets.penData,
        penDisplay: scanSheets.penDisplay,
        varData: scanSheets.varData,
        kitData: scanSheets.kitData,
      });

      newArrivalNotes.push(...scanOut.newArrivals);
      const dd = ddByRegion[targetRegion];

      scanOut.findings.forEach((f) => {
        let resolvedItem = resolveDropdownItem(f.rawItem, f.findingSheet, f.category, dd.G, f.uom);
        if (!resolvedItem) {
          resolvedItem = f.uom
            ? `${f.rawItem} (${f.uom})`
            : resolveDropdownItem(f.rawItem, f.findingSheet, f.category, null, f.uom);
        }

        const uniqueKey = [
          f.dataDate,
          store.name,
          normalizeKey(f.findingSheet),
          normalizeKey(f.klasifikasi),
          normalizeKey(resolvedItem),
        ].join('|');

        if (existingKeys[targetRegion][uniqueKey]) return;

        const rawStatus = f.status || 'NOT CLEAR';
        const klasOut = resolveColumnValue(f.klasifikasi, dd.E);
        const sheetOut = resolveColumnValue(f.findingSheet, dd.F);
        const statusOut = resolveColumnValue(rawStatus, dd.H);

        if (klasOut === null || sheetOut === null || statusOut === null) {
          warnings.push(
            `${store.name} Tgl ${f.dataDate}: nilai "${
              klasOut === null ? f.klasifikasi : sheetOut === null ? f.findingSheet : rawStatus
            }" tidak ada di dropdown ${targetRegion} (kolom ${
              klasOut === null ? 'E' : sheetOut === null ? 'F' : 'H'
            })`
          );
          return;
        }

        existingKeys[targetRegion][uniqueKey] = true;
        newRows[targetRegion].push([
          f.dataDate,
          confirmDay,
          dueDay,
          store.name,
          klasOut,
          sheetOut,
          resolvedItem,
          statusOut,
          '',
          '',
        ]);
      });
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) throw err;
      warnings.push(`${store.name} (error: ${err instanceof Error ? err.message : String(err)})`);
    } finally {
      await trashTempFile(accessToken, tempId);
    }
  }
  onProgress?.({ done: stores.length, total: stores.length, label: 'Menulis ke Master Finding...' });

  const storeOrder = stores.map((s) => s.name);

  for (const region of ['REGION 1', 'REGION 2'] as const) {
    const sorted = sortRowsByDate(newRows[region], storeOrder);
    if (sorted.length === 0) continue;

    const startRow = lastRowByRegion[region] + 1;
    const endRow = startRow + sorted.length - 1;
    const sheetId = sheetIdByRegion[region];
    const batchReqs: Array<Record<string, unknown>> = [];

    if (endRow > maxRowByRegion[region]) {
      batchReqs.push({
        appendDimension: {
          sheetId,
          dimension: 'ROWS',
          length: endRow - maxRowByRegion[region],
        },
      });
    }

    // Relax strict validation per cell when an item/value is not listed in dropdown (matching appendRecapRows_)
    const dd = ddByRegion[region];
    const colKeyByIndex: Record<number, 'E' | 'F' | 'G' | 'H'> = {
      4: 'E',
      5: 'F',
      6: 'G',
      7: 'H',
    };
    const unlisted: Record<string, number[]> = {};

    sorted.forEach((row, rIdx) => {
      for (const colIdx of [4, 5, 6, 7]) {
        const key = colKeyByIndex[colIdx];
        const lookup = dd[key];
        const val = String(row[colIdx] ?? '');
        if (!lookup || lookup.list.length === 0 || !val) continue;
        if (lookup.list.includes(val)) continue;
        const normMatch = lookup.exactMap[normalizeKey(val)];
        if (normMatch) {
          row[colIdx] = normMatch;
          continue;
        }
        if (lookup.strict && lookup.sourceConditionType && lookup.sourceConditionValues) {
          batchReqs.push({
            setDataValidation: {
              range: {
                sheetId,
                startRowIndex: startRow - 1 + rIdx,
                endRowIndex: startRow + rIdx,
                startColumnIndex: colIdx,
                endColumnIndex: colIdx + 1,
              },
              rule: {
                condition: {
                  type: lookup.sourceConditionType,
                  values: lookup.sourceConditionValues,
                },
                strict: false,
                showCustomUi: true,
              },
            },
          });
        }
        const label = `"${val}" (kolom ${columnToLetter(colIdx + 1)})`;
        if (!unlisted[label]) unlisted[label] = [];
        unlisted[label].push(startRow + rIdx);
      }
    });

    if (batchReqs.length > 0) {
      await spreadsheetBatchUpdate(accessToken, findingFileId, batchReqs);
    }

    await batchUpdateValues(accessToken, findingFileId, [
      {
        range: `${escapeSheetTitle(region)}!A${startRow}:J${endRow}`,
        values: sorted,
      },
    ]);

    Object.keys(unlisted).forEach((label) => {
      warnings.push(
        `${region}: ${label} belum ada di dropdown, tetap direkam di baris ${unlisted[label].join(', ')}`
      );
    });
  }

  return {
    mode: 'RECAP',
    year,
    month: monthLabel(month),
    findingFileId,
    findingFileName,
    targetSheet,
    processedCount: scannedCount,
    selectedCount: stores.length,
    startDay,
    endDay,
    region1Added: newRows['REGION 1'].length,
    region2Added: newRows['REGION 2'].length,
    missingFiles: warnings,
    newArrivalNotes,
  };
}

/**
 * ============================================================================
 * 3. TAB 2 — AUTO HIGHLIGHT (WARNAI SEL TEMUAN #ea4335 DI DATA ANALYSIS STORE)
 * ============================================================================
 */
function buildHighlightCellRequests(
  sheetId: number,
  coords: CellCoord[]
): Array<Record<string, unknown>> {
  const seen = new Set<string>();
  const reqs: Array<Record<string, unknown>> = [];
  for (const c of coords) {
    const k = `${c.row}:${c.col}`;
    if (seen.has(k)) continue;
    seen.add(k);
    reqs.push({
      repeatCell: {
        range: {
          sheetId,
          startRowIndex: c.row,
          endRowIndex: c.row + 1,
          startColumnIndex: c.col,
          endColumnIndex: c.col + 1,
        },
        cell: {
          userEnteredFormat: {
            backgroundColor: HIGHLIGHT_COLOR_RGB,
          },
        },
        fields: 'userEnteredFormat.backgroundColor',
      },
    });
  }
  return reqs;
}

export async function executeArfiAutoHighlight(
  accessToken: string,
  params: {
    year: string;
    month: number;
    stores: ArfiStoreOption[];
    startDay: number;
    endDay: number;
    targetMode: ArfiTargetMode;
    onProgress?: (ev: ArfiProgressEvent) => void;
  }
): Promise<ArfiHighlightResult> {
  const { year, month, stores, startDay, endDay, targetMode, onProgress } = params;
  const warnings: string[] = [];
  const newArrivalNotes: string[] = [];
  const storeDetails: string[] = [];

  let scannedCount = 0;
  let totalVarCells = 0;
  let totalPenCells = 0;
  let totalKitCells = 0;
  let totalVarFindings = 0;
  let totalPenFindings = 0;
  let totalKitFindings = 0;

  for (let i = 0; i < stores.length; i += 1) {
    const store = stores[i];
    onProgress?.({ done: i, total: stores.length, label: store.name });

    if (!store.isGoogleSheet) {
      warnings.push(
        `${store.name} (file berformat Excel .xlsx tidak dapat di-highlight langsung; konversi ke Google Sheets terlebih dahulu)`
      );
      continue;
    }

    try {
      const scanSheets = await fetchStoreSheetsForScan(accessToken, store.id, targetMode);
      scannedCount += 1;

      const scanOut = collectStoreFindings({
        storeName: store.name,
        startDay,
        endDay,
        targetMode,
        penData: scanSheets.penData,
        penDisplay: scanSheets.penDisplay,
        varData: scanSheets.varData,
        kitData: scanSheets.kitData,
      });

      const reqs: Array<Record<string, unknown>> = [];
      if (scanSheets.penSheetId !== null && scanOut.penyusutanCoords.length > 0) {
        reqs.push(...buildHighlightCellRequests(scanSheets.penSheetId, scanOut.penyusutanCoords));
      }
      if (scanSheets.varSheetId !== null && scanOut.varianceCoords.length > 0) {
        reqs.push(...buildHighlightCellRequests(scanSheets.varSheetId, scanOut.varianceCoords));
      }
      if (scanSheets.kitSheetId !== null && scanOut.kitchenCoords.length > 0) {
        reqs.push(...buildHighlightCellRequests(scanSheets.kitSheetId, scanOut.kitchenCoords));
      }

      if (reqs.length > 0) {
        await spreadsheetBatchUpdate(accessToken, store.id, reqs);
      }

      const penCells = scanOut.penyusutanCoords.length;
      const varCells = scanOut.varianceCoords.length;
      const kitCells = scanOut.kitchenCoords.length;

      totalPenCells += penCells;
      totalVarCells += varCells;
      totalKitCells += kitCells;
      totalPenFindings += scanOut.penyusutanFindings;
      totalVarFindings += scanOut.varianceFindings;
      totalKitFindings += scanOut.kitchenFindings;
      newArrivalNotes.push(...scanOut.newArrivals);

      const storeTotalCells = penCells + varCells + kitCells;
      if (storeTotalCells > 0) {
        const parts: string[] = [];
        if (scanOut.varianceFindings > 0) parts.push(`${scanOut.varianceFindings} variance`);
        if (scanOut.penyusutanFindings > 0) parts.push(`${scanOut.penyusutanFindings} penyusutan`);
        if (scanOut.kitchenFindings > 0) parts.push(`${scanOut.kitchenFindings} kitchen SO`);
        storeDetails.push(`${store.name}: ${storeTotalCells} sel (${parts.join(', ')})`);
      }
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) throw err;
      warnings.push(`${store.name} (error: ${err instanceof Error ? err.message : String(err)})`);
    }
  }
  onProgress?.({ done: stores.length, total: stores.length, label: 'Selesai' });

  return {
    mode: 'FINDING',
    year,
    month: monthLabel(month),
    processedCount: scannedCount,
    selectedCount: stores.length,
    startDay,
    endDay,
    varianceCells: totalVarCells,
    penyusutanCells: totalPenCells,
    kitchenCells: totalKitCells,
    totalCells: totalVarCells + totalPenCells + totalKitCells,
    varianceFindings: totalVarFindings,
    penyusutanFindings: totalPenFindings,
    kitchenFindings: totalKitFindings,
    storeDetails,
    missingFiles: warnings,
    newArrivalNotes,
  };
}

/**
 * ============================================================================
 * 4. TAB 3 — AUTO UPDATE STATUS (ON PROGRESS / NOT CLEAR -> NOT CLEAR / CLEAR)
 *    + PRESERVE #ea4335 HIGHLIGHTS & REMOVE OVERLAPPING WHITE CF RULES
 * ============================================================================
 */
interface StatusRowTarget {
  region: 'REGION 1' | 'REGION 2';
  sheetRow: number; // 1-based
  day: number;
  store: string;
  item: string;
  key: string;
  fsKey: string;
  status: string;
  overdue: boolean;
}

export async function executeArfiAutoUpdateStatus(
  accessToken: string,
  params: {
    year: string;
    month: number;
    findingFileId: string;
    findingFileName: string;
    stores: ArfiStoreOption[];
    startDay: number;
    endDay: number;
    targetMode: ArfiTargetMode;
    onProgress?: (ev: ArfiProgressEvent) => void;
  }
): Promise<ArfiStatusResult> {
  const {
    year,
    month,
    findingFileId,
    findingFileName,
    stores,
    startDay,
    endDay,
    targetMode,
    onProgress,
  } = params;

  if (!findingFileId) {
    throw new Error(`File Finding ${monthLabel(month)} ${year} belum ditemukan.`);
  }

  const storeByName = new Map<string, ArfiStoreOption>();
  stores.forEach((s) => storeByName.set(s.name.toUpperCase(), s));

  const masterMeta = await getSpreadsheetMeta(
    accessToken,
    findingFileId,
    'sheets(properties(sheetId,title,gridProperties))'
  );
  const shR1 = masterMeta.sheets?.find((s) => s.properties?.title === 'REGION 1');
  const shR2 = masterMeta.sheets?.find((s) => s.properties?.title === 'REGION 2');
  if (!shR1 || !shR2) {
    throw new Error("File Finding harus memiliki sheet 'REGION 1' dan 'REGION 2'.");
  }

  const [r1Vals, r2Vals] = await batchGetValues(
    accessToken,
    findingFileId,
    [`${escapeSheetTitle('REGION 1')}!A1:J`, `${escapeSheetTitle('REGION 2')}!A1:J`],
    'UNFORMATTED_VALUE'
  );

  const [ddR1, ddR2] = await Promise.all([
    readFindingSheetDropdowns(
      accessToken,
      findingFileId,
      'REGION 1',
      findLastFilledDataRow(r1Vals),
      shR1.properties?.gridProperties?.rowCount || 1000
    ),
    readFindingSheetDropdowns(
      accessToken,
      findingFileId,
      'REGION 2',
      findLastFilledDataRow(r2Vals),
      shR2.properties?.gridProperties?.rowCount || 1000
    ),
  ]);
  const ddByRegion = { 'REGION 1': ddR1, 'REGION 2': ddR2 };

  const allowedFindingSheets: Record<string, boolean> = {};
  const dataSheetNameByFinding: Record<string, string> = {};
  if (targetMode === 'ALL' || targetMode === 'BOTH' || targetMode === 'PENYUSUTAN') {
    allowedFindingSheets['PENYUSUTAN'] = true;
    dataSheetNameByFinding['PENYUSUTAN'] = 'Penyusutan';
  }
  if (targetMode === 'ALL' || targetMode === 'BOTH' || targetMode === 'VARIANCE') {
    allowedFindingSheets['ANALYSIS USAGE'] = true;
    dataSheetNameByFinding['ANALYSIS USAGE'] = 'Variance - Usage';
  }
  if (targetMode === 'ALL' || targetMode === 'KITCHEN') {
    allowedFindingSheets['KITCHEN SUPPLIES SO'] = true;
    dataSheetNameByFinding['KITCHEN SUPPLIES SO'] = 'Kitchen Supplies - SO';
  }

  const now = new Date();
  const todayStartMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const warnings: string[] = [];
  const rowsByStore = new Map<string, StatusRowTarget[]>();
  let checkedRows = 0;

  const scanRegionRows = (region: 'REGION 1' | 'REGION 2', vals: SheetMatrix) => {
    const last = findLastFilledDataRow(vals);
    for (let r = 1; r < last; r += 1) {
      const row = vals[r] || [];
      const item = String(row[6] ?? '').trim();
      if (!item) continue;
      const storeName = String(row[3] ?? '').trim().toUpperCase();
      if (!storeByName.has(storeName)) continue;

      const day = parseSheetDayValue(row[0]);
      if (day === null || day < startDay || day > endDay) continue;

      const fsKey = normalizeKey(row[5]);
      if (!allowedFindingSheets[fsKey]) continue;

      const st = normalizeKey(row[7]);
      if (st !== 'ON PROGRESS' && st !== 'NOT CLEAR') continue;

      let dueDateObj: Date | null = null;
      const rawDue = row[2];
      if (typeof rawDue === 'number' && rawDue > 25000 && rawDue < 80000) {
        const d = serialNumberToUtcDate(rawDue);
        dueDateObj = new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
      } else {
        const dn = parseSheetDayValue(rawDue);
        if (dn !== null) dueDateObj = new Date(Number(year), Number(month) - 1, dn);
      }

      if (!dueDateObj) {
        warnings.push(`${storeName} Tgl ${day}: "${item}" due date kosong/tidak terbaca, dilewati`);
        continue;
      }

      checkedRows += 1;
      const list = rowsByStore.get(storeName) || [];
      list.push({
        region,
        sheetRow: r + 1,
        day,
        store: storeName,
        item,
        key: [day, storeName, fsKey, normalizeKey(row[4]), normalizeKey(item)].join('|'),
        fsKey,
        status: st,
        overdue: todayStartMs > dueDateObj.getTime(),
      });
      rowsByStore.set(storeName, list);
    }
  };

  scanRegionRows('REGION 1', r1Vals);
  scanRegionRows('REGION 2', r2Vals);

  const valueUpdates: Array<{ range: string; values: Array<Array<string | number>> }> = [];
  let toNotClear = 0;
  let toClearOnTime = 0;
  let toClearOverdue = 0;
  let unchanged = 0;
  let processedCount = 0;
  const storeDetails: string[] = [];

  const targetStoreNames = Array.from(rowsByStore.keys());

  for (let sIdx = 0; sIdx < targetStoreNames.length; sIdx += 1) {
    const storeName = targetStoreNames[sIdx];
    const rows = rowsByStore.get(storeName) || [];
    const store = storeByName.get(storeName);
    if (!store) continue;

    onProgress?.({ done: sIdx, total: targetStoreNames.length, label: storeName });

    let tempId: string | null = null;
    const sheetOk: Record<string, boolean> = {};
    let thresholdByRegion: Record<'REGION 1' | 'REGION 2', Record<string, boolean>> | null = null;

    try {
      const opened = await openTempSheetIfExcel(accessToken, store);
      tempId = opened.tempId;
      const scanSheets = await fetchStoreSheetsForScan(accessToken, opened.spreadsheetId, targetMode);
      const out = collectStoreFindings({
        storeName,
        startDay,
        endDay,
        targetMode,
        penData: scanSheets.penData,
        penDisplay: scanSheets.penDisplay,
        varData: scanSheets.varData,
        kitData: scanSheets.kitData,
      });

      Object.keys(dataSheetNameByFinding).forEach((k) => {
        const exists =
          (k === 'PENYUSUTAN' && Boolean(scanSheets.penTitle)) ||
          (k === 'ANALYSIS USAGE' && Boolean(scanSheets.varTitle)) ||
          (k === 'KITCHEN SUPPLIES SO' && Boolean(scanSheets.kitTitle));
        sheetOk[k] = exists;
        if (!exists) {
          warnings.push(
            `${storeName} (sheet "${dataSheetNameByFinding[k]}" tidak ditemukan, baris terkait dilewati)`
          );
        }
      });

      thresholdByRegion = { 'REGION 1': {}, 'REGION 2': {} };
      for (const rg of ['REGION 1', 'REGION 2'] as const) {
        const set: Record<string, boolean> = {};
        out.findings.forEach((f) => {
          const resolved = resolveDropdownItem(
            f.rawItem,
            f.findingSheet,
            f.category,
            ddByRegion[rg].G,
            f.uom
          );
          if (!resolved) return;
          set[
            [
              f.dataDate,
              storeName,
              normalizeKey(f.findingSheet),
              normalizeKey(f.klasifikasi),
              normalizeKey(resolved),
            ].join('|')
          ] = true;
        });
        thresholdByRegion[rg] = set;
      }

      // Preserve #ea4335 highlight & remove overlapping white CF rules on Google Sheet store
      if (store.isGoogleSheet) {
        const preserveReqs: Array<Record<string, unknown>> = [];

        const addPreserveForSheet = (
          sheetId: number | null,
          sheetData: SheetMatrix | null,
          fsKey: 'PENYUSUTAN' | 'ANALYSIS USAGE' | 'KITCHEN SUPPLIES SO',
          findingSheetLabel: string
        ) => {
          if (sheetId === null || !sheetData || !sheetOk[fsKey]) return;
          const targetRows = rows.filter((x) => x.fsKey === fsKey);
          if (targetRows.length === 0) return;

          const rowMap: Record<
            string,
            Array<{ rowIdx: number; rawItem: string; category: string; uom: string; colLen: number }>
          > = {};
          let curCat = fsKey === 'PENYUSUTAN' ? 'BUAH POTONG' : fsKey === 'KITCHEN SUPPLIES SO' ? 'KITCHEN SUPPLIES' : '';
          const varCats = ['BUAH POTONG', 'BUAH FROZEN', 'BUAH PERAS', 'CEMILAN', 'NEW PRODUCT DEVELOPMENT'];

          for (let r = 0; r < sheetData.length; r += 1) {
            const row = sheetData[r] || [];
            if (rowHasAdjustByCC(row)) continue;
            const colA = normalizeKey(row[0]);
            const rawItem = String(row[1] ?? '').trim();
            const itemUpper = normalizeKey(rawItem);
            if (!rawItem) continue;

            if (fsKey === 'PENYUSUTAN') {
              if (colA === 'SKU' || itemUpper === 'BUAH POTONG' || itemUpper === 'BUAH PERAS' || itemUpper === 'TOTAL') {
                if (itemUpper === 'BUAH POTONG' || itemUpper === 'BUAH PERAS') curCat = itemUpper;
                continue;
              }
            } else if (fsKey === 'ANALYSIS USAGE') {
              if (colA === 'SKU' || varCats.includes(itemUpper) || itemUpper === 'TOTAL') {
                if (varCats.includes(itemUpper)) curCat = itemUpper;
                continue;
              }
              if (!curCat) continue;
            } else {
              if (colA === 'SKU' || itemUpper === 'KITCHEN SUPPLIES' || itemUpper === 'TOTAL') continue;
            }

            const entry = {
              rowIdx: r,
              rawItem,
              category: curCat,
              uom: String(row[2] ?? '').trim(),
              colLen: row.length,
            };
            (rowMap[itemUpper] = rowMap[itemUpper] || []).push(entry);
          }

          const coords: CellCoord[] = [];
          targetRows.forEach((x) => {
            const itemNorm = normalizeKey(x.item);
            const strippedNorm = normalizeKey(x.item.replace(/\s*\([^)]*\)\s*$/, ''));
            const candidates = rowMap[strippedNorm] || rowMap[itemNorm] || [];
            candidates.forEach((ent) => {
              const resolved = resolveDropdownItem(
                ent.rawItem,
                findingSheetLabel,
                ent.category,
                ddByRegion[x.region].G,
                ent.uom
              );
              if (normalizeKey(resolved) !== itemNorm && strippedNorm !== normalizeKey(ent.rawItem)) {
                return;
              }
              if (fsKey === 'PENYUSUTAN') {
                const qtyCol = 6 + (x.day - 1) * 5;
                const pctCol = 7 + (x.day - 1) * 5;
                if (pctCol < ent.colLen) {
                  coords.push({ row: ent.rowIdx, col: qtyCol }, { row: ent.rowIdx, col: pctCol });
                }
              } else if (fsKey === 'ANALYSIS USAGE') {
                const qtyCol = 6 + (x.day - 1) * 5;
                if (qtyCol < ent.colLen) coords.push({ row: ent.rowIdx, col: qtyCol });
              } else {
                const usageCol = 8 + (x.day - 1) * 3;
                if (usageCol < ent.colLen) coords.push({ row: ent.rowIdx, col: usageCol });
              }
            });
          });

          if (coords.length > 0) {
            const metaEntry = scanSheets.sheetsMeta.find((s) => s.properties?.sheetId === sheetId);
            preserveReqs.push(
              ...buildRemoveOverlappingWhiteCfRequests(sheetId, metaEntry?.conditionalFormats, coords),
              ...buildHighlightCellRequests(sheetId, coords)
            );
          }
        };

        addPreserveForSheet(scanSheets.penSheetId, scanSheets.penData, 'PENYUSUTAN', 'PENYUSUTAN');
        addPreserveForSheet(scanSheets.varSheetId, scanSheets.varData, 'ANALYSIS USAGE', 'ANALYSIS - USAGE');
        addPreserveForSheet(scanSheets.kitSheetId, scanSheets.kitData, 'KITCHEN SUPPLIES SO', 'Kitchen Supplies - SO');

        if (preserveReqs.length > 0) {
          await spreadsheetBatchUpdate(accessToken, store.id, preserveReqs);
        }
      }

      processedCount += 1;
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) throw err;
      thresholdByRegion = null;
      warnings.push(`${storeName} (error: ${err instanceof Error ? err.message : String(err)})`);
    } finally {
      await trashTempFile(accessToken, tempId);
    }

    const counts = { nc: 0, ot: 0, od: 0 };
    rows.forEach((x) => {
      if (!thresholdByRegion || !sheetOk[x.fsKey]) return;
      let newStatus: string;
      let flag: string | null = null;
      if (thresholdByRegion[x.region][x.key]) {
        newStatus = 'Not Clear';
      } else {
        newStatus = 'Clear';
        flag = x.overdue ? 'Over Due' : 'On Time';
      }
      if (newStatus === 'Not Clear' && x.status === 'NOT CLEAR') {
        unchanged += 1;
        return;
      }

      const dd = ddByRegion[x.region];
      const statusOut = resolveColumnValue(newStatus, dd.H);
      const flagOut = flag ? resolveColumnValue(flag, dd.I) : null;
      if (statusOut === null || (flag && flagOut === null)) {
        warnings.push(
          `${storeName} Tgl ${x.day}: nilai "${statusOut === null ? newStatus : flag}" tidak ada di dropdown ${x.region} (kolom ${statusOut === null ? 'H' : 'I'})`
        );
        return;
      }

      if (flagOut) {
        valueUpdates.push({
          range: `${escapeSheetTitle(x.region)}!H${x.sheetRow}:I${x.sheetRow}`,
          values: [[statusOut, flagOut]],
        });
      } else {
        valueUpdates.push({
          range: `${escapeSheetTitle(x.region)}!H${x.sheetRow}`,
          values: [[statusOut]],
        });
      }

      if (newStatus === 'Not Clear') {
        toNotClear += 1;
        counts.nc += 1;
      } else if (flag === 'On Time') {
        toClearOnTime += 1;
        counts.ot += 1;
      } else {
        toClearOverdue += 1;
        counts.od += 1;
      }
    });

    const changed = counts.nc + counts.ot + counts.od;
    if (changed > 0) {
      const parts: string[] = [];
      if (counts.nc) parts.push(`${counts.nc} Not Clear`);
      if (counts.ot) parts.push(`${counts.ot} Clear On Time`);
      if (counts.od) parts.push(`${counts.od} Clear Over Due`);
      storeDetails.push(`${storeName}: ${changed} baris (${parts.join(', ')})`);
    }
  }

  onProgress?.({
    done: targetStoreNames.length,
    total: targetStoreNames.length,
    label: 'Menyimpan status ke Master Finding...',
  });

  if (valueUpdates.length > 0) {
    await batchUpdateValues(accessToken, findingFileId, valueUpdates);
  }

  return {
    mode: 'STATUS',
    year,
    month: monthLabel(month),
    findingFileId,
    findingFileName,
    processedCount,
    selectedCount: stores.length,
    startDay,
    endDay,
    checkedRows,
    toNotClear,
    toClearOnTime,
    toClearOverdue,
    unchanged,
    totalChanged: toNotClear + toClearOnTime + toClearOverdue,
    storeDetails,
    missingFiles: warnings,
  };
}

/**
 * ============================================================================
 * 5. TAB 4 — AUTO LOCK (LOCK / UNLOCK TANGGAL DI SHEET DATA ANALYSIS STORE)
 * ============================================================================
 */
export async function executeArfiAutoLock(
  accessToken: string,
  params: {
    year: string;
    month: number;
    stores: ArfiStoreOption[];
    sheetNames: string[];
    startDay: number;
    endDay: number;
    lockAction: ArfiLockAction;
    userEmail?: string | null;
    onProgress?: (ev: ArfiProgressEvent) => void;
  }
): Promise<ArfiLockResult> {
  const {
    year,
    month,
    stores,
    sheetNames,
    startDay,
    endDay,
    lockAction,
    userEmail,
    onProgress,
  } = params;

  const warnings: string[] = [];
  const storeDetails: string[] = [];
  let processedStores = 0;
  let totalSheetsAffected = 0;
  let totalRangesAffected = 0;

  for (let i = 0; i < stores.length; i += 1) {
    const store = stores[i];
    onProgress?.({ done: i, total: stores.length, label: store.name });

    if (!store.isGoogleSheet) {
      warnings.push(
        `${store.name} (file berformat Excel .xlsx tidak dapat dikunci; konversi ke Google Sheets terlebih dahulu)`
      );
      continue;
    }

    try {
      const meta = await getSpreadsheetMeta(
        accessToken,
        store.id,
        'sheets(properties(sheetId,title,gridProperties),merges,protectedRanges)'
      );
      const sheets = meta.sheets || [];
      const titles = sheets.map((s) => s.properties?.title || '').filter(Boolean);
      processedStores += 1;

      const matchedEntries: Array<{ requested: string; meta: SheetMetaEntry }> = [];
      sheetNames.forEach((reqName) => {
        const foundTitle = findSheetTitleFlexible(titles, reqName);
        if (!foundTitle) {
          warnings.push(`${store.name}: sheet "${reqName}" tidak ditemukan`);
          return;
        }
        const entry = sheets.find((s) => s.properties?.title === foundTitle);
        if (entry) matchedEntries.push({ requested: reqName, meta: entry });
      });

      if (matchedEntries.length === 0) continue;

      const valueRanges = matchedEntries.map((m) => escapeSheetTitle(m.meta.properties!.title!));
      const matrices = await batchGetValues(accessToken, store.id, valueRanges, 'UNFORMATTED_VALUE');

      const requests: Array<Record<string, unknown>> = [];
      let storeSheetsCount = 0;
      let storeRangesCount = 0;
      const sheetNotes: string[] = [];

      matchedEntries.forEach((entry, idx) => {
        const props = entry.meta.properties!;
        const sheetId = props.sheetId!;
        const title = props.title!;
        const maxRows = props.gridProperties?.rowCount || Math.max(100, matrices[idx].length);
        const maxCols = props.gridProperties?.columnCount || 120;
        const merges = entry.meta.merges || [];
        const existingProtections = entry.meta.protectedRanges || [];

        const layout = detectSheetDateLayout(matrices[idx], merges, Number(year), Number(month));

        if (lockAction === 'LOCK') {
          if (!layout) {
            warnings.push(
              `${store.name} (${title}): struktur tanggal (kolom/baris) tidak terdeteksi`
            );
            return;
          }

          const existingByTag = new Map<string, SheetProtectedRange>();
          existingProtections.forEach((p) => {
            if (p.description && p.description.startsWith(`${LOCK_PREFIX}|`)) {
              existingByTag.set(p.description, p);
            }
          });

          let lockedCount = 0;
          for (let d = startDay; d <= endDay; d += 1) {
            const targets: Array<{
              tag: string;
              range: {
                sheetId: number;
                startRowIndex: number;
                endRowIndex: number;
                startColumnIndex: number;
                endColumnIndex: number;
              };
            }> = [];

            if (layout.type === 'HORIZONTAL' && layout.dayMap[d]) {
              const span = layout.dayMap[d];
              targets.push({
                tag: `${LOCK_PREFIX}|d=${d}|c=${span.startCol}-${span.endCol}`,
                range: {
                  sheetId,
                  startRowIndex: 0,
                  endRowIndex: maxRows,
                  startColumnIndex: span.startCol - 1,
                  endColumnIndex: span.endCol,
                },
              });
            } else if (layout.type === 'VERTICAL' && layout.dayMap[d]?.length) {
              layout.dayMap[d].forEach((blk) => {
                targets.push({
                  tag: `${LOCK_PREFIX}|d=${d}|r=${blk.startRow}-${blk.startRow + blk.numRows - 1}`,
                  range: {
                    sheetId,
                    startRowIndex: blk.startRow - 1,
                    endRowIndex: blk.startRow - 1 + blk.numRows,
                    startColumnIndex: 0,
                    endColumnIndex: maxCols,
                  },
                });
              });
            }

            targets.forEach((t) => {
              const existing = existingByTag.get(t.tag);
              const editors = {
                users: userEmail ? [userEmail] : [],
                domainUsersCanEdit: false,
              };
              if (existing?.protectedRangeId !== undefined) {
                requests.push({
                  updateProtectedRange: {
                    protectedRange: {
                      protectedRangeId: existing.protectedRangeId,
                      range: t.range,
                      description: t.tag,
                      editors,
                    },
                    fields: 'range,description,editors',
                  },
                });
              } else {
                requests.push({
                  addProtectedRange: {
                    protectedRange: {
                      range: t.range,
                      description: t.tag,
                      warningOnly: false,
                      editors,
                    },
                  },
                });
              }
              lockedCount += 1;
            });
          }

          if (lockedCount > 0) {
            storeSheetsCount += 1;
            storeRangesCount += lockedCount;
            sheetNotes.push(`${title} (${lockedCount})`);
          }
        } else {
          // UNLOCK
          let unlockedCount = 0;
          existingProtections.forEach((p) => {
            const desc = String(p.description || '');
            if (!desc.startsWith(`${LOCK_PREFIX}|`) || p.protectedRangeId === undefined) return;
            const m = desc.match(/\|d=(\d{1,2})(?:\||$)/);
            if (m) {
              const d = parseInt(m[1], 10);
              if (d >= startDay && d <= endDay) {
                requests.push({
                  deleteProtectedRange: { protectedRangeId: p.protectedRangeId },
                });
                unlockedCount += 1;
              }
              return;
            }
            if (layout && p.range) {
              for (let d = startDay; d <= endDay; d += 1) {
                if (layout.type === 'HORIZONTAL' && layout.dayMap[d]) {
                  const span = layout.dayMap[d];
                  const rStartCol = (p.range.startColumnIndex ?? 0) + 1;
                  const rEndCol = p.range.endColumnIndex ?? rStartCol;
                  if (rStartCol <= span.endCol && rEndCol >= span.startCol) {
                    requests.push({
                      deleteProtectedRange: { protectedRangeId: p.protectedRangeId },
                    });
                    unlockedCount += 1;
                    break;
                  }
                } else if (layout.type === 'VERTICAL' && layout.dayMap[d]) {
                  const rStartRow = (p.range.startRowIndex ?? 0) + 1;
                  const rEndRow = p.range.endRowIndex ?? rStartRow;
                  const hit = layout.dayMap[d].some(
                    (blk) => rStartRow <= blk.startRow + blk.numRows - 1 && rEndRow >= blk.startRow
                  );
                  if (hit) {
                    requests.push({
                      deleteProtectedRange: { protectedRangeId: p.protectedRangeId },
                    });
                    unlockedCount += 1;
                    break;
                  }
                }
              }
            }
          });

          if (unlockedCount > 0) {
            storeSheetsCount += 1;
            storeRangesCount += unlockedCount;
            sheetNotes.push(`${title} (${unlockedCount})`);
          }
        }
      });

      if (requests.length > 0) {
        await spreadsheetBatchUpdate(accessToken, store.id, requests);
      }

      totalSheetsAffected += storeSheetsCount;
      totalRangesAffected += storeRangesCount;
      if (storeRangesCount > 0) {
        const verb = lockAction === 'LOCK' ? 'dikunci' : 'dibuka';
        storeDetails.push(
          `${store.name}: ${storeRangesCount} rentang ${verb} [${sheetNotes.join(', ')}]`
        );
      }
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) throw err;
      warnings.push(`${store.name} (error: ${err instanceof Error ? err.message : String(err)})`);
    }
  }
  onProgress?.({ done: stores.length, total: stores.length, label: 'Selesai' });

  return {
    mode: 'LOCK',
    year,
    month: monthLabel(month),
    lockAction,
    processedCount: processedStores,
    selectedCount: stores.length,
    startDay,
    endDay,
    sheetsAffected: totalSheetsAffected,
    rangesAffected: totalRangesAffected,
    storeDetails,
    missingFiles: warnings,
  };
}

/**
 * ============================================================================
 * 6. TAB 5 — QUICK ADJUST (UPLOAD EVIDENCE + APPEND ROW + OPTIONAL ADJUST BY CC)
 * ============================================================================
 */
async function createEvidenceFolder(accessToken: string): Promise<string> {
  const created = await googleFetchJson<{ id: string }>(
    'https://www.googleapis.com/drive/v3/files?fields=id',
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: EVIDENCE_FOLDER_NAME,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    }
  );
  return created.id;
}

async function uploadMultipartImageToDrive(
  accessToken: string,
  blob: Blob,
  fileName: string,
  parentFolderId?: string
): Promise<{ id: string; webViewLink?: string }> {
  const metadata: Record<string, unknown> = {
    name: fileName,
    mimeType: blob.type || 'image/png',
  };
  if (parentFolderId) {
    metadata.parents = [parentFolderId];
  }

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', blob, fileName);

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink',
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      body: form,
    }
  );
  if (res.status === 401) throw new WorkspaceAuthExpiredError();
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error?.message || `Upload gagal (HTTP ${res.status})`);
    (err as Error & { status?: number }).status = res.status;
    throw err;
  }
  return data as { id: string; webViewLink?: string };
}

async function uploadQuickAdjustEvidence(
  accessToken: string,
  base64DataUrl: string,
  fileName: string
): Promise<string> {
  const parts = base64DataUrl.split(',');
  const mimeMatch = parts[0].match(/:(.*?);/);
  const mimeType = mimeMatch ? mimeMatch[1] : 'image/png';
  const rawBase64 = parts.length > 1 ? parts[1] : parts[0];

  const byteChars = atob(rawBase64);
  const bytes = new Uint8Array(byteChars.length);
  for (let i = 0; i < byteChars.length; i += 1) {
    bytes[i] = byteChars.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType });

  // Try to locate existing Evidence Finding CC folder
  const searchParams = new URLSearchParams({
    q: `name = '${EVIDENCE_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
    fields: 'files(id,name)',
    pageSize: '5',
  });
  let folderId: string | undefined;
  try {
    const found = await googleFetchJson<DriveFilesResponse>(
      `https://www.googleapis.com/drive/v3/files?${searchParams.toString()}`,
      accessToken
    );
    folderId = found.files?.[0]?.id;
  } catch {
    folderId = undefined;
  }

  let uploaded: { id: string; webViewLink?: string };
  if (folderId) {
    try {
      uploaded = await uploadMultipartImageToDrive(accessToken, blob, fileName, folderId);
    } catch (err) {
      const status = (err as Error & { status?: number }).status;
      if (status === 403 || status === 404) {
        // Folder wasn't created by this app under drive.file scope — create an app-owned folder
        const appFolderId = await createEvidenceFolder(accessToken);
        uploaded = await uploadMultipartImageToDrive(accessToken, blob, fileName, appFolderId);
      } else {
        throw err;
      }
    }
  } else {
    const appFolderId = await createEvidenceFolder(accessToken);
    uploaded = await uploadMultipartImageToDrive(accessToken, blob, fileName, appFolderId);
  }

  // Make viewable by anyone with link
  try {
    await googleFetchJson<unknown>(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(uploaded.id)}/permissions`,
      accessToken,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'reader', type: 'anyone' }),
      }
    );
  } catch {
    // non-fatal if org policy restricts public sharing
  }

  return uploaded.webViewLink || `https://drive.google.com/file/d/${uploaded.id}/view`;
}

async function tryMarkAdjustByCcInStore(
  accessToken: string,
  store: ArfiStoreOption | undefined,
  findingSheet: string,
  dataDate: number,
  itemRaw: string
): Promise<string> {
  if (!store || !store.isGoogleSheet) return '';
  try {
    const meta = await getSpreadsheetMeta(
      accessToken,
      store.id,
      'sheets(properties(sheetId,title))'
    );
    const titles = (meta.sheets || []).map((s) => s.properties?.title || '').filter(Boolean);
    const sheetNameMap: Record<string, string> = {
      'PROCESS MANAGEMENT': 'Process - Management',
      'ANALYSIS USAGE': 'Variance - Usage',
      PENYUSUTAN: 'Penyusutan',
      IN: 'In, TITO',
      TITO: 'In, TITO',
      'WASTE MANAGEMENT': 'Waste - Management',
      'KITCHEN SUPPLIES SO': 'Kitchen Supplies - SO',
      'DAILY SO': 'Daily - SO',
    };
    const targetName = sheetNameMap[normalizeKey(findingSheet)] || findingSheet;
    const foundTitle = findSheetTitleFlexible(titles, targetName);
    if (!foundTitle) return '';

    const sheetObj = meta.sheets?.find((s) => s.properties?.title === foundTitle);
    const sheetId = sheetObj?.properties?.sheetId;
    if (sheetId === undefined) return '';

    const [data] = await batchGetValues(
      accessToken,
      store.id,
      [escapeSheetTitle(foundTitle)],
      'UNFORMATTED_VALUE'
    );
    if (data.length < 2) return '';

    const baseItemNorm = normalizeKey(String(itemRaw).replace(/\s*\([^)]*\)/g, ''));
    let indCol = -1;
    let itemCol = -1;
    let dateCol = -1;

    for (let r = 0; r < Math.min(4, data.length); r += 1) {
      const row = data[r] || [];
      for (let c = 0; c < row.length; c += 1) {
        const h = normalizeKey(row[c]);
        if (h.indexOf('INDICATOR') > -1) indCol = c;
        if (itemCol === -1 && h === 'ITEM') itemCol = c;
        if (dateCol === -1 && h === 'DATE') dateCol = c;
      }
    }
    if (indCol === -1 || itemCol === -1) return '';

    for (let r = 1; r < data.length; r += 1) {
      const row = data[r] || [];
      const rowItemNorm = normalizeKey(String(row[itemCol] ?? '').replace(/\s*\([^)]*\)/g, ''));
      if (!rowItemNorm || rowItemNorm !== baseItemNorm) continue;

      if (dateCol > -1) {
        const rowDay = parseSheetDayValue(row[dateCol]);
        if (rowDay !== null && rowDay !== dataDate) continue;
      }

      const cellA1 = `${escapeSheetTitle(foundTitle)}!${columnToLetter(indCol + 1)}${r + 1}`;
      await batchUpdateValues(accessToken, store.id, [{ range: cellA1, values: [['ADJUST BY CC']] }]);
      await spreadsheetBatchUpdate(accessToken, store.id, [
        {
          repeatCell: {
            range: {
              sheetId,
              startRowIndex: r,
              endRowIndex: r + 1,
              startColumnIndex: indCol,
              endColumnIndex: indCol + 1,
            },
            cell: {
              userEnteredFormat: {
                backgroundColor: ADJUST_COLOR_RGB,
                textFormat: {
                  foregroundColor: { red: 0, green: 0, blue: 0 },
                  bold: true,
                },
              },
            },
            fields: 'userEnteredFormat(backgroundColor,textFormat)',
          },
        },
      ]);
      return `Baris di ${foundTitle} (baris ${r + 1}) ikut ditandai ADJUST BY CC.`;
    }
  } catch (err) {
    if (err instanceof WorkspaceAuthExpiredError) throw err;
  }
  return '';
}

export async function executeArfiQuickAdjust(
  accessToken: string,
  params: {
    year: string;
    month: number;
    findingFileId: string;
    findingFileName: string;
    storeName: string;
    storeEntry?: ArfiStoreOption;
    dataDate: number;
    dateConfirm: number;
    findingSheet: string;
    klasifikasi: string;
    item: string;
    status: string;
    followUp: string;
    targetSheet: ArfiTargetSheet;
    evidenceUrl?: string;
    imageBase64?: string;
    autoMarkStoreSheet: boolean;
  }
): Promise<ArfiQuickAdjustResult> {
  const {
    year,
    month,
    findingFileId,
    findingFileName,
    storeEntry,
    dataDate,
    dateConfirm,
    findingSheet,
    klasifikasi,
    item,
    status,
    followUp,
    targetSheet,
    evidenceUrl: rawEvidenceUrl,
    imageBase64,
    autoMarkStoreSheet,
  } = params;

  const store = params.storeName.trim().toUpperCase();
  if (!findingFileId) {
    throw new Error(`File Finding ${monthLabel(month)} ${year} belum ditemukan di folder Finding.`);
  }

  const daysInMonth = new Date(Number(year), Number(month), 0).getDate();
  if (Number.isNaN(dataDate) || dataDate < 1 || dataDate > daysInMonth) {
    throw new Error(`Data Date harus antara 1 s.d. ${daysInMonth}.`);
  }

  // Resolve target region from manual override or STORE HANDLE
  let targetRegion: 'REGION 1' | 'REGION 2' | '' =
    targetSheet === 'REGION 1' || targetSheet === 'REGION 2'
      ? targetSheet
      : storeEntry?.region || '';

  if (!targetRegion) {
    const [handleData] = await batchGetValues(
      accessToken,
      findingFileId,
      [escapeSheetTitle('STORE HANDLE')],
      'UNFORMATTED_VALUE'
    );
    const regionMap = buildStoreRegionMap(handleData);
    targetRegion = regionMap[store] || '';
  }

  if (!targetRegion) {
    throw new Error(
      `Store "${store}" belum terdaftar di STORE HANDLE. Pilih sheet tujuan REGION 1 atau REGION 2 secara manual.`
    );
  }

  const masterMeta = await getSpreadsheetMeta(
    accessToken,
    findingFileId,
    'sheets(properties(sheetId,title,gridProperties))'
  );
  const sheetMeta = masterMeta.sheets?.find((s) => s.properties?.title === targetRegion);
  if (!sheetMeta || sheetMeta.properties?.sheetId === undefined) {
    throw new Error(`Sheet "${targetRegion}" tidak ditemukan di file Finding.`);
  }
  const sheetId = sheetMeta.properties!.sheetId!;
  const maxRows = sheetMeta.properties?.gridProperties?.rowCount || 1000;

  // 1. Resolve Imgur evidence link (or legacy image upload fallback)
  let evidenceUrl = '';
  if (rawEvidenceUrl && rawEvidenceUrl.trim()) {
    const trimmed = rawEvidenceUrl.trim();
    const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    let parsed: URL;
    try {
      parsed = new URL(normalized);
    } catch {
      throw new Error('Link Evidence Imgur tidak valid.');
    }
    const host = parsed.hostname.toLowerCase();
    if (!(host === 'imgur.com' || host.endsWith('.imgur.com')) || !parsed.pathname || parsed.pathname === '/') {
      throw new Error('Evidence harus berupa link Imgur yang valid (contoh: https://imgur.com/...).');
    }
    evidenceUrl = parsed.toString();
  } else if (imageBase64) {
    const safeItem = item.replace(/[^a-zA-Z0-9]+/g, '_');
    const fileName = `Adjust_${store}_${safeItem}_Tgl${dataDate}.png`;
    evidenceUrl = await uploadQuickAdjustEvidence(accessToken, imageBase64, fileName);
  }

  // 2. Clean orphan rows & read dropdowns
  const [regionVals] = await batchGetValues(
    accessToken,
    findingFileId,
    [`${escapeSheetTitle(targetRegion)}!A1:J`],
    'UNFORMATTED_VALUE'
  );

  const orphanRows = findOrphanBlankItemRows(regionVals);
  if (orphanRows.length > 0) {
    await clearValuesRanges(
      accessToken,
      findingFileId,
      orphanRows.map((r) => `${escapeSheetTitle(targetRegion)}!A${r}:J${r}`)
    );
  }

  const lastDataRow = findLastFilledDataRow(regionVals);
  const insertRow = lastDataRow + 1;

  const dd = await readFindingSheetDropdowns(
    accessToken,
    findingFileId,
    targetRegion,
    lastDataRow,
    maxRows
  );

  const finalKlasifikasi = resolveColumnValue(klasifikasi, dd.E) || klasifikasi;
  const finalFindingSheet = resolveColumnValue(findingSheet, dd.F) || findingSheet;
  const finalItem = resolveDropdownItem(item, finalFindingSheet, '', dd.G, '') || item;
  const finalStatus = resolveColumnValue(status, dd.H) || status;
  const finalFollowUp = resolveColumnValue(followUp, dd.I) || followUp;

  const isDirectAdjust =
    finalFollowUp.toLowerCase().indexOf('adjus') > -1 || finalStatus.toUpperCase() === 'CLEAR';
  const dueDate: number | string = isDirectAdjust
    ? ''
    : Math.min(dateConfirm + DUE_DATE_OFFSET_DAYS, daysInMonth);

  if (insertRow > maxRows) {
    await spreadsheetBatchUpdate(accessToken, findingFileId, [
      {
        appendDimension: {
          sheetId,
          dimension: 'ROWS',
          length: insertRow - maxRows,
        },
      },
    ]);
  }

  if (lastDataRow >= 2) {
    const srcRange = {
      sheetId,
      startRowIndex: lastDataRow - 1,
      endRowIndex: lastDataRow,
      startColumnIndex: 0,
      endColumnIndex: 10,
    };
    const dstRange = {
      sheetId,
      startRowIndex: insertRow - 1,
      endRowIndex: insertRow,
      startColumnIndex: 0,
      endColumnIndex: 10,
    };
    try {
      await spreadsheetBatchUpdate(accessToken, findingFileId, [
        { copyPaste: { source: srcRange, destination: dstRange, pasteType: 'PASTE_FORMAT' } },
        {
          copyPaste: {
            source: srcRange,
            destination: dstRange,
            pasteType: 'PASTE_DATA_VALIDATION',
          },
        },
      ]);
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) throw err;
      // Non-fatal if source row format/validation copy is blocked by sheet protection
    }
  }

  await batchUpdateValues(accessToken, findingFileId, [
    {
      range: `${escapeSheetTitle(targetRegion)}!A${insertRow}:J${insertRow}`,
      values: [
        [
          dataDate,
          dateConfirm,
          dueDate,
          store,
          finalKlasifikasi,
          finalFindingSheet,
          finalItem,
          finalStatus,
          finalFollowUp,
          evidenceUrl,
        ],
      ],
    },
  ]);

  let storeMarkNote = '';
  if (autoMarkStoreSheet) {
    storeMarkNote = await tryMarkAdjustByCcInStore(
      accessToken,
      storeEntry,
      finalFindingSheet,
      dataDate,
      item
    );
  }

  return {
    mode: 'ADJUST',
    findingFileId,
    findingFileName,
    region: targetRegion,
    row: insertRow,
    store,
    item: finalItem,
    evidenceUrl,
    storeMarkNote,
  };
}
