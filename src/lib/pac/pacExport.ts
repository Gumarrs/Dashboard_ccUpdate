import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  PacDashboardData,
  PacExpenseGroup,
  PacExpenseRow,
  PacMonthResult,
} from './pacConfig';
import { pacDayOf, pacFormatRp, pacPad2, pacTopKet } from './pacEngine';

const RP_FORMAT = '"Rp" #,##0';

export interface PacCardItem {
  no: string;
  title: string;
  fileName: string;
  periode?: string;
  transactionCount: number;
  uniqueItemCount: number;
  totalPengeluaran: number;
  top3Grouped: PacExpenseGroup[];
  top3Transactions: PacExpenseRow[];
  allExpenses: PacExpenseRow[];
}

export interface PacChartBarItem {
  val: number;
  valLabel: string;
  label: string;
  sub: string;
  pct: number;
}

export function getPacExportFileName(data: PacDashboardData, ext: 'xlsx' | 'pdf'): string {
  const clean = (t: string) =>
    String(t)
      .replace(/→/g, 'sd')
      .replace(/[^A-Za-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
  const now = new Date();
  return `PAC_${clean(data.storeName)}_${clean(data.filterLabel)}_${now.getFullYear()}-${pacPad2(
    now.getMonth() + 1
  )}-${pacPad2(now.getDate())}.${ext}`;
}

export function getPacAverageInfo(data: PacDashboardData): {
  label: string;
  value: number;
  sub: string;
} {
  if (data.activeMonthCount > 1) {
    return {
      label: 'Rata-rata / Bulan',
      value: data.avgMonthly,
      sub: `Dari ${data.activeMonthCount} bulan yang bertransaksi`,
    };
  }
  if (data.isAll && data.stores) {
    let total = 0;
    let n = 0;
    data.stores.forEach((s) => {
      const trx = s.result.months.reduce((t, m) => t + m.transactionCount, 0);
      if (trx) {
        total += s.result.grandTotal / trx;
        n += 1;
      }
    });
    return {
      label: 'Total Rata-rata Store',
      value: total,
      sub: `Jumlah rata² per transaksi ${n} store`,
    };
  }
  const trx = data.months.reduce((t, m) => t + m.transactionCount, 0);
  return {
    label: 'Rata-rata / Transaksi',
    value: trx ? data.grandTotal / trx : 0,
    sub: `Dari ${trx} transaksi`,
  };
}

export function getPacGroupMeta(item: PacExpenseGroup): string[] {
  const avg = item.frekuensi > 0 ? item.total / item.frekuensi : 0;
  const days = item.details
    .map((d) => pacDayOf(d.tanggal))
    .filter((d): d is number => d !== null);
  const min = days.length ? Math.min(...days) : 0;
  const max = days.length ? Math.max(...days) : 0;
  const ket = pacTopKet(item.details);
  const meta: string[] = [];
  const bulanCount = new Set(item.details.map((d) => d.bulan).filter(Boolean)).size;
  if (item.frekuensi > 1) meta.push(`rata² ${pacFormatRp(avg)}`);
  if (bulanCount > 1) meta.push(`${bulanCount} bulan`);
  else if (days.length) meta.push(min === max ? `tgl ${min}` : `tgl ${min}–${max}`);
  if (ket) meta.push(ket);
  return meta;
}

export function getPacTxMeta(item: PacExpenseRow): string[] {
  const dy = pacDayOf(item.tanggal);
  const meta: string[] = [];
  meta.push(`tgl ${dy !== null ? dy + (item.bulan ? ` ${item.bulan}` : '') : item.tanggal}`);
  if (item.qty > 1) meta.push(`qty ${item.qty}`);
  if (item.ket && item.ket !== '-') meta.push(item.ket);
  return meta;
}

function styleHeaderRow(row: ExcelJS.Row) {
  row.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF14532D' } };
    c.alignment = { vertical: 'middle' };
  });
}

function addTableSheet(
  wb: ExcelJS.Workbook,
  name: string,
  cols: Array<[string, number, string?]>,
  rows: Array<Array<string | number | null>>
): ExcelJS.Worksheet {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = cols.map((c) => ({
    header: c[0],
    width: c[1],
    style: c[2] ? { numFmt: c[2] } : {},
  }));
  rows.forEach((r) => ws.addRow(r));
  styleHeaderRow(ws.getRow(1));
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  return ws;
}

const sumFormulaCell = (col: string, first: number, last: number, result: number) =>
  last >= first ? { formula: `SUM(${col}${first}:${col}${last})`, result } : 0;

export async function downloadPacExcel(data: PacDashboardData): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const monthKey = (m: PacMonthResult) => (m.monthNum < 99 ? m.monthNum : m.monthLabel);
  const stores =
    data.isAll && data.stores
      ? data.stores.map((s) => ({ name: s.storeName, months: s.result.months }))
      : [{ name: data.storeName, months: data.months }];

  // 1. Ringkasan
  const rs = wb.addWorksheet('Ringkasan');
  rs.columns = [{ width: 24 }, { width: 20 }, { width: 22 }];
  rs.addRow(['PAC - Petty cash Analytics & Control']).font = { bold: true, size: 14 };
  rs.addRow(['Store', data.isAll ? `All Store (${stores.length} store)` : data.storeName]);
  rs.addRow(['Periode', data.filterLabel]);
  rs.addRow(['Diunduh', new Date().toLocaleString('id-ID')]);
  rs.addRow([]);
  styleHeaderRow(rs.addRow(['Bulan', 'Jumlah Transaksi', 'Total Pengeluaran']));
  const first = rs.rowCount + 1;
  data.months.forEach((m) => {
    rs.addRow([m.monthLabel, m.transactionCount, m.totalPengeluaran]).getCell(3).numFmt =
      RP_FORMAT;
  });
  const last = rs.rowCount;
  const tot = rs.addRow([
    'TOTAL',
    sumFormulaCell(
      'B',
      first,
      last,
      data.months.reduce((t, m) => t + m.transactionCount, 0)
    ),
    sumFormulaCell('C', first, last, data.grandTotal),
  ]);
  tot.font = { bold: true };
  tot.getCell(3).numFmt = RP_FORMAT;
  const avg = getPacAverageInfo(data);
  rs.addRow([avg.label, '', avg.value]).getCell(3).numFmt = RP_FORMAT;

  if (data.failedStores && data.failedStores.length) {
    rs.addRow([]);
    rs.addRow(['PERHATIAN: total belum lengkap, store berikut gagal dibaca:']).font = {
      bold: true,
      color: { argb: 'FFB91C1C' },
    };
    data.failedStores.forEach((f) => rs.addRow([f.storeName, f.message]));
  }
  if (data.skippedSheets && data.skippedSheets.length) {
    rs.addRow([]);
    rs.addRow(['Tab dilewati (bulan tidak terdeteksi):']).font = { bold: true };
    data.skippedSheets.forEach((t) => rs.addRow([t]));
  }

  // 2. Matriks Store x Bulan (All Store)
  if (data.isAll) {
    const n = data.months.length;
    const cols: Array<[string, number, string?]> = [
      ['Store', 28],
      ...data.months.map((m): [string, number, string?] => [m.monthLabel, 16, RP_FORMAT]),
      ['Total', 18, RP_FORMAT],
    ];
    const rows = stores.map((s) => [
      s.name,
      ...data.months.map((dm) =>
        s.months
          .filter((m) => monthKey(m) === monthKey(dm))
          .reduce((t, m) => t + m.totalPengeluaran, 0)
      ),
    ]);
    const rowSum = (r: Array<string | number>) =>
      r.slice(1).reduce<number>((t, v) => t + Number(v || 0), 0);
    rows.sort((a, b) => rowSum(b) - rowSum(a));
    const ws = addTableSheet(wb, 'Per Store', cols, rows);
    if (n) {
      const lastMonthCol = ws.getColumn(n + 1).letter;
      rows.forEach((r, i) => {
        ws.getCell(i + 2, n + 2).value = {
          formula: `SUM(B${i + 2}:${lastMonthCol}${i + 2})`,
          result: rowSum(r),
        };
      });
      const foot = ws.addRow(['TOTAL']);
      for (let c = 2; c <= n + 2; c++) {
        const colTotal = c === n + 2 ? data.grandTotal : data.months[c - 2].totalPengeluaran;
        foot.getCell(c).value = sumFormulaCell(
          ws.getColumn(c).letter,
          2,
          rows.length + 1,
          colTotal
        );
      }
      foot.font = { bold: true };
    }
  }

  // 3 & 4. Top 3
  const scopes = data.isAll
    ? [{ name: 'Gabungan', months: data.months }, ...stores]
    : stores;
  const groupRows: Array<Array<string | number>> = [];
  const txRows: Array<Array<string | number>> = [];

  scopes.forEach((s) =>
    s.months.forEach((m) => {
      const share = (v: number) => (m.totalPengeluaran > 0 ? v / m.totalPengeluaran : 0);
      m.top3Grouped.forEach((g, i) =>
        groupRows.push([
          s.name,
          m.monthLabel,
          i + 1,
          g.rincian,
          g.frekuensi,
          g.total,
          share(g.total),
        ])
      );
      m.top3Transactions.forEach((t, i) => {
        const row: Array<string | number> = [
          s.name,
          m.monthLabel,
          i + 1,
          t.tanggal,
          t.rincian,
          t.ket,
          t.qty,
          t.total,
          share(t.total),
        ];
        if (data.isAll) row.push(t.store || s.name);
        txRows.push(row);
      });
    })
  );

  addTableSheet(
    wb,
    'Top 3 Akumulasi',
    [
      ['Cakupan', 26],
      ['Bulan', 14],
      ['Peringkat', 11],
      ['Kelompok Item', 30],
      ['Frekuensi', 11],
      ['Total', 18, RP_FORMAT],
      ['% dari Bulan', 15, '0.0%'],
    ],
    groupRows
  );

  const txCols: Array<[string, number, string?]> = [
    ['Cakupan', 26],
    ['Bulan', 14],
    ['Peringkat', 11],
    ['Tanggal', 14],
    ['Rincian', 36],
    ['Ket', 28],
    ['Qty', 8],
    ['Nominal', 18, RP_FORMAT],
    ['% dari Bulan', 15, '0.0%'],
  ];
  if (data.isAll) txCols.push(['Store Asal', 26]);
  addTableSheet(wb, 'Top 3 Transaksi', txCols, txRows);

  // 5. Semua Transaksi
  const detail: Array<Array<string | number | null>> = [];
  stores.forEach((s) =>
    s.months.forEach((m) => {
      m.allExpenses
        .slice()
        .sort((a, b) => (pacDayOf(a.tanggal) || 99) - (pacDayOf(b.tanggal) || 99))
        .forEach((e) =>
          detail.push([
            s.name,
            m.monthLabel,
            e.tanggal,
            pacDayOf(e.tanggal),
            e.rincian,
            e.kelompok || e.coreName || e.rincian,
            e.ket,
            e.kategori,
            e.qty,
            e.harga,
            e.total,
          ])
        );
    })
  );

  const ws = addTableSheet(
    wb,
    'Transaksi',
    [
      ['Store', 26],
      ['Bulan', 14],
      ['Tanggal', 14],
      ['Hari ke-', 10],
      ['Rincian', 36],
      ['Kelompok', 22],
      ['Ket', 28],
      ['Kategori', 18],
      ['Qty', 8],
      ['Harga', 16, RP_FORMAT],
      ['Nominal', 18, RP_FORMAT],
    ],
    detail
  );

  if (detail.length) {
    const foot = ws.addRow([]);
    foot.getCell(1).value = 'TOTAL (ikut filter)';
    foot.getCell(11).value = {
      formula: `SUBTOTAL(9,K2:K${detail.length + 1})`,
      result: data.grandTotal,
    };
    foot.font = { bold: true };
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: detail.length + 1, column: 11 } };
  }

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = getPacExportFileName(data, 'xlsx');
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

const PDF_COLORS = {
  dark: [15, 40, 33] as [number, number, number],
  green: [22, 128, 70] as [number, number, number],
  bright: [74, 222, 128] as [number, number, number],
  soft: [240, 247, 243] as [number, number, number],
  line: [214, 228, 220] as [number, number, number],
  text: [24, 36, 31] as [number, number, number],
  mute: [100, 120, 111] as [number, number, number],
  amber: [161, 98, 7] as [number, number, number],
  red: [185, 28, 28] as [number, number, number],
  white: [255, 255, 255] as [number, number, number],
  rank: [
    [
      [161, 98, 7] as [number, number, number],
      [254, 243, 199] as [number, number, number],
    ],
    [
      [71, 85, 105] as [number, number, number],
      [226, 232, 240] as [number, number, number],
    ],
    [
      [194, 65, 12] as [number, number, number],
      [255, 237, 213] as [number, number, number],
    ],
  ],
};

export function downloadPacPdf(params: {
  data: PacDashboardData;
  rankMode: 'group' | 'tx';
  cards: PacCardItem[];
  chartTitle: string;
  bars: PacChartBarItem[];
  storeRankingRows: Array<{ name: string; trx: number; total: number }>;
  kpiCards: Array<[string, string, string]>;
}): void {
  const { data, rankMode, cards, chartTitle, bars, storeRankingRows, kpiCards } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const font = 'helvetica';

  const clean = (v: unknown) => {
    const t = String(v == null ? '' : v)
      .replace(/→/g, 's/d')
      .replace(/[–—]/g, '-');
    return t.replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
  };

  const M = 14;
  const W = 210;
  const H = 297;
  const CW = W - M * 2;
  const BOTTOM = H - 16;
  let y = 0;

  const setTxtStyle = (size: number, bold: boolean, color?: [number, number, number]) => {
    doc.setFont(font, bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    const c = color || PDF_COLORS.text;
    doc.setTextColor(c[0], c[1], c[2]);
  };

  const drawText = (t: string | number, x: number, ty: number, opt?: { align?: 'left' | 'center' | 'right' }) => {
    doc.text(clean(t), x, ty, opt);
  };

  const fit = (t: string, w: number) => {
    let s = clean(t);
    if (doc.getTextWidth(s) <= w) return s;
    while (s.length > 1 && doc.getTextWidth(`${s}...`) > w) s = s.slice(0, -1);
    return `${s}...`;
  };

  const box = (
    x: number,
    by: number,
    w: number,
    h: number,
    fill: [number, number, number] | null,
    stroke: [number, number, number] | null,
    r = 1.8
  ) => {
    if (fill) doc.setFillColor(fill[0], fill[1], fill[2]);
    if (stroke) {
      doc.setDrawColor(stroke[0], stroke[1], stroke[2]);
      doc.setLineWidth(0.25);
    }
    doc.roundedRect(x, by, w, h, r, r, fill && stroke ? 'FD' : fill ? 'F' : 'S');
  };

  const need = (h: number) => {
    if (y + h > BOTTOM) {
      doc.addPage();
      y = 16;
      return true;
    }
    return false;
  };

  const heading = (title: string, hint: string, keep = 0) => {
    need(10 + keep);
    box(M, y, 1.4, 5.2, PDF_COLORS.green, null, 0.4);
    setTxtStyle(11.5, true);
    drawText(title, M + 4, y + 4.1);
    if (hint) {
      setTxtStyle(7.5, false, PDF_COLORS.mute);
      drawText(hint, W - M, y + 4, { align: 'right' });
    }
    y += 9;
  };

  // Kop Laporan
  doc.setFillColor(...PDF_COLORS.dark);
  doc.rect(0, 0, W, 34, 'F');
  doc.setFillColor(...PDF_COLORS.bright);
  doc.rect(0, 34, W, 1.2, 'F');
  box(M, 8, 18, 18, [10, 22, 19], PDF_COLORS.green, 2.5);
  setTxtStyle(12, true, PDF_COLORS.bright);
  drawText('PAC', M + 9, 18.8, { align: 'center' });
  setTxtStyle(16, true, PDF_COLORS.white);
  drawText('Petty cash ', M + 23, 15.5);
  const tw = doc.getTextWidth('Petty cash ');
  setTxtStyle(16, true, PDF_COLORS.bright);
  drawText('Analytics & Control', M + 23 + tw, 15.5);
  setTxtStyle(7.4, false, [170, 200, 188]);
  drawText('Monitoring pengeluaran cash store · Top 3 per bulan', M + 23, 21);
  drawText('Cash, Setoran & Selisih Kasir otomatis dikecualikan', M + 23, 25);
  y = 41;

  // Identitas
  const info: Array<[string, string, number]> = [
    ['STORE', data.isAll ? `All Store (${data.stores?.length || 0} store)` : data.storeName, 76],
    ['PERIODE', data.filterLabel, 62],
    ['DIUNDUH', new Date().toLocaleString('id-ID'), 44],
  ];
  let x = M;
  info.forEach((inf) => {
    setTxtStyle(7, false, PDF_COLORS.mute);
    drawText(inf[0], x, y);
    setTxtStyle(9.5, true);
    doc.text(fit(inf[1], inf[2] - 3), x, y + 5);
    x += inf[2];
  });
  y += 10;

  const drawWarn = (
    msg: string,
    color: [number, number, number],
    bg: [number, number, number]
  ) => {
    setTxtStyle(8, true, color);
    const lines = doc.splitTextToSize(clean(msg), CW - 8);
    const h = lines.length * 3.8 + 4;
    need(h + 3);
    box(M, y, CW, h, bg, color);
    doc.text(lines, M + 4, y + 5);
    y += h + 3;
  };

  if (data.failedStores && data.failedStores.length) {
    drawWarn(
      `TOTAL BELUM LENGKAP. Store gagal dibaca: ${data.failedStores
        .map((f) => `${f.storeName} (${f.message})`)
        .join(', ')}`,
      PDF_COLORS.red,
      [254, 242, 242]
    );
  }
  if (data.skippedSheets && data.skippedSheets.length) {
    drawWarn(
      `Tab dilewati karena bulannya tidak terdeteksi: ${data.skippedSheets.join(', ')}`,
      PDF_COLORS.amber,
      [255, 251, 235]
    );
  }

  // KPI Cards
  const kw = (CW - 4) / 2;
  kpiCards.forEach((k, i) => {
    const kx = M + (i % 2) * (kw + 4);
    const ky = y + Math.floor(i / 2) * 23;
    box(kx, ky, kw, 20, i === 0 ? PDF_COLORS.soft : PDF_COLORS.white, i === 0 ? PDF_COLORS.green : PDF_COLORS.line);
    setTxtStyle(7, false, PDF_COLORS.mute);
    drawText(k[0], kx + 4, ky + 5.5);
    setTxtStyle(14, true, i === 0 ? PDF_COLORS.green : PDF_COLORS.text);
    doc.text(fit(k[1], kw - 8), kx + 4, ky + 12.5);
    setTxtStyle(7.5, false, PDF_COLORS.mute);
    doc.text(fit(k[2], kw - 8), kx + 4, ky + 17);
  });
  y += 49;

  // Chart
  if (data.isAll) {
    heading(chartTitle, `${storeRankingRows.length} store · terbesar -> terkecil`, 14);
    const max = Math.max(...storeRankingRows.map((s) => s.total), 1);
    const sum = storeRankingRows.reduce((t, s) => t + s.total, 0);
    autoTable(doc, {
      startY: y,
      margin: { left: M, right: M, top: 16, bottom: 18 },
      theme: 'plain',
      head: [['#', 'Store', '', 'Transaksi', 'Total', 'Porsi']],
      body: storeRankingRows.map((s, i) => [
        i + 1,
        clean(s.name),
        '',
        s.trx,
        pacFormatRp(s.total),
        `${(sum > 0 ? (s.total / sum) * 100 : 0).toFixed(1)}%`,
      ]),
      styles: {
        font,
        fontSize: 7.8,
        cellPadding: 1.8,
        textColor: PDF_COLORS.text,
        valign: 'middle',
        lineColor: PDF_COLORS.line,
        lineWidth: { bottom: 0.2 },
      },
      headStyles: { fillColor: PDF_COLORS.dark, textColor: PDF_COLORS.white, fontStyle: 'bold' },
      columnStyles: {
        0: { cellWidth: 9 },
        1: { cellWidth: 48 },
        3: { cellWidth: 21, halign: 'right' },
        4: { cellWidth: 31, halign: 'right', fontStyle: 'bold' },
        5: { cellWidth: 17, halign: 'right' },
      },
      rowPageBreak: 'avoid',
      didParseCell: (h) => {
        if (h.section === 'head' && h.column.index >= 3) h.cell.styles.halign = 'right';
      },
      didDrawCell: (h) => {
        if (h.section !== 'body' || h.column.index !== 2) return;
        const rowData = storeRankingRows[h.row.index];
        if (!rowData) return;
        const w = ((h.cell.width - 4) * rowData.total) / max;
        if (w > 0) {
          doc.setFillColor(...PDF_COLORS.green);
          doc.rect(h.cell.x + 2, h.cell.y + h.cell.height / 2 - 1.3, w, 2.6, 'F');
        }
      },
    });
    const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY;
    y = (finalY || y + 30) + 8;
  } else {
    heading(chartTitle, '', 52);
    box(M, y, CW, 50, PDF_COLORS.white, PDF_COLORS.line);
    const step = (CW - 8) / Math.max(bars.length, 1);
    const bw = Math.min(step * 0.62, 14);
    const base = y + 39;
    const every = Math.max(1, Math.ceil(5 / step));
    bars.forEach((b, i) => {
      const cx = M + 4 + step * i + step / 2;
      const bh = (29 * b.pct) / 100;
      const fill = b.pct ? PDF_COLORS.green : PDF_COLORS.line;
      doc.setFillColor(fill[0], fill[1], fill[2]);
      doc.rect(cx - bw / 2, base - Math.max(bh, 0.6), bw, Math.max(bh, 0.6), 'F');
      setTxtStyle(6.5, false, PDF_COLORS.mute);
      if (b.valLabel && step >= 11) {
        drawText(b.valLabel, cx, base - Math.max(bh, 0.6) - 1.5, { align: 'center' });
      }
      setTxtStyle(7, true);
      if (i % every === 0) drawText(b.label, cx, base + 4, { align: 'center' });
      setTxtStyle(6, false, PDF_COLORS.green);
      if (b.sub) drawText(b.sub, cx, base + 7.8, { align: 'center' });
    });
    y += 58;
  }

  // Top 3 Cards
  const isGroup = rankMode === 'group';
  const modeLabel = isGroup ? 'Top 3 Akumulasi Item' : 'Top 3 Per Transaksi';
  heading(
    data.isAll ? `${modeLabel} per Store` : modeLabel,
    isGroup ? 'Urut: akumulasi item terbesar' : 'Urut: transaksi tunggal terbesar',
    46
  );

  cards.forEach((m) => {
    const items = isGroup ? m.top3Grouped : m.top3Transactions;
    const h = 15 + Math.max(items.length, 1) * 13;
    need(h);
    box(M, y, CW, h, PDF_COLORS.white, PDF_COLORS.line);
    box(M + 0.3, y + 0.3, CW - 0.6, 12.4, PDF_COLORS.soft, null, 1.6);
    setTxtStyle(9, true, PDF_COLORS.green);
    drawText(m.no, M + 4, y + 6);
    setTxtStyle(11.5, true);
    doc.text(fit(m.title, 118), M + 12, y + 6);
    setTxtStyle(7, false, PDF_COLORS.mute);
    drawText(`${m.transactionCount} transaksi · ${m.uniqueItemCount} kelompok item`, M + 12, y + 10.3);
    drawText('TOTAL', W - M - 4, y + 4.8, { align: 'right' });
    setTxtStyle(11.5, true, PDF_COLORS.amber);
    drawText(pacFormatRp(m.totalPengeluaran), W - M - 4, y + 10.3, { align: 'right' });

    let ry = y + 14.5;
    if (!items.length) {
      setTxtStyle(8, false, PDF_COLORS.mute);
      drawText('Belum ada transaksi pengeluaran di periode ini.', W / 2, ry + 6, { align: 'center' });
    }
    items.forEach((it, i) => {
      const share = m.totalPengeluaran > 0 ? Math.round((it.total / m.totalPengeluaran) * 100) : 0;
      const rankPair = PDF_COLORS.rank[i] || PDF_COLORS.rank[2];
      box(M + 4, ry + 0.8, 7, 7, rankPair[1], null, 1.2);
      setTxtStyle(8.5, true, rankPair[0]);
      drawText(i + 1, M + 7.5, ry + 5.6, { align: 'center' });
      const count = isGroup && 'frekuensi' in it ? `  x${it.frekuensi}` : '';
      setTxtStyle(9.5, true);
      const name = fit(it.rincian, 112);
      doc.text(name, M + 15, ry + 4);
      const nw = doc.getTextWidth(name);
      setTxtStyle(8, false, PDF_COLORS.green);
      if (count) drawText(count, M + 15 + nw, ry + 4);
      setTxtStyle(7, false, PDF_COLORS.mute);
      const metaText = isGroup
        ? getPacGroupMeta(it as PacExpenseGroup).join(' · ')
        : getPacTxMeta(it as PacExpenseRow).join(' · ');
      doc.text(fit(metaText, 124), M + 15, ry + 8.2);
      setTxtStyle(9.5, true);
      drawText(pacFormatRp(it.total), W - M - 4, ry + 4, { align: 'right' });
      setTxtStyle(7, false, PDF_COLORS.mute);
      drawText(`${share}% dari total`, W - M - 4, ry + 8.2, { align: 'right' });
      doc.setFillColor(...PDF_COLORS.line);
      doc.rect(M + 15, ry + 9.8, CW - 19, 0.9, 'F');
      doc.setFillColor(...PDF_COLORS.green);
      doc.rect(
        M + 15,
        ry + 9.8,
        ((CW - 19) * Math.min(Math.max(share, 2), 100)) / 100,
        0.9,
        'F'
      );
      ry += 13;
    });

    y += h + 5;
  });

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...PDF_COLORS.line);
    doc.setLineWidth(0.25);
    doc.line(M, H - 11, W - M, H - 11);
    setTxtStyle(7, false, PDF_COLORS.mute);
    drawText(`PAC — Petty cash Analytics & Control · ${data.storeName}`, M, H - 7);
    drawText(`Halaman ${p} / ${pages}`, W - M, H - 7, { align: 'right' });
  }

  doc.save(getPacExportFileName(data, 'pdf'));
}
