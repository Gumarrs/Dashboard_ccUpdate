import {
  ARFI_MONTHS,
  type ArfiFindingItem,
  type ArfiStoreOption,
  type ArfiTargetMode,
  type CellCoord,
  type DropdownLookup,
} from './arfiConfig';
import type { SheetMergeRange } from '../car/carConfig';
import type { CellValue, SheetMatrix } from '../car/carEngine';

export function normalizeKey(s: CellValue): string {
  return String(s ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

export function compactKey(name: string): string {
  return normalizeKey(name).replace(/ /g, '');
}

export function storeMatchKey(name: string): string {
  return normalizeKey(name).split(' ').filter(Boolean).sort().join(' ');
}

export function normalizeFolderName(name: string): string {
  return normalizeKey(name).replace(/\s+/g, '');
}

export function monthLabel(month: number): string {
  const m = ARFI_MONTHS[Number(month) - 1];
  return m ? m.name : String(month);
}

export function monthTextMatches(text: string, month: number): boolean {
  const m = ARFI_MONTHS[month - 1];
  if (!m) return false;
  const tokens = normalizeKey(text).split(' ').filter(Boolean);
  const aliases = m.aliases.map((a) => normalizeKey(a));
  const two = ('0' + month).slice(-2);
  return tokens.some((t) => {
    if (t === String(month) || t === two) return true;
    return aliases.some((a) => t === a || (a.length >= 4 && t.indexOf(a) === 0));
  });
}

export function folderMatchesMonth(folderName: string, month: number): boolean {
  return monthTextMatches(folderName, month);
}

export function columnToLetter(column: number): string {
  let col = column;
  let letter = '';
  while (col > 0) {
    const temp = (col - 1) % 26;
    letter = String.fromCharCode(temp + 65) + letter;
    col = (col - temp - 1) / 26;
  }
  return letter;
}

export function rowHasAdjustByCC(row: CellValue[]): boolean {
  return row.join(' ').toUpperCase().indexOf('ADJUST BY CC') > -1;
}

export function toNumberOrNull(val: CellValue): number | null {
  if (val === '' || val === null || val === undefined) return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  const cleaned = String(val)
    .replace(/[\u00A0\s]/g, '')
    .replace(',', '.');
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Matches Apps Script `toPercentPointsOrNull_(display, raw)`:
 * When Google Sheets returns formatted display string like "12.5%", parses 12.5.
 * When only raw unformatted numeric decimal is available (e.g. 0.125), handles appropriately.
 */
export function toPercentPointsOrNull(display: CellValue, raw: CellValue): number | null {
  const s = String(display === undefined || display === null ? '' : display).trim();
  if (s) {
    const n = toNumberOrNull(s.replace(/%/g, ''));
    if (n !== null) return n;
  }
  const rawNum = toNumberOrNull(raw);
  if (rawNum === null) return null;
  // Unformatted percentage in Sheets API is a fraction (e.g., 0.12 -> 12%)
  if (Math.abs(rawNum) <= 2) {
    return rawNum * 100;
  }
  return rawNum;
}

/**
 * Converts a Google Sheets serial date number (epoch 1899-12-30) to UTC Date.
 */
export function serialNumberToUtcDate(serial: number): Date {
  const ms = Date.UTC(1899, 11, 30) + Math.round(serial) * 86400000;
  return new Date(ms);
}

/**
 * Extracts day-of-month (1-31) from a cell value (Date, Google Sheets serial date, integer, or "TGL 5").
 */
export function parseSheetDayValue(
  val: CellValue,
  year?: number,
  month?: number
): number | null {
  if (val === '' || val === null || val === undefined) return null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    if (year && val.getFullYear() !== Number(year)) return null;
    if (month && val.getMonth() + 1 !== Number(month)) return null;
    return val.getDate();
  }
  if (typeof val === 'number' && Number.isFinite(val)) {
    if (val > 25000 && val < 80000) {
      const d = serialNumberToUtcDate(val);
      if (year && d.getUTCFullYear() !== Number(year)) return null;
      if (month && d.getUTCMonth() + 1 !== Number(month)) return null;
      return d.getUTCDate();
    }
    if (Math.floor(val) === val && val >= 1 && val <= 31) return val;
    return null;
  }
  const s = String(val).trim().toUpperCase();
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) {
    const y = parseInt(iso[1], 10);
    const mo = parseInt(iso[2], 10);
    const dy = parseInt(iso[3], 10);
    if (year && y !== Number(year)) return null;
    if (month && mo !== Number(month)) return null;
    return dy >= 1 && dy <= 31 ? dy : null;
  }
  const m = s.match(/^(?:TGL\.?\s*|TANGGAL\s*)?(\d{1,2})$/);
  if (m) {
    const n = parseInt(m[1], 10);
    if (n >= 1 && n <= 31) return n;
  }
  return null;
}

export function extractStoreName(
  fileName: string,
  protectedTokens: Record<string, boolean> = {}
): string | null {
  const base = String(fileName || '')
    .replace(/\.(xlsx?|xlsm)$/i, '')
    .trim()
    .replace(/^\d{1,3}\s*[.)]\s*/, '');
  const tokens = base.split(/[\s\-\u2013\u2014:_]+/).filter(Boolean);

  const monthTokens: Record<string, boolean> = {};
  ARFI_MONTHS.forEach((m) => {
    m.aliases.forEach((a) => {
      monthTokens[normalizeKey(a)] = true;
    });
  });
  const wrapperWords: Record<string, number> = {
    DATA: 1,
    ANALYSIS: 1,
    ANALISIS: 1,
    ANALISA: 1,
    COPY: 1,
    OF: 1,
    SALINAN: 1,
    DARI: 1,
  };

  const isNoise = (t: string): boolean => {
    const k = normalizeKey(t);
    if (!k) return true;
    if (protectedTokens[k]) return false;
    if (/^20\d{2}$/.test(k) || monthTokens[k] || wrapperWords[k]) return true;
    const glued = k.match(/^([A-Z]+)(20\d{2})$/);
    return Boolean(glued && monthTokens[glued[1]]);
  };

  while (tokens.length && isNoise(tokens[0])) tokens.shift();
  while (tokens.length && isNoise(tokens[tokens.length - 1])) tokens.pop();
  const name = tokens.join(' ').trim();
  return name || null;
}

export interface RawDriveFileEntry {
  id: string;
  name: string;
  mimeType: string;
}

export function buildStoreEntries(
  files: RawDriveFileEntry[],
  regionMap: Record<string, 'REGION 1' | 'REGION 2'> = {}
): { entries: ArfiStoreOption[]; unmatchedHandle: string[] } {
  const handleByCompact: Record<string, { name: string; region: 'REGION 1' | 'REGION 2' }> = {};
  const handleByTokens: Record<string, { name: string; region: 'REGION 1' | 'REGION 2' }> = {};
  const protectedTokens: Record<string, boolean> = {};

  Object.keys(regionMap).forEach((n) => {
    const h = { name: n, region: regionMap[n] };
    handleByCompact[compactKey(n)] = h;
    handleByTokens[storeMatchKey(n)] = h;
    normalizeKey(n)
      .split(' ')
      .forEach((t) => {
        if (t) protectedTokens[t] = true;
      });
  });

  const byKey: Record<
    string,
    {
      h: { name: string; region: 'REGION 1' | 'REGION 2' } | null;
      label: string;
      info: { id: string; name: string; mimeType: string; isGoogleSheet: boolean };
    }
  > = {};

  files.forEach((f) => {
    const raw = extractStoreName(f.name, protectedTokens);
    if (!raw) return;
    const compact = compactKey(raw);
    if (!compact) return;
    const h = handleByCompact[compact] || handleByTokens[storeMatchKey(raw)] || null;
    const key = h ? 'H:' + h.name : 'F:' + compact;
    const isGs = f.mimeType === 'application/vnd.google-apps.spreadsheet';
    if (byKey[key] && (byKey[key].info.isGoogleSheet || !isGs)) return;
    byKey[key] = {
      h,
      label: raw.toUpperCase(),
      info: { id: f.id, name: f.name, mimeType: f.mimeType, isGoogleSheet: isGs },
    };
  });

  const claimed: Record<string, boolean> = {};
  const entries: ArfiStoreOption[] = Object.keys(byKey)
    .map((k) => {
      const e = byKey[k];
      const h = e.h;
      if (h) claimed[h.name] = true;
      return {
        id: e.info.id,
        name: h ? h.name : e.label,
        region: h ? h.region : ('' as const),
        matched: Boolean(h),
        fileName: e.info.name,
        mimeType: e.info.mimeType,
        isGoogleSheet: e.info.isGoogleSheet,
      };
    })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  const unmatchedHandle = Object.keys(regionMap)
    .filter((n) => !claimed[n])
    .sort();

  return { entries, unmatchedHandle };
}

export function buildStoreRegionMap(
  storeHandleData: SheetMatrix
): Record<string, 'REGION 1' | 'REGION 2'> {
  let colR1 = 1;
  let colR2 = 2;

  for (let r = 0; r < Math.min(3, storeHandleData.length); r += 1) {
    const row = storeHandleData[r] || [];
    for (let col = 0; col < row.length; col += 1) {
      const h = String(row[col] ?? '').trim().toUpperCase();
      if (h === 'REGION 1') colR1 = col;
      if (h === 'REGION 2') colR2 = col;
    }
  }

  const map: Record<string, 'REGION 1' | 'REGION 2'> = {};
  for (let r = 1; r < storeHandleData.length; r += 1) {
    const row = storeHandleData[r] || [];
    const reg1 = String(row[colR1] ?? '').trim().toUpperCase();
    const reg2 = String(row[colR2] ?? '').trim().toUpperCase();
    if (reg1 && reg1 !== 'REGION 1') map[reg1] = 'REGION 1';
    if (reg2 && reg2 !== 'REGION 2') map[reg2] = 'REGION 2';
  }
  return map;
}

export function findSheetTitleFlexible(sheetTitles: string[], targetName: string): string | null {
  const targetNorm = normalizeKey(targetName);
  for (let i = 0; i < sheetTitles.length; i += 1) {
    if (normalizeKey(sheetTitles[i]) === targetNorm) return sheetTitles[i];
  }
  for (let i = 0; i < sheetTitles.length; i += 1) {
    if (normalizeKey(sheetTitles[i]).indexOf(targetNorm) > -1) return sheetTitles[i];
  }
  return null;
}

export function isVarianceAnomaly(
  category: string,
  itemUpper: string,
  qty: number,
  lamp: string
): boolean {
  const absQty = Math.abs(qty);
  const isLampRed = lamp.indexOf('🔴') > -1;

  switch (category) {
    case 'BUAH POTONG':
    case 'BUAH FROZEN':
      if (absQty > 2) return true;
      if (absQty >= 1 && isLampRed) return true;
      return false;

    case 'BUAH PERAS':
      if (absQty > 0.5) return true;
      if (absQty >= 0.5 && isLampRed) return true;
      return false;

    case 'CEMILAN':
      if (itemUpper === 'SINGKONG') return absQty >= 87.5;
      if (itemUpper === 'KENTANG GORENG') return absQty >= 200;
      return qty !== 0 && isLampRed;

    case 'NEW PRODUCT DEVELOPMENT':
      if (itemUpper === 'KURMA') return absQty >= 50 || isLampRed;
      if (itemUpper === 'AIR KELAPA') return absQty >= 200 || isLampRed;
      if (itemUpper === 'DAGING KELAPA') return absQty >= 0.1 || isLampRed;
      if (itemUpper === 'BAKMIE' || itemUpper === 'BAKSO' || itemUpper === 'TAHU WALIK') {
        return qty !== 0 && isLampRed;
      }
      return false;

    default:
      return false;
  }
}

export interface CollectStoreFindingsInput {
  storeName: string;
  startDay: number;
  endDay: number;
  targetMode: ArfiTargetMode;
  penData?: SheetMatrix | null;
  penDisplay?: SheetMatrix | null;
  varData?: SheetMatrix | null;
  kitData?: SheetMatrix | null;
}

export interface CollectStoreFindingsOutput {
  findings: ArfiFindingItem[];
  newArrivals: string[];
  penyusutanCoords: CellCoord[];
  penyusutanFindings: number;
  varianceCoords: CellCoord[];
  varianceFindings: number;
  kitchenCoords: CellCoord[];
  kitchenFindings: number;
}

export function collectStoreFindings(
  input: CollectStoreFindingsInput
): CollectStoreFindingsOutput {
  const { storeName, startDay, endDay, targetMode } = input;
  const findings: ArfiFindingItem[] = [];
  const newArrivals: string[] = [];
  const penyusutanCoords: CellCoord[] = [];
  let penyusutanFindings = 0;
  const varianceCoords: CellCoord[] = [];
  let varianceFindings = 0;
  const kitchenCoords: CellCoord[] = [];
  let kitchenFindings = 0;

  const checkPen =
    targetMode === 'ALL' || targetMode === 'BOTH' || targetMode === 'PENYUSUTAN';
  const checkVar =
    targetMode === 'ALL' || targetMode === 'BOTH' || targetMode === 'VARIANCE';
  const checkKit = targetMode === 'ALL' || targetMode === 'KITCHEN';

  if (checkPen && input.penData && input.penData.length >= 4) {
    const penData = input.penData;
    const penDisplay = input.penDisplay || [];
    let penCategory = 'BUAH POTONG';

    for (let r = 0; r < penData.length; r += 1) {
      const row = penData[r] || [];
      if (rowHasAdjustByCC(row)) continue;

      const colA = normalizeKey(row[0]);
      const rawItem = String(row[1] ?? '').trim();
      const itemUpper = normalizeKey(rawItem);

      if (!rawItem) continue;
      if (
        colA === 'SKU' ||
        itemUpper === 'BUAH POTONG' ||
        itemUpper === 'BUAH PERAS' ||
        itemUpper === 'TOTAL'
      ) {
        if (itemUpper === 'BUAH POTONG' || itemUpper === 'BUAH PERAS') {
          penCategory = itemUpper;
        }
        continue;
      }

      const dispRow = penDisplay[r] || [];
      for (let d = startDay; d <= endDay; d += 1) {
        const sysCol = 4 + (d - 1) * 5;
        const actCol = 5 + (d - 1) * 5;
        const qtyCol = 6 + (d - 1) * 5;
        const pctCol = 7 + (d - 1) * 5;
        const lampCol = 8 + (d - 1) * 5;
        if (lampCol >= row.length) break;

        const sys = toNumberOrNull(row[sysCol]);
        const act = toNumberOrNull(row[actCol]);
        const qty = toNumberOrNull(row[qtyCol]);
        const pct = toPercentPointsOrNull(dispRow[pctCol], row[pctCol]);
        const lamp = String(row[lampCol] ?? '').trim();

        if (lamp.indexOf('\u26AA') > -1) continue;
        if (qty === null) continue;

        const isLampRed = lamp.indexOf('🔴') > -1;

        if (isLampRed && qty === 0 && (pct === 0 || pct === null)) {
          if ((sys !== null && sys !== 0) || (act !== null && act !== 0)) {
            newArrivals.push(`${storeName} | Tgl ${d} : ${rawItem} (Utuh)`);
          }
          continue;
        }

        if (isLampRed && pct !== null && Math.round(Math.abs(pct) * 100) / 100 === 100) continue;
        if (isLampRed && pct === 0) continue;

        const isPlusAnomaly = qty > 0;
        const isRedPctAnomaly = isLampRed && pct !== null && Math.abs(pct) > 6;

        if (isPlusAnomaly || isRedPctAnomaly) {
          findings.push({
            dataDate: d,
            klasifikasi: 'ANOMALI DATA',
            findingSheet: 'PENYUSUTAN',
            rawItem,
            category: penCategory,
            status: 'On Progress',
          });
          penyusutanCoords.push({ row: r, col: qtyCol }, { row: r, col: pctCol });
          penyusutanFindings += 1;
        }
      }
    }
  }

  if (checkVar && input.varData && input.varData.length >= 4) {
    const varData = input.varData;
    let currentCategory = '';
    const knownCategories = [
      'BUAH POTONG',
      'BUAH FROZEN',
      'BUAH PERAS',
      'CEMILAN',
      'NEW PRODUCT DEVELOPMENT',
    ];

    for (let r = 0; r < varData.length; r += 1) {
      const row = varData[r] || [];
      const sku = normalizeKey(row[0]);
      const rawItem = String(row[1] ?? '').trim();
      const itemUpper = normalizeKey(rawItem);

      if (!rawItem) continue;
      if (sku === 'SKU' || knownCategories.indexOf(itemUpper) > -1 || itemUpper === 'TOTAL') {
        if (knownCategories.indexOf(itemUpper) > -1) {
          currentCategory = itemUpper;
        }
        continue;
      }
      if (!currentCategory || rowHasAdjustByCC(row)) continue;

      for (let d = startDay; d <= endDay; d += 1) {
        const sysCol = 4 + (d - 1) * 5;
        const qtyCol = 6 + (d - 1) * 5;
        const lampCol = 8 + (d - 1) * 5;
        if (lampCol >= row.length) break;

        const sys = toNumberOrNull(row[sysCol]);
        const qty = toNumberOrNull(row[qtyCol]);
        const lamp = String(row[lampCol] ?? '').trim();

        if (lamp.indexOf('\u26AA') > -1) continue;
        if (qty === null) continue;
        if (sys === 0) continue;

        if (isVarianceAnomaly(currentCategory, itemUpper, qty, lamp)) {
          findings.push({
            dataDate: d,
            klasifikasi: 'DATA VARIANCE ±',
            findingSheet: 'ANALYSIS - USAGE',
            rawItem,
            category: currentCategory,
            status: 'On Progress',
          });
          varianceCoords.push({ row: r, col: qtyCol });
          varianceFindings += 1;
        }
      }
    }
  }

  if (checkKit && input.kitData && input.kitData.length >= 5) {
    const kitData = input.kitData;
    for (let r = 0; r < kitData.length; r += 1) {
      const row = kitData[r] || [];
      if (rowHasAdjustByCC(row)) continue;

      const colA = normalizeKey(row[0]);
      const rawItem = String(row[1] ?? '').trim();
      const uom = String(row[2] ?? '').trim();
      const itemUpper = normalizeKey(rawItem);

      if (!rawItem) continue;
      if (colA === 'SKU' || itemUpper === 'KITCHEN SUPPLIES' || itemUpper === 'TOTAL') {
        continue;
      }

      for (let d = startDay; d <= endDay; d += 1) {
        const usageCol = 8 + (d - 1) * 3;
        if (usageCol >= row.length) break;

        const usage = toNumberOrNull(row[usageCol]);
        if (usage === null) continue;

        if (usage < 0) {
          findings.push({
            dataDate: d,
            klasifikasi: 'Kesalahan Penginputan',
            findingSheet: 'Kitchen Supplies - SO',
            rawItem,
            uom,
            category: 'KITCHEN SUPPLIES',
            status: 'On Progress',
          });
          kitchenCoords.push({ row: r, col: usageCol });
          kitchenFindings += 1;
        }
      }
    }
  }

  return {
    findings,
    newArrivals,
    penyusutanCoords,
    penyusutanFindings,
    varianceCoords,
    varianceFindings,
    kitchenCoords,
    kitchenFindings,
  };
}

export function resolveColumnValue(
  value: string,
  dropdownInfo?: DropdownLookup | null
): string | null {
  if (!dropdownInfo || dropdownInfo.list.length === 0) return value;
  const exact = dropdownInfo.exactMap[normalizeKey(value)];
  if (exact) return exact;
  return dropdownInfo.strict ? null : value;
}

export function resolveDropdownItem(
  rawItem: string,
  findingSheet: string,
  category: string,
  dropdownInfo?: DropdownLookup | null,
  uom?: string
): string {
  const cleanRaw = String(rawItem || '').trim();
  if (!cleanRaw) return '';

  const cleanUom = String(uom || '').trim();
  const itemUpper = normalizeKey(cleanRaw);
  const sheetNorm = normalizeKey(findingSheet);
  const isGramCemilan =
    category === 'CEMILAN' && (itemUpper === 'SINGKONG' || itemUpper === 'KENTANG GORENG');
  const candidates: string[] = [];

  if (sheetNorm === 'KITCHEN SUPPLIES SO') {
    candidates.push(cleanRaw);
    if (cleanUom) candidates.push(`${cleanRaw} (${cleanUom})`);
  } else if (findingSheet === 'PENYUSUTAN') {
    candidates.push(`${cleanRaw} (Utuh)`);
    candidates.push(cleanRaw);
    candidates.push(`${cleanRaw} (Potong)`);
  } else if (findingSheet === 'ANALYSIS - USAGE') {
    if (itemUpper === 'PISANG') {
      candidates.push(`${cleanRaw} (Utuh)`);
      candidates.push(`${cleanRaw} (Potong)`);
      candidates.push(cleanRaw);
    } else if (category === 'BUAH POTONG' || category === 'BUAH FROZEN') {
      candidates.push(`${cleanRaw} (Potong)`);
      candidates.push(cleanRaw);
    } else if (category === 'BUAH PERAS') {
      candidates.push(`${cleanRaw} (Air)`);
      candidates.push(`${cleanRaw} Potong`);
      candidates.push(`${cleanRaw} (Utuh)`);
      candidates.push(cleanRaw);
    } else if (category === 'CEMILAN') {
      if (isGramCemilan) {
        candidates.push(`${cleanRaw} (Gram)`);
        candidates.push(cleanRaw);
      } else {
        candidates.push(`${cleanRaw} (Pcs)`);
        candidates.push(cleanRaw);
      }
    } else if (category === 'NEW PRODUCT DEVELOPMENT') {
      if (itemUpper === 'BAKMIE' || itemUpper === 'BAKSO' || itemUpper === 'TAHU WALIK') {
        candidates.push(`${cleanRaw} (Pcs)`);
        candidates.push(cleanRaw);
      } else if (itemUpper === 'DAGING KELAPA') {
        candidates.push(`${cleanRaw} (Kg)`);
        candidates.push(cleanRaw);
      } else if (itemUpper === 'KURMA') {
        candidates.push(`${cleanRaw} (Gram)`);
        candidates.push(cleanRaw);
      } else {
        candidates.push(
          cleanRaw,
          `${cleanRaw} (Pack)`,
          `${cleanRaw} (Pcs)`,
          `${cleanRaw} (Gram)`,
          `${cleanRaw} (Ml)`,
          `${cleanRaw} (Kg)`,
          `${cleanRaw} (Potong)`
        );
      }
    } else {
      candidates.push(
        cleanRaw,
        `${cleanRaw} (Pcs)`,
        `${cleanRaw} (Gram)`,
        `${cleanRaw} (Kg)`,
        `${cleanRaw} (Ml)`,
        `${cleanRaw} (Potong)`,
        `${cleanRaw} (Utuh)`
      );
    }
  } else {
    candidates.push(cleanRaw);
  }

  if (!dropdownInfo || dropdownInfo.list.length === 0) {
    return candidates[0];
  }

  for (let i = 0; i < candidates.length; i += 1) {
    const key = normalizeKey(candidates[i]);
    if (dropdownInfo.exactMap[key]) return dropdownInfo.exactMap[key];
  }

  const baseKey = normalizeKey(cleanRaw);
  let preferredSuffix = sheetNorm === 'KITCHEN SUPPLIES SO' ? '' : 'POTONG';
  if (findingSheet === 'PENYUSUTAN' || itemUpper === 'PISANG') {
    preferredSuffix = 'UTUH';
  } else if (category === 'CEMILAN') {
    preferredSuffix = isGramCemilan ? 'GRAM' : 'PCS';
  } else if (category === 'NEW PRODUCT DEVELOPMENT') {
    if (itemUpper === 'BAKMIE' || itemUpper === 'BAKSO' || itemUpper === 'TAHU WALIK') {
      preferredSuffix = 'PCS';
    } else if (itemUpper === 'DAGING KELAPA') {
      preferredSuffix = 'KG';
    } else if (itemUpper === 'KURMA') {
      preferredSuffix = 'GRAM';
    }
  }

  const partialMatches = dropdownInfo.list.filter((opt) => {
    const optKey = normalizeKey(opt);
    return optKey === baseKey || optKey.indexOf(baseKey + ' ') === 0;
  });

  if (partialMatches.length > 0) {
    if (preferredSuffix) {
      for (let j = 0; j < partialMatches.length; j += 1) {
        if (normalizeKey(partialMatches[j]).indexOf(preferredSuffix) > -1) {
          return partialMatches[j];
        }
      }
    }
    return partialMatches[0];
  }

  return dropdownInfo.strict ? '' : candidates[0];
}

export function findLastFilledDataRow(values: SheetMatrix): number {
  if (!values || values.length < 2) return 1;
  for (let r = values.length - 1; r >= 1; r -= 1) {
    const hasItem = String(values[r]?.[6] ?? '').trim() !== '';
    if (hasItem) return r + 1; // 1-based row number
  }
  return 1;
}

export function findOrphanBlankItemRows(values: SheetMatrix): number[] {
  const orphanRows: number[] = [];
  if (!values || values.length < 2) return orphanRows;
  for (let r = values.length - 1; r >= 1; r -= 1) {
    const row = values[r] || [];
    const hasMeta =
      String(row[0] ?? '').trim() !== '' || String(row[3] ?? '').trim() !== '';
    const hasItem = String(row[6] ?? '').trim() !== '';
    if (!hasMeta && !hasItem) continue;
    if (hasMeta && !hasItem) {
      orphanRows.push(r + 1); // 1-based row number
    } else {
      break;
    }
  }
  return orphanRows;
}

export function getExistingFindingKeys(values: SheetMatrix): Record<string, boolean> {
  const keys: Record<string, boolean> = {};
  const lastDataRow = findLastFilledDataRow(values);
  if (lastDataRow < 2) return keys;

  for (let r = 1; r < lastDataRow; r += 1) {
    const row = values[r] || [];
    const item = String(row[6] ?? '').trim();
    if (!item) continue;
    const parsedDay = parseSheetDayValue(row[0]);
    const dStr = parsedDay !== null ? String(parsedDay) : String(row[0] ?? '').trim();
    const k = [
      dStr,
      String(row[3] ?? '').trim().toUpperCase(),
      normalizeKey(row[5]),
      normalizeKey(row[4]),
      normalizeKey(item),
    ].join('|');
    keys[k] = true;
  }
  return keys;
}

export function sortRowsByDate(
  rows: Array<Array<string | number>>,
  storeOrder: string[] = []
): Array<Array<string | number>> {
  const rank: Record<string, number> = {};
  storeOrder.forEach((s, i) => {
    rank[String(s)] = i;
  });
  const storeRank = (r: Array<string | number>) => {
    const k = String(r[3]);
    return Object.prototype.hasOwnProperty.call(rank, k) ? rank[k] : storeOrder.length;
  };
  const groupRank = (r: Array<string | number>) => {
    const s = normalizeKey(r[5]);
    if (s === 'ANALYSIS USAGE') return 0;
    if (s === 'PENYUSUTAN') return 1;
    return 2;
  };

  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => {
      const ra = storeRank(a.r);
      const rb = storeRank(b.r);
      if (ra !== rb) return ra - rb;
      const sa = String(a.r[3]);
      const sb = String(b.r[3]);
      if (sa !== sb) return sa < sb ? -1 : 1;
      const ga = groupRank(a.r);
      const gb = groupRank(b.r);
      if (ga !== gb) return ga - gb;
      const da = Number(a.r[0]);
      const db = Number(b.r[0]);
      if (da !== db) return da - db;
      return a.i - b.i;
    })
    .map((x) => x.r);
}

export type SheetDateLayout =
  | {
      type: 'HORIZONTAL';
      dayMap: Record<number, { startCol: number; endCol: number }>; // 1-based inclusive
    }
  | {
      type: 'VERTICAL';
      dayMap: Record<number, Array<{ startRow: number; numRows: number }>>; // 1-based startRow
    };

export function detectSheetDateLayout(
  values: SheetMatrix,
  merges: SheetMergeRange[],
  year: number,
  month: number
): SheetDateLayout | null {
  const lastRow = values.length;
  const lastCol = values.reduce((mx, row) => Math.max(mx, row?.length || 0), 0);
  if (lastRow < 1 || lastCol < 1) return null;

  // 1. HORIZONTAL check (rows 1..6, 0-based 0..5)
  const headerRows = Math.min(6, lastRow);
  const mergeSpanAt: Record<string, { startCol: number; endCol: number }> = {};
  merges.forEach((m) => {
    if (m.startRowIndex < headerRows) {
      mergeSpanAt[`${m.startRowIndex}:${m.startColumnIndex}`] = {
        startCol: m.startColumnIndex + 1,
        endCol: m.endColumnIndex, // exclusive 0-based == inclusive 1-based
      };
    }
  });

  let bestRowDays: Record<number, { colIdx: number; startCol: number; endCol: number | null }> = {};
  let bestRowUniqueCount = 0;

  for (let r = 0; r < headerRows; r += 1) {
    const row = values[r] || [];
    const rowDays: Record<number, { colIdx: number; startCol: number; endCol: number | null }> = {};
    let uniqueCount = 0;
    for (let c = 0; c < lastCol; c += 1) {
      const dayNum = parseSheetDayValue(row[c], year, month);
      if (dayNum !== null && !rowDays[dayNum]) {
        const span = mergeSpanAt[`${r}:${c}`];
        rowDays[dayNum] = {
          colIdx: c,
          startCol: span ? span.startCol : c + 1,
          endCol: span ? span.endCol : null,
        };
        uniqueCount += 1;
      }
    }
    if (uniqueCount > bestRowUniqueCount) {
      bestRowUniqueCount = uniqueCount;
      bestRowDays = rowDays;
    }
  }

  if (bestRowUniqueCount >= 3) {
    const orderedDays = Object.keys(bestRowDays)
      .map(Number)
      .sort((a, b) => bestRowDays[a].startCol - bestRowDays[b].startCol);
    const dayMap: Record<number, { startCol: number; endCol: number }> = {};
    for (let i = 0; i < orderedDays.length; i += 1) {
      const d = orderedDays[i];
      const cur = bestRowDays[d];
      let endCol = cur.endCol;
      if (!endCol) {
        if (i + 1 < orderedDays.length) {
          endCol = bestRowDays[orderedDays[i + 1]].startCol - 1;
        } else if (i > 0) {
          const prev = dayMap[orderedDays[i - 1]];
          const prevWidth = prev.endCol - prev.startCol + 1;
          endCol = Math.min(lastCol, cur.startCol + prevWidth - 1);
        } else {
          endCol = cur.startCol;
        }
      }
      dayMap[d] = { startCol: cur.startCol, endCol: Math.max(cur.startCol, endCol) };
    }
    return { type: 'HORIZONTAL', dayMap };
  }

  // 2. VERTICAL check (cols A..C, 0-based 0..2, from row 2)
  if (lastRow < 2) return null;
  const checkCols = Math.min(3, lastCol);
  const colVals: CellValue[][] = values.map((row) =>
    Array.from({ length: checkCols }, (_, c) => row?.[c] ?? '')
  );

  // Expand vertical merges
  merges.forEach((m) => {
    if (m.startColumnIndex >= checkCols) return;
    const topVal = colVals[m.startRowIndex]?.[m.startColumnIndex];
    const rEnd = Math.min(lastRow, m.endRowIndex);
    const cEnd = Math.min(checkCols, m.endColumnIndex);
    for (let r = m.startRowIndex; r < rEnd; r += 1) {
      for (let c = m.startColumnIndex; c < cEnd; c += 1) {
        colVals[r][c] = topVal;
      }
    }
  });

  let bestCol = -1;
  let bestColHits = 0;
  for (let c = 0; c < checkCols; c += 1) {
    let hits = 0;
    for (let r = 1; r < lastRow; r += 1) {
      if (parseSheetDayValue(colVals[r][c], year, month) !== null) hits += 1;
    }
    if (hits > bestColHits) {
      bestColHits = hits;
      bestCol = c;
    }
  }

  if (bestCol >= 0 && bestColHits >= 1) {
    const rawRowsByDay: Record<number, number[]> = {};
    for (let r = 1; r < lastRow; r += 1) {
      const dayNum = parseSheetDayValue(colVals[r][bestCol], year, month);
      if (dayNum !== null) {
        if (!rawRowsByDay[dayNum]) rawRowsByDay[dayNum] = [];
        rawRowsByDay[dayNum].push(r + 1); // 1-based row
      }
    }

    const dayMap: Record<number, Array<{ startRow: number; numRows: number }>> = {};
    Object.keys(rawRowsByDay).forEach((k) => {
      const rows = rawRowsByDay[Number(k)];
      const blocks: Array<{ startRow: number; numRows: number }> = [];
      let start = rows[0];
      let prev = rows[0];
      for (let i = 1; i < rows.length; i += 1) {
        if (rows[i] === prev + 1) {
          prev = rows[i];
        } else {
          blocks.push({ startRow: start, numRows: prev - start + 1 });
          start = rows[i];
          prev = rows[i];
        }
      }
      blocks.push({ startRow: start, numRows: prev - start + 1 });
      dayMap[Number(k)] = blocks;
    });

    return { type: 'VERTICAL', dayMap };
  }

  return null;
}

export interface SheetsGridRange {
  sheetId: number;
  startRowIndex: number;
  endRowIndex: number;
  startColumnIndex: number;
  endColumnIndex: number;
}

export interface SheetsConditionalFormatRule {
  ranges?: SheetsGridRange[];
  booleanRule?: {
    condition?: Record<string, unknown>;
    format?: {
      backgroundColor?: { red?: number; green?: number; blue?: number };
      backgroundColorStyle?: { rgbColor?: { red?: number; green?: number; blue?: number } };
      [key: string]: unknown;
    };
  };
  gradientRule?: Record<string, unknown>;
}

function isWhiteRgb(rgb?: { red?: number; green?: number; blue?: number }): boolean {
  if (!rgb) return false;
  const r = rgb.red ?? 0;
  const g = rgb.green ?? 0;
  const b = rgb.blue ?? 0;
  return r >= 0.99 && g >= 0.99 && b >= 0.99;
}

/**
 * Generates Google Sheets `batchUpdate` requests that remove white-background
 * conditional formatting coverage ONLY on `targetCoords` (0-based), preserving all other cells.
 */
export function buildRemoveOverlappingWhiteCfRequests(
  sheetId: number,
  rules: SheetsConditionalFormatRule[] | undefined,
  targetCoords: CellCoord[]
): Array<Record<string, unknown>> {
  if (!rules || rules.length === 0 || targetCoords.length === 0) return [];

  const targetSet = new Set(targetCoords.map((c) => `${c.row}:${c.col}`));
  const requests: Array<Record<string, unknown>> = [];

  // Iterate backwards so deleteConditionalFormatRule indices remain valid
  for (let idx = rules.length - 1; idx >= 0; idx -= 1) {
    const rule = rules[idx];
    const fmt = rule.booleanRule?.format;
    const isWhite =
      isWhiteRgb(fmt?.backgroundColor) || isWhiteRgb(fmt?.backgroundColorStyle?.rgbColor);
    if (!isWhite || !rule.ranges || rule.ranges.length === 0) continue;

    let ruleModified = false;
    const keptRanges: SheetsGridRange[] = [];

    for (const rng of rule.ranges) {
      const r1 = rng.startRowIndex ?? 0;
      const r2 = (rng.endRowIndex ?? r1) - 1;
      const c1 = rng.startColumnIndex ?? 0;
      const c2 = (rng.endColumnIndex ?? c1) - 1;

      const hasHit = targetCoords.some(
        (tc) => tc.row >= r1 && tc.row <= r2 && tc.col >= c1 && tc.col <= c2
      );
      if (!hasHit) {
        keptRanges.push(rng);
        continue;
      }

      ruleModified = true;
      for (let r = r1; r <= r2; r += 1) {
        let segStart: number | null = null;
        for (let c = c1; c <= c2 + 1; c += 1) {
          const isTarget = c <= c2 && targetSet.has(`${r}:${c}`);
          if (!isTarget && c <= c2) {
            if (segStart === null) segStart = c;
          } else if (segStart !== null) {
            keptRanges.push({
              sheetId,
              startRowIndex: r,
              endRowIndex: r + 1,
              startColumnIndex: segStart,
              endColumnIndex: c,
            });
            segStart = null;
          }
        }
      }
    }

    if (!ruleModified) continue;

    if (keptRanges.length === 0) {
      requests.push({
        deleteConditionalFormatRule: { sheetId, index: idx },
      });
    } else {
      requests.push({
        updateConditionalFormatRule: {
          index: idx,
          sheetId,
          rule: {
            ...rule,
            ranges: keptRanges,
          },
        },
      });
    }
  }

  return requests;
}
