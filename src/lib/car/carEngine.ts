import {
  ITEM_META,
  MONTH_PREFIX,
  type CarAnomalyCostDriver,
  type CarAnomalyInTito,
  type CarAnomalyPenyusutan,
  type CarAnomalyProcess,
  type CarAnomalySO,
  type CarAnomalyVariance,
  type CarAuditResult,
  type CarNewArrival,
  type ItemMetaEntry,
  type SheetMergeRange,
} from './carConfig';

export type CellValue = string | number | boolean | Date | null | undefined;
export type SheetMatrix = CellValue[][];

export function extractSpreadsheetId(url: string): string {
  const matches = (url || '').match(/[-\w]{25,}/);
  if (!matches) throw new Error('URL atau ID Spreadsheet tidak valid.');
  return matches[0];
}

export function parseMonthFolder(name: string): number {
  const words = (name || '').toLowerCase().match(/[a-z]{3,}/g) || [];
  for (let i = 0; i < words.length; i += 1) {
    const n = MONTH_PREFIX[words[i].substring(0, 3)];
    if (n) return n;
  }
  const lead = (name || '').match(/^\s*(\d{1,2})\s*[.\-)]/);
  if (lead) {
    const v = parseInt(lead[1], 10);
    if (v >= 1 && v <= 12) return v;
  }
  return 0;
}

/**
 * Converts a Google Sheets serial date number (epoch 1899-12-30) to UTC day-of-month (1-31).
 */
function serialNumberToDay(serial: number): number {
  const ms = Date.UTC(1899, 11, 30) + Math.round(serial) * 86400000;
  return new Date(ms).getUTCDate();
}

export function getDayNumber(val: CellValue): string {
  if (val === null || val === undefined || val === '') return '';
  if (typeof val === 'number') {
    // Google Sheets serial date (roughly 1968 to 2119)
    if (val > 25000 && val < 80000) {
      return String(serialNumberToDay(val));
    }
    return String(Math.round(val));
  }
  if (val instanceof Date) return String(val.getDate());

  const str = String(val).trim();
  // ISO YYYY-MM-DD
  const iso = str.match(/^\d{4}-(\d{1,2})-(\d{1,2})/);
  if (iso) return String(parseInt(iso[2], 10));

  const match = str.match(/\b\d{1,2}\b/);
  if (match) return String(parseInt(match[0], 10));
  return str;
}

export function isDateMatch(val: CellValue, tDay: number): boolean {
  if (val === null || val === undefined || val === '') return false;
  if (val instanceof Date) return val.getDate() === tDay;
  if (typeof val === 'number') {
    if (val > 25000 && val < 80000) {
      return serialNumberToDay(val) === tDay;
    }
    return Math.round(val) === tDay;
  }
  return getDayNumber(val) === String(tDay);
}

export function cleanItemName(val: CellValue): string {
  if (!val) return '';
  let str = String(val).toLowerCase();
  str = str.replace(/[\u200B-\u200D\uFEFF]/g, '');
  str = str.replace(/\(.*?\)/g, '');
  str = str.replace(/[^a-z0-9]/g, ' ').replace(/\s+/g, ' ').trim();
  return str;
}

export function simplifyUOM(u: CellValue): string {
  if (!u) return '';
  const s = String(u).toLowerCase().trim();
  if (s === 'ball') return 'bal';
  if (s === 'botol') return 'btl';
  if (s === 'kaleng' || s === 'klg') return 'klg';
  if (s === 'gr' || s === 'gram') return 'gram';
  if (s === 'ltr' || s === 'liter') return 'liter';
  return s;
}

export function formatRupiah(num: number): string {
  if (num === null || num === undefined || Number.isNaN(num)) return 'Rp 0';
  const rounded = Math.round(num);
  const sign = rounded < 0 ? '-' : '';
  const absStr = Math.abs(rounded)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}Rp ${absStr}`;
}

function toFloat(val: CellValue): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : NaN;
  if (val === null || val === undefined || val === '') return NaN;
  return parseFloat(String(val).replace(/,/g, ''));
}

export interface PriceEntry {
  origName: string;
  price: number;
  uom: string;
  rawUom: string;
}

export function buildPriceMap(dataInTito: SheetMatrix): Record<string, PriceEntry> {
  const priceMap: Record<string, PriceEntry> = {};
  for (let r = 1; r < dataInTito.length; r += 1) {
    const row = dataInTito[r] || [];
    const rawName = row[9]; // Kolom J: COGS
    const rawPrice = row[10]; // Kolom K: PRICE
    const rawUom = row[11]; // Kolom L: UOM.1
    if (!rawName) continue;

    const priceVal = toFloat(rawPrice);
    if (Number.isNaN(priceVal) || priceVal <= 0) continue;

    const cleanKey = cleanItemName(rawName);
    if (cleanKey) {
      priceMap[cleanKey] = {
        origName: String(rawName).trim(),
        price: priceVal,
        uom: simplifyUOM(rawUom),
        rawUom: rawUom ? String(rawUom).trim() : '',
      };
    }
  }
  return priceMap;
}

export function lookupItemPrice(
  itemName: string,
  category: string,
  priceMap: Record<string, PriceEntry>
): PriceEntry | null {
  const cleanBase = cleanItemName(itemName);
  const catUpper = (category || '').toUpperCase().trim();

  if (catUpper === 'BUAH POTONG') {
    const potongKey = `${cleanBase} potong`;
    if (priceMap[potongKey]) return priceMap[potongKey];
  }

  if (priceMap[cleanBase]) return priceMap[cleanBase];

  const words = cleanBase.split(' ').filter(Boolean);
  for (const k of Object.keys(priceMap)) {
    if (k.indexOf(cleanBase) === 0 || cleanBase.indexOf(k) === 0) {
      return priceMap[k];
    }
    const allMatch = words.length > 0 && words.every((w) => k.indexOf(w) > -1);
    if (allMatch) return priceMap[k];
  }
  return null;
}

export function convertQtyToPriceUom(
  qty: number,
  fromUom: string,
  toUom: string,
  meta: ItemMetaEntry | null
): { qty: number; converted: boolean } {
  const f = simplifyUOM(fromUom);
  const t = simplifyUOM(toUom);
  if (!t || f === t) return { qty, converted: false };

  if (f === 'gram' && t === 'kg') return { qty: qty / 1000, converted: true };
  if (f === 'kg' && t === 'gram') return { qty: qty * 1000, converted: true };
  if (f === 'ml' && t === 'liter') return { qty: qty / 1000, converted: true };
  if (f === 'liter' && t === 'ml') return { qty: qty * 1000, converted: true };

  const containerUoms = ['pack', 'pouch', 'btl', 'klg', 'dus', 'bal', 'galon', 'roll', 'drijen'];
  if (meta && meta.pack > 0) {
    if (containerUoms.includes(t) && !containerUoms.includes(f)) {
      return { qty: qty / meta.pack, converted: true };
    }
    if (containerUoms.includes(f) && !containerUoms.includes(t)) {
      return { qty: qty * meta.pack, converted: true };
    }
  }
  return { qty, converted: false };
}

export function hasInTitoRecord(
  dayNum: number,
  cleanName: string,
  inRecords: Record<string, number>
): boolean {
  const searchKey = `${dayNum}-${cleanName}`;
  if (inRecords[searchKey] !== undefined && inRecords[searchKey] > 0) return true;

  const prefixKey = `${dayNum}-`;
  const words = cleanName.split(' ').filter(Boolean);
  for (const k of Object.keys(inRecords)) {
    if (k.startsWith(prefixKey) && inRecords[k] > 0) {
      const recName = k.slice(prefixKey.length);
      const matchCount = words.filter((w) => recName.includes(w)).length;
      if (matchCount >= words.length && words.length > 0) return true;
    }
  }
  return false;
}

export function prepareWasteAndProcessRecords(dataWM: SheetMatrix, dataPM: SheetMatrix) {
  const wmRecords: Record<string, number> = {};
  for (let w = 1; w < dataWM.length; w += 1) {
    const row = dataWM[w] || [];
    const wDate = getDayNumber(row[0]);
    const wItem = row[2];
    const wQty = toFloat(row[4]) || 0;
    if (wDate && wItem && wQty > 0) {
      let cw = cleanItemName(wItem);
      if (cw.includes('pisang goreng')) cw = 'pisang frozen';
      else if (cw.includes('roti bakar')) cw = 'roti sari roti';
      else if (cw.includes('kebab')) cw = 'kulit kebab 22cm';
      else if (cw.includes('singkong')) cw = 'singkong';
      else if (cw.includes('cireng')) cw = 'cireng';
      else if (cw.includes('otak otak')) cw = 'otak otak';
      else if (cw.includes('kentang')) cw = 'kentang goreng';
      else if (cw.includes('combro')) cw = 'combro pedas';
      else if (cw.includes('sosis solo')) cw = 'sosis solo';
      else if (cw.includes('risol')) cw = 'risol mayo';
      else if (cw.includes('pempek')) cw = 'pempek';
      else if (cw.includes('tahu walik')) cw = 'tahu walik';
      else if (cw.includes('bakso')) cw = 'bakso';
      else if (cw.includes('mie ayam') || cw.includes('bakmie')) cw = 'bakmie';

      const wKey = `${wDate}-${cw}`;
      wmRecords[wKey] = (wmRecords[wKey] || 0) + wQty;
    }
  }

  const pmRecords: Record<string, number> = {};
  for (let pmIdx = 1; pmIdx < dataPM.length; pmIdx += 1) {
    const row = dataPM[pmIdx] || [];
    const pmD = getDayNumber(row[0]);
    const pmIt = row[2];
    const pmQP = toFloat(row[4]) || 0;
    const pmQH = toFloat(row[6]) || 0;
    if (pmD && pmIt) {
      const cpm = cleanItemName(pmIt);
      const pmKey = `${pmD}-${cpm}`;
      pmRecords[pmKey] = (pmRecords[pmKey] || 0) + (pmQH > 0 ? pmQH : pmQP);
    }
  }

  return { wmRecords, pmRecords };
}

export function buildMasterUOM(dataSO: SheetMatrix): Record<string, string> {
  const masterUOM: Record<string, string> = {};
  for (let i = 2; i < dataSO.length; i += 1) {
    const row = dataSO[i] || [];
    const itemCode = row[1];
    const itemName = row[2];
    const uomUtuh = row[4] ? String(row[4]).toLowerCase().trim() : '';

    if (itemCode && String(itemCode).toUpperCase() !== 'SKU' && itemName) {
      masterUOM[cleanItemName(itemName)] = uomUtuh;
    }
  }
  return masterUOM;
}

export function analyzeInTito(
  dataInTito: SheetMatrix,
  inTitoMerges: SheetMergeRange[],
  masterUOM: Record<string, string>
) {
  const anomaliesInTito: CarAnomalyInTito[] = [];
  const inRecords: Record<string, number> = {};
  const toRecords: Record<string, number> = {};
  const inDetailByDayItem: Record<
    string,
    Array<{ kat: string; store: string; qty: number; status: string }>
  > = {};
  const inDupCounter: Record<string, number> = {};
  const inDupReported: Record<string, boolean> = {};

  // Propagate merged cell values in Column G (index 6 = Surat Jalan)
  const effectiveSJ: CellValue[] = dataInTito.map((row) => (row ? row[6] : ''));
  for (const merge of inTitoMerges) {
    if (merge.startColumnIndex <= 6 && merge.endColumnIndex > 6) {
      const mergedVal = dataInTito[merge.startRowIndex]?.[6];
      for (let r = merge.startRowIndex; r < Math.min(merge.endRowIndex, dataInTito.length); r += 1) {
        effectiveSJ[r] = mergedVal;
      }
    }
  }

  // Pass 1: Build IN/TO dictionaries & double-input counters
  for (let j1 = 1; j1 < dataInTito.length; j1 += 1) {
    const row = dataInTito[j1] || [];
    const d1 = getDayNumber(row[0]);
    const k1 = row[1] ? String(row[1]).trim() : '';
    const st1 = row[2] ? String(row[2]).trim().toUpperCase() : '';
    const it1 = row[3];
    const qty1 = toFloat(row[5]) || 0;
    const col1 = row[7] ? String(row[7]).trim().toUpperCase() : '';

    if (d1 && it1) {
      const cIt1 = cleanItemName(it1);
      const kUp1 = k1.toUpperCase();

      if (kUp1 === 'IN' || (kUp1.includes('IN') && !kUp1.includes('OUT'))) {
        const keyIn1 = `${d1}-${cIt1}`;
        inRecords[keyIn1] = (inRecords[keyIn1] || 0) + qty1;
      } else if (kUp1.includes('OUT')) {
        const keyTo1 = `${d1}-${cIt1}`;
        toRecords[keyTo1] = (toRecords[keyTo1] || 0) + qty1;
      }

      const dayItemKey = `${d1}-${cIt1}`;
      if (!inDetailByDayItem[dayItemKey]) inDetailByDayItem[dayItemKey] = [];
      inDetailByDayItem[dayItemKey].push({ kat: k1, store: st1, qty: qty1, status: col1 });

      const dupKey = `${d1}-${kUp1}-${st1}-${cIt1}-${qty1}`;
      inDupCounter[dupKey] = (inDupCounter[dupKey] || 0) + 1;
    }
  }

  // Pass 2: Validate anomalies
  for (let j = 1; j < dataInTito.length; j += 1) {
    const row = dataInTito[j] || [];
    const inDateNum = getDayNumber(row[0]);
    const inKategori = row[1] ? String(row[1]).trim() : '';
    const inStore = row[2] ? String(row[2]).trim().toUpperCase() : '';
    const inItem = row[3];
    const inUOM = row[4] ? String(row[4]).toLowerCase().trim() : '';
    const inQtyRaw = row[5];
    const inQtyVal = toFloat(inQtyRaw);
    const qtyForKey = Number.isNaN(inQtyVal) ? 0 : inQtyVal;
    const inUpload = effectiveSJ[j];
    const inColor = row[7] ? String(row[7]).trim().toUpperCase() : '';

    if (inDateNum && inItem) {
      const dateInt = parseInt(inDateNum, 10) || 0;
      const itemStr = String(inItem).trim();
      const cleanItemIn = cleanItemName(inItem);
      const katUpper = inKategori.toUpperCase();

      const dKey = `${inDateNum}-${katUpper}-${inStore}-${cleanItemIn}-${qtyForKey}`;
      if (inDupCounter[dKey] > 1 && !inDupReported[dKey]) {
        inDupReported[dKey] = true;
        anomaliesInTito.push({
          date: dateInt,
          item: itemStr,
          kategori: inKategori,
          issue: `Indikasi DOUBLE INPUT (terinput ${inDupCounter[dKey]}x dengan Store & QTY sama: ${qtyForKey}).`,
        });
      }

      if (inColor.includes('ADJUST BY CC')) continue;

      if (
        inQtyRaw === '' ||
        inQtyRaw === null ||
        inQtyRaw === undefined ||
        Number.isNaN(inQtyVal) ||
        inQtyVal <= 0
      ) {
        anomaliesInTito.push({
          date: dateInt,
          item: itemStr,
          kategori: inKategori,
          issue: 'QTY belum diisi / bernilai 0.',
        });
      }

      const matchedMasterUOM = masterUOM[cleanItemIn] || '';
      if (matchedMasterUOM) {
        const u1 = simplifyUOM(inUOM);
        const u2 = simplifyUOM(matchedMasterUOM);
        if (u1 !== u2 && u1 !== '' && u2 !== '') {
          anomaliesInTito.push({
            date: dateInt,
            item: itemStr,
            kategori: inKategori,
            issue: `Salah UOM. Diinput: ${inUOM}, Seharusnya: ${matchedMasterUOM}.`,
          });
        }
      }

      if (katUpper === 'IN' && (!inUpload || String(inUpload).trim() === '')) {
        anomaliesInTito.push({
          date: dateInt,
          item: itemStr,
          kategori: inKategori,
          issue: 'Barang IN tapi Surat Jalan belum di-upload (Kosong).',
        });
      }

      if (inColor === 'TO BE CONFIRM') {
        anomaliesInTito.push({
          date: dateInt,
          item: itemStr,
          kategori: inKategori,
          issue: `Status belum CLEAR (${inColor}).`,
        });
      }
    }
  }

  return { anomaliesInTito, inRecords, toRecords, inDetailByDayItem, inDupCounter };
}

export function analyzeDailySO(
  dataSO: SheetMatrix,
  inRecords: Record<string, number>
): CarAnomalySO[] {
  const anomaliesSO: CarAnomalySO[] = [];
  let currentKategori = '';

  for (let i = 2; i < dataSO.length; i += 1) {
    const row = dataSO[i] || [];
    const rowText = row.join(' ').toLowerCase();
    if (rowText.includes('adjust by cc')) continue;

    const itemCode = row[1];
    const itemName = row[2];
    const uomUtuh = row[4] ? String(row[4]).toLowerCase().trim() : '';
    const uomPotong = row[5] ? String(row[5]).toLowerCase().trim() : '';

    if (itemCode && String(itemCode).toUpperCase() === 'SKU') {
      if (itemName && typeof itemName === 'string') {
        currentKategori = itemName.trim().toUpperCase();
      }
      continue;
    }

    if (!itemCode || !itemName) continue;

    const isTargetCategory =
      currentKategori.includes('PEMANIS') ||
      currentKategori.includes('BAHAN BAKU') ||
      currentKategori.includes('PROSES') ||
      currentKategori.includes('PENUNJANG');
    if (!isTargetCategory) continue;

    const itemStr = String(itemName).trim();
    const cleanItemSO = cleanItemName(itemName);
    const dailyStock: Array<{ utuh: number; potong: number; total: number }> = [];

    for (let day = 1; day <= 31; day += 1) {
      const baseCol = 10 + (day - 1) * 3;
      if (baseCol + 1 < row.length) {
        const utuh = toFloat(row[baseCol]) || 0;
        const potong = toFloat(row[baseCol + 1]) || 0;
        const total = utuh + potong;
        dailyStock.push({ utuh, potong, total });

        if (uomUtuh === 'gram' && utuh > 0 && utuh < 5) {
          anomaliesSO.push({
            item: itemStr,
            date: day,
            area: 'Utuh',
            issue: `UOM Gram tapi QTY sangat kecil (${utuh}).`,
          });
        }
        if (uomPotong === 'gram' && potong > 0 && potong < 5) {
          anomaliesSO.push({
            item: itemStr,
            date: day,
            area: 'Potong',
            issue: `UOM Gram tapi QTY sangat kecil (${potong}).`,
          });
        }

        if (!cleanItemSO.includes('gula')) {
          if ((uomUtuh === 'kg' || uomUtuh === 'liter') && utuh > 100) {
            anomaliesSO.push({
              item: itemStr,
              date: day,
              area: 'Utuh',
              issue: `UOM ${uomUtuh.toUpperCase()} tapi QTY sangat besar (${utuh}).`,
            });
          }
          if ((uomPotong === 'kg' || uomPotong === 'liter') && potong > 100) {
            anomaliesSO.push({
              item: itemStr,
              date: day,
              area: 'Potong',
              issue: `UOM ${uomPotong.toUpperCase()} tapi QTY sangat besar (${potong}).`,
            });
          }
        }

        if (uomPotong === 'pcs' && potong > 0 && potong % 1 !== 0) {
          anomaliesSO.push({
            item: itemStr,
            date: day,
            area: 'Potong',
            issue: `Stok Potong desimal (${potong}).`,
          });
        }
        if (currentKategori.includes('PEMANIS') && uomPotong === 'ml' && potong > 0 && potong < 10) {
          anomaliesSO.push({
            item: itemStr,
            date: day,
            area: 'Potong',
            issue: `Terinput ${potong} ml (Diduga salah kiranya Liter).`,
          });
        }
        if (
          currentKategori.includes('PENUNJANG') &&
          cleanItemSO.includes('kertas roti') &&
          utuh > 10
        ) {
          anomaliesSO.push({
            item: itemStr,
            date: day,
            area: 'Utuh',
            issue: `Stok Utuh (${utuh} Pack) melebihi batas kewajaran.`,
          });
        }
      } else {
        dailyStock.push({ utuh: 0, potong: 0, total: 0 });
      }
    }

    for (let d = 1; d < dailyStock.length; d += 1) {
      const kmrn = dailyStock[d - 1];
      const hrIni = dailyStock[d];
      const tanggalHariIni = d + 1;

      if (d > 1 && dailyStock[d - 2].total > 0 && kmrn.total === 0 && hrIni.total > 0) {
        const adaBarangMasuk = hasInTitoRecord(tanggalHariIni, cleanItemSO, inRecords);
        if (!adaBarangMasuk) {
          const letakLupa =
            hrIni.utuh > 0 && hrIni.potong > 0
              ? 'Utuh & Potong'
              : hrIni.utuh > 0
              ? 'Utuh'
              : 'Potong';
          anomaliesSO.push({
            item: itemStr,
            date: tanggalHariIni - 1,
            area: letakLupa,
            issue: 'Stok drop ke 0, namun naik lagi tanpa IN.',
          });
        }
      }

      if (hrIni.utuh > kmrn.utuh + 0.1) {
        let isFoundInTito = hasInTitoRecord(tanggalHariIni, cleanItemSO, inRecords);
        if (!isFoundInTito && cleanItemSO.includes('bumbu rujak')) {
          isFoundInTito = hasInTitoRecord(tanggalHariIni, 'cireng', inRecords);
        }
        if (!isFoundInTito && !cleanItemSO.includes('kertas roti')) {
          const selisihNaik = hrIni.utuh - kmrn.utuh;
          anomaliesSO.push({
            item: itemStr,
            date: tanggalHariIni,
            area: 'Utuh',
            issue: `Stok Utuh naik +${selisihNaik.toFixed(2)} tanpa In, TITO.`,
          });
        }
      }
    }
  }

  return anomaliesSO;
}

export function varianceQualifies(
  category: string,
  cleanName: string,
  q: number,
  isRed: boolean
): boolean {
  const cat = (category || '').toUpperCase();
  const n = cleanName || '';

  const isFruitCut = cat.includes('POTONG') || cat.includes('FROZEN') || cat.includes('BEKU');
  const isPeras = cat.includes('PERAS');
  const isCemilan = cat.includes('CEMILAN');
  const isNpd = cat.includes('NPD');

  if (isFruitCut) return q > 2 || (q >= 1 && isRed);
  if (isPeras) return q > 0.5 || (q >= 0.5 && isRed);

  const byName = /singkong|kentang goreng|kurma|air kelapa|daging kelapa|bakmie|bakso|tahu walik/.test(
    n
  );
  if (isCemilan || isNpd || byName) {
    if (n.includes('singkong')) return q >= 87.5;
    if (n.includes('kentang goreng')) return q >= 200;
    if (n.includes('kurma')) return q >= 50 || isRed;
    if (n.includes('daging kelapa')) return q >= 0.1 || isRed;
    if (n.includes('air kelapa')) return q >= 200 || isRed;
    if (n.includes('bakmie') || n.includes('bakso') || n.includes('tahu walik')) {
      return q > 0 && isRed;
    }
    if (isCemilan) return q > 0 && isRed;
  }
  return isRed;
}

export function analyzeVarianceUsage(
  dataVar: SheetMatrix,
  context: {
    inDetailByDayItem: Record<
      string,
      Array<{ kat: string; store: string; qty: number; status: string }>
    >;
    inDupCounter: Record<string, number>;
    wmRecords: Record<string, number>;
    pmRecords: Record<string, number>;
    priceMap: Record<string, PriceEntry>;
  }
) {
  const anomaliesVar: CarAnomalyVariance[] = [];
  const { inDetailByDayItem, inDupCounter, wmRecords, pmRecords, priceMap } = context;

  let totalOveruseRp = 0;
  let totalUnderuseRp = 0;
  let currentCategory = '';

  for (let v = 2; v < dataVar.length; v += 1) {
    const row = dataVar[v] || [];
    const rowTextV = row.join(' ').toLowerCase();
    if (rowTextV.includes('adjust by cc')) continue;

    const vSku = row[0] ? String(row[0]).trim().toUpperCase() : '';
    const vItem = row[1];
    const vUom = row[2] ? String(row[2]).trim() : '';

    if (vSku === 'SKU') {
      currentCategory = vItem ? String(vItem).trim().toUpperCase() : '';
      continue;
    }

    if (!vSku || !vItem || typeof vItem !== 'string') continue;

    const cleanVItem = cleanItemName(vItem);
    const meta: ItemMetaEntry = ITEM_META[cleanVItem] ?? {
      pack: 1,
      portion: [],
      tol: 0.1,
      processed: true,
    };
    const priceInfo = lookupItemPrice(vItem, currentCategory, priceMap);

    const dailySel: Record<number, number> = {};
    for (let dayIdx = 1; dayIdx <= 31; dayIdx += 1) {
      const colCheck = 4 + (dayIdx - 1) * 5;
      if (colCheck + 1 < row.length) {
        const sVal = toFloat(row[colCheck]) || 0;
        const aVal = toFloat(row[colCheck + 1]) || 0;
        dailySel[dayIdx] = sVal - aVal;
      }
    }

    for (let day = 1; day <= 31; day += 1) {
      const baseVCol = 4 + (day - 1) * 5;
      if (baseVCol + 4 >= row.length) continue;

      const lamp = row[baseVCol + 4];
      const isRed = !!lamp && String(lamp).includes('🔴');

      const sys = toFloat(row[baseVCol]) || 0;
      const act = toFloat(row[baseVCol + 1]) || 0;
      const pctRaw = toFloat(row[baseVCol + 3]);
      const pctStr = !Number.isNaN(pctRaw) ? `${(pctRaw * 100).toFixed(1)}%` : '-';

      const sel = sys - act;
      const absSel = Math.abs(sel);

      if (!varianceQualifies(currentCategory, cleanVItem, Math.round(absSel * 1e6) / 1e6, isRed)) {
        continue;
      }

      const arahLabel = sel < 0 ? 'LEBIH PAKAI' : 'KURANG PAKAI';

      let equivNote = '';
      const packSz = meta.pack;
      const tol = meta.tol;
      const nPacks = packSz > 1 ? Math.round(absSel / packSz) : 0;
      const isPackMultiple = packSz > 1 && nPacks >= 1 && Math.abs(absSel - nPacks * packSz) <= tol;

      if (isPackMultiple) {
        equivNote = ` (≈ ${nPacks} Pack)`;
      } else if (meta.portion && meta.portion.length > 0) {
        for (const pSz of meta.portion) {
          if (pSz > 1 && absSel >= pSz && Math.abs(absSel % pSz) <= tol / 2) {
            const nPorsi = Math.round(absSel / pSz);
            equivNote = ` (≈ ${nPorsi} Porsi)`;
            break;
          }
        }
      }

      let itemLossRp = 0;
      let priceDetail = 'Harga COGS tidak ditemukan di In, TITO';
      if (priceInfo) {
        const conv = convertQtyToPriceUom(absSel, vUom, priceInfo.uom, meta);
        itemLossRp = Math.round(conv.qty * priceInfo.price);

        if (sel < 0) totalOveruseRp += itemLossRp;
        else totalUnderuseRp += itemLossRp;

        priceDetail = conv.converted
          ? `${conv.qty.toFixed(2)} ${priceInfo.rawUom} × ${formatRupiah(priceInfo.price)}`
          : `@ ${formatRupiah(priceInfo.price)}/${priceInfo.rawUom}`;
      }

      const causes: string[] = [];
      const dItemKey = `${day}-${cleanVItem}`;
      const prevItemKey = `${day - 1}-${cleanVItem}`;
      const inTodayList = inDetailByDayItem[dItemKey] || [];
      const inPrevList = inDetailByDayItem[prevItemKey] || [];
      const wmQty = wmRecords[dItemKey] || 0;
      const pmQty = pmRecords[dItemKey] || 0;

      const isDupIn = inTodayList.some((entry) => {
        const dupKey = `${day}-${entry.kat.toUpperCase()}-${entry.store}-${cleanVItem}-${entry.qty}`;
        return (inDupCounter[dupKey] || 0) > 1;
      });
      if (isDupIn) {
        causes.push('[In, TITO] Terdeteksi DOUBLE INPUT pada tanggal ini');
      }

      if (
        day > 1 &&
        dailySel[day - 1] !== undefined &&
        dailySel[day - 1] * sel < 0 &&
        Math.abs(dailySel[day - 1]) > 0.01
      ) {
        const prevArah = dailySel[day - 1] < 0 ? 'Lebih Pakai' : 'Kurang Pakai';
        causes.push(
          `[Daily SO] Efek Carryover: Tgl ${day - 1} tercatat ${prevArah} ${Math.abs(
            dailySel[day - 1]
          ).toFixed(2)} ${vUom} (indikasi salah input stok akhir H-1)`
        );
      }

      if (isPackMultiple) {
        if (sel > 0) {
          if (inTodayList.length > 0 || inPrevList.length > 0) {
            causes.push(
              `[In, TITO / SO] Cek double input IN (${nPacks} Pack) atau stok Utuh Daily SO kelebihan ${nPacks} Pack`
            );
          } else {
            causes.push(
              `[Daily SO] Stok Utuh kemungkinan kelebihan ${nPacks} Pack (atau stok kemarin kurang ${nPacks} Pack)`
            );
          }
        } else {
          causes.push(
            `[In, TITO / SO] Kemungkinan belum input IN/TI (${nPacks} Pack), Transfer OUT (${nPacks} Pack) belum dicatat, atau stok Utuh Daily SO kurang ${nPacks} Pack`
          );
        }
      } else if (sel < 0) {
        if (meta.processed && pmQty === 0) {
          causes.push(
            '[Process Mgmt] Belum ada input hasil proses pada tgl ini (cek hasil proses atau stok Potong di Daily SO)'
          );
        } else if (wmQty === 0) {
          causes.push(
            '[Waste Mgmt] Waste belum terinput (produk gagal/gosong/tester) atau salah hitung stok Potong/Open di Daily SO'
          );
        } else {
          causes.push(
            `[Waste / SO] Waste tercatat (${wmQty} ${vUom}), namun masih selisih — cek stok Potong/Open di Daily SO`
          );
        }
      } else if (meta.processed && pmQty > 0) {
        causes.push(
          '[Process Mgmt] Cek kelebihan input hasil timbangan proses atau stok Potong Daily SO kelebihan'
        );
      } else {
        causes.push(
          '[Daily SO] Cek stok Potong/Open di Daily SO (terinput lebih besar dari fisik aktual)'
        );
      }

      anomaliesVar.push({
        item: vItem.trim(),
        category: currentCategory,
        date: day,
        lossRp: itemLossRp,
        isOveruse: sel < 0,
        arahLabel,
        absSel,
        uom: vUom,
        equivNote,
        sys,
        act,
        pctStr,
        hasPrice: Boolean(priceInfo),
        priceDetail,
        causes,
      });
    }
  }

  return {
    list: anomaliesVar,
    totalOveruseRp,
    totalUnderuseRp,
    totalAllRp: totalOveruseRp + totalUnderuseRp,
  };
}

export function analyzePenyusutan(dataPen: SheetMatrix): {
  list: CarAnomalyPenyusutan[];
  newArrivals: CarNewArrival[];
} {
  const anomaliesPen: CarAnomalyPenyusutan[] = [];
  const newArrMap: Record<string, number[]> = {};
  const newArrOrder: string[] = [];
  const EPS = 1e-9;

  for (let pRow = 2; pRow < dataPen.length; pRow += 1) {
    const row = dataPen[pRow] || [];
    const rowTextPen = row.join(' ').toLowerCase();
    if (rowTextPen.includes('adjust by cc')) continue;

    const pSku = row[0] ? String(row[0]).trim().toUpperCase() : '';
    const pItem = row[1];
    const pUom = row[2] ? String(row[2]).trim() : 'Kg';

    if (!pSku || pSku === 'SKU' || !pItem || typeof pItem !== 'string') continue;

    for (let dayP = 1; dayP <= 31; dayP += 1) {
      const basePCol = 4 + (dayP - 1) * 5;
      if (basePCol + 4 >= row.length) continue;

      const lampP = row[basePCol + 4];
      const isRedP = !!lampP && String(lampP).includes('🔴');

      const sysP = toFloat(row[basePCol]) || 0;
      const actP = toFloat(row[basePCol + 1]) || 0;
      let varQtyP = toFloat(row[basePCol + 2]);
      const varPctP = toFloat(row[basePCol + 3]);

      if (Number.isNaN(varQtyP)) varQtyP = actP - sysP;
      const pctNum = !Number.isNaN(varPctP) ? varPctP * 100 : NaN;
      const pctEmpty = Number.isNaN(pctNum);
      const pctText = !pctEmpty ? `${pctNum.toFixed(2)}%` : '-';

      const qtyPlus = varQtyP > EPS;
      const qtyZero = Math.abs(varQtyP) <= EPS;

      if (isRedP) {
        const pctZero = !pctEmpty && Math.abs(pctNum) <= EPS;
        if (qtyZero && (pctEmpty || pctZero)) {
          if (sysP !== 0 || actP !== 0) {
            if (!newArrMap[pItem]) {
              newArrMap[pItem] = [];
              newArrOrder.push(pItem);
            }
            newArrMap[pItem].push(dayP);
          }
          continue;
        }
        if (pctZero) continue;
        if (!pctEmpty && Math.abs(Math.abs(pctNum) - 100) <= 1e-6) continue;
      }

      const pctOver = isRedP && !pctEmpty && Math.abs(pctNum) > 6;
      if (!qtyPlus && !pctOver) continue;

      const notePenyusutan = qtyPlus
        ? `Surplus penyusutan +${varQtyP.toFixed(2)} ${pUom} (${pctText}) — cek timbangan hasil potong vs utuh.`
        : `Susut melebihi batas: ${varQtyP.toFixed(2)} ${pUom} (${pctText}).`;

      anomaliesPen.push({
        item: pItem.trim(),
        date: dayP,
        sys: sysP,
        act: actP,
        note: notePenyusutan,
      });
    }
  }

  const newArrivals = newArrOrder.map((name) => ({ item: name, dates: newArrMap[name] }));
  return { list: anomaliesPen, newArrivals };
}

export function analyzeCostDrivers(
  dataCD: SheetMatrix,
  dataSO: SheetMatrix,
  dataPM: SheetMatrix,
  inRecords: Record<string, number>
): CarAnomalyCostDriver[] {
  const anomaliesCD: CarAnomalyCostDriver[] = [];

  for (let c = 2; c < dataCD.length; c += 1) {
    const row = dataCD[c] || [];
    const rowText = row.join(' ').toLowerCase();
    if (rowText.includes('adjust by cc')) continue;

    const cdItem = row[1];
    const cdActual = row[13];
    const valActual = toFloat(cdActual);

    if (cdItem && cdActual !== '' && !Number.isNaN(valActual) && valActual < 0) {
      const cleanCDItem = cleanItemName(cdItem);
      const dailyDetails: Array<{ day: number; message: string }> = [];

      for (let day = 1; day <= 31; day += 1) {
        const keyIn = `${day}-${cleanCDItem}`;
        let qtyInTito = inRecords[keyIn] || 0;

        if (qtyInTito === 0) {
          const prefixKeyCD = `${day}-`;
          const wordsCD = cleanCDItem.split(' ').filter(Boolean);
          for (const k of Object.keys(inRecords)) {
            if (k.startsWith(prefixKeyCD)) {
              const recNameCD = k.slice(prefixKeyCD.length);
              const matchCountCD = wordsCD.filter((w) => recNameCD.includes(w)).length;
              if (matchCountCD >= wordsCD.length && wordsCD.length > 0) {
                qtyInTito = inRecords[k];
                break;
              }
            }
          }
        }

        if (cleanCDItem.includes('potong') || cleanCDItem.includes('daging')) {
          const baseName = cleanCDItem.replace('potong', '').replace('daging', '').trim();
          let hasProcessOutput = false;

          for (let p = 1; p < dataPM.length; p += 1) {
            const pDate = getDayNumber(dataPM[p]?.[0]);
            const pItem = cleanItemName(dataPM[p]?.[2]);
            if (pDate === String(day) && pItem.includes(baseName)) {
              const qtyHasil = toFloat(dataPM[p]?.[6]) || 0;
              if (qtyHasil > 0) hasProcessOutput = true;
            }
          }

          for (let s = 2; s < dataSO.length; s += 1) {
            if (cleanItemName(dataSO[s]?.[2]).includes(baseName)) {
              const baseCol = 10 + (day - 1) * 3;
              const potongToday = toFloat(dataSO[s]?.[baseCol + 1]) || 0;
              const potongKmrn = day > 1 ? toFloat(dataSO[s]?.[baseCol - 2]) || 0 : 0;
              if (potongToday > potongKmrn && !hasProcessOutput) {
                dailyDetails.push({
                  day,
                  message: `Stok Potong naik (+${(potongToday - potongKmrn).toFixed(
                    2
                  )}), tapi tidak ada record di Process Management.`,
                });
              }
            }
          }
        } else {
          for (let s = 2; s < dataSO.length; s += 1) {
            if (cleanItemName(dataSO[s]?.[2]) === cleanCDItem) {
              const baseCol = 10 + (day - 1) * 3;
              const utuhToday = toFloat(dataSO[s]?.[baseCol]) || 0;
              const utuhKmrn = day > 1 ? toFloat(dataSO[s]?.[baseCol - 3]) || 0 : 0;
              const isExceptionBR = cleanCDItem.includes('bumbu rujak')
                ? hasInTitoRecord(day, 'cireng', inRecords)
                : false;

              if (utuhToday > utuhKmrn + 0.1 && qtyInTito === 0 && !isExceptionBR) {
                dailyDetails.push({
                  day,
                  message: cleanCDItem.includes('bumbu rujak')
                    ? `Stok SO naik (+${(utuhToday - utuhKmrn).toFixed(
                        2
                      )}), tapi tidak ada penerimaan Cireng di In TITO.`
                    : `Stok SO naik (+${(utuhToday - utuhKmrn).toFixed(
                        2
                      )}), namun di In TITO belum di-input / salah UOM.`,
                });
              }
            }
          }
        }
      }

      anomaliesCD.push({
        item: String(cdItem).trim(),
        valActual,
        dailyDetails,
        fallbackNote:
          'Penyebab: Selisih akumulasi pemakaian harian vs stok akhir SO. Periksa rekap MTD In TITO & SO.',
      });
    }
  }

  return anomaliesCD;
}

export function analyzeProcessManagement(dataPM: SheetMatrix): CarAnomalyProcess[] {
  const anomaliesPM: CarAnomalyProcess[] = [];
  const comboTracker: Record<string, { label: string; hasQtyOut: boolean; hasKgOut: boolean }> = {};

  for (let p = 1; p < dataPM.length; p += 1) {
    const rowPM = dataPM[p] || [];
    const rowText = rowPM.join(' ').toLowerCase();
    if (rowText.includes('adjust by cc')) continue;

    const pmDate = getDayNumber(rowPM[0]);
    const pmKategori = rowPM[1] ? String(rowPM[1]).trim() : '';
    const pmItem = rowPM[2] ? String(rowPM[2]).trim() : '';
    const pmUomIn = rowPM[3] ? String(rowPM[3]).trim() : '';
    const pmQtyProc = toFloat(rowPM[4]) || 0;
    const pmUomOut = rowPM[5] ? String(rowPM[5]).trim() : '';
    const pmQtyHasil = toFloat(rowPM[6]) || 0;
    const pmColor = rowPM[7] ? String(rowPM[7]).trim().toUpperCase() : '';

    if (!pmKategori || !pmItem || pmKategori.toUpperCase() === 'KATEGORI') continue;

    const katUpper = pmKategori.toUpperCase();
    const itemLower = pmItem.toLowerCase();
    const uomInLower = pmUomIn.toLowerCase();
    const uomOutLower = pmUomOut.toLowerCase();
    const dateLabel = pmDate ? `Tgl ${pmDate}` : `Row ${p + 1}`;

    if (pmColor && pmColor !== 'CLEAR') {
      anomaliesPM.push({
        process: `${pmKategori} (${dateLabel})`,
        item: pmItem,
        issue: `Status belum CLEAR (${pmColor}).`,
      });
    }

    const isChia = katUpper.includes('CHIA');
    const isAloe = katUpper.includes('ALOE');
    const isComboMix = isChia || isAloe;
    const isExemptEmpty =
      itemLower.includes('pisang') || isComboMix || katUpper.includes('SELASIH');

    if (pmQtyProc > 0 && pmQtyHasil === 0 && !isExemptEmpty) {
      anomaliesPM.push({
        process: `${pmKategori} (${dateLabel})`,
        item: pmItem,
        issue: `Process QTY diisi (${pmQtyProc}) tapi HASIL QTY kosong/0.`,
      });
    }

    if (isComboMix) {
      const comboKey = `${isChia ? 'CHIA' : 'ALOE'}|${dateLabel}`;
      const comboLabel = `${isChia ? 'Chia Puding' : 'Aloe Vera + Selasih'} (${dateLabel})`;
      if (!comboTracker[comboKey]) {
        comboTracker[comboKey] = { label: comboLabel, hasQtyOut: false, hasKgOut: false };
      }
      if (pmQtyHasil > 0) comboTracker[comboKey].hasQtyOut = true;
      if (uomOutLower === 'kg') comboTracker[comboKey].hasKgOut = true;
    }

    if (katUpper.includes('AIR TEH')) {
      if (!itemLower.includes('(gram)')) {
        anomaliesPM.push({
          process: `Air Teh (${dateLabel})`,
          item: pmItem,
          issue: `Salah Item Bahan Baku. Diinput '${pmItem}', Seharusnya 'Teh (Gram)'.`,
        });
      }
      if (uomInLower !== 'gram') {
        anomaliesPM.push({
          process: `Air Teh (${dateLabel})`,
          item: pmItem,
          issue: `Salah UOM Input. Diinput '${pmUomIn}', Seharusnya 'Gram'.`,
        });
      }
      if (uomOutLower !== 'liter') {
        anomaliesPM.push({
          process: `Air Teh (${dateLabel})`,
          item: pmItem,
          issue: `Salah UOM Hasil. Diinput '${pmUomOut}', Seharusnya 'Liter'.`,
        });
      }
    } else if (katUpper.includes('GULA CAIR')) {
      if (itemLower.includes('gula kuning') && !itemLower.includes('(kg)')) {
        anomaliesPM.push({
          process: `Gula Cair (${dateLabel})`,
          item: pmItem,
          issue: `Salah Item Bahan Baku. Diinput '${pmItem}', Seharusnya 'Gula kuning (Kg)'.`,
        });
      }
      if (uomInLower !== 'kg') {
        anomaliesPM.push({
          process: `Gula Cair (${dateLabel})`,
          item: pmItem,
          issue: `Salah UOM Input. Diinput '${pmUomIn}', Seharusnya 'Kg'.`,
        });
      }
      if (uomOutLower !== 'liter') {
        anomaliesPM.push({
          process: `Gula Cair (${dateLabel})`,
          item: pmItem,
          issue: `Salah UOM Hasil. Diinput '${pmUomOut}', Seharusnya 'Liter'.`,
        });
      }
    } else if (katUpper.includes('BUAH PERAS')) {
      const isLemon = itemLower.includes('lemon');
      if (itemLower.includes('potong') && !isLemon) {
        anomaliesPM.push({
          process: `Buah Peras (${dateLabel})`,
          item: pmItem,
          issue: 'Bahan baku proses tidak boleh berupa buah (Potong). Harus (Utuh).',
        });
      }
      if (isLemon && (itemLower.includes('potong') || itemLower.includes('daging'))) {
        if (uomOutLower !== 'kg') {
          anomaliesPM.push({
            process: `Buah Peras (${dateLabel})`,
            item: pmItem,
            issue: `Salah UOM Hasil. Diinput '${pmUomOut}', Seharusnya 'Kg'.`,
          });
        }
      } else if (uomOutLower !== 'liter') {
        anomaliesPM.push({
          process: `Buah Peras (${dateLabel})`,
          item: pmItem,
          issue: `Salah UOM Hasil. Diinput '${pmUomOut}', Seharusnya 'Liter'.`,
        });
      }
    } else if (katUpper.includes('BUAH POTONG')) {
      const isLemonBP = itemLower.includes('lemon');
      if (itemLower.includes('potong') && !isLemonBP) {
        anomaliesPM.push({
          process: `Buah Potong (${dateLabel})`,
          item: pmItem,
          issue: 'Bahan baku proses tidak boleh berupa buah (Potong). Harus (Utuh).',
        });
      }
      if (uomOutLower !== 'kg' && !itemLower.includes('pisang') && !itemLower.includes('kurma')) {
        anomaliesPM.push({
          process: `Buah Potong (${dateLabel})`,
          item: pmItem,
          issue: `Salah UOM Hasil. Diinput '${pmUomOut}', Seharusnya 'Kg'.`,
        });
      }
    } else if (isChia) {
      if (itemLower.includes('chia') && (!itemLower.includes('(gram)') || uomInLower !== 'gram')) {
        anomaliesPM.push({
          process: `Chia Puding (${dateLabel})`,
          item: pmItem,
          issue: "Chia Seed harus '(Gram)' dengan UOM Input 'Gram'.",
        });
      }
      if (itemLower.includes('uht') && (!itemLower.includes('(ml)') || uomInLower !== 'ml')) {
        anomaliesPM.push({
          process: `Chia Puding (${dateLabel})`,
          item: pmItem,
          issue: "UHT harus '(Ml)' dengan UOM Input 'Ml'.",
        });
      }
      if (uomOutLower !== '' && uomOutLower !== 'kg') {
        anomaliesPM.push({
          process: `Chia Puding (${dateLabel})`,
          item: pmItem,
          issue: `Salah UOM Hasil. Diinput '${pmUomOut}', Seharusnya 'Kg'.`,
        });
      }
    } else if (katUpper.includes('SELASIH') && !isAloe) {
      if (itemLower.includes('selasih') && (!itemLower.includes('(gram)') || uomInLower !== 'gram')) {
        anomaliesPM.push({
          process: `Selasih (${dateLabel})`,
          item: pmItem,
          issue: "Selasih harus '(Gram)' dengan UOM Input 'Gram'.",
        });
      }
      if (uomOutLower !== 'gram') {
        anomaliesPM.push({
          process: `Selasih (${dateLabel})`,
          item: pmItem,
          issue: "Salah UOM Hasil. Seharusnya 'Gram'.",
        });
      }
    } else if (isAloe) {
      if (itemLower.includes('aloe vera') && (!itemLower.includes('(kg)') || uomInLower !== 'kg')) {
        anomaliesPM.push({
          process: `Aloe Vera + Selasih (${dateLabel})`,
          item: pmItem,
          issue: "Aloe Vera harus '(Kg)' dengan UOM Input 'Kg'.",
        });
      }
      if (itemLower.includes('selasih') && (!itemLower.includes('(gram)') || uomInLower !== 'gram')) {
        anomaliesPM.push({
          process: `Aloe Vera + Selasih (${dateLabel})`,
          item: pmItem,
          issue: "Selasih harus '(Gram)' dengan UOM Input 'Gram'.",
        });
      }
      if (uomOutLower !== '' && uomOutLower !== 'kg') {
        anomaliesPM.push({
          process: `Aloe Vera + Selasih (${dateLabel})`,
          item: pmItem,
          issue: `Salah UOM Hasil. Diinput '${pmUomOut}', Seharusnya 'Kg'.`,
        });
      }
    } else if (katUpper.includes('CREAMER')) {
      if (itemLower.includes('creamer') && (!itemLower.includes('(gram)') || uomInLower !== 'gram')) {
        anomaliesPM.push({
          process: `Creamer Cair (${dateLabel})`,
          item: pmItem,
          issue: "Creamer harus '(Gram)' dengan UOM Input 'Gram'.",
        });
      }
      if (uomOutLower !== 'liter') {
        anomaliesPM.push({
          process: `Creamer Cair (${dateLabel})`,
          item: pmItem,
          issue: "Salah UOM Hasil. Seharusnya 'Liter'.",
        });
      }
    } else if (katUpper.includes('SALAD')) {
      if (itemLower.includes('yoghurt') && (!itemLower.includes('(pack)') || uomInLower !== 'pack')) {
        anomaliesPM.push({
          process: `Saus Salad Buah (${dateLabel})`,
          item: pmItem,
          issue: "Saus Yoghurt harus '(Pack)' dengan UOM Input 'Pack'.",
        });
      }
      if (itemLower.includes('skm') && (!itemLower.includes('(ml)') || uomInLower !== 'ml')) {
        anomaliesPM.push({
          process: `Saus Salad Buah (${dateLabel})`,
          item: pmItem,
          issue: "SKM harus '(Ml)' dengan UOM Input 'Ml'.",
        });
      }
      if (uomOutLower !== 'gram') {
        anomaliesPM.push({
          process: `Saus Salad Buah (${dateLabel})`,
          item: pmItem,
          issue: "Salah UOM Hasil. Seharusnya 'Gram'.",
        });
      }
    }
  }

  for (const cKey of Object.keys(comboTracker)) {
    const combo = comboTracker[cKey];
    if (!combo.hasQtyOut) {
      anomaliesPM.push({
        process: combo.label,
        item: 'Campuran 2 Bahan',
        issue: 'Kedua bahan campuran memiliki HASIL QTY kosong/0.',
      });
    } else if (!combo.hasKgOut) {
      anomaliesPM.push({
        process: combo.label,
        item: 'Campuran 2 Bahan',
        issue: "Salah satu bahan campuran harus memiliki UOM Hasil 'Kg'.",
      });
    }
  }

  return anomaliesPM;
}

export function runCarStoreAnalysis(params: {
  spreadsheetId: string;
  fileName: string;
  dataSO: SheetMatrix;
  dataInTito: SheetMatrix;
  inTitoMerges: SheetMergeRange[];
  dataVar: SheetMatrix;
  dataPen: SheetMatrix;
  dataCD: SheetMatrix;
  dataPM: SheetMatrix;
  dataWM: SheetMatrix;
}): CarAuditResult {
  const {
    spreadsheetId,
    fileName,
    dataSO,
    dataInTito,
    inTitoMerges,
    dataVar,
    dataPen,
    dataCD,
    dataPM,
    dataWM,
  } = params;

  let storeName = fileName;
  if (fileName.includes('-')) {
    const parts = fileName.split('-');
    storeName = parts[parts.length - 1].trim();
  }

  const prepRecords = prepareWasteAndProcessRecords(dataWM, dataPM);
  const masterUOM = buildMasterUOM(dataSO);
  const priceMap = buildPriceMap(dataInTito);

  const inTitoResult = analyzeInTito(dataInTito, inTitoMerges, masterUOM);
  const anomaliesSO = analyzeDailySO(dataSO, inTitoResult.inRecords);
  const varResult = analyzeVarianceUsage(dataVar, {
    inDetailByDayItem: inTitoResult.inDetailByDayItem,
    inDupCounter: inTitoResult.inDupCounter,
    wmRecords: prepRecords.wmRecords,
    pmRecords: prepRecords.pmRecords,
    priceMap,
  });
  const penResult = analyzePenyusutan(dataPen);
  const anomaliesCD = analyzeCostDrivers(dataCD, dataSO, dataPM, inTitoResult.inRecords);
  const anomaliesPM = analyzeProcessManagement(dataPM);

  anomaliesSO.sort((a, b) => a.date - b.date);
  varResult.list.sort((a, b) => a.date - b.date);
  penResult.list.sort((a, b) => a.date - b.date);
  inTitoResult.anomaliesInTito.sort((a, b) => a.date - b.date);

  return {
    success: true,
    storeName,
    spreadsheetId,
    anomaliesSO,
    anomaliesVar: varResult.list,
    varianceSummaryRp: {
      overuseRp: varResult.totalOveruseRp,
      underuseRp: varResult.totalUnderuseRp,
      totalRp: varResult.totalAllRp,
    },
    anomaliesPen: penResult.list,
    newArrivalsPen: penResult.newArrivals,
    anomaliesInTito: inTitoResult.anomaliesInTito,
    anomaliesCD,
    anomaliesPM,
  };
}

function checkCriticalRowBasedData(
  data: SheetMatrix | null,
  sheetName: string,
  targetDate: number,
  missing: string[]
) {
  if (!data) {
    missing.push(`${sheetName} (Sheet Tidak Ada)`);
    return;
  }
  let hasData = false;
  for (let r = 1; r < data.length; r += 1) {
    const row = data[r] || [];
    if (isDateMatch(row[0], targetDate)) {
      let isRowEmpty = true;
      for (let c = 1; c < Math.min(row.length, 6); c += 1) {
        if (row[c] !== null && row[c] !== undefined && String(row[c]).trim() !== '') {
          isRowEmpty = false;
          break;
        }
      }
      if (!isRowEmpty) {
        hasData = true;
        break;
      }
    }
  }
  if (!hasData) missing.push(sheetName);
}

export function evaluateCriticalStoreData(
  sheets: {
    dataSO: SheetMatrix | null;
    dataKS: SheetMatrix | null;
    dataInTito: SheetMatrix | null;
    dataWM: SheetMatrix | null;
    wmName: string | null;
    dataPen: SheetMatrix | null;
    dataPM: SheetMatrix | null;
  },
  targetDate: number
): string[] {
  const missing: string[] = [];

  // 1. Daily - SO
  if (sheets.dataSO) {
    let hasDataSO = false;
    const baseCol = 10 + (targetDate - 1) * 3;
    for (let i = 2; i < sheets.dataSO.length; i += 1) {
      const row = sheets.dataSO[i] || [];
      if (baseCol < row.length) {
        const utuh = toFloat(row[baseCol]) || 0;
        const potong = toFloat(row[baseCol + 1]) || 0;
        if (utuh > 0 || potong > 0) {
          hasDataSO = true;
          break;
        }
      }
    }
    if (!hasDataSO) missing.push('Daily SO');
  } else {
    missing.push('Daily SO (Sheet Tidak Ada)');
  }

  // 2. Kitchen Supplies - SO
  if (sheets.dataKS) {
    let hasDataKS = false;
    const dateColIndexes: number[] = [];

    for (let r = 0; r < Math.min(sheets.dataKS.length, 3); r += 1) {
      const row = sheets.dataKS[r] || [];
      for (let c = 0; c < row.length; c += 1) {
        const cellVal = row[c];
        if (cellVal !== null && cellVal !== undefined && cellVal !== '') {
          if (typeof cellVal === 'number' && cellVal > 25000 && cellVal < 80000) {
            if (serialNumberToDay(cellVal) === targetDate) {
              dateColIndexes.push(c, c + 1);
            }
          } else {
            const numMatch = String(cellVal).trim().match(/\d+/);
            if (numMatch && parseInt(numMatch[0], 10) === targetDate) {
              dateColIndexes.push(c, c + 1);
            }
          }
        }
      }
    }

    if (dateColIndexes.length > 0) {
      for (let i = 4; i < sheets.dataKS.length; i += 1) {
        const row = sheets.dataKS[i] || [];
        for (const cCol of dateColIndexes) {
          if (cCol < row.length) {
            const val = toFloat(row[cCol]);
            if (!Number.isNaN(val) && val > 0) {
              hasDataKS = true;
              break;
            }
          }
        }
        if (hasDataKS) break;
      }
    } else {
      for (let r = 1; r < sheets.dataKS.length; r += 1) {
        const row = sheets.dataKS[r] || [];
        if (isDateMatch(row[0], targetDate)) {
          for (let c = 1; c < Math.min(row.length, 6); c += 1) {
            if (row[c] !== null && row[c] !== undefined && String(row[c]).trim() !== '') {
              hasDataKS = true;
              break;
            }
          }
        }
        if (hasDataKS) break;
      }
    }

    if (!hasDataKS) missing.push('Kitchen Supplies - SO');
  } else {
    missing.push('Kitchen Supplies - SO (Sheet Tidak Ada)');
  }

  // 3. In, TITO
  checkCriticalRowBasedData(sheets.dataInTito, 'In, TITO', targetDate, missing);

  // 4. Waste Management / Penyusutan
  if (sheets.dataWM && sheets.wmName) {
    checkCriticalRowBasedData(sheets.dataWM, sheets.wmName, targetDate, missing);
  } else if (sheets.dataPen) {
    let hasPen = false;
    const penBaseCol = 4 + (targetDate - 1) * 5;
    for (let i = 2; i < sheets.dataPen.length; i += 1) {
      const row = sheets.dataPen[i] || [];
      if (penBaseCol < row.length) {
        const qtySys = toFloat(row[penBaseCol]) || 0;
        const qtyAct = toFloat(row[penBaseCol + 1]) || 0;
        if (qtySys > 0 || qtyAct > 0) {
          hasPen = true;
          break;
        }
      }
    }
    if (!hasPen) missing.push('Waste Management / Penyusutan');
  } else {
    missing.push('Waste Management (Sheet Tidak Ada)');
  }

  // 5. Process - Management
  checkCriticalRowBasedData(sheets.dataPM, 'Process - Management', targetDate, missing);

  return missing;
}
