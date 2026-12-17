import {
  DEFAULT_ROOT_FOLDER_ID,
  FILE_PREFIX,
  MONTH_LABELS,
  type CarAuditResult,
  type CriticalStoreCheckResult,
  type DriveMonthNode,
  type DriveStoreEntry,
  type DriveStoresResult,
  type DriveYearNode,
  type SheetMergeRange,
} from './carConfig';
import {
  evaluateCriticalStoreData,
  extractSpreadsheetId,
  parseMonthFolder,
  runCarStoreAnalysis,
  type SheetMatrix,
} from './carEngine';

export class WorkspaceAuthExpiredError extends Error {
  constructor(message = 'Sesi Google Drive & Sheets telah berakhir. Silakan hubungkan ulang.') {
    super(message);
    this.name = 'WorkspaceAuthExpiredError';
  }
}

async function fetchGoogleJson<T>(url: string, accessToken: string): Promise<T> {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (res.status === 401) {
    throw new WorkspaceAuthExpiredError();
  }

  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const apiMsg =
      body?.error?.message || `Permintaan Google API gagal (HTTP ${res.status}).`;
    throw new Error(apiMsg);
  }
  return body as T;
}

interface DriveFilesResponse {
  files?: Array<{
    id: string;
    name: string;
    mimeType: string;
    shortcutDetails?: {
      targetId?: string;
      targetMimeType?: string;
    };
  }>;
  nextPageToken?: string;
}

async function listDriveChildren(
  accessToken: string,
  parentFolderId: string,
  onlyFolders: boolean
): Promise<NonNullable<DriveFilesResponse['files']>> {
  const results: NonNullable<DriveFilesResponse['files']> = [];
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

    const data = await fetchGoogleJson<DriveFilesResponse>(
      `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
      accessToken
    );
    if (data.files) results.push(...data.files);
    pageToken = data.nextPageToken || '';
  } while (pageToken);

  return results;
}

const treeCache = new Map<string, { ts: number; data: DriveYearNode[] }>();

export async function fetchDriveTree(
  accessToken: string,
  rootFolderId = DEFAULT_ROOT_FOLDER_ID,
  forceRefresh = false
): Promise<DriveYearNode[]> {
  const cacheKey = rootFolderId.trim();
  const cached = treeCache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() - cached.ts < 300_000) {
    return cached.data;
  }

  const yearFolders = await listDriveChildren(accessToken, cacheKey, true);
  const matchedYears = yearFolders
    .map((f) => {
      const m = f.name.match(/(?:19|20)\d{2}/);
      return m ? { year: parseInt(m[0], 10), id: f.id } : null;
    })
    .filter((x): x is { year: number; id: string } => x !== null);

  const tree: DriveYearNode[] = await Promise.all(
    matchedYears.map(async (y) => {
      const monthFolders = await listDriveChildren(accessToken, y.id, true);
      const months: DriveMonthNode[] = [];
      for (const m of monthFolders) {
        const num = parseMonthFolder(m.name);
        if (!num) continue;
        months.push({
          id: m.id,
          num,
          label: MONTH_LABELS[num - 1],
          folder: m.name,
        });
      }
      months.sort((a, b) => a.num - b.num);
      return { year: y.year, id: y.id, months };
    })
  );

  tree.sort((a, b) => b.year - a.year);
  treeCache.set(cacheKey, { ts: Date.now(), data: tree });
  return tree;
}

export async function fetchStoresInMonth(
  accessToken: string,
  monthFolderId: string
): Promise<DriveStoresResult> {
  const files = await listDriveChildren(accessToken, monthFolderId, false);
  const re = new RegExp(
    `${FILE_PREFIX.trim().replace(/\s+/g, '\\s*')}\\s*[-–—]\\s*(.+)$`,
    'i'
  );

  const stores: DriveStoreEntry[] = [];
  const sample: string[] = [];

  for (const f of files) {
    if (f.mimeType === 'application/vnd.google-apps.folder') continue;
    const fname = (f.name || '').trim();
    if (sample.length < 5) sample.push(fname);

    const m = fname.replace(/\.(xlsx|xls|gsheet)$/i, '').match(re);
    if (!m) continue;

    let id = f.id;
    let mime = f.mimeType;
    let ok = true;
    let note = '';

    if (mime === 'application/vnd.google-apps.shortcut') {
      if (f.shortcutDetails?.targetId) {
        id = f.shortcutDetails.targetId;
        mime = f.shortcutDetails.targetMimeType || '';
      } else {
        ok = false;
        note = 'shortcut tidak bisa dibuka';
      }
    }

    if (ok && mime !== 'application/vnd.google-apps.spreadsheet') {
      ok = false;
      note = 'bukan Google Sheets';
    }

    stores.push({
      id,
      name: m[1].replace(/\s+/g, ' ').trim(),
      ok,
      note,
    });
  }

  stores.sort((a, b) => a.name.localeCompare(b.name));
  return { stores, total: files.length, sample };
}

interface SheetMetadataResponse {
  properties?: { title?: string };
  sheets?: Array<{
    properties?: { title?: string };
    merges?: SheetMergeRange[];
  }>;
}

interface BatchValuesResponse {
  valueRanges?: Array<{
    range?: string;
    values?: SheetMatrix;
  }>;
}

function escapeSheetRange(title: string): string {
  return `'${title.replace(/'/g, "''")}'`;
}

async function fetchSheetsValuesBatch(
  accessToken: string,
  spreadsheetId: string,
  sheetTitles: string[]
): Promise<Map<string, SheetMatrix>> {
  const map = new Map<string, SheetMatrix>();
  if (sheetTitles.length === 0) return map;

  const params = new URLSearchParams({
    valueRenderOption: 'UNFORMATTED_VALUE',
    dateTimeRenderOption: 'SERIAL_NUMBER',
  });
  sheetTitles.forEach((t) => params.append('ranges', escapeSheetRange(t)));

  const res = await fetchGoogleJson<BatchValuesResponse>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchGet?${params.toString()}`,
    accessToken
  );

  const ranges = res.valueRanges || [];
  sheetTitles.forEach((title, idx) => {
    map.set(title, ranges[idx]?.values || []);
  });
  return map;
}

export async function runLiveCarAudit(
  accessToken: string,
  urlOrId: string
): Promise<CarAuditResult> {
  const spreadsheetId = extractSpreadsheetId(urlOrId);
  const meta = await fetchGoogleJson<SheetMetadataResponse>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}?fields=properties.title,sheets(properties.title,merges)`,
    accessToken
  );

  const fileName = meta.properties?.title || spreadsheetId;
  const availableSheets = new Map<string, SheetMergeRange[]>();
  for (const s of meta.sheets || []) {
    if (s.properties?.title) {
      availableSheets.set(s.properties.title, s.merges || []);
    }
  }

  const required = ['Daily - SO', 'In, TITO', 'Variance - Usage', 'Penyusutan', 'Cost Drivers'];
  const missingReq = required.filter((name) => !availableSheets.has(name));
  if (missingReq.length > 0) {
    throw new Error(`Gagal menemukan salah satu sheet utama: ${missingReq.join(', ')}.`);
  }

  const wmTitle = availableSheets.has('Waste - Management')
    ? 'Waste - Management'
    : availableSheets.has('Waste Management')
    ? 'Waste Management'
    : null;
  const pmTitle = availableSheets.has('Process - Management') ? 'Process - Management' : null;

  const toFetch = [...required];
  if (pmTitle) toFetch.push(pmTitle);
  if (wmTitle) toFetch.push(wmTitle);

  const valuesMap = await fetchSheetsValuesBatch(accessToken, spreadsheetId, toFetch);

  return runCarStoreAnalysis({
    spreadsheetId,
    fileName,
    dataSO: valuesMap.get('Daily - SO') || [],
    dataInTito: valuesMap.get('In, TITO') || [],
    inTitoMerges: availableSheets.get('In, TITO') || [],
    dataVar: valuesMap.get('Variance - Usage') || [],
    dataPen: valuesMap.get('Penyusutan') || [],
    dataCD: valuesMap.get('Cost Drivers') || [],
    dataPM: pmTitle ? valuesMap.get(pmTitle) || [] : [],
    dataWM: wmTitle ? valuesMap.get(wmTitle) || [] : [],
  });
}

export async function runLiveCriticalStoreCheck(
  accessToken: string,
  store: DriveStoreEntry,
  targetDate: number
): Promise<CriticalStoreCheckResult> {
  if (!store.ok) {
    return {
      store: store.name,
      spreadsheetId: store.id,
      success: false,
      missing: [],
      error: `File ${store.note}`,
    };
  }

  try {
    const meta = await fetchGoogleJson<SheetMetadataResponse>(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        store.id
      )}?fields=sheets.properties.title`,
      accessToken
    );

    const titles = new Set((meta.sheets || []).map((s) => s.properties?.title || ''));
    const wmName = titles.has('Waste Management')
      ? 'Waste Management'
      : titles.has('Waste - Management')
      ? 'Waste - Management'
      : null;

    const toFetch: string[] = [];
    if (titles.has('Daily - SO')) toFetch.push('Daily - SO');
    if (titles.has('Kitchen Supplies - SO')) toFetch.push('Kitchen Supplies - SO');
    if (titles.has('In, TITO')) toFetch.push('In, TITO');
    if (wmName) toFetch.push(wmName);
    else if (titles.has('Penyusutan')) toFetch.push('Penyusutan');
    if (titles.has('Process - Management')) toFetch.push('Process - Management');

    const valuesMap = await fetchSheetsValuesBatch(accessToken, store.id, toFetch);

    const missing = evaluateCriticalStoreData(
      {
        dataSO: titles.has('Daily - SO') ? valuesMap.get('Daily - SO') || [] : null,
        dataKS: titles.has('Kitchen Supplies - SO')
          ? valuesMap.get('Kitchen Supplies - SO') || []
          : null,
        dataInTito: titles.has('In, TITO') ? valuesMap.get('In, TITO') || [] : null,
        dataWM: wmName ? valuesMap.get(wmName) || [] : null,
        wmName,
        dataPen: !wmName && titles.has('Penyusutan') ? valuesMap.get('Penyusutan') || [] : null,
        dataPM: titles.has('Process - Management')
          ? valuesMap.get('Process - Management') || []
          : null,
      },
      targetDate
    );

    return {
      store: store.name,
      spreadsheetId: store.id,
      success: true,
      missing,
    };
  } catch (err) {
    if (err instanceof WorkspaceAuthExpiredError) throw err;
    return {
      store: store.name,
      spreadsheetId: store.id,
      success: false,
      missing: [],
      error: err instanceof Error ? err.message : 'Gagal membaca spreadsheet store.',
    };
  }
}
