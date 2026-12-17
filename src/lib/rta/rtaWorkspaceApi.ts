import { WorkspaceAuthExpiredError } from '../car/googleWorkspaceApi';
import {
  RTA_DEFAULT_SHEET_ID,
  RTA_DEFAULT_SHEET_NAME,
  RTA_HEADER_ROW,
  type RtaDataset,
} from './rtaConfig';
import {
  extractSpreadsheetIdFromInput,
  formatNowJakarta,
  normalizeRtaRows,
} from './rtaEngine';

function escapeSheetRange(title: string): string {
  return `'${title.replace(/'/g, "''")}'`;
}

export async function fetchRtaData(
  accessToken: string,
  sheetIdOrUrl = RTA_DEFAULT_SHEET_ID,
  sheetName = RTA_DEFAULT_SHEET_NAME
): Promise<RtaDataset> {
  const spreadsheetId = extractSpreadsheetIdFromInput(sheetIdOrUrl);
  const tabName = sheetName.trim() || RTA_DEFAULT_SHEET_NAME;
  const startRow = RTA_HEADER_ROW + 1;
  const range = `${escapeSheetRange(tabName)}!A${startRow}:Z`;

  const params = new URLSearchParams({
    valueRenderOption: 'UNFORMATTED_VALUE',
    dateTimeRenderOption: 'SERIAL_NUMBER',
  });

  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values/${encodeURIComponent(range)}?${params.toString()}`;

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (res.status === 401) {
    throw new WorkspaceAuthExpiredError();
  }

  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const apiMsg =
      body?.error?.message || `Gagal membaca sheet "${tabName}" (HTTP ${res.status}).`;
    throw new Error(apiMsg);
  }

  const values = Array.isArray(body?.values) ? body.values : [];
  const rows = normalizeRtaRows(values);
  return {
    rows,
    updatedAt: formatNowJakarta(),
  };
}

export interface DriveImageResult {
  ok: boolean;
  objectUrl?: string;
  error?: string;
}

const imageCache = new Map<string, DriveImageResult>();
const pendingRequests = new Map<string, Promise<DriveImageResult>>();

interface DriveFileMeta {
  id?: string;
  name?: string;
  mimeType?: string;
  size?: string;
}

export async function fetchRtaDriveImage(
  accessToken: string,
  fileId: string
): Promise<DriveImageResult> {
  const cached = imageCache.get(fileId);
  if (cached) return cached;

  const inflight = pendingRequests.get(fileId);
  if (inflight) return inflight;

  const promise = (async (): Promise<DriveImageResult> => {
    try {
      const metaRes = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
          fileId
        )}?fields=id,name,mimeType,size&supportsAllDrives=true`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );

      if (metaRes.status === 401) {
        throw new WorkspaceAuthExpiredError();
      }

      if (!metaRes.ok) {
        const errBody = await metaRes.json().catch(() => ({}));
        const result: DriveImageResult = {
          ok: false,
          error: errBody?.error?.message || `HTTP ${metaRes.status}`,
        };
        imageCache.set(fileId, result);
        return result;
      }

      const meta = (await metaRes.json()) as DriveFileMeta;
      const mime = meta.mimeType || '';
      if (!mime.startsWith('image/')) {
        const result: DriveImageResult = {
          ok: false,
          error: `Bukan file gambar (${mime || 'tidak diketahui'})`,
        };
        imageCache.set(fileId, result);
        return result;
      }

      const sizeBytes = Number(meta.size || '0');
      if (sizeBytes > 10 * 1024 * 1024) {
        const result: DriveImageResult = {
          ok: false,
          error: 'File terlalu besar (>10 MB)',
        };
        imageCache.set(fileId, result);
        return result;
      }

      const mediaRes = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
          fileId
        )}?alt=media&supportsAllDrives=true`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );

      if (mediaRes.status === 401) {
        throw new WorkspaceAuthExpiredError();
      }

      if (!mediaRes.ok) {
        const result: DriveImageResult = {
          ok: false,
          error: `Gagal mengunduh gambar (HTTP ${mediaRes.status})`,
        };
        imageCache.set(fileId, result);
        return result;
      }

      const blob = await mediaRes.blob();
      const objectUrl = URL.createObjectURL(blob);
      const result: DriveImageResult = { ok: true, objectUrl };
      imageCache.set(fileId, result);
      return result;
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) {
        throw err;
      }
      const result: DriveImageResult = {
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal memuat gambar',
      };
      return result;
    } finally {
      pendingRequests.delete(fileId);
    }
  })();

  pendingRequests.set(fileId, promise);
  return promise;
}
