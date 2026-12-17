import { WorkspaceAuthExpiredError } from '../car/googleWorkspaceApi';
import {
  PAC_DEFAULT_FOLDER_ID,
  type PacFilterInput,
  type PacStoreAnalysisResult,
  type PacStoreItem,
} from './pacConfig';
import {
  analyzeStoreSheets,
  normalizePacFilter,
  shouldSkipSheetPrecheck,
  type PacRawSheetPayload,
} from './pacEngine';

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

interface DriveListResponse {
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

const storeListCache = new Map<string, { ts: number; data: PacStoreItem[] }>();
const CACHE_TTL_MS = 900_000; // 15 minutes

export async function fetchPacStoreList(
  accessToken: string,
  folderId = PAC_DEFAULT_FOLDER_ID,
  forceRefresh = false
): Promise<PacStoreItem[]> {
  const cleanFolder = folderId.trim() || PAC_DEFAULT_FOLDER_ID;
  const cached = storeListCache.get(cleanFolder);
  if (!forceRefresh && cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.data;
  }

  const stores: PacStoreItem[] = [];
  let pageToken = '';

  do {
    const q = `'${cleanFolder}' in parents and trashed = false and (mimeType = 'application/vnd.google-apps.spreadsheet' or mimeType = 'application/vnd.google-apps.shortcut')`;
    const params = new URLSearchParams({
      q,
      fields: 'nextPageToken,files(id,name,mimeType,shortcutDetails)',
      pageSize: '200',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    });
    if (pageToken) params.set('pageToken', pageToken);

    const data = await fetchGoogleJson<DriveListResponse>(
      `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
      accessToken
    );

    for (const f of data.files || []) {
      let id = f.id;
      let mime = f.mimeType;
      if (mime === 'application/vnd.google-apps.shortcut') {
        if (!f.shortcutDetails?.targetId) continue;
        id = f.shortcutDetails.targetId;
        mime = f.shortcutDetails.targetMimeType || '';
      }
      if (mime !== 'application/vnd.google-apps.spreadsheet') continue;

      const rawName = f.name || '';
      const storeName = rawName
        .replace(/^\d+\.\s*/i, '')
        .replace(/^LAPORAN\s+CASH\s*(JA)?\s*[-–:]\s*/i, '')
        .trim();

      stores.push({
        id,
        storeName: storeName || rawName,
        originalFileName: rawName,
      });
    }

    pageToken = data.nextPageToken || '';
  } while (pageToken);

  stores.sort((a, b) => a.storeName.localeCompare(b.storeName));
  storeListCache.set(cleanFolder, { ts: Date.now(), data: stores });
  return stores;
}

interface SheetsMetaResponse {
  properties?: { title?: string };
  sheets?: Array<{
    properties?: {
      title?: string;
      hidden?: boolean;
    };
  }>;
}

interface SheetsColor {
  red?: number;
  green?: number;
  blue?: number;
}

interface SheetsCellData {
  formattedValue?: string;
  effectiveValue?: {
    numberValue?: number;
    stringValue?: string;
    boolValue?: boolean;
  };
  effectiveFormat?: {
    backgroundColor?: SheetsColor;
  };
}

interface SheetsGridResponse {
  sheets?: Array<{
    properties?: { title?: string };
    data?: Array<{
      rowData?: Array<{
        values?: SheetsCellData[];
      }>;
    }>;
  }>;
}

function escapeSheetTitle(title: string): string {
  return `'${title.replace(/'/g, "''")}'`;
}

function colorToHex(c?: SheetsColor): string {
  if (!c || (c.red === undefined && c.green === undefined && c.blue === undefined)) {
    return '#ffffff';
  }
  const toByte = (v?: number) => {
    const n = Math.max(0, Math.min(255, Math.round((v ?? 0) * 255)));
    return n.toString(16).padStart(2, '0');
  };
  return `#${toByte(c.red)}${toByte(c.green)}${toByte(c.blue)}`;
}

function extractRawVal(cell?: SheetsCellData): string | number | boolean | null {
  const ev = cell?.effectiveValue;
  if (!ev) return null;
  if (ev.numberValue !== undefined) return ev.numberValue;
  if (ev.stringValue !== undefined) return ev.stringValue;
  if (ev.boolValue !== undefined) return ev.boolValue;
  return null;
}

export async function fetchAndAnalyzePacStore(
  accessToken: string,
  fileId: string,
  filterInput?: PacFilterInput | null
): Promise<PacStoreAnalysisResult> {
  const flt = normalizePacFilter(filterInput);

  const meta = await fetchGoogleJson<SheetsMetaResponse>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      fileId
    )}?fields=properties.title,sheets(properties(title,hidden))`,
    accessToken
  );

  const fileName = meta.properties?.title || fileId;
  const candidateTitles = (meta.sheets || [])
    .filter((s) => !s.properties?.hidden && s.properties?.title)
    .map((s) => s.properties!.title!)
    .filter((title) => !shouldSkipSheetPrecheck(title, flt));

  if (candidateTitles.length === 0) {
    return analyzeStoreSheets(fileName, [], filterInput);
  }

  // Fetch sheet grid data in chunks of 6 tabs to stay well within URL & response limits
  const payloads: PacRawSheetPayload[] = [];
  const CHUNK_SIZE = 6;

  for (let i = 0; i < candidateTitles.length; i += CHUNK_SIZE) {
    const chunk = candidateTitles.slice(i, i + CHUNK_SIZE);
    const params = new URLSearchParams({
      includeGridData: 'true',
      fields:
        'sheets(properties.title,data.rowData.values(formattedValue,effectiveValue,effectiveFormat.backgroundColor))',
    });
    chunk.forEach((title) => params.append('ranges', `${escapeSheetTitle(title)}!A:L`));

    const gridRes = await fetchGoogleJson<SheetsGridResponse>(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        fileId
      )}?${params.toString()}`,
      accessToken
    );

    for (const sheet of gridRes.sheets || []) {
      const sheetName = sheet.properties?.title || '';
      const rowData = sheet.data?.[0]?.rowData || [];
      const displayValues: string[][] = [];
      const rawValues: Array<Array<string | number | boolean | null>> = [];
      const bgColors: string[][] = [];

      for (const row of rowData) {
        const vals = row.values || [];
        const dispRow: string[] = [];
        const valRow: Array<string | number | boolean | null> = [];
        const bgRow: string[] = [];

        for (let col = 0; col < 12; col++) {
          const cell = vals[col];
          dispRow.push(cell?.formattedValue ?? '');
          valRow.push(extractRawVal(cell));
          bgRow.push(colorToHex(cell?.effectiveFormat?.backgroundColor));
        }

        displayValues.push(dispRow);
        rawValues.push(valRow);
        bgColors.push(bgRow);
      }

      payloads.push({
        sheetName,
        displayValues,
        rawValues,
        bgColors,
      });
    }
  }

  return analyzeStoreSheets(fileName, payloads, filterInput);
}
