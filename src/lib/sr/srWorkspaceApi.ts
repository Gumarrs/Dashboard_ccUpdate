import {
  SR_DEFAULT_DATA_ROOT_ID,
  SR_DEFAULT_FINDING_ROOT_ID,
  SR_DEFAULT_LOGO_FOLDER_ID,
  SR_FINDING_SHEETS,
  SR_MONTH_LABEL,
  type SrFindingPack,
  type SrMonthEntry,
  type SrMonthStoresResult,
  type SrPeriodMode,
  type SrStatementResult,
  type SrStoreIndexEntry,
} from './srConfig';
import {
  parseFindingSheetRows,
  parseStoreFromFileName,
  runSrStoreAnalysis,
  srCompactKey,
  srMonthIndexFromName,
  srMonthsInName,
} from './srEngine';
import type { SheetMergeRange } from '../car/carConfig';
import type { SheetMatrix } from '../car/carEngine';
import { WorkspaceAuthExpiredError } from '../car/googleWorkspaceApi';

interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  shortcutDetails?: {
    targetId?: string;
    targetMimeType?: string;
  };
}

interface DriveListResponse {
  files?: DriveFileItem[];
  nextPageToken?: string;
}

interface SheetMetadataResponse {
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

async function listDriveItems(
  accessToken: string,
  parentId: string,
  extraQuery?: string
): Promise<DriveFileItem[]> {
  const results: DriveFileItem[] = [];
  let pageToken = '';

  do {
    const qParts = [`'${parentId}' in parents`, 'trashed = false'];
    if (extraQuery) qParts.push(extraQuery);
    const params = new URLSearchParams({
      q: qParts.join(' and '),
      fields: 'nextPageToken,files(id,name,mimeType,modifiedTime,shortcutDetails)',
      pageSize: '200',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    });
    if (pageToken) params.set('pageToken', pageToken);

    const data = await fetchGoogleJson<DriveListResponse>(
      `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
      accessToken
    );
    if (data.files) results.push(...data.files);
    pageToken = data.nextPageToken || '';
  } while (pageToken);

  return results;
}

function escapeSheetRange(title: string): string {
  return `'${title.replace(/'/g, "''")}'`;
}

async function fetchSheetsValuesBatch(
  accessToken: string,
  spreadsheetId: string,
  sheetTitles: string[],
  valueRenderOption: 'UNFORMATTED_VALUE' | 'FORMATTED_VALUE' = 'UNFORMATTED_VALUE'
): Promise<Map<string, SheetMatrix>> {
  const map = new Map<string, SheetMatrix>();
  if (sheetTitles.length === 0) return map;

  const params = new URLSearchParams({ valueRenderOption });
  if (valueRenderOption === 'UNFORMATTED_VALUE') {
    params.set('dateTimeRenderOption', 'SERIAL_NUMBER');
  }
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

export async function fetchSrYears(
  accessToken: string,
  dataRootId = SR_DEFAULT_DATA_ROOT_ID
): Promise<Array<{ id: string; name: string }>> {
  const folders = await listDriveItems(
    accessToken,
    dataRootId.trim(),
    "mimeType = 'application/vnd.google-apps.folder'"
  );
  return folders
    .map((f) => ({ id: f.id, name: f.name.trim() }))
    .filter((f) => /^\d{4}$/.test(f.name))
    .sort((a, b) => b.name.localeCompare(a.name));
}

export async function fetchSrMonths(
  accessToken: string,
  yearFolderId: string
): Promise<SrMonthEntry[]> {
  const folders = await listDriveItems(
    accessToken,
    yearFolderId,
    "mimeType = 'application/vnd.google-apps.folder'"
  );
  const months: SrMonthEntry[] = [];
  for (const f of folders) {
    const order = srMonthIndexFromName(f.name);
    if (order < 0) continue;
    months.push({
      id: f.id,
      label: SR_MONTH_LABEL[order],
      order,
    });
  }
  months.sort((a, b) => a.order - b.order);
  return months;
}

export async function fetchSrStoresInMonth(
  accessToken: string,
  monthFolderId: string
): Promise<SrMonthStoresResult> {
  const files = await listDriveItems(
    accessToken,
    monthFolderId,
    "mimeType != 'application/vnd.google-apps.folder'"
  );

  const byKey = new Map<string, { entry: SrStoreIndexEntry; updatedMs: number }>();
  const skipped: string[] = [];
  const copies: string[] = [];
  const duplicates: string[] = [];

  for (const f of files) {
    let targetId = f.id;
    let mime = f.mimeType;
    if (mime === 'application/vnd.google-apps.shortcut') {
      if (!f.shortcutDetails?.targetId) continue;
      targetId = f.shortcutDetails.targetId;
      mime = f.shortcutDetails.targetMimeType || '';
    }
    if (mime !== 'application/vnd.google-apps.spreadsheet') continue;

    const parsed = parseStoreFromFileName(f.name);
    if (!parsed) {
      skipped.push(f.name);
      continue;
    }
    if (parsed.copy) {
      copies.push(f.name);
      continue;
    }

    const key = `${parsed.ld ? '1' : '0'}|${srCompactKey(parsed.name)}`;
    const updatedMs = f.modifiedTime ? Date.parse(f.modifiedTime) || 0 : 0;
    const entry: SrStoreIndexEntry = {
      id: targetId,
      name: f.name,
      store: parsed.name,
      label: parsed.label,
      ld: parsed.ld,
    };

    const prev = byKey.get(key);
    if (prev) {
      if (updatedMs > prev.updatedMs) {
        duplicates.push(prev.entry.name);
        byKey.set(key, { entry, updatedMs });
      } else {
        duplicates.push(f.name);
      }
    } else {
      byKey.set(key, { entry, updatedMs });
    }
  }

  const stores = Array.from(byKey.values())
    .map((x) => x.entry)
    .sort((a, b) => a.label.localeCompare(b.label));

  return { stores, skipped, copies, duplicates };
}

interface FindingCandidate {
  id: string;
  name: string;
  isCopy: boolean;
  onlyThisMonth: boolean;
  hasYear: boolean;
  updatedMs: number;
}

async function collectFindingCandidates(
  accessToken: string,
  folderId: string,
  yearStr: string,
  monthIdx: number,
  requireYear: boolean,
  depth: number
): Promise<FindingCandidate[]> {
  const items = await listDriveItems(accessToken, folderId);
  const candidates: FindingCandidate[] = [];
  const subFolders: DriveFileItem[] = [];

  for (const item of items) {
    if (item.mimeType === 'application/vnd.google-apps.folder') {
      subFolders.push(item);
      continue;
    }
    let id = item.id;
    let mime = item.mimeType;
    if (mime === 'application/vnd.google-apps.shortcut') {
      if (!item.shortcutDetails?.targetId) continue;
      id = item.shortcutDetails.targetId;
      mime = item.shortcutDetails.targetMimeType || '';
    }
    if (mime !== 'application/vnd.google-apps.spreadsheet') continue;

    const months = srMonthsInName(item.name);
    if (!months.includes(monthIdx)) continue;
    const hasYear = item.name.includes(yearStr);
    if (requireYear && !hasYear) continue;

    candidates.push({
      id,
      name: item.name,
      isCopy: /copy of|salinan|\(\d+\)\s*$/i.test(item.name),
      onlyThisMonth: months.length === 1,
      hasYear,
      updatedMs: item.modifiedTime ? Date.parse(item.modifiedTime) || 0 : 0,
    });
  }

  if (depth < 3 && subFolders.length > 0) {
    const nested = await Promise.all(
      subFolders.map((sf) =>
        collectFindingCandidates(accessToken, sf.id, yearStr, monthIdx, requireYear, depth + 1)
      )
    );
    nested.forEach((arr) => candidates.push(...arr));
  }

  return candidates;
}

function pickBestFindingCandidate(list: FindingCandidate[]): FindingCandidate | null {
  if (list.length === 0) return null;
  const sorted = [...list].sort((a, b) => {
    if (a.isCopy !== b.isCopy) return a.isCopy ? 1 : -1;
    if (a.onlyThisMonth !== b.onlyThisMonth) return a.onlyThisMonth ? -1 : 1;
    if (a.hasYear !== b.hasYear) return a.hasYear ? -1 : 1;
    return b.updatedMs - a.updatedMs;
  });
  return sorted[0];
}

const findingPackCache = new Map<string, { ts: number; data: SrFindingPack }>();

export async function fetchSrFindingPack(
  accessToken: string,
  findingRootId: string,
  year: string,
  monthIdx: number,
  forceRefresh = false
): Promise<SrFindingPack> {
  const rootId = (findingRootId || SR_DEFAULT_FINDING_ROOT_ID).trim();
  const yearStr = String(year || '').trim();
  const cacheKey = `${rootId}|${yearStr}|${monthIdx}`;
  const cached = findingPackCache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() - cached.ts < 300_000) {
    return cached.data;
  }

  let best: FindingCandidate | null = null;
  const rootFolders = await listDriveItems(
    accessToken,
    rootId,
    "mimeType = 'application/vnd.google-apps.folder'"
  );
  const yearFolders = rootFolders.filter(
    (f) => f.name.trim() === yearStr || f.name.includes(yearStr)
  );

  if (yearFolders.length > 0) {
    const foundInYear = await Promise.all(
      yearFolders.map((yf) =>
        collectFindingCandidates(accessToken, yf.id, yearStr, monthIdx, false, 1)
      )
    );
    best = pickBestFindingCandidate(foundInYear.flat());
  }

  if (!best) {
    const fallback = await collectFindingCandidates(accessToken, rootId, yearStr, monthIdx, true, 1);
    best = pickBestFindingCandidate(fallback);
  }

  if (!best) {
    const emptyPack: SrFindingPack = {
      rows: [],
      notes: [
        `File Finding untuk ${SR_MONTH_LABEL[monthIdx] || 'bulan ini'} ${yearStr} tidak ditemukan di folder Finding.`,
      ],
      file: '',
      sheetsRead: [],
    };
    findingPackCache.set(cacheKey, { ts: Date.now(), data: emptyPack });
    return emptyPack;
  }

  const meta = await fetchGoogleJson<SheetMetadataResponse>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      best.id
    )}?fields=sheets.properties.title`,
    accessToken
  );
  const allTitles = (meta.sheets || [])
    .map((s) => s.properties?.title || '')
    .filter(Boolean);

  const preferredTitles = SR_FINDING_SHEETS.map((target) =>
    allTitles.find((t) => t.trim().toUpperCase() === target)
  ).filter((t): t is string => Boolean(t));

  const rows: SrFindingPack['rows'] = [];
  const sheetsRead: string[] = [];
  const notes: string[] = [];

  if (preferredTitles.length > 0) {
    const valsMap = await fetchSheetsValuesBatch(
      accessToken,
      best.id,
      preferredTitles,
      'UNFORMATTED_VALUE'
    );
    for (const title of preferredTitles) {
      const parsed = parseFindingSheetRows(valsMap.get(title) || []);
      if (parsed.ok) {
        rows.push(...parsed.rows);
        sheetsRead.push(title);
      }
    }
  }

  if (sheetsRead.length === 0 && allTitles.length > 0) {
    const fallbackTitles = allTitles.slice(0, 12);
    const valsMap = await fetchSheetsValuesBatch(
      accessToken,
      best.id,
      fallbackTitles,
      'UNFORMATTED_VALUE'
    );
    for (const title of fallbackTitles) {
      const parsed = parseFindingSheetRows(valsMap.get(title) || []);
      if (parsed.ok) {
        rows.push(...parsed.rows);
        sheetsRead.push(title);
      }
    }
  }

  if (sheetsRead.length === 0) {
    notes.push(
      `Sheet Finding (${SR_FINDING_SHEETS.join(' / ')}) dengan kolom STORE & STATUS tidak ditemukan di "${best.name}".`
    );
  }

  const pack: SrFindingPack = {
    rows,
    notes,
    file: best.name,
    sheetsRead,
  };
  findingPackCache.set(cacheKey, { ts: Date.now(), data: pack });
  return pack;
}

const logoCache = new Map<string, string>();

export async function fetchSrLogoDataUri(
  accessToken: string,
  logoFolderId = SR_DEFAULT_LOGO_FOLDER_ID
): Promise<string> {
  const folderId = logoFolderId.trim();
  if (!folderId) return '';
  if (logoCache.has(folderId)) return logoCache.get(folderId) || '';

  try {
    const files = await listDriveItems(accessToken, folderId, "mimeType contains 'image/'");
    if (files.length === 0) return '';
    const picked = files.find((f) => /^logo/i.test(f.name.trim())) || files[0];

    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
        picked.id
      )}?alt=media&supportsAllDrives=true`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (res.status === 401) throw new WorkspaceAuthExpiredError();
    if (!res.ok) return '';

    const blob = await res.blob();
    const dataUri = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => resolve('');
      reader.readAsDataURL(blob);
    });
    if (dataUri) logoCache.set(folderId, dataUri);
    return dataUri;
  } catch (err) {
    if (err instanceof WorkspaceAuthExpiredError) throw err;
    return '';
  }
}

function resolveSheetTitle(available: Map<string, SheetMergeRange[]>, candidates: string[]): string | null {
  for (const c of candidates) {
    if (available.has(c)) return c;
  }
  const upperMap = new Map<string, string>();
  available.forEach((_m, title) => {
    upperMap.set(title.trim().toUpperCase(), title);
  });
  for (const c of candidates) {
    const hit = upperMap.get(c.trim().toUpperCase());
    if (hit) return hit;
  }
  return null;
}

export interface GenerateSrStatementParams {
  store: SrStoreIndexEntry;
  startDay: number;
  endDay: number;
  periodLabel: string;
  mode: SrPeriodMode;
  findingPack?: SrFindingPack | null;
  findingError?: string;
}

export async function generateLiveSrStatement(
  accessToken: string,
  params: GenerateSrStatementParams
): Promise<SrStatementResult> {
  const t0 = performance.now();
  const { store, startDay, endDay, periodLabel, mode, findingPack, findingError } = params;

  try {
    const meta = await fetchGoogleJson<SheetMetadataResponse>(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        store.id
      )}?fields=sheets(properties.title,merges)`,
      accessToken
    );

    const available = new Map<string, SheetMergeRange[]>();
    for (const s of meta.sheets || []) {
      if (s.properties?.title) {
        available.set(s.properties.title, s.merges || []);
      }
    }

    const titleInTito = resolveSheetTitle(available, ['In, TITO']);
    const titleWaste = resolveSheetTitle(available, ['Waste - Management', 'Waste Management']);
    const titleProcess = resolveSheetTitle(available, ['Process - Management', 'Process Management']);
    const titleVariance = resolveSheetTitle(available, ['Variance - Usage', 'Variance Usage']);
    const titlePenyusutan = resolveSheetTitle(available, ['Penyusutan']);
    const titleKitchen = resolveSheetTitle(available, ['Kitchen Supplies - SO']);

    const toFetch = [
      titleInTito,
      titleWaste,
      titleProcess,
      titleVariance,
      titlePenyusutan,
      titleKitchen,
    ].filter((t): t is string => Boolean(t));

    const [rawValuesMap, dispPenMap] = await Promise.all([
      fetchSheetsValuesBatch(accessToken, store.id, toFetch, 'UNFORMATTED_VALUE'),
      titlePenyusutan
        ? fetchSheetsValuesBatch(accessToken, store.id, [titlePenyusutan], 'FORMATTED_VALUE')
        : Promise.resolve(new Map<string, SheetMatrix>()),
    ]);

    const result = runSrStoreAnalysis({
      storeName: store.label,
      startDay,
      endDay,
      periodLabel,
      mode,
      dataInTito: titleInTito ? rawValuesMap.get(titleInTito) || [] : null,
      mergesInTito: titleInTito ? available.get(titleInTito) || [] : [],
      dataWaste: titleWaste ? rawValuesMap.get(titleWaste) || [] : null,
      mergesWaste: titleWaste ? available.get(titleWaste) || [] : [],
      dataProcess: titleProcess ? rawValuesMap.get(titleProcess) || [] : null,
      dataVariance: titleVariance ? rawValuesMap.get(titleVariance) || [] : null,
      dataPenyusutan: titlePenyusutan ? rawValuesMap.get(titlePenyusutan) || [] : null,
      dispPenyusutan: titlePenyusutan ? dispPenMap.get(titlePenyusutan) || [] : null,
      dataKitchen: titleKitchen ? rawValuesMap.get(titleKitchen) || [] : null,
      findingPack: findingPack || null,
      findingError,
    });

    result.elapsedSec = Math.round(((performance.now() - t0) / 1000) * 10) / 10;
    return result;
  } catch (err) {
    if (err instanceof WorkspaceAuthExpiredError) throw err;
    return {
      success: false,
      storeName: store.label,
      error: err instanceof Error ? err.message : 'Gagal membaca spreadsheet store.',
      elapsedSec: Math.round(((performance.now() - t0) / 1000) * 10) / 10,
    };
  }
}
