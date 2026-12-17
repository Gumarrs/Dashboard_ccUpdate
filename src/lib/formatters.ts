import {
  COST_CATEGORIES,
  DELIVERY_NOTE_STATUSES,
  normalizeEnum,
  type DeliveryNoteInput,
} from '../types/costControl';

export function formatIDR(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(safe);
}

export function formatCompactIDR(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (abs >= 1_000_000_000) {
    return `${sign}Rp ${(abs / 1_000_000_000).toFixed(2)} M`;
  }
  if (abs >= 1_000_000) {
    return `${sign}Rp ${(abs / 1_000_000).toFixed(1)} Jt`;
  }
  if (abs >= 1_000) {
    return `${sign}Rp ${(abs / 1_000).toFixed(0)} Rb`;
  }
  return formatIDR(amount);
}

export function formatNumber(val: number): string {
  return new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(
    Number.isFinite(val) ? val : 0
  );
}

export function formatPercent(val: number): string {
  if (!Number.isFinite(val)) return '0,0%';
  return `${val >= 0 ? '+' : ''}${val.toFixed(1).replace('.', ',')}%`;
}

export function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export function exportToCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const escapeCell = (cell: string | number) => {
    const str = String(cell ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvLines = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))];
  const blob = new Blob([`\uFEFF${csvLines.join('\n')}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if ((ch === ',' || ch === ';') && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function parseDeliveryNotesCsv(
  csvText: string,
  defaultAnalyst: string
): DeliveryNoteInput[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const headerCells = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const findCol = (aliases: string[], fallbackIndex: number) => {
    const idx = headerCells.findIndex((h) => aliases.some((a) => h.includes(a)));
    return idx >= 0 ? idx : fallbackIndex;
  };

  const colSj = findCol(['sj', 'surat jalan'], 0);
  const colPo = findCol(['po number', 'no po', 'nomor po', 'po'], 1);
  const colDate = findCol(['tanggal sj', 'tgl sj', 'date'], 2);
  const colPoDate = findCol(['tanggal po', 'tgl po', 'podate'], 3);
  const colVendor = findCol(['vendor', 'supplier'], 4);
  const colProject = findCol(['proyek', 'project', 'site'], 5);
  const colItem = findCol(['item', 'barang', 'material'], 6);
  const colCat = findCol(['kategori', 'category'], 7);
  const colUnit = findCol(['satuan', 'unit'], 8);
  const colPoQty = findCol(['qty po', 'poqty'], 9);
  const colSjQty = findCol(['qty sj', 'sjqty'], 10);
  const colPoPrice = findCol(['harga po', 'poprice', 'po unit'], 11);
  const colSjPrice = findCol(['harga sj', 'sjprice', 'sj unit'], 12);
  const colAnalyst = findCol(['analyst', 'analis', 'pemeriksa'], 13);
  const colStatus = findCol(['status'], 14);
  const colNotes = findCol(['catatan', 'notes'], 15);

  const today = todayISO();
  const parsed: DeliveryNoteInput[] = [];

  for (let i = 1; i < lines.length && parsed.length < 50; i += 1) {
    const cells = splitCsvLine(lines[i]);
    if (cells.length < 4) continue;
    const toNum = (idx: number) => {
      const raw = (cells[idx] || '').replace(/[^0-9.-]/g, '');
      const n = Number(raw);
      return Number.isFinite(n) && n >= 0 ? n : 0;
    };

    const poQty = toNum(colPoQty);
    const sjQty = toNum(colSjQty);
    const poUnitPrice = toNum(colPoPrice);
    const sjUnitPrice = toNum(colSjPrice);
    const computedVariance = sjQty * sjUnitPrice - poQty * poUnitPrice;

    parsed.push({
      sjNumber: cells[colSj] || `SJ-IMP-${i}`,
      poNumber: cells[colPo] || `PO-IMP-${i}`,
      date: cells[colDate] || today,
      poDate: cells[colPoDate] || cells[colDate] || today,
      vendor: cells[colVendor] || 'Vendor Tanpa Nama',
      project: cells[colProject] || 'Proyek Umum',
      itemName: cells[colItem] || 'Item Pengiriman',
      category: normalizeEnum(cells[colCat], COST_CATEGORIES, 'Material'),
      unit: cells[colUnit] || 'Unit',
      poQty,
      sjQty,
      poUnitPrice,
      sjUnitPrice,
      analystName: cells[colAnalyst] || defaultAnalyst || 'Tim Cost Control',
      status: normalizeEnum(
        cells[colStatus],
        DELIVERY_NOTE_STATUSES,
        Math.abs(computedVariance) > 0 || sjQty !== poQty ? 'Anomali' : 'Perlu Cek'
      ),
      notes: cells[colNotes] || '',
    });
  }

  return parsed;
}
