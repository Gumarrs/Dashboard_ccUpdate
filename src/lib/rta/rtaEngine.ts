import {
  RTA_COL,
  RTA_HEADER_ROW,
  RTA_MONTH_NAMES,
  type RtaJenis,
  type RtaRow,
  type RtaStatus,
} from './rtaConfig';

type CellVal = string | number | boolean | null | undefined;

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function formatSerialDate(serial: number, withTime: boolean): string {
  // Google Sheets serial date epoch: 1899-12-30 (wall-clock time in sheet TZ)
  const utcMs = Math.round((serial - 25569) * 86400 * 1000);
  const d = new Date(utcMs);
  if (Number.isNaN(d.getTime())) return '';
  const yyyy = d.getUTCFullYear();
  const mm = pad2(d.getUTCMonth() + 1);
  const dd = pad2(d.getUTCDate());
  if (!withTime) return `${yyyy}-${mm}-${dd}`;
  const hh = pad2(d.getUTCHours());
  const mi = pad2(d.getUTCMinutes());
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}`;
}

function txt(v: CellVal): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') {
    return String(v);
  }
  return String(v).trim();
}

function fmtDateCell(v: CellVal, withTime: boolean): string {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'number' && Number.isFinite(v)) {
    return formatSerialDate(v, withTime);
  }
  const s = String(v).trim();
  if (!s) return '';

  // Normalize common DD/MM/YYYY [HH:mm[:ss]] or YYYY-MM-DD strings
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:\s+(\d{1,2}):(\d{2})(?::\d{2})?)?$/);
  if (dmy) {
    const dd = pad2(Number(dmy[1]));
    const mm = pad2(Number(dmy[2]));
    const yyyy = dmy[3];
    if (withTime && dmy[4] !== undefined && dmy[5] !== undefined) {
      return `${yyyy}-${mm}-${dd} ${pad2(Number(dmy[4]))}:${dmy[5]}`;
    }
    return `${yyyy}-${mm}-${dd}`;
  }

  const ymd = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2}))?/);
  if (ymd) {
    if (withTime && ymd[4] !== undefined && ymd[5] !== undefined) {
      return `${ymd[1]}-${ymd[2]}-${ymd[3]} ${ymd[4]}:${ymd[5]}`;
    }
    return `${ymd[1]}-${ymd[2]}-${ymd[3]}`;
  }

  return s;
}

function isTrue(v: CellVal): boolean {
  if (v === true) return true;
  if (v === false || v === null || v === undefined) return false;
  return String(v).trim().toUpperCase() === 'TRUE';
}

export function extractDriveFileIds(v: CellVal): string[] {
  const s = txt(v);
  if (!s) return [];
  const out: string[] = [];
  const re = /(?:id=|\/d\/)([-\w]{20,})/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s)) !== null) {
    if (out.indexOf(m[1]) === -1) out.push(m[1]);
  }
  return out;
}

function uniq(arr: string[]): string[] {
  const out: string[] = [];
  for (const item of arr) {
    if (out.indexOf(item) === -1) out.push(item);
  }
  return out;
}

export function formatNowJakarta(): string {
  try {
    const now = new Date();
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
    return `${get('day')} ${get('month')} ${get('year')} ${get('hour')}:${get('minute')}`;
  } catch {
    return new Date().toLocaleString('id-ID');
  }
}

export function normalizeRtaRows(matrix: CellVal[][]): RtaRow[] {
  const startRow = RTA_HEADER_ROW + 1;
  const rows: RtaRow[] = [];

  matrix.forEach((r, i) => {
    const g = (k: keyof typeof RTA_COL): CellVal => r[RTA_COL[k]];

    const outlet = txt(g('outlet'));
    const buahR = txt(g('buahRetur'));
    const buahI = txt(g('buahIssue'));
    const ts = g('timestamp');
    if (!ts && !outlet && !buahR && !buahI) return;

    const hasIssue = !!(txt(g('kategoriIssue')) || txt(g('deskripsi')) || txt(g('buktiIssue')));
    const hasRetur = !!(
      buahR ||
      txt(g('qty')) ||
      txt(g('alasanRetur')) ||
      txt(g('buktiRetur')) ||
      txt(g('fotoRetur'))
    );

    let jenis: RtaJenis = 'Retur';
    if (hasIssue && hasRetur) jenis = 'Retur + Issue';
    else if (hasIssue) jenis = 'Issue Kualitas';

    const approved = isTrue(g('approval'));
    const followUp = txt(g('followUp'));
    let status: RtaStatus = 'Belum Follow Up';
    if (approved) status = 'Approved';
    else if (followUp) status = 'Menunggu Approval';

    const fotoIds = extractDriveFileIds(g('fotoRetur'));
    const buktiReturIds = extractDriveFileIds(g('buktiRetur'));
    const buktiIssueIds = extractDriveFileIds(g('buktiIssue'));

    const poVal = g('poRetur') !== undefined && g('poRetur') !== '' ? g('poRetur') : g('poIssue');
    const datangVal =
      g('datangRetur') !== undefined && g('datangRetur') !== ''
        ? g('datangRetur')
        : g('datangIssue');

    rows.push({
      row: startRow + i,
      timestamp: fmtDateCell(ts, true),
      area: txt(g('area')),
      kategori: txt(g('kategori')),
      outlet,
      jenis,
      pic: txt(g('picRetur')) || txt(g('picIssue')),
      jabatan: txt(g('jabatanRetur')) || txt(g('jabatanIssue')),
      tglPO: fmtDateCell(poVal, false),
      tglDatang: fmtDateCell(datangVal, false),
      item: buahR || buahI,
      qtySebelumnya: txt(g('qtySebelumnya')),
      qty: txt(g('qty')),
      alasanDetail: txt(g('alasanDetail')),
      alasanRetur: txt(g('alasanRetur')),
      kategoriIssue: txt(g('kategoriIssue')),
      deskripsi: txt(g('deskripsi')),
      followUp,
      approved,
      status,
      progress: txt(g('progress')),
      images: uniq([...fotoIds, ...buktiReturIds, ...buktiIssueIds]),
      fotoIds,
      buktiReturIds,
      buktiIssueIds,
    });
  });

  return rows;
}

export function formatRtaDisplayDate(s: string): string {
  if (!s) return '-';
  const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})(.*)$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}${m[4]}` : s;
}

export function formatRtaMonthLabel(ym: string): string {
  const parts = ym.split('-');
  const idx = Number(parts[1]) - 1;
  return `${RTA_MONTH_NAMES[idx] || parts[1]} ${parts[0]}`;
}

export function computeRtaAgeDays(timestamp: string): number | null {
  if (!timestamp) return null;
  const d = new Date(String(timestamp).replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return null;
  return Math.floor((Date.now() - d.getTime()) / 86_400_000);
}

export function extractSpreadsheetIdFromInput(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match) return match[1];
  return trimmed;
}
