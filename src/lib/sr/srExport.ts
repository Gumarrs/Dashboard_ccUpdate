import { jsPDF } from 'jspdf';
import autoTable, { type RowInput } from 'jspdf-autotable';
import type { SrFilters, SrPenyusutanItem, SrStatementResult, SrVarianceItem } from './srConfig';
import { srFormatRupiah } from './srEngine';

const C_NAVY = '#1e3a8a';
const C_INK = '#111827';
const C_LINE = '#94a3b8';
const C_RED = '#dc2626';
const C_HEAD_GRAY = '#788291';
const C_SUB = '#334155';
const C_WARN = '#c2410c';

const RGB_NAVY: [number, number, number] = [30, 58, 138];
const RGB_INK: [number, number, number] = [17, 24, 39];
const RGB_LINE: [number, number, number] = [148, 163, 184];
const RGB_RED: [number, number, number] = [220, 38, 38];
const RGB_HEAD_GRAY: [number, number, number] = [120, 130, 145];
const RGB_SUB: [number, number, number] = [51, 65, 85];
const RGB_WARN: [number, number, number] = [194, 65, 12];

const RULE66 = '==================================================================';
const TITLE_RE = /^STATEMENT COST CONTROL - (WEEKLY|MONTHLY) EVALUATION REPORT$/i;
const MONO_FONT = "'Courier New',Courier,Consolas,'Roboto Mono',monospace";

function escHtml(s: string | number | null | undefined): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sanitizeFilename(s: string): string {
  return String(s || '')
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getSrExportBaseName(
  results: SrStatementResult[],
  fallbackPeriod: string
): string {
  const ok = results.filter((r) => r.success && r.meta);
  if (ok.length === 1 && ok[0].meta) {
    return sanitizeFilename(
      `Statement Report - ${ok[0].meta.storeName} - ${ok[0].meta.periodLabel}`
    );
  }
  const period = ok[0]?.meta?.periodLabel || fallbackPeriod || 'Periode';
  return sanitizeFilename(`Statement Report - Semua Store (${results.length}) - ${period}`);
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadSrTxt(text: string, baseName: string) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  triggerBlobDownload(blob, `${baseName}.txt`);
}

// ============================================================================
// WORD (.doc) EXPORT — matching the exact PDF / reference design
// ============================================================================

function formatWordLossCell(item: SrVarianceItem | SrPenyusutanItem): string {
  if (!item.priceFound) {
    return `<span style="color:${C_WARN};font-size:8pt;">Harga COGS tidak ditemukan</span>`;
  }
  if (item.uomWarning) {
    return `<span style="color:${C_WARN};font-size:8pt;">Cek ${escHtml(item.uomWarning)} (@ ${escHtml(item.priceLabel)})</span>`;
  }
  return (
    `<b style="color:${C_RED};white-space:nowrap;">${escHtml(srFormatRupiah(item.totalLossRp))}</b>` +
    `<br/><span style="font-size:7.5pt;color:${C_SUB};white-space:nowrap;">@ ${escHtml(item.priceLabel)}</span>`
  );
}

function formatStatementLinesToWordHtml(blockText: string): string {
  const lines = blockText.split(/\r?\n/).map((l) => l.replace(/\s+$/, ''));
  const out: string[] = [];
  const CH = 5.4;
  let inRec = false;

  const isRule = (l: string) => /^[=-]{10,}$/.test(l.trim());

  const monoLine = (s: string, color?: string, bold?: boolean, size?: number) => {
    const t = escHtml(s).replace(/ /g, '&nbsp;') || '&nbsp;';
    return `<p style="margin:0;padding:0;font-family:${MONO_FONT};font-size:${size || 9}pt;line-height:1.45;white-space:pre;${bold ? 'font-weight:bold;' : ''}${color ? `color:${color};` : ''}">${t}</p>`;
  };

  const hangRow = (
    lead: number,
    marker: string,
    txt: string,
    opts?: { bold?: boolean; color?: string; mcolor?: string; margin?: string; align?: string }
  ) => {
    const mw = marker ? (marker.length + 1) * CH : 0;
    const st = `font-family:${MONO_FONT};font-size:9pt;line-height:1.45;padding:0;vertical-align:top;`;
    return (
      `<table style="width:100%;border-collapse:collapse;margin:${opts?.margin || '0 0 3px 0'};"><tr>` +
      (lead > 0 ? `<td style="width:${(lead * CH).toFixed(1)}pt;${st}"></td>` : '') +
      (marker
        ? `<td style="width:${mw.toFixed(1)}pt;${st}color:${opts?.mcolor || C_NAVY};${opts?.bold ? 'font-weight:bold;' : ''}">${escHtml(marker)}</td>`
        : '') +
      `<td style="${st}text-align:${opts?.align || 'justify'};${opts?.bold ? 'font-weight:bold;' : ''}color:${opts?.color || C_INK};">${escHtml(txt)}</td>` +
      `</tr></table>`
    );
  };

  for (const line of lines) {
    const trimmed = line.trim();
    const indent = line.length - line.replace(/^\s+/, '').length;
    let m: RegExpMatchArray | null;

    if (trimmed === '') {
      out.push(monoLine(''));
      continue;
    }
    if (isRule(line)) {
      out.push(monoLine(trimmed, trimmed.charAt(0) === '=' ? C_NAVY : C_LINE));
    } else if (TITLE_RE.test(trimmed)) {
      inRec = false;
      out.push(monoLine(trimmed, C_NAVY, true, 10.5));
    } else if (/^[IVX]+\.\s/.test(trimmed) && indent === 0) {
      inRec = /REKOMENDASI/i.test(trimmed);
      out.push(
        `<p style="margin:14px 0 6px 0;padding:0 0 3px 0;border-bottom:1px dashed ${C_LINE};font-family:${MONO_FONT};font-size:10pt;line-height:1.45;font-weight:bold;color:${C_NAVY};">${escHtml(trimmed)}</p>`
      );
    } else if (/^===\s*STORE:/.test(trimmed)) {
      out.push(monoLine(trimmed, C_NAVY, true, 9.5));
    } else if ((m = trimmed.match(/^(STORE|PERIODE AUDIT|STATUS FINDING|CAKUPAN LAPORAN)\s*:\s*(.*)$/i))) {
      const st = `font-family:${MONO_FONT};font-size:9pt;line-height:1.45;padding:0;vertical-align:top;`;
      out.push(
        `<table style="width:100%;border-collapse:collapse;margin:0;"><tr>` +
          `<td style="width:${(16 * CH).toFixed(1)}pt;${st}font-weight:bold;color:${C_NAVY};">${escHtml(m[1])}</td>` +
          `<td style="width:${(2 * CH).toFixed(1)}pt;${st}color:${C_NAVY};">:</td>` +
          `<td style="${st}text-align:left;color:${C_INK};">${escHtml(m[2])}</td>` +
          `</tr></table>`
      );
    } else if (indent === 0 && !inRec && trimmed.length < 160 && (m = trimmed.match(/^(\d+\.)\s+(.*)$/))) {
      out.push(
        hangRow(0, m[1], m[2], { bold: true, color: C_INK, mcolor: C_INK, margin: '9px 0 3px 0' })
      );
    } else if (!inRec && (m = trimmed.match(/^(\d+\.\d+)\s+(.*)$/))) {
      out.push(
        hangRow(indent, m[1], m[2], {
          bold: true,
          color: C_NAVY,
          mcolor: C_NAVY,
          margin: '5px 0 3px 0',
        })
      );
    } else if ((m = trimmed.match(/^([-\u2022])\s+(.*)$/))) {
      out.push(hangRow(indent, m[1], m[2]));
    } else if (inRec && (m = trimmed.match(/^(\d+\.)\s+(.*)$/))) {
      out.push(hangRow(indent, m[1], m[2], { margin: '0 0 4px 0' }));
    } else {
      out.push(hangRow(indent, '', trimmed, { margin: '0 0 3px 0' }));
    }
  }

  return out.join('\n');
}

function buildWordLampiranHtml(res: SrStatementResult, filters: SrFilters): string {
  if (!res.success || !res.details) return '';
  const parts: string[] = [];
  const showVar = filters.variance && res.details.variance.length > 0;
  const showPen = filters.penyusutan && res.details.penyusutan.length > 0;

  const heading = (title: string) =>
    `<br clear="all" style="page-break-before:always" />` +
    `<p style="margin:0;padding:0;font-family:${MONO_FONT};font-size:9pt;color:${C_NAVY};white-space:pre;">${RULE66}</p>` +
    `<p style="margin:2px 0;padding:0;font-family:${MONO_FONT};font-size:10pt;font-weight:bold;color:${C_NAVY};">${escHtml(title)}</p>` +
    `<p style="margin:0 0 10px 0;padding:0;font-family:${MONO_FONT};font-size:9pt;color:${C_NAVY};white-space:pre;">${RULE66}</p>`;

  if (showVar) {
    const rows = res.details.variance
      .map(
        (x) => `<tr>
          <td>${escHtml(x.category || '-')}</td>
          <td><b>${escHtml(x.item)}</b></td>
          <td class="tc freq">${x.redDays.length}x</td>
          <td>Tgl ${escHtml(x.redDays.join(', '))}</td>
          <td class="tr">${x.totalVariance.toFixed(2)} ${escHtml(x.uom)}</td>
          <td class="tr">${formatWordLossCell(x)}</td>
        </tr>`
      )
      .join('');

    const vt = res.details.varianceTotals;
    parts.push(
      heading('LAMPIRAN A. RINCIAN VARIANCE USAGE (ESTIMASI KERUGIAN)') +
        `<table class="data-tbl">
          <thead>
            <tr>
              <th>KATEGORI</th>
              <th>ITEM</th>
              <th>FREKUENSI TEMUAN</th>
              <th>TANGGAL TERJADI</th>
              <th>AKUMULASI VARIANCE</th>
              <th>TOTAL KERUGIAN (RP)</th>
            </tr>
          </thead>
          <tbody>
            ${rows}
            <tr class="total-row">
              <td colspan="5">
                <b style="color:${C_NAVY};">TOTAL ESTIMASI KERUGIAN VARIANCE USAGE</b><br/>
                <span style="color:${C_NAVY};font-size:8pt;">(Lebih Pakai: ${escHtml(srFormatRupiah(vt.overuseRp))} | Selisih Sistem: ${escHtml(srFormatRupiah(vt.underuseRp))})</span>
              </td>
              <td class="tr"><b style="color:${C_RED};white-space:nowrap;">${escHtml(srFormatRupiah(vt.totalLossRp))}</b></td>
            </tr>
          </tbody>
        </table>`
    );
  }

  if (showPen) {
    const penTitle = `${showVar ? 'LAMPIRAN B' : 'LAMPIRAN A'}. RINCIAN PENYUSUTAN (ESTIMASI NILAI)`;
    const rows = res.details.penyusutan
      .map(
        (x) => `<tr>
          <td><b>${escHtml(x.item)}</b></td>
          <td class="tc freq">${x.redDays.length}x</td>
          <td>Tgl ${escHtml(x.redDays.join(', '))}</td>
          <td class="tr">${x.totalShrinkageQty.toFixed(2)} ${escHtml(x.uom)}</td>
          <td class="tr">${formatWordLossCell(x)}</td>
        </tr>`
      )
      .join('');

    const pt = res.details.penyusutanTotals;
    const totalRow =
      pt.totalLossRp > 0
        ? `<tr class="total-row">
            <td colspan="4"><b style="color:${C_NAVY};">TOTAL ESTIMASI NILAI PENYUSUTAN</b></td>
            <td class="tr"><b style="color:${C_RED};white-space:nowrap;">${escHtml(srFormatRupiah(pt.totalLossRp))}</b></td>
          </tr>`
        : '';

    parts.push(
      heading(penTitle) +
        `<table class="data-tbl">
          <thead>
            <tr>
              <th>ITEM</th>
              <th>FREKUENSI TEMUAN</th>
              <th>TANGGAL TERJADI</th>
              <th>TOTAL SELISIH SUSUT</th>
              <th>ESTIMASI NILAI (RP)</th>
            </tr>
          </thead>
          <tbody>
            ${rows}
            ${totalRow}
          </tbody>
        </table>`
    );
  }

  return parts.join('\n');
}

export function buildSrWordHtml(
  text: string,
  results: SrStatementResult[],
  filters: SrFilters,
  logoDataUri: string,
  docTitle: string
): string {
  const logoHtml = logoDataUri
    ? `<table style="width:100%;border-collapse:collapse;margin:0 0 12px 0;"><tr><td style="text-align:right;vertical-align:top;padding:0;"><img src="${logoDataUri}" width="90" style="width:90px;" alt="Logo"/></td></tr></table>`
    : '';

  const splitBlocks = text.split(/\n{2,}#{4,}\n{2,}/);
  const sectionsHtml: string[] = [];

  if (results.length > 1 && splitBlocks.length === results.length) {
    results.forEach((res, idx) => {
      const brk = idx > 0 ? '<br clear="all" style="page-break-before:always" />' : '';
      sectionsHtml.push(
        `${brk}${logoHtml}${formatStatementLinesToWordHtml(splitBlocks[idx])}${buildWordLampiranHtml(res, filters)}`
      );
    });
  } else {
    const lampiran = results.map((r) => buildWordLampiranHtml(r, filters)).join('\n');
    sectionsHtml.push(`${logoHtml}${formatStatementLinesToWordHtml(text)}${lampiran}`);
  }

  return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8" />
<title>${escHtml(docTitle)}</title>
<style>
  @page { size: 21cm 29.7cm; margin: 2cm; }
  body {
    font-family: ${MONO_FONT};
    font-size: 9pt;
    line-height: 1.45;
    color: ${C_INK};
  }
  table.data-tbl {
    width: 100%;
    border-collapse: collapse;
    font-family: Arial, Helvetica, sans-serif;
    font-size: 8.5pt;
    margin-bottom: 10pt;
  }
  table.data-tbl th {
    background: #ffffff;
    color: ${C_HEAD_GRAY};
    font-size: 8pt;
    font-weight: bold;
    text-align: left;
    padding: 6pt 5pt;
    border: 1px dashed ${C_LINE};
    vertical-align: middle;
  }
  table.data-tbl td {
    background: #ffffff;
    color: ${C_INK};
    padding: 5.5pt 5pt;
    border: 1px dashed ${C_LINE};
    vertical-align: top;
  }
  table.data-tbl tr.total-row td {
    background: #ffffff;
    padding: 6pt 5pt;
  }
  .tc { text-align: center; }
  .tr { text-align: right; }
  .freq { color: ${C_RED}; font-weight: bold; }
</style>
</head>
<body>
${sectionsHtml.join('\n')}
</body>
</html>`;
}

export function downloadSrWord(
  text: string,
  results: SrStatementResult[],
  filters: SrFilters,
  logoDataUri: string,
  docTitle: string,
  baseName: string
) {
  const html = buildSrWordHtml(text, results, filters, logoDataUri, docTitle);
  const blob = new Blob(['\ufeff' + html], { type: 'application/msword;charset=utf-8' });
  triggerBlobDownload(blob, `${baseName}.doc`);
}

// ============================================================================
// PDF EXPORT (jsPDF + autoTable) — exact match to reference PDF
// ============================================================================

function measureImage(
  dataUri: string
): Promise<{ width: number; height: number; format: 'PNG' | 'JPEG' } | null> {
  if (!dataUri) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const format = /^data:image\/png/i.test(dataUri) ? 'PNG' : 'JPEG';
      resolve({
        width: img.naturalWidth || 300,
        height: img.naturalHeight || 100,
        format,
      });
    };
    img.onerror = () => resolve(null);
    img.src = dataUri;
  });
}

function drawJustifiedCourierLine(
  doc: jsPDF,
  line: string,
  x: number,
  y: number,
  maxW: number
) {
  const words = line.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 1) {
    doc.text(line.trim(), x, y);
    return;
  }
  const wordWidths = words.map((w) => doc.getTextWidth(w));
  const totalWordW = wordWidths.reduce((a, b) => a + b, 0);
  const gap = (maxW - totalWordW) / (words.length - 1);
  // Avoid stretching sparse lines unnaturally
  if (gap <= 0 || gap > 5.0) {
    doc.text(line.trim(), x, y);
    return;
  }
  let cx = x;
  for (let i = 0; i < words.length; i += 1) {
    doc.text(words[i], cx, y);
    cx += wordWidths[i] + gap;
  }
}

function drawDashedRect(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number
) {
  doc.saveGraphicsState();
  doc.setDrawColor(RGB_LINE[0], RGB_LINE[1], RGB_LINE[2]);
  doc.setLineWidth(0.24);
  doc.setLineDashPattern([1.2, 0.9], 0);
  doc.rect(x, y, w, h, 'S');
  doc.setLineDashPattern([], 0);
  doc.restoreGraphicsState();
}

interface CustomLossMeta {
  kind: 'loss';
  priceFound: boolean;
  uomWarning: string;
  priceLabel: string;
  totalLossRp: number;
}

interface CustomTotalLabelMeta {
  kind: 'totalLabel';
  title: string;
  subtitle?: string;
}

interface CustomTotalValueMeta {
  kind: 'totalValue';
  text: string;
}

type CellCustomMeta = CustomLossMeta | CustomTotalLabelMeta | CustomTotalValueMeta;

export async function downloadSrPdf(
  text: string,
  results: SrStatementResult[],
  filters: SrFilters,
  logoDataUri: string,
  baseName: string
): Promise<void> {
  const doc = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth(); // 210mm
  const pageH = doc.internal.pageSize.getHeight(); // 297mm
  const marginX = 21.5; // ~2.15cm matching reference PDF
  const marginTop = 20;
  const maxW = pageW - marginX * 2; // ~167mm
  const bottomLimit = pageH - 20;
  const CH_MM = 1.9; // 1 char width at 9pt Courier (~5.4pt = 1.9mm)
  const LINE_H = 4.45; // airy 1.45 line-height at 9pt

  const logoMeta = await measureImage(logoDataUri);

  const drawLogoTopRight = (startY: number): number => {
    if (!logoDataUri || !logoMeta) return startY;
    const maxLogoW = 24;
    const maxLogoH = 16;
    const ratio = Math.min(maxLogoW / logoMeta.width, maxLogoH / logoMeta.height);
    const drawW = logoMeta.width * ratio;
    const drawH = logoMeta.height * ratio;
    try {
      doc.addImage(
        logoDataUri,
        logoMeta.format,
        pageW - marginX - drawW,
        startY,
        drawW,
        drawH
      );
      return startY + drawH + 9;
    } catch {
      return startY;
    }
  };

  const drawMonospaceRule = (char: '=' | '-', y: number, color: [number, number, number]) => {
    doc.setFont('courier', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(color[0], color[1], color[2]);
    // Exact 66-character rule string like reference PDF
    const rule = char.repeat(66);
    doc.text(rule, marginX, y);
  };

  const renderTextBlock = (blockText: string, startY: number): number => {
    let y = startY;
    const lines = blockText.split(/\r?\n/).map((l) => l.replace(/\s+$/, ''));
    let inRec = false;

    const ensureSpace = (needed: number) => {
      if (y + needed > bottomLimit) {
        doc.addPage();
        y = marginTop;
      }
    };

    const drawWrappedHang = (
      leadSpaces: number,
      marker: string,
      content: string,
      opts?: {
        bold?: boolean;
        color?: [number, number, number];
        mcolor?: [number, number, number];
        marginTop?: number;
        marginBottom?: number;
        justify?: boolean;
        dotBullet?: boolean;
      }
    ) => {
      const topGap = opts?.marginTop ?? 0;
      const botGap = opts?.marginBottom ?? 1.1;
      const color = opts?.color ?? RGB_INK;
      const mcolor = opts?.mcolor ?? RGB_NAVY;
      const bold = Boolean(opts?.bold);
      const justify = opts?.justify !== false;

      const leadX = marginX + leadSpaces * CH_MM;
      const markerW = marker ? (marker.length + 1) * CH_MM : opts?.dotBullet ? 2 * CH_MM : 0;
      const textX = leadX + markerW;
      const availW = Math.max(40, pageW - marginX - textX);

      doc.setFont('courier', bold ? 'bold' : 'normal');
      doc.setFontSize(9);
      const wrapped = doc.splitTextToSize(content, availW) as string[];

      if (topGap > 0 && y > marginTop + 1) {
        y += topGap;
      }
      ensureSpace(LINE_H);

      wrapped.forEach((wLine, idx) => {
        if (idx > 0 && y + LINE_H > bottomLimit) {
          doc.addPage();
          y = marginTop;
        }
        doc.setFont('courier', bold ? 'bold' : 'normal');
        doc.setFontSize(9);

        if (idx === 0) {
          if (opts?.dotBullet) {
            doc.setFillColor(mcolor[0], mcolor[1], mcolor[2]);
            doc.circle(leadX + 0.9, y - 0.95, 0.52, 'F');
          } else if (marker) {
            doc.setTextColor(mcolor[0], mcolor[1], mcolor[2]);
            doc.text(marker, leadX, y);
          }
        }

        doc.setTextColor(color[0], color[1], color[2]);
        const isLast = idx === wrapped.length - 1;
        if (justify && !isLast) {
          drawJustifiedCourierLine(doc, wLine, textX, y, availW);
        } else {
          doc.text(wLine, textX, y);
        }
        y += LINE_H;
      });

      y += botGap;
    };

    for (const line of lines) {
      const trimmed = line.trim();
      const indent = line.length - line.replace(/^\s+/, '').length;
      let m: RegExpMatchArray | null;

      if (trimmed === '') {
        y += 2.2;
        continue;
      }

      if (/^={10,}$/.test(trimmed)) {
        ensureSpace(LINE_H);
        drawMonospaceRule('=', y, RGB_NAVY);
        y += LINE_H;
        continue;
      }

      if (/^-{10,}$/.test(trimmed)) {
        ensureSpace(LINE_H);
        drawMonospaceRule('-', y, RGB_LINE);
        y += LINE_H;
        continue;
      }

      if (TITLE_RE.test(trimmed)) {
        inRec = false;
        ensureSpace(6);
        doc.setFont('courier', 'bold');
        doc.setFontSize(10.5);
        doc.setTextColor(RGB_NAVY[0], RGB_NAVY[1], RGB_NAVY[2]);
        doc.text(trimmed, marginX, y + 0.4);
        y += 5.4;
        continue;
      }

      if (/^[IVX]+\.\s/.test(trimmed) && indent === 0) {
        inRec = /REKOMENDASI/i.test(trimmed);
        ensureSpace(14);
        if (y > marginTop + 2) y += 5.0;
        doc.setFont('courier', 'bold');
        doc.setFontSize(9.8);
        doc.setTextColor(RGB_NAVY[0], RGB_NAVY[1], RGB_NAVY[2]);
        doc.text(trimmed, marginX, y);
        // Dashed underline below section heading (exact reference PDF style)
        doc.saveGraphicsState();
        doc.setDrawColor(RGB_LINE[0], RGB_LINE[1], RGB_LINE[2]);
        doc.setLineWidth(0.24);
        doc.setLineDashPattern([1.2, 0.9], 0);
        doc.line(marginX, y + 1.8, pageW - marginX, y + 1.8);
        doc.setLineDashPattern([], 0);
        doc.restoreGraphicsState();
        y += 6.8;
        continue;
      }

      if (/^===\s*STORE:/.test(trimmed)) {
        ensureSpace(LINE_H);
        doc.setFont('courier', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(RGB_NAVY[0], RGB_NAVY[1], RGB_NAVY[2]);
        doc.text(trimmed, marginX, y);
        y += LINE_H + 1;
        continue;
      }

      if ((m = trimmed.match(/^(STORE|PERIODE AUDIT|STATUS FINDING|CAKUPAN LAPORAN)\s*:\s*(.*)$/i))) {
        const labelColW = 15.2 * CH_MM; // ~28.9mm
        const colonX = marginX + labelColW;
        const valX = colonX + 2 * CH_MM;
        const valMaxW = pageW - marginX - valX;

        doc.setFont('courier', 'normal');
        doc.setFontSize(9);
        const valLines = doc.splitTextToSize(m[2], valMaxW) as string[];
        ensureSpace(valLines.length * LINE_H);

        doc.setFont('courier', 'bold');
        doc.setTextColor(RGB_NAVY[0], RGB_NAVY[1], RGB_NAVY[2]);
        doc.text(m[1], marginX, y);

        doc.setFont('courier', 'normal');
        doc.text(':', colonX, y);

        doc.setTextColor(RGB_INK[0], RGB_INK[1], RGB_INK[2]);
        valLines.forEach((vl) => {
          doc.text(vl, valX, y);
          y += LINE_H;
        });
        continue;
      }

      if (indent === 0 && !inRec && trimmed.length < 160 && (m = trimmed.match(/^(\d+\.)\s+(.*)$/))) {
        drawWrappedHang(0, m[1], m[2], {
          bold: true,
          color: RGB_INK,
          mcolor: RGB_INK,
          marginTop: 3.2,
          marginBottom: 1.0,
          justify: false,
        });
        continue;
      }

      if (!inRec && (m = trimmed.match(/^(\d+\.\d+)\s+(.*)$/))) {
        drawWrappedHang(indent, m[1], m[2], {
          bold: true,
          color: RGB_NAVY,
          mcolor: RGB_NAVY,
          marginTop: 1.8,
          marginBottom: 0.9,
          justify: false,
        });
        continue;
      }

      if ((m = trimmed.match(/^-\s+(.*)$/))) {
        drawWrappedHang(indent, '-', m[1], {
          color: RGB_INK,
          mcolor: RGB_NAVY,
          marginBottom: 1.0,
          justify: true,
        });
        continue;
      }

      if ((m = trimmed.match(/^\u2022\s+(.*)$/))) {
        drawWrappedHang(indent, '', m[1], {
          color: RGB_INK,
          mcolor: RGB_NAVY,
          dotBullet: true,
          marginBottom: 1.0,
          justify: true,
        });
        continue;
      }

      if (inRec && (m = trimmed.match(/^(\d+\.)\s+(.*)$/))) {
        drawWrappedHang(indent, m[1], m[2], {
          color: RGB_INK,
          mcolor: RGB_NAVY,
          marginBottom: 1.4,
          justify: true,
        });
        continue;
      }

      drawWrappedHang(indent, '', trimmed, {
        color: RGB_INK,
        marginBottom: 1.2,
        justify: true,
      });
    }

    return y;
  };

  const drawLampiranHeading = (title: string): number => {
    doc.addPage();
    let y = marginTop;
    drawMonospaceRule('=', y, RGB_NAVY);
    y += 4.6;
    doc.setFont('courier', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(RGB_NAVY[0], RGB_NAVY[1], RGB_NAVY[2]);
    doc.text(title, marginX, y);
    y += 4.6;
    drawMonospaceRule('=', y, RGB_NAVY);
    return y + 6;
  };

  const renderLampiranTables = (res: SrStatementResult): void => {
    if (!res.success || !res.details) return;
    const showVar = filters.variance && res.details.variance.length > 0;
    const showPen = filters.penyusutan && res.details.penyusutan.length > 0;

    const customCellHook = (
      cellMap: Map<string, CellCustomMeta>
    ) => ({
      didDrawCell: (data: {
        section: 'head' | 'body' | 'foot';
        row: { index: number };
        column: { index: number };
        cell: { x: number; y: number; width: number; height: number };
      }) => {
        // Draw dashed border around every cell (exact reference PDF style)
        drawDashedRect(doc, data.cell.x, data.cell.y, data.cell.width, data.cell.height);

        if (data.section !== 'body') return;
        const key = `${data.row.index}:${data.column.index}`;
        const meta = cellMap.get(key);
        if (!meta) return;

        const padX = 2.0;
        const padTop = 4.6;
        const rightX = data.cell.x + data.cell.width - padX;
        const leftX = data.cell.x + padX;

        if (meta.kind === 'loss') {
          if (!meta.priceFound || meta.uomWarning) {
            const warnTxt = !meta.priceFound
              ? 'Harga COGS tidak ditemukan'
              : `Cek ${meta.uomWarning}`;
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(7.5);
            doc.setTextColor(RGB_WARN[0], RGB_WARN[1], RGB_WARN[2]);
            doc.text(warnTxt, rightX, data.cell.y + padTop, { align: 'right' });
          } else {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8.2);
            doc.setTextColor(RGB_RED[0], RGB_RED[1], RGB_RED[2]);
            doc.text(srFormatRupiah(meta.totalLossRp), rightX, data.cell.y + padTop, {
              align: 'right',
            });

            doc.setFont('helvetica', 'normal');
            doc.setFontSize(7.2);
            doc.setTextColor(RGB_SUB[0], RGB_SUB[1], RGB_SUB[2]);
            doc.text(`@ ${meta.priceLabel}`, rightX, data.cell.y + padTop + 3.4, {
              align: 'right',
            });
          }
        } else if (meta.kind === 'totalLabel') {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(8.2);
          doc.setTextColor(RGB_NAVY[0], RGB_NAVY[1], RGB_NAVY[2]);
          doc.text(meta.title, leftX, data.cell.y + padTop);
          if (meta.subtitle) {
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(7.8);
            doc.setTextColor(RGB_NAVY[0], RGB_NAVY[1], RGB_NAVY[2]);
            doc.text(meta.subtitle, leftX, data.cell.y + padTop + 3.6);
          }
        } else if (meta.kind === 'totalValue') {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(8.3);
          doc.setTextColor(RGB_RED[0], RGB_RED[1], RGB_RED[2]);
          doc.text(meta.text, rightX, data.cell.y + padTop, { align: 'right' });
        }
      },
    });

    if (showVar) {
      const startY = drawLampiranHeading('LAMPIRAN A. RINCIAN VARIANCE USAGE (ESTIMASI KERUGIAN)');
      const cellMap = new Map<string, CellCustomMeta>();
      const body: RowInput[] = res.details.variance.map((x, idx) => {
        cellMap.set(`${idx}:5`, {
          kind: 'loss',
          priceFound: x.priceFound,
          uomWarning: x.uomWarning,
          priceLabel: x.priceLabel,
          totalLossRp: x.totalLossRp,
        });
        return [
          x.category || '-',
          x.item,
          `${x.redDays.length}x`,
          `Tgl ${x.redDays.join(', ')}`,
          `${x.totalVariance.toFixed(2)} ${x.uom}`,
          ' \n ', // placeholder height for 2-line custom cell
        ];
      });

      const vt = res.details.varianceTotals;
      const totalIdx = body.length;
      cellMap.set(`${totalIdx}:0`, {
        kind: 'totalLabel',
        title: 'TOTAL ESTIMASI KERUGIAN VARIANCE USAGE',
        subtitle: `(Lebih Pakai: ${srFormatRupiah(vt.overuseRp)} | Selisih Sistem: ${srFormatRupiah(vt.underuseRp)})`,
      });
      cellMap.set(`${totalIdx}:5`, {
        kind: 'totalValue',
        text: srFormatRupiah(vt.totalLossRp),
      });
      body.push([
        { content: ' \n ', colSpan: 5 },
        { content: ' ' },
      ]);

      autoTable(doc, {
        startY,
        margin: { left: marginX, right: marginX, top: marginTop, bottom: 20 },
        theme: 'plain',
        showHead: 'everyPage',
        head: [
          [
            'KATEGORI',
            'ITEM',
            'FREKUENSI\nTEMUAN',
            'TANGGAL TERJADI',
            'AKUMULASI\nVARIANCE',
            'TOTAL KERUGIAN\n(RP)',
          ],
        ],
        body,
        styles: {
          font: 'helvetica',
          fontSize: 8.2,
          cellPadding: { top: 2.2, right: 2.0, bottom: 2.2, left: 2.0 },
          textColor: RGB_INK,
          fillColor: [255, 255, 255],
          lineWidth: 0,
          valign: 'top',
          overflow: 'linebreak',
        },
        headStyles: {
          font: 'helvetica',
          fontSize: 7.6,
          fontStyle: 'bold',
          textColor: RGB_HEAD_GRAY,
          fillColor: [255, 255, 255],
          valign: 'middle',
          cellPadding: { top: 2.8, right: 2.0, bottom: 2.8, left: 2.0 },
        },
        columnStyles: {
          0: { cellWidth: 31 },
          1: { cellWidth: 25, fontStyle: 'bold' },
          2: { cellWidth: 23, halign: 'center', fontStyle: 'bold', textColor: RGB_RED },
          3: { cellWidth: 34 },
          4: { cellWidth: 25, halign: 'right' },
          5: { cellWidth: maxW - 138, halign: 'right' },
        },
        ...customCellHook(cellMap),
      });
    }

    if (showPen) {
      const title = `${showVar ? 'LAMPIRAN B' : 'LAMPIRAN A'}. RINCIAN PENYUSUTAN (ESTIMASI NILAI)`;
      const startY = drawLampiranHeading(title);
      const cellMap = new Map<string, CellCustomMeta>();
      const body: RowInput[] = res.details.penyusutan.map((x, idx) => {
        cellMap.set(`${idx}:4`, {
          kind: 'loss',
          priceFound: x.priceFound,
          uomWarning: x.uomWarning,
          priceLabel: x.priceLabel,
          totalLossRp: x.totalLossRp,
        });
        return [
          x.item,
          `${x.redDays.length}x`,
          `Tgl ${x.redDays.join(', ')}`,
          `${x.totalShrinkageQty.toFixed(2)} ${x.uom}`,
          ' \n ',
        ];
      });

      const pt = res.details.penyusutanTotals;
      if (pt.totalLossRp > 0) {
        const totalIdx = body.length;
        cellMap.set(`${totalIdx}:0`, {
          kind: 'totalLabel',
          title: 'TOTAL ESTIMASI NILAI PENYUSUTAN',
        });
        cellMap.set(`${totalIdx}:4`, {
          kind: 'totalValue',
          text: srFormatRupiah(pt.totalLossRp),
        });
        body.push([
          { content: ' ', colSpan: 4 },
          { content: ' ' },
        ]);
      }

      autoTable(doc, {
        startY,
        margin: { left: marginX, right: marginX, top: marginTop, bottom: 20 },
        theme: 'plain',
        showHead: 'everyPage',
        head: [
          [
            'ITEM',
            'FREKUENSI TEMUAN',
            'TANGGAL TERJADI',
            'TOTAL SELISIH SUSUT',
            'ESTIMASI NILAI (RP)',
          ],
        ],
        body,
        styles: {
          font: 'helvetica',
          fontSize: 8.2,
          cellPadding: { top: 2.2, right: 2.0, bottom: 2.2, left: 2.0 },
          textColor: RGB_INK,
          fillColor: [255, 255, 255],
          lineWidth: 0,
          valign: 'top',
          overflow: 'linebreak',
        },
        headStyles: {
          font: 'helvetica',
          fontSize: 7.6,
          fontStyle: 'bold',
          textColor: RGB_HEAD_GRAY,
          fillColor: [255, 255, 255],
          valign: 'middle',
          cellPadding: { top: 2.8, right: 2.0, bottom: 2.8, left: 2.0 },
        },
        columnStyles: {
          0: { cellWidth: 29, fontStyle: 'bold' },
          1: { cellWidth: 34, halign: 'center', fontStyle: 'bold', textColor: RGB_RED },
          2: { cellWidth: 35 },
          3: { cellWidth: 35, halign: 'right' },
          4: { cellWidth: maxW - 133, halign: 'right' },
        },
        ...customCellHook(cellMap),
      });
    }
  };

  const splitBlocks = text.split(/\n{2,}#{4,}\n{2,}/);
  if (results.length > 1 && splitBlocks.length === results.length) {
    results.forEach((res, idx) => {
      if (idx > 0) doc.addPage();
      const y = drawLogoTopRight(18);
      renderTextBlock(splitBlocks[idx], y);
      renderLampiranTables(res);
    });
  } else {
    const y = drawLogoTopRight(18);
    renderTextBlock(text, y);
    for (const res of results) {
      renderLampiranTables(res);
    }
  }

  doc.save(`${baseName}.pdf`);
}
