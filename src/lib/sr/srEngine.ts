import {
  SR_FALLBACK_UNIT_PRICES,
  SR_LD_SUFFIX,
  SR_MONTH_ALIAS,
  SR_MONTH_SHORT,
  SR_PACK_SIZES_GRAM,
  SR_PACK_SIZES_PCS,
  type SrAspectKey,
  type SrFilters,
  type SrFindingItemView,
  type SrFindingPack,
  type SrFindingRow,
  type SrInTitoIssue,
  type SrKitchenIssue,
  type SrPenyusutanItem,
  type SrPeriodMode,
  type SrPriceInfo,
  type SrProcessIssue,
  type SrRcaBlock,
  type SrRekomItem,
  type SrSectionBlock,
  type SrStatementResult,
  type SrVarianceItem,
  type SrWasteIssue,
} from './srConfig';
import type { SheetMergeRange } from '../car/carConfig';
import type { CellValue, SheetMatrix } from '../car/carEngine';

export function srNorm(s: CellValue): string {
  return String(s ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

export function srCompactKey(s: CellValue): string {
  return srNorm(s).replace(/ /g, '');
}

export function srNormalizeText(value: CellValue): string {
  return String(value === null || value === undefined ? '' : value)
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
}

export function srFormatRupiah(num: number): string {
  const n = Math.round(Number(num) || 0);
  return 'Rp ' + n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function srToNumberOrNull(value: CellValue): number | null {
  if (value === '' || value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const parsed = Number(String(value).replace(',', '.').trim());
  return Number.isFinite(parsed) ? parsed : null;
}

function srRoundQty(n: number): number {
  return Math.round(n * 10000) / 10000 || 0;
}

function srIsMonthWord(w: string): boolean {
  const u = String(w || '').toUpperCase();
  for (let i = 0; i < SR_MONTH_ALIAS.length; i += 1) {
    if (SR_MONTH_ALIAS[i].includes(u)) return true;
  }
  return false;
}

export function srMonthIndexFromName(name: string): number {
  const n = ' ' + srNorm(name) + ' ';
  for (let i = 0; i < SR_MONTH_ALIAS.length; i += 1) {
    for (let j = 0; j < SR_MONTH_ALIAS[i].length; j += 1) {
      if (n.indexOf(' ' + SR_MONTH_ALIAS[i][j] + ' ') > -1) return i;
    }
  }
  return -1;
}

export function srMonthsInName(name: string): number[] {
  const toks = srNorm(name).split(' ');
  const out: number[] = [];
  for (let i = 0; i < 12; i += 1) {
    const words = [...SR_MONTH_ALIAS[i], ...SR_MONTH_SHORT[i]];
    for (let j = 0; j < words.length; j += 1) {
      if (toks.includes(words[j])) {
        out.push(i);
        break;
      }
    }
  }
  return out;
}

const FN_SEP_STR = '[\\s\\-_:.,|/\\u2013\\u2014]';

export function parseStoreFromFileName(
  fileName: string
): { name: string; ld: boolean; label: string; copy: boolean } | null {
  const s = String(fileName || '')
    .replace(/\.(xlsx|xls|csv)$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  const m = s.match(/data\s*analy[sz][ie]s/i);
  if (!m || m.index === undefined) return null;
  const prefix = s.substring(0, m.index);
  let rest = s.substring(m.index + m[0].length);

  let copy = /copy of|salinan/i.test(prefix);
  let ld = /L\s*&\s*D/i.test(prefix);

  if (/\(\d+\)\s*$/.test(rest)) {
    copy = true;
    rest = rest.replace(/\s*\(\d+\)\s*$/, '');
  }

  const lead = new RegExp('^' + FN_SEP_STR + '+');
  let guard = 0;
  let changed = true;
  while (changed && guard++ < 10) {
    changed = false;
    rest = rest.replace(lead, '');
    let mm: RegExpMatchArray | null;
    if ((mm = rest.match(/^L\s*(&|AND)\s*D(?![A-Za-z0-9])/i))) {
      ld = true;
      rest = rest.substring(mm[0].length);
      changed = true;
      continue;
    }
    if ((mm = rest.match(/^(19|20)\d{2}(?![0-9])/))) {
      rest = rest.substring(mm[0].length);
      changed = true;
      continue;
    }
    if ((mm = rest.match(/^([A-Za-z]+)(?![A-Za-z0-9])/)) && srIsMonthWord(mm[1])) {
      rest = rest.substring(mm[0].length);
      changed = true;
      continue;
    }
  }

  const trail = new RegExp(FN_SEP_STR + '+$');
  guard = 0;
  changed = true;
  while (changed && guard++ < 10) {
    changed = false;
    rest = rest.replace(trail, '');
    let mm: RegExpMatchArray | null;
    if ((mm = rest.match(/(^|[^A-Za-z0-9])((19|20)\d{2})$/))) {
      rest = rest.substring(0, rest.length - mm[2].length);
      changed = true;
      continue;
    }
    if (
      (mm = rest.match(/(^|[^A-Za-z0-9])([A-Za-z]+)$/)) &&
      srIsMonthWord(mm[2]) &&
      rest.length > mm[2].length
    ) {
      rest = rest.substring(0, rest.length - mm[2].length);
      changed = true;
      continue;
    }
  }

  const name = rest.replace(/\s+/g, ' ').trim().toUpperCase();
  if (!name) return null;
  return { name, ld, label: name + (ld ? SR_LD_SUFFIX : ''), copy };
}

export function findingStoreMatches(rowStoreNorm: string, storeLabel: string): boolean {
  const isLd = storeLabel.slice(-SR_LD_SUFFIX.length) === SR_LD_SUFFIX;
  const base = srCompactKey(isLd ? storeLabel.slice(0, -SR_LD_SUFFIX.length) : storeLabel);
  const padded = ' ' + rowStoreNorm + ' ';
  const rowLd = padded.indexOf(' L D ') > -1;
  const rowBase = rowLd
    ? padded.replace(' L D ', ' ').replace(/ /g, '')
    : rowStoreNorm.replace(/ /g, '');
  return rowLd === isLd && rowBase === base;
}

function extractDayNumber(val: CellValue): number | null {
  if (val instanceof Date && !Number.isNaN(val.getTime())) return val.getDate();
  if (typeof val === 'number' && Number.isFinite(val)) {
    if (val > 25000 && val < 80000) {
      const ms = Date.UTC(1899, 11, 30) + Math.round(val) * 86400000;
      return new Date(ms).getUTCDate();
    }
    const n = Math.floor(val);
    return n >= 1 && n <= 31 ? n : null;
  }
  const num = parseInt(String(val ?? '').trim(), 10);
  return Number.isNaN(num) ? null : num;
}

export function srFindingDay(val: CellValue): number | null {
  if (val instanceof Date && !Number.isNaN(val.getTime())) return val.getDate();
  if (typeof val === 'number' && Number.isFinite(val)) {
    if (val >= 1 && val <= 31) return Math.floor(val);
    if (val > 31) {
      const d = new Date(Math.round((val - 25569) * 86400000));
      return Number.isNaN(d.getTime()) ? null : d.getUTCDate();
    }
    return null;
  }
  const s = String(val ?? '').trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return parseInt(m[3], 10);
  m = s.match(/(\d{1,2})/);
  if (m) {
    const n = parseInt(m[1], 10);
    return n >= 1 && n <= 31 ? n : null;
  }
  return null;
}

export function normalizeItemPriceKey(str: CellValue): string {
  return String(str ?? '')
    .replace(/\(.*?\)/g, '')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

export function buildPriceMapFromInTito(dataInTito: SheetMatrix): Record<string, SrPriceInfo> {
  const map: Record<string, SrPriceInfo> = {};
  if (!dataInTito || dataInTito.length < 2) return map;

  for (let r = 1; r < dataInTito.length; r += 1) {
    const row = dataInTito[r] || [];
    const rawName = String(row[9] ?? '').trim();
    const price = srToNumberOrNull(row[10]);
    const rawUom = String(row[11] ?? '').trim();

    if (!rawName || price === null || price <= 0) continue;
    map[normalizeItemPriceKey(rawName)] = {
      name: rawName,
      price,
      uom: srNormalizeText(rawUom),
      rawUom: rawUom || '-',
    };
  }
  return map;
}

export function lookupSrItemPrice(
  itemName: string,
  category: string,
  priceMap: Record<string, SrPriceInfo>
): SrPriceInfo | null {
  const baseKey = normalizeItemPriceKey(itemName);
  const catUpper = srNormalizeText(category);

  if (catUpper.indexOf('BUAH POTONG') > -1) {
    const potongKey = normalizeItemPriceKey(itemName + ' POTONG');
    if (priceMap[potongKey]) return priceMap[potongKey];
  }
  if (priceMap[baseKey]) return priceMap[baseKey];

  const keys = Object.keys(priceMap);
  for (let i = 0; i < keys.length; i += 1) {
    if (catUpper.indexOf('BUAH POTONG') > -1 && keys[i] === baseKey + ' POTONG') {
      return priceMap[keys[i]];
    }
    if (keys[i].indexOf(baseKey) === 0 || baseKey.indexOf(keys[i]) === 0) {
      return priceMap[keys[i]];
    }
  }
  if (SR_FALLBACK_UNIT_PRICES[baseKey]) return SR_FALLBACK_UNIT_PRICES[baseKey];
  return null;
}

export function convertSrQtyToPriceUom(
  qty: number,
  usageUomRaw: string,
  priceUomRaw: string,
  itemName: string
): { ok: boolean; qty: number } {
  const uFrom = srNormalizeText(usageUomRaw);
  const uTo = srNormalizeText(priceUomRaw);
  const key = normalizeItemPriceKey(itemName);

  if (!uTo || uFrom === uTo) return { ok: true, qty };

  if (key.indexOf('TEBU') > -1) {
    if ((uFrom === 'LITER' || uFrom === 'L') && uTo === 'KG') return { ok: true, qty: qty / 0.4815 };
    if (uFrom === 'ML' && uTo === 'KG') return { ok: true, qty: qty / 1000 / 0.4815 };
    if (uFrom === 'KG' && (uTo === 'LITER' || uTo === 'L')) return { ok: true, qty: qty * 0.4815 };
  }

  if (key.indexOf('JERUK PERAS') > -1 || key.indexOf('JERUK SONKIT') > -1) {
    if ((uFrom === 'LITER' || uFrom === 'L') && uTo === 'KG') return { ok: true, qty };
    if (uFrom === 'ML' && uTo === 'KG') return { ok: true, qty: qty / 1000 };
    if (uFrom === 'KG' && (uTo === 'LITER' || uTo === 'L')) return { ok: true, qty };
  }

  if ((uFrom === 'GRAM' || uFrom === 'GR') && uTo === 'KG') return { ok: true, qty: qty / 1000 };
  if (uFrom === 'KG' && (uTo === 'GRAM' || uTo === 'GR')) return { ok: true, qty: qty * 1000 };

  if (uFrom === 'ML' && (uTo === 'LITER' || uTo === 'L')) return { ok: true, qty: qty / 1000 };
  if ((uFrom === 'LITER' || uFrom === 'L') && uTo === 'ML') return { ok: true, qty: qty * 1000 };

  if (uTo === 'PACK') {
    if (uFrom === 'PCS') {
      for (const k of Object.keys(SR_PACK_SIZES_PCS)) {
        if (key.indexOf(k) > -1) return { ok: true, qty: qty / SR_PACK_SIZES_PCS[k] };
      }
    }
    if (uFrom === 'GRAM' || uFrom === 'GR' || uFrom === 'KG') {
      const qtyInGram = uFrom === 'KG' ? qty * 1000 : qty;
      for (const k2 of Object.keys(SR_PACK_SIZES_GRAM)) {
        if (key.indexOf(k2) > -1) return { ok: true, qty: qtyInGram / SR_PACK_SIZES_GRAM[k2] };
      }
    }
  }

  return { ok: false, qty };
}

function expandMergedColumn(
  data: SheetMatrix,
  merges: SheetMergeRange[] | undefined,
  colIndex0: number
): CellValue[] {
  const numRows = data.length;
  const values: CellValue[] = new Array(numRows);
  for (let r = 0; r < numRows; r += 1) {
    values[r] = data[r]?.[colIndex0] ?? '';
  }
  if (!merges) return values;

  for (const m of merges) {
    if (m.startColumnIndex <= colIndex0 && colIndex0 < m.endColumnIndex) {
      const topVal = data[m.startRowIndex]?.[m.startColumnIndex] ?? '';
      const endR = Math.min(m.endRowIndex, numRows);
      for (let r = m.startRowIndex; r < endR; r += 1) {
        values[r] = topVal;
      }
    }
  }
  return values;
}

function isVarianceFinding(
  category: string,
  item: string,
  selisih: number,
  isRed: boolean
): boolean {
  const abs = Math.round(Math.abs(selisih) * 10000) / 10000;
  const cat = srNormalizeText(category);
  const it = srNormalizeText(item);

  if (cat.indexOf('BUAH POTONG') > -1 || cat.indexOf('BUAH FROZEN') > -1) {
    return abs > 2 || (abs >= 1 && isRed);
  }
  if (cat.indexOf('BUAH PERAS') > -1) {
    return abs > 0.5 || (abs >= 0.5 && isRed);
  }
  if (cat.indexOf('CEMILAN') > -1) {
    if (it.indexOf('SINGKONG') > -1) return abs >= 87.5;
    if (it.indexOf('KENTANG GORENG') > -1) return abs >= 200;
    return selisih !== 0 && isRed;
  }
  if (cat.indexOf('PRODUCT DEVELOPMENT') > -1 || cat === 'NPD') {
    if (it.indexOf('KURMA') > -1) return abs >= 50 || isRed;
    if (it.indexOf('AIR KELAPA') > -1) return abs >= 200 || isRed;
    if (it.indexOf('DAGING KELAPA') > -1) return abs >= 0.1 || isRed;
    return selisih !== 0 && isRed;
  }
  return selisih !== 0 && isRed;
}

function parsePercentDisplay(v: CellValue): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = String(v === null || v === undefined ? '' : v)
    .replace(/%/g, '')
    .replace(/\s+/g, '')
    .replace(/\u2212/g, '-');
  if (!s) return null;
  if (s.indexOf(',') > -1 && s.indexOf('.') > -1) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function findHeaderLoose(headers: CellValue[], name: string): number {
  const t = srCompactKey(name);
  const hs = headers.map((h) => srCompactKey(h));
  for (let i = 0; i < hs.length; i += 1) if (hs[i] === t) return i;
  for (let i = 0; i < hs.length; i += 1) if (hs[i] && hs[i].indexOf(t) === 0) return i;
  return -1;
}

export function parseFindingSheetRows(data: SheetMatrix): { ok: boolean; rows: SrFindingRow[] } {
  let hr = -1;
  for (let r = 0; r < Math.min(15, data.length); r += 1) {
    const row = data[r] || [];
    if (findHeaderLoose(row, 'STORE') > -1 && findHeaderLoose(row, 'STATUS') > -1) {
      hr = r;
      break;
    }
  }
  if (hr === -1) return { ok: false, rows: [] };

  const headers = data[hr] || [];
  const idxDate = findHeaderLoose(headers, 'DATA DATE');
  const idxDue = findHeaderLoose(headers, 'DUE DATE');
  const idxStore = findHeaderLoose(headers, 'STORE');
  const idxKlasifikasi = findHeaderLoose(headers, 'KLASIFIKASI');
  const idxSheet = findHeaderLoose(headers, 'FINDING SHEET');
  const idxItem = findHeaderLoose(headers, 'ITEM');
  const idxStatus = findHeaderLoose(headers, 'STATUS');
  const idxFollowUp = findHeaderLoose(headers, 'FOLLOW UP');

  const rows: SrFindingRow[] = [];
  for (let i = hr + 1; i < data.length; i += 1) {
    const row = data[i] || [];
    const rowStatus = srNormalizeText(row[idxStatus]);
    const rowFollowUp = idxFollowUp !== -1 ? srNormalizeText(row[idxFollowUp]) : '';

    const st = srCompactKey(rowStatus);
    const fu = srCompactKey(rowFollowUp);
    let type: 'ADJUSTMENT' | 'NOT_CLEAR' | null = null;
    if (
      st.indexOf('NOTCLEAR') === 0 ||
      st.indexOf('BELUMCLEAR') === 0 ||
      st.indexOf('UNCLEAR') === 0
    ) {
      type = 'NOT_CLEAR';
    } else if (st.indexOf('CLEAR') === 0) {
      const both = st + ' ' + fu;
      if (!/NOADJ|NONADJ|TANPAADJ|TIDAKADJ/.test(both) && both.indexOf('ADJ') > -1) {
        type = 'ADJUSTMENT';
      }
    }
    if (!type) continue;

    const rawDate = idxDate !== -1 ? row[idxDate] : '';
    const parsedDay = idxDate !== -1 ? srFindingDay(rawDate) : null;
    const rawDue = idxDue !== -1 ? row[idxDue] : '';
    const parsedDue = idxDue !== -1 ? srFindingDay(rawDue) : null;

    rows.push({
      store: srNorm(row[idxStore]),
      date: parsedDay !== null ? parsedDay : String(rawDate || '-'),
      dueDate: parsedDue !== null ? parsedDue : String(rawDue || '-'),
      sheet: idxSheet !== -1 ? srNormalizeText(row[idxSheet]) || 'LAINNYA' : 'LAINNYA',
      klasifikasi: idxKlasifikasi !== -1 ? srNormalizeText(row[idxKlasifikasi]) || '-' : '-',
      item: idxItem !== -1 ? String(row[idxItem] ?? '').trim() || '-' : '-',
      status: rowStatus,
      followUp: rowFollowUp,
      type,
    });
  }
  return { ok: true, rows };
}

function countBy<T>(arr: T[], keyFn: (x: T) => string): Array<{ name: string; count: number }> {
  const m: Record<string, number> = {};
  arr.forEach((x) => {
    const k = keyFn(x);
    m[k] = (m[k] || 0) + 1;
  });
  return Object.keys(m)
    .map((k) => ({ name: k, count: m[k] }))
    .sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : 1));
}

function categoryLabel(cat: string): string {
  const c = String(cat || '').trim().toUpperCase();
  if (c === 'NEW PRODUCT DEVELOPMENT' || c === 'PRODUCT DEVELOPMENT') return 'Product Development';
  if (!c) return 'Lainnya';
  return c.toLowerCase().replace(/\b[a-z]/g, (m) => m.toUpperCase());
}

function groupByCategory(items: SrVarianceItem[]): Array<{ label: string; items: SrVarianceItem[] }> {
  const order = ['Buah Potong', 'Buah Frozen', 'Cemilan', 'Product Development'];
  const map: Record<string, SrVarianceItem[]> = {};
  items.forEach((x) => {
    const lb = categoryLabel(x.category);
    if (!map[lb]) map[lb] = [];
    map[lb].push(x);
  });
  const keys = Object.keys(map).sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    const ra = ia < 0 ? 99 : ia;
    const rb = ib < 0 ? 99 : ib;
    if (ra !== rb) return ra - rb;
    return a < b ? -1 : a > b ? 1 : 0;
  });
  return keys.map((k) => ({ label: k, items: map[k] }));
}

export interface RunSrAnalysisInput {
  storeName: string;
  startDay: number;
  endDay: number;
  periodLabel: string;
  mode: SrPeriodMode;
  dataInTito?: SheetMatrix | null;
  mergesInTito?: SheetMergeRange[];
  dataWaste?: SheetMatrix | null;
  mergesWaste?: SheetMergeRange[];
  dataProcess?: SheetMatrix | null;
  dataVariance?: SheetMatrix | null;
  dataPenyusutan?: SheetMatrix | null;
  dispPenyusutan?: SheetMatrix | null;
  dataKitchen?: SheetMatrix | null;
  findingPack?: SrFindingPack | null;
  findingError?: string;
}

export function runSrStoreAnalysis(input: RunSrAnalysisInput): SrStatementResult {
  const { storeName, startDay, endDay, periodLabel, mode } = input;

  // 1. In, TITO
  const inTitoData = {
    totalTx: 0,
    issues: [] as SrInTitoIssue[],
    estimatedLoss: 0,
    priceMap: {} as Record<string, SrPriceInfo>,
  };
  if (input.dataInTito && input.dataInTito.length > 1) {
    const data = input.dataInTito;
    const effectiveSJ = expandMergedColumn(data, input.mergesInTito, 6);
    inTitoData.priceMap = buildPriceMapFromInTito(data);

    for (let i = 1; i < data.length; i += 1) {
      const row = data[i] || [];
      const day = extractDayNumber(row[0]);
      if (day === null || day < startDay || day > endDay) continue;

      const kategori = String(row[1] ?? '').trim();
      const sourceStore = String(row[2] ?? '').trim();
      const item = String(row[3] ?? '').trim();
      const uom = String(row[4] ?? '').trim();
      const qty = srToNumberOrNull(row[5]);
      const evidence = String(effectiveSJ[i] ?? '').trim();
      const status = srNormalizeText(row[7]);

      if (!item && !kategori) continue;
      inTitoData.totalTx += 1;

      const statusCompact = status.replace(/\s+/g, '');
      if (statusCompact === 'ADJUSTBYCC' || statusCompact === 'NOTCLEAR') {
        const displayStatus = statusCompact === 'ADJUSTBYCC' ? 'ADJUST BY CC' : 'NOT CLEAR';
        const reason = ['Indicator: ' + displayStatus];
        if (evidence === '') reason.push('Tidak ada evidence Surat Jalan');

        const priceInfo = lookupSrItemPrice(item, kategori, inTitoData.priceMap);
        let estValue = 0;
        if (qty !== null && priceInfo) {
          const conv = convertSrQtyToPriceUom(Math.abs(qty), uom, priceInfo.uom, item);
          if (conv.ok) estValue = Math.round(conv.qty * priceInfo.price);
        }
        inTitoData.estimatedLoss += estValue;

        inTitoData.issues.push({
          date: day,
          kategori,
          source: sourceStore,
          item,
          uom,
          qty: qty !== null ? qty : '-',
          status: displayStatus,
          issue: reason.join(' | '),
          estValue,
        });
      }
    }
  }

  // 2. Waste - Management
  const wasteData = { totalEntries: 0, issues: [] as SrWasteIssue[] };
  if (input.dataWaste && input.dataWaste.length > 1) {
    const data = input.dataWaste;
    const effectiveEvidence = expandMergedColumn(data, input.mergesWaste, 5);

    for (let i = 1; i < data.length; i += 1) {
      const row = data[i] || [];
      const day = extractDayNumber(row[0]);
      if (day === null || day < startDay || day > endDay) continue;

      const kategori = String(row[1] ?? '').trim();
      const item = String(row[2] ?? '').trim();
      const uom = String(row[3] ?? '').trim();
      const qty = srToNumberOrNull(row[4]);
      const evidence = String(effectiveEvidence[i] ?? '').trim();
      const status = srNormalizeText(row[6]);
      const remark = String(row[7] ?? 'Lainnya').trim() || 'Lainnya';
      const info = String(row[8] ?? '').trim();

      if (!item) continue;

      const katNorm = normalizeItemPriceKey(kategori);
      const itemNorm = normalizeItemPriceKey(item);
      const isLemonInfused =
        itemNorm.indexOf('LEMON INFUSED WATER') > -1 ||
        (katNorm.indexOf('INFUSED WATER') > -1 &&
          (katNorm.indexOf('LEMON') > -1 || itemNorm.indexOf('LEMON') > -1));
      if (isLemonInfused) continue;

      wasteData.totalEntries += 1;

      const isMissingEvidence = evidence === '';
      const isStatusIssue = status !== '' && status !== 'CLEAR';
      if (isMissingEvidence || isStatusIssue) {
        const reason: string[] = [];
        if (isStatusIssue) reason.push('Indicator: ' + status);
        if (isMissingEvidence) reason.push('Evidence foto kosong');
        if (info) reason.push('Ket: ' + info);

        wasteData.issues.push({
          date: day,
          kategori,
          item,
          uom,
          qty: qty !== null ? qty : '-',
          remark,
          status: status || 'KOSONG',
          issue: reason.join(' | '),
        });
      }
    }
  }

  // 2b. Process - Management
  const processData = {
    totalEntries: 0,
    adjustCount: 0,
    notClearCount: 0,
    issues: [] as SrProcessIssue[],
  };
  if (input.dataProcess && input.dataProcess.length > 1) {
    const data = input.dataProcess;
    for (let i = 1; i < data.length; i += 1) {
      const row = data[i] || [];
      const day = extractDayNumber(row[0]);
      if (day === null || day < startDay || day > endDay) continue;

      const kategori = String(row[1] ?? '').trim();
      const item = String(row[2] ?? '').trim();
      const uom = String(row[3] ?? '').trim();
      const procQty = srToNumberOrNull(row[4]);
      const uom2 = String(row[5] ?? '').trim();
      const hasilQty = srToNumberOrNull(row[6]);
      const statusCompact = srNormalizeText(row[7]).replace(/\s+/g, '');

      if (!item) continue;
      processData.totalEntries += 1;

      if (statusCompact === 'ADJUSTBYCC' || statusCompact === 'NOTCLEAR') {
        const isAdj = statusCompact === 'ADJUSTBYCC';
        if (isAdj) processData.adjustCount += 1;
        else processData.notClearCount += 1;
        const displayStatus = isAdj ? 'ADJUST BY CC' : 'NOT CLEAR';
        processData.issues.push({
          date: day,
          kategori,
          item,
          uom,
          procQty: procQty !== null ? procQty : '-',
          uom2,
          hasilQty: hasilQty !== null ? hasilQty : '-',
          status: displayStatus,
          issue: 'Indicator: ' + displayStatus,
        });
      }
    }
  }

  // 3. Variance - Usage
  const varianceData = {
    summaryItems: [] as SrVarianceItem[],
    grandTotalLossRp: 0,
    grandOveruseRp: 0,
    grandUnderuseRp: 0,
  };
  if (input.dataVariance && input.dataVariance.length > 2) {
    const data = input.dataVariance;
    const itemMap: Record<
      string,
      SrVarianceItem & { _price: SrPriceInfo | null; _dirVariance: number }
    > = {};
    let currentCategory = '';

    for (let r = 2; r < data.length; r += 1) {
      const row = data[r] || [];
      const sku = srNormalizeText(row[0]);
      const itemName = String(row[1] ?? '').trim();
      const uom = String(row[2] ?? '').trim();

      if (sku === 'SKU') {
        currentCategory = itemName;
        continue;
      }
      if (!itemName) continue;

      const priceInfo = lookupSrItemPrice(itemName, currentCategory, inTitoData.priceMap);

      for (let d = startDay; d <= endDay; d += 1) {
        const sysCol = 4 + (d - 1) * 5;
        const actCol = 5 + (d - 1) * 5;
        const selisihCol = 6 + (d - 1) * 5;
        const lampCol = 8 + (d - 1) * 5;
        if (lampCol >= row.length) break;

        const sys = srToNumberOrNull(row[sysCol]);
        const act = srToNumberOrNull(row[actCol]);
        const selisih = srToNumberOrNull(row[selisihCol]);
        const lamp = String(row[lampCol] ?? '').trim();

        const isRed = lamp.indexOf('🔴') > -1;
        if (lamp.indexOf('⚪') > -1) continue;
        if (sys === 0 || selisih === null) continue;

        if (isVarianceFinding(currentCategory, itemName, selisih, isRed)) {
          const key = `${currentCategory}||${itemName}`;
          if (!itemMap[key]) {
            itemMap[key] = {
              category: currentCategory,
              item: itemName,
              uom,
              redDays: [],
              totalVariance: 0,
              _dirVariance: 0,
              _price: priceInfo,
              totalLossRp: 0,
              overuseRp: 0,
              underuseRp: 0,
              priceFound: Boolean(priceInfo),
              priceLabel: priceInfo
                ? `${srFormatRupiah(priceInfo.price)}/${priceInfo.rawUom}`
                : 'Harga COGS tidak ditemukan',
              uomWarning: '',
            };
          }
          const isOveruse = act !== null && sys !== null ? act > sys : selisih > 0;
          itemMap[key]._dirVariance += isOveruse ? Math.abs(selisih) : -Math.abs(selisih);
          itemMap[key].redDays.push(d);
          itemMap[key].totalVariance += selisih;
        }
      }
    }

    varianceData.summaryItems = Object.values(itemMap)
      .map((it) => {
        const totalVariance = srRoundQty(it.totalVariance);
        let loss = 0;
        let uomWarning = '';
        if (it._price) {
          const conv = convertSrQtyToPriceUom(
            Math.abs(totalVariance),
            it.uom,
            it._price.uom,
            it.item
          );
          if (!conv.ok) {
            uomWarning = `UOM (${it.uom} vs ${it._price.rawUom})`;
          } else {
            loss = Math.round(conv.qty * it._price.price);
          }
        }
        let overuseRp = 0;
        let underuseRp = 0;
        if (srRoundQty(it._dirVariance) > 0) {
          overuseRp = loss;
          varianceData.grandOveruseRp += loss;
        } else {
          underuseRp = loss;
          varianceData.grandUnderuseRp += loss;
        }
        varianceData.grandTotalLossRp += loss;

        return {
          category: it.category,
          item: it.item,
          uom: it.uom,
          redDays: it.redDays,
          totalVariance,
          totalLossRp: loss,
          overuseRp,
          underuseRp,
          priceFound: it.priceFound,
          priceLabel: it.priceLabel,
          uomWarning,
        };
      })
      .sort((a, b) => b.redDays.length - a.redDays.length || b.totalLossRp - a.totalLossRp);
  }

  // 4. Penyusutan
  const penyusutanData = { summaryItems: [] as SrPenyusutanItem[], grandTotalLossRp: 0 };
  if (input.dataPenyusutan && input.dataPenyusutan.length > 2) {
    const data = input.dataPenyusutan;
    const disp = input.dispPenyusutan || [];
    const itemMap: Record<string, SrPenyusutanItem & { _price: SrPriceInfo | null }> = {};

    for (let r = 2; r < data.length; r += 1) {
      const row = data[r] || [];
      const dispRow = disp[r] || [];
      const itemName = String(row[1] ?? '').trim();
      const uom = String(row[2] ?? '').trim();
      if (!itemName || srNormalizeText(itemName) === 'BUAH POTONG') continue;

      for (let d = startDay; d <= endDay; d += 1) {
        const varQtyCol = 6 + (d - 1) * 5;
        const varPctCol = 7 + (d - 1) * 5;
        const lampCol = 8 + (d - 1) * 5;
        if (lampCol >= row.length) break;

        const varQty = srToNumberOrNull(row[varQtyCol]);
        const varPct = parsePercentDisplay(dispRow[varPctCol] ?? row[varPctCol]);
        const lamp = String(dispRow[lampCol] ?? row[lampCol] ?? '').trim();
        const isRed = lamp.indexOf('🔴') > -1;

        if (lamp.indexOf('⚪') > -1) continue;
        if (varQty === null || varPct === null) continue;
        if (isRed && varQty === 0 && varPct === 0) continue;
        if (varPct === 0) continue;
        if (Math.abs(varPct) === 100) continue;

        const isFinding = varQty > 0 || (isRed && Math.abs(varPct) > 6);
        if (isFinding) {
          if (!itemMap[itemName]) {
            const priceInfo = lookupSrItemPrice(itemName, 'BUAH POTONG', inTitoData.priceMap);
            itemMap[itemName] = {
              item: itemName,
              uom,
              redDays: [],
              totalShrinkageQty: 0,
              totalLossRp: 0,
              _price: priceInfo,
              priceFound: Boolean(priceInfo),
              priceLabel: priceInfo
                ? `${srFormatRupiah(priceInfo.price)}/${priceInfo.rawUom}`
                : 'Harga COGS tidak ditemukan',
              uomWarning: '',
            };
          }
          itemMap[itemName].redDays.push(d);
          itemMap[itemName].totalShrinkageQty += varQty;
        }
      }
    }

    penyusutanData.summaryItems = Object.values(itemMap)
      .map((it) => {
        const totalShrinkageQty = srRoundQty(it.totalShrinkageQty);
        let loss = 0;
        let uomWarning = '';
        if (it._price) {
          const conv = convertSrQtyToPriceUom(
            Math.abs(totalShrinkageQty),
            it.uom,
            it._price.uom,
            it.item
          );
          if (!conv.ok) {
            uomWarning = `UOM (${it.uom} vs ${it._price.rawUom})`;
          } else {
            loss = Math.round(conv.qty * it._price.price);
          }
        }
        penyusutanData.grandTotalLossRp += loss;
        return {
          item: it.item,
          uom: it.uom,
          redDays: it.redDays,
          totalShrinkageQty,
          totalLossRp: loss,
          priceFound: it.priceFound,
          priceLabel: it.priceLabel,
          uomWarning,
        };
      })
      .sort((a, b) => b.redDays.length - a.redDays.length || b.totalLossRp - a.totalLossRp);
  }

  // 5. Kitchen Supplies - SO
  const kitchenData = { issues: [] as SrKitchenIssue[] };
  if (input.dataKitchen && input.dataKitchen.length > 3) {
    const data = input.dataKitchen;
    for (let r = 3; r < data.length; r += 1) {
      const row = data[r] || [];
      const itemName = String(row[1] ?? '').trim();
      const uom = String(row[2] ?? '').trim();
      if (!itemName || srNormalizeText(itemName) === 'KITCHEN SUPPLIES') continue;

      for (let d = startDay; d <= endDay; d += 1) {
        const endStockCol = 7 + (d - 1) * 3;
        const usageCol = 8 + (d - 1) * 3;
        if (usageCol >= row.length) break;

        const endStock = srToNumberOrNull(row[endStockCol]);
        const usage = srToNumberOrNull(row[usageCol]);

        if (usage !== null && usage < 0) {
          kitchenData.issues.push({
            date: d,
            item: itemName,
            uom,
            endStock: endStock !== null ? endStock : '-',
            usage,
            issue: `Minus Usage (${usage} ${uom}) - Indikasi kesalahan input SO / In`,
          });
        } else if (endStock !== null && endStock < 0) {
          kitchenData.issues.push({
            date: d,
            item: itemName,
            uom,
            endStock,
            usage: usage !== null ? usage : '-',
            issue: `Ending Stock Minus (${endStock} ${uom})`,
          });
        }
      }
    }
  }

  // 6. Store Findings
  const openFindings = {
    storeName,
    startDay,
    endDay,
    items: [] as SrFindingItemView[],
    sheets: [] as Array<{
      sheet: string;
      total: number;
      adjustment: number;
      notClear: number;
      klasifikasi: Array<{ name: string; count: number }>;
      items: Array<{ name: string; count: number }>;
    }>,
    adjustment: 0,
    notClear: 0,
    note: '',
    file: input.findingPack?.file || '',
  };

  if (input.findingError) {
    openFindings.note = 'Gagal membuka file Finding: ' + input.findingError;
  } else if (input.findingPack) {
    let noDate = 0;
    const mine = input.findingPack.rows.filter((r) => {
      if (!findingStoreMatches(r.store, storeName)) return false;
      if (typeof r.date !== 'number') {
        noDate += 1;
        return false;
      }
      return r.date >= startDay && r.date <= endDay;
    });

    mine.forEach((r) => {
      if (r.type === 'ADJUSTMENT') openFindings.adjustment += 1;
      else openFindings.notClear += 1;
      openFindings.items.push({
        date: r.date,
        dueDate: r.dueDate,
        sheet: r.sheet,
        klasifikasi: r.klasifikasi,
        item: r.item,
        status: r.status,
        followUp: r.followUp,
      });
    });

    const bySheet: Record<string, SrFindingRow[]> = {};
    mine.forEach((r) => {
      if (!bySheet[r.sheet]) bySheet[r.sheet] = [];
      bySheet[r.sheet].push(r);
    });

    openFindings.sheets = Object.keys(bySheet)
      .map((sn) => {
        const rows = bySheet[sn];
        return {
          sheet: sn,
          total: rows.length,
          adjustment: rows.filter((r) => r.type === 'ADJUSTMENT').length,
          notClear: rows.filter((r) => r.type === 'NOT_CLEAR').length,
          klasifikasi: countBy(rows, (r) => r.klasifikasi),
          items: countBy(rows, (r) => r.item),
        };
      })
      .sort((a, b) => b.total - a.total);

    const baseNote = input.findingPack.notes.join(' ');
    openFindings.note =
      baseNote +
      (noDate > 0
        ? `${baseNote ? ' ' : ''}${noDate} temuan tanpa DATA DATE valid tidak dihitung.`
        : '');
  }

  // 7. Build Statement Sections, RCA & Rekomendasi
  const sections: Record<SrAspectKey, SrSectionBlock> = {
    inTito: {
      title: 'Verifikasi Mutasi & Penerimaan Barang (In, TITO)',
      lines: (() => {
        const L: string[] = [];
        if (inTitoData.issues.length === 0) {
          L.push(
            `   - Seluruh transaksi IN dan TITO (${inTitoData.totalTx} transaksi) berstatus CLEAR (tidak ditemukan indikator ADJUST BY CC maupun NOT CLEAR).`
          );
        } else {
          L.push(
            `   - Dari ${inTitoData.totalTx} transaksi, ditemukan ${inTitoData.issues.length} transaksi dengan indikator ADJUST BY CC / NOT CLEAR:`
          );
          inTitoData.issues.slice(0, 6).forEach((it) => {
            L.push(
              `     \u2022 Tgl ${it.date} | ${it.kategori} - ${it.item} (${it.qty} ${it.uom}) -> ${it.issue}`
            );
          });
          if (inTitoData.issues.length > 6) {
            L.push(`     \u2022 ...dan ${inTitoData.issues.length - 6} transaksi lainnya.`);
          }
          if (inTitoData.estimatedLoss > 0) {
            L.push(
              `   - Estimasi nilai persediaan terdampak (ADJUST BY CC / NOT CLEAR): ${srFormatRupiah(inTitoData.estimatedLoss)}.`
            );
          }
        }
        return L;
      })(),
    },
    waste: {
      title: 'Pengendalian Waste (Waste Management)',
      lines: (() => {
        const L: string[] = [];
        if (wasteData.totalEntries === 0) {
          L.push('   - Tidak terdapat pencatatan waste pada periode ini.');
        } else if (wasteData.issues.length === 0) {
          L.push(
            `   - Tercatat ${wasteData.totalEntries} entri waste dan seluruhnya telah dilengkapi evidence valid serta berstatus CLEAR.`
          );
        } else {
          L.push(
            `   - Dari ${wasteData.totalEntries} entri waste, terdapat ${wasteData.issues.length} item yang memerlukan penyesuaian / belum valid:`
          );
          wasteData.issues.slice(0, 5).forEach((x) => {
            L.push(
              `     \u2022 Tgl ${x.date} | ${x.item} (${x.qty} ${x.uom}, ${x.remark}) -> ${x.issue}`
            );
          });
          if (wasteData.issues.length > 5) {
            L.push(`     \u2022 ...dan ${wasteData.issues.length - 5} entri lainnya.`);
          }
        }
        return L;
      })(),
    },
    process: {
      title: 'Pengendalian Proses Produksi (Process - Management)',
      lines: (() => {
        const L: string[] = [];
        if (processData.totalEntries === 0) {
          L.push('   - Tidak terdapat inputan proses pada periode ini.');
        } else if (processData.issues.length === 0) {
          L.push(
            `   - Tercatat ${processData.totalEntries} inputan proses dan seluruhnya berstatus CLEAR (tidak ditemukan indikator ADJUST BY CC maupun NOT CLEAR).`
          );
        } else {
          L.push(
            `   - Dari ${processData.totalEntries} inputan proses, ditemukan ${processData.issues.length} inputan dengan indikator ADJUST BY CC / NOT CLEAR (ADJUST BY CC: ${processData.adjustCount} | NOT CLEAR: ${processData.notClearCount}):`
          );
          processData.issues.slice(0, 6).forEach((x) => {
            const hasil =
              x.hasilQty !== '-' && x.hasilQty !== ''
                ? ` -> hasil ${x.hasilQty}${x.uom2 ? ' ' + x.uom2 : ''}`
                : '';
            L.push(
              `     \u2022 Tgl ${x.date} | ${x.kategori} - ${x.item} (proses ${x.procQty} ${x.uom}${hasil}) -> ${x.issue}`
            );
          });
          if (processData.issues.length > 6) {
            L.push(`     \u2022 ...dan ${processData.issues.length - 6} inputan lainnya.`);
          }
        }
        return L;
      })(),
    },
    variance: {
      title: 'Efisiensi Pemakaian Bahan Baku (Variance Usage)',
      lines: (() => {
        const L: string[] = [];
        if (varianceData.summaryItems.length === 0) {
          L.push(
            '   - Pemakaian bahan baku aktual terhadap standar berada dalam batas toleransi (tidak ada temuan variance).'
          );
        } else {
          L.push(
            `   - Terdapat ${varianceData.summaryItems.length} item bahan baku dengan deviasi di luar toleransi dengan estimasi total kerugian/selisih sistem sebesar ${srFormatRupiah(varianceData.grandTotalLossRp)} (Lebih Pakai: ${srFormatRupiah(varianceData.grandOveruseRp)} | Selisih Sistem: ${srFormatRupiah(varianceData.grandUnderuseRp)}):`
          );
          const groups = groupByCategory(varianceData.summaryItems);
          groups.forEach((g, gi) => {
            L.push(`   {n}.${gi + 1} ${g.label} (${g.items.length} item)`);
            g.items.forEach((x) => {
              const rpTxt = x.priceFound ? ` | Kerugian: ${srFormatRupiah(x.totalLossRp)}` : '';
              L.push(
                `     \u2022 ${x.item}: Temuan ${x.redDays.length}x (Tgl: ${x.redDays.join(', ')}), akumulasi selisih ${x.totalVariance.toFixed(2)} ${x.uom}${rpTxt}.`
              );
            });
          });
        }
        return L;
      })(),
    },
    penyusutan: {
      title: 'Monitoring Penyusutan Bahan Baku (Shrinkage)',
      lines: (() => {
        const L: string[] = [];
        if (penyusutanData.summaryItems.length === 0) {
          L.push(
            '   - Tingkat penyusutan proses potong berada dalam standar rendemen yang ditetapkan.'
          );
        } else {
          L.push(
            `   - Terdapat ${penyusutanData.summaryItems.length} item buah potong dengan temuan penyusutan (surplus / susut > 6%)${
              penyusutanData.grandTotalLossRp > 0
                ? ` dengan estimasi nilai penyusutan sebesar ${srFormatRupiah(penyusutanData.grandTotalLossRp)}`
                : ''
            }:`
          );
          penyusutanData.summaryItems.slice(0, 5).forEach((x) => {
            const rpTxt =
              x.priceFound && x.totalLossRp > 0
                ? ` | Nilai: ${srFormatRupiah(x.totalLossRp)}`
                : '';
            L.push(
              `     \u2022 ${x.item}: Temuan sebanyak ${x.redDays.length}x (Tgl: ${x.redDays.join(', ')}), total selisih susut ${x.totalShrinkageQty.toFixed(2)} ${x.uom}${rpTxt}.`
            );
          });
          if (penyusutanData.summaryItems.length > 5) {
            L.push(
              `     \u2022 ...dan ${penyusutanData.summaryItems.length - 5} item lainnya. (Terlampir)`
            );
          }
        }
        return L;
      })(),
    },
    kitchen: {
      title: 'Pengendalian Perlengkapan Operasional (Kitchen Supplies - SO)',
      lines: (() => {
        const L: string[] = [];
        if (kitchenData.issues.length === 0) {
          L.push(
            '   - Pencatatan penggunaan dan ending stock Kitchen Supplies terpantau wajar tanpa anomali minus.'
          );
        } else {
          L.push(`   - Ditemukan ${kitchenData.issues.length} anomali pencatatan Kitchen Supplies:`);
          kitchenData.issues.slice(0, 5).forEach((x) => {
            L.push(`     \u2022 Tgl ${x.date} | ${x.item} -> ${x.issue}`);
          });
          if (kitchenData.issues.length > 5) {
            L.push(`     \u2022 ...dan ${kitchenData.issues.length - 5} anomali lainnya.`);
          }
        }
        return L;
      })(),
    },
    finding: {
      title: 'STATUS REKAP FINDING',
      lines: (() => {
        const L: string[] = [];
        if (openFindings.note) L.push('   - Catatan Sistem: ' + openFindings.note);
        if (openFindings.items.length === 0) {
          if (!openFindings.note) {
            L.push(
              `   - Store ${openFindings.storeName} tidak memiliki temuan finding berstatus CLEAR - ADJUSTMENT maupun NOT CLEAR pada periode Data Date Tgl ${openFindings.startDay} s.d. ${openFindings.endDay}.`
            );
          }
        } else {
          L.push(
            `   - Store ${openFindings.storeName} terdapat ${openFindings.items.length} temuan finding pada periode Data Date Tgl ${openFindings.startDay} s.d. ${openFindings.endDay} (CLEAR - ADJUSTMENT: ${openFindings.adjustment} | NOT CLEAR: ${openFindings.notClear}), yaitu:`
          );
          openFindings.sheets.forEach((s, si) => {
            const n = si + 1;
            L.push(
              `${n}. Sheet ${s.sheet}: ${s.total} temuan (CLEAR - ADJUSTMENT: ${s.adjustment} | NOT CLEAR: ${s.notClear})`
            );
            L.push(`   ${n}.1 Klasifikasi (${s.klasifikasi.length})`);
            s.klasifikasi.forEach((k) => {
              L.push(`     \u2022 ${k.name}: ${k.count} temuan`);
            });
            L.push(`   ${n}.2 Item (${s.items.length})`);
            s.items.slice(0, 8).forEach((it) => {
              L.push(`     \u2022 ${it.name}: ${it.count}x`);
            });
            const rest = s.items.length - 8;
            if (rest > 0) L.push(`     \u2022 ...dan ${rest} item lainnya. (Terlampir)`);
          });
        }
        return L;
      })(),
    },
  };

  const rca: SrRcaBlock = {
    points: [
      {
        keys: ['inTito', 'kitchen'],
        hasIssue: inTitoData.issues.length > 0 || kitchenData.issues.length > 0,
        text: '- Aspek Administrasi & Mutasi: Adanya transaksi penerimaan barang (In, TITO) dengan indikator ADJUST BY CC atau NOT CLEAR, serta ketidakakuratan Stock Opname harian, menyebabkan distorsi saldo sistem (sistem minus/surplus semu) dan berisiko menimbulkan kerugian selisih barang terhadap Surat Jalan.',
      },
      {
        keys: ['process'],
        hasIssue: processData.issues.length > 0,
        text: '- Aspek Proses Produksi: Inputan proses (Process - Management) dengan indikator ADJUST BY CC atau NOT CLEAR menunjukkan pencatatan qty proses / hasil yang belum sesuai, sehingga yield produksi tidak dapat divalidasi dan berpotensi menutupi selisih bahan baku.',
      },
      {
        keys: ['variance', 'penyusutan'],
        hasIssue: varianceData.summaryItems.length > 0 || penyusutanData.summaryItems.length > 0,
        text: '- Aspek Operasional & Produksi: Tingginya frekuensi temuan Variance Usage dan Penyusutan mengindikasikan ketidakdisiplinan takaran resep (over-portioning), proses trimming/potong buah yang tidak sesuai standar rendemen, atau potensi kehilangan stok yang tidak tercatat.',
      },
      {
        keys: ['waste'],
        hasIssue: wasteData.issues.length > 0,
        text: '- Aspek Pengendalian Waste: Pencatatan waste tanpa bukti foto valid atau dengan status penyesuaian menghambat validasi beban kerusakan produk.',
      },
    ],
    finance:
      '- Dampak Finansial: Jika penyimpangan di atas tidak segera dikoreksi, selisih stok akan terakumulasi menjadi pembengkakan beban pokok penjualan (COGS Overrun) dan menggerus margin keuntungan store (Margin Erosion).',
    none: '- Tidak ditemukan indikasi kebocoran biaya yang signifikan pada aspek yang dipilih. Kedisiplinan pencatatan harian perlu dipertahankan.',
  };

  const rekom: SrRekomItem[] = [
    {
      keys: ['finding'],
      text: 'Store Manager wajib menyelesaikan seluruh tunggakan finding (NOT CLEAR) beserta lampiran evidence yang valid sebelum melewati batas Due Date, serta mencegah pengulangan temuan yang telah diselesaikan melalui ADJUSTMENT.',
    },
    {
      keys: ['inTito'],
      text: 'Melakukan verifikasi ulang kesesuaian fisik vs Surat Jalan pada setiap transaksi In, TITO yang berstatus ADJUST BY CC maupun NOT CLEAR agar segera terselesaikan.',
    },
    {
      keys: ['waste'],
      text: 'Memastikan setiap pencatatan waste dilengkapi foto evidence yang valid dan status CLEAR sebelum akhir hari operasional.',
    },
    {
      keys: ['process'],
      text: 'Memastikan setiap inputan proses (Process Qty dan Hasil Qty) dicatat akurat sesuai fisik dan diselesaikan hingga berstatus CLEAR, terutama inputan ADJUST BY CC maupun NOT CLEAR.',
    },
    {
      keys: ['variance', 'penyusutan'],
      text: 'Memperketat pengawasan takaran saji (recipe compliance) dan proses pemotongan buah pada item dengan temuan berulang.',
    },
    {
      keys: ['kitchen'],
      text: 'Memperbaiki input Stock Opname dan penerimaan Kitchen Supplies agar tidak terjadi usage atau ending stock minus.',
    },
  ];

  return {
    success: true,
    storeName,
    findingFile: openFindings.file,
    meta: {
      storeName,
      periodLabel: periodLabel || `Tgl ${startDay} - ${endDay}`,
      startDay,
      endDay,
      mode,
    },
    sections,
    rca,
    rekom,
    details: {
      inTito: inTitoData.issues,
      waste: wasteData.issues,
      process: processData.issues,
      processTotals: {
        total: processData.totalEntries,
        adjustment: processData.adjustCount,
        notClear: processData.notClearCount,
      },
      variance: varianceData.summaryItems,
      varianceTotals: {
        totalLossRp: varianceData.grandTotalLossRp,
        overuseRp: varianceData.grandOveruseRp,
        underuseRp: varianceData.grandUnderuseRp,
      },
      penyusutan: penyusutanData.summaryItems,
      penyusutanTotals: { totalLossRp: penyusutanData.grandTotalLossRp },
      kitchen: kitchenData.issues,
      finding: openFindings.items,
      findingStats: {
        total: openFindings.items.length,
        adjustment: openFindings.adjustment,
        notClear: openFindings.notClear,
      },
    },
    counts: {
      inTito: inTitoData.issues.length,
      waste: wasteData.issues.length,
      process: processData.issues.length,
      variance: varianceData.summaryItems.length,
      penyusutan: penyusutanData.summaryItems.length,
      kitchen: kitchenData.issues.length,
      finding: openFindings.items.length,
    },
  };
}

const SR_FILTER_LABELS: Record<SrAspectKey, string> = {
  inTito: 'In, TITO',
  waste: 'Waste',
  process: 'Process - Management',
  variance: 'Variance Usage',
  penyusutan: 'Penyusutan',
  kitchen: 'Kitchen Supplies - SO',
  finding: 'Finding',
};

const SR_OPS_KEYS: SrAspectKey[] = [
  'inTito',
  'waste',
  'process',
  'variance',
  'penyusutan',
  'kitchen',
];

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

export function reportTitleForMode(mode: SrPeriodMode): string {
  return `STATEMENT COST CONTROL - ${mode === 'monthly' ? 'MONTHLY' : 'WEEKLY'} EVALUATION REPORT`;
}

export function composeSrStatementText(r: SrStatementResult, f: SrFilters): string {
  if (!r.success || !r.meta || !r.counts || !r.sections || !r.rca || !r.rekom || !r.details) {
    return `=== STORE: ${r.storeName} ===\n[GAGAL MEMUAT DATA: ${r.error || 'Error tidak diketahui'}]`;
  }

  const m = r.meta;
  const c = r.counts;
  const S = r.sections;
  const L: string[] = [];

  const selOps = SR_OPS_KEYS.filter((k) => f[k]);
  const finOn = Boolean(f.finding);
  const allFilterKeys = Object.keys(SR_FILTER_LABELS) as SrAspectKey[];
  const scope = allFilterKeys.filter((k) => f[k]).map((k) => SR_FILTER_LABELS[k]);
  const fs = r.details.findingStats || { total: c.finding, adjustment: 0, notClear: 0 };
  const totalIssues = selOps.reduce((a, k) => a + (c[k] || 0), 0);
  let sec = 0;

  L.push('==================================================================');
  L.push(reportTitleForMode(m.mode));
  L.push('==================================================================');
  L.push(`Store          : ${m.storeName}`);
  L.push(
    `Periode Audit  : ${m.periodLabel}${
      /^Tanggal /.test(m.periodLabel) ? '' : ` (Tanggal ${m.startDay} s.d. ${m.endDay})`
    }`
  );
  if (finOn) {
    L.push(
      `Status Finding : ${c.finding} Temuan (CLEAR - ADJUSTMENT: ${fs.adjustment} | NOT CLEAR: ${fs.notClear})`
    );
  }
  if (scope.length && scope.length < allFilterKeys.length) {
    L.push(`Cakupan Laporan: ${scope.join(', ')}`);
  }
  L.push('------------------------------------------------------------------');
  L.push('');

  if (!selOps.length && !finOn) {
    L.push('Tidak ada aspek yang dipilih pada filter.');
    return L.join('\n');
  }

  // I. Ringkasan
  L.push(`${ROMAN[sec++]}. RINGKASAN KONDISI PENGENDALIAN BIAYA`);
  if (totalIssues === 0 && (!finOn || c.finding === 0)) {
    L.push(
      `Pada aspek yang dievaluasi (${scope.join(', ')}), pengendalian biaya dan kepatuhan administrasi Data Analysis pada periode ini berjalan baik tanpa ditemukan deviasi kritikal maupun tunggakan temuan.`
    );
  } else {
    let t = `Berdasarkan hasil verifikasi dan evaluasi Data Analysis pada periode ${m.periodLabel} (cakupan: ${scope.join(', ')}), ditemukan ${totalIssues} titik penyimpangan operasional`;
    if (finOn) {
      t += ` serta ${c.finding} temuan pada rekap monitoring finding (CLEAR - ADJUSTMENT: ${fs.adjustment}, NOT CLEAR: ${fs.notClear})`;
    }
    L.push(t + '.');
  }
  L.push('');

  // II. Evaluasi per aspek
  if (selOps.length) {
    L.push(`${ROMAN[sec++]}. EVALUASI TEMUAN HARIAN PER ASPEK`);
    selOps.forEach((k, i) => {
      if (i > 0) L.push('');
      L.push(`${i + 1}. ${S[k].title}`);
      S[k].lines.forEach((x) => L.push(x.replace(/\{n\}/g, String(i + 1))));
    });
    L.push('');
  }

  // III. Finding
  if (finOn) {
    L.push(`${ROMAN[sec++]}. ${S.finding.title}`);
    S.finding.lines.forEach((x) => L.push(x));
    L.push('');
  }

  // IV. RCA
  if (selOps.length) {
    L.push(`${ROMAN[sec++]}. ROOT CAUSE ANALYSIS (RCA) & DAMPAK TERHADAP COGS`);
    const pts = r.rca.points.filter((p) => p.hasIssue && p.keys.some((k) => f[k]));
    if (!pts.length) {
      L.push(r.rca.none);
    } else {
      pts.forEach((p) => L.push(p.text));
      L.push(r.rca.finance);
    }
    L.push('');
  }

  // V. Rekomendasi
  const recs = r.rekom.filter((x) => x.keys.some((k) => f[k]));
  if (recs.length) {
    L.push(`${ROMAN[sec++]}. REKOMENDASI TINDAK LANJUT`);
    recs.forEach((x, i) => L.push(`${i + 1}. ${x.text}`));
    L.push('');
  }

  // VI. Kesimpulan
  L.push(`${ROMAN[sec++]}. KESIMPULAN`);
  const asp: Array<{ n: string; c: number; t: string; ok: string }> = [];
  if (f.inTito) {
    asp.push({
      n: 'In, TITO',
      c: c.inTito,
      t: `${c.inTito} transaksi berindikator ADJUST BY CC / NOT CLEAR`,
      ok: 'tidak ditemukan transaksi berindikator ADJUST BY CC / NOT CLEAR',
    });
  }
  if (f.waste) {
    asp.push({
      n: 'Waste',
      c: c.waste,
      t: `${c.waste} entri waste belum valid / belum CLEAR`,
      ok: 'seluruh entri waste valid dan CLEAR',
    });
  }
  if (f.process) {
    const pt = r.details.processTotals;
    asp.push({
      n: 'Process - Management',
      c: c.process,
      t: `${c.process} dari ${pt.total} inputan proses berindikator ADJUST BY CC / NOT CLEAR (ADJUST BY CC: ${pt.adjustment} | NOT CLEAR: ${pt.notClear})`,
      ok: `seluruh ${pt.total} inputan proses berstatus CLEAR`,
    });
  }
  if (f.variance) {
    asp.push({
      n: 'Variance Usage',
      c: c.variance,
      t: `${c.variance} item temuan variance${
        r.details.varianceTotals.totalLossRp > 0
          ? ` dengan estimasi selisih ${srFormatRupiah(r.details.varianceTotals.totalLossRp)}`
          : ''
      }`,
      ok: 'pemakaian bahan baku dalam batas toleransi',
    });
  }
  if (f.penyusutan) {
    asp.push({
      n: 'Penyusutan',
      c: c.penyusutan,
      t: `${c.penyusutan} item temuan penyusutan (surplus / susut > 6%)`,
      ok: 'penyusutan dalam standar rendemen',
    });
  }
  if (f.kitchen) {
    asp.push({
      n: 'Kitchen Supplies',
      c: c.kitchen,
      t: `${c.kitchen} anomali pencatatan (usage / ending stock minus)`,
      ok: 'tidak ada anomali minus',
    });
  }
  if (finOn) {
    asp.push({
      n: 'Finding',
      c: c.finding,
      t: `${c.finding} temuan finding (CLEAR - ADJUSTMENT: ${fs.adjustment} | NOT CLEAR: ${fs.notClear})`,
      ok: 'tidak ada temuan finding pada periode ini',
    });
  }

  const totalAll = asp.reduce((a, x) => a + x.c, 0);
  if (totalAll === 0) {
    L.push(
      `Berdasarkan evaluasi periode ${m.periodLabel}, pengendalian biaya store ${m.storeName} pada aspek yang dievaluasi (${scope.join(', ')}) berada dalam kondisi TERKENDALI tanpa ditemukan penyimpangan maupun tunggakan temuan. Kedisiplinan pencatatan dan kepatuhan prosedur perlu dipertahankan.`
    );
  } else {
    L.push(
      `Berdasarkan evaluasi periode ${m.periodLabel}, pengendalian biaya store ${m.storeName} masih memerlukan perbaikan dengan rincian sebagai berikut:`
    );
    asp.forEach((x) => L.push(`   - ${x.n}: ${x.c > 0 ? x.t : x.ok}.`));
    const top = asp
      .filter((x) => x.c > 0)
      .sort((a, b) => b.c - a.c)
      .slice(0, 2)
      .map((x) => x.n);
    let closing = `Aspek yang menjadi prioritas perbaikan adalah ${top.join(' dan ')}.`;
    if (finOn && fs.notClear > 0) {
      closing += ` Terdapat ${fs.notClear} temuan NOT CLEAR yang wajib segera diselesaikan sebelum melewati Due Date.`;
    }
    closing +=
      ' Store diharapkan menindaklanjuti seluruh rekomendasi di atas agar tidak terjadi akumulasi selisih yang berdampak pada COGS dan margin store.';
    L.push(closing);
  }

  return L.join('\n');
}
