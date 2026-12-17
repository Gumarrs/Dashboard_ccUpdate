import {
  PAC_EXCLUDED_SHEETS,
  PAC_MONTH_DEFS,
  PAC_SHORT_MONTHS,
  type PacDashboardData,
  type PacExpenseGroup,
  type PacExpenseRow,
  type PacFilterInput,
  type PacGroupDetail,
  type PacMonthResult,
  type PacNormalizedFilter,
  type PacStoreAnalysisResult,
} from './pacConfig';

export interface PacRawSheetPayload {
  sheetName: string;
  displayValues: string[][];
  rawValues: Array<Array<string | number | boolean | null>>;
  bgColors: string[][];
}

export function pacFormatRp(n: number): string {
  return `Rp ${Math.round(n || 0).toLocaleString('id-ID')}`;
}

export function pacFormatShortRp(n: number): string {
  if (!n) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace('.0', '')} jt`;
  if (n >= 1_000) return `${Math.round(n / 1_000)} rb`;
  return String(Math.round(n));
}

export function pacDayOf(t: string): number | null {
  const m = String(t || '').match(/^(\d{1,2})[/\-.]/);
  return m ? parseInt(m[1], 10) : null;
}

export function pacPad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function pacDaysInMonth(m: number): number {
  return [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1] || 31;
}

export function pacTopKet(details: PacGroupDetail[]): string {
  const cnt: Record<string, { text: string; n: number }> = {};
  details.forEach((d) => {
    const k = (d.ket || '').trim();
    if (!k || k === '-') return;
    const key = k.toLowerCase();
    if (!cnt[key]) cnt[key] = { text: k, n: 0 };
    cnt[key].n += 1;
  });
  const arr = Object.values(cnt).sort((a, b) => b.n - a.n);
  return arr.length ? arr[0].text : '';
}

export function detectMonthInfo(
  sheetName: string,
  bannerText: string,
  sampleDateText: string
): { num: number; label: string; short: string } {
  const candidates = [sheetName, bannerText, sampleDateText];

  for (const raw of candidates) {
    if (!raw) continue;
    const clean = String(raw)
      .toLowerCase()
      .replace(/[^a-z\s]/g, ' ')
      .trim();
    const tokens = clean.split(/\s+/);

    for (const token of tokens) {
      if (token.length < 3) continue;
      for (const m of PAC_MONTH_DEFS) {
        const keys: readonly string[] = m.keys;
        if (keys.includes(token) || keys.some((k) => k.length >= 3 && token.startsWith(k))) {
          return { num: m.num, label: m.label, short: m.short };
        }
      }
    }
  }

  return { num: 99, label: sheetName, short: sheetName.substring(0, 4) };
}

export function parsePacNumber(val: unknown): number {
  if (typeof val === 'number') return Number.isNaN(val) ? 0 : val;
  if (val === null || val === undefined || val === '') return 0;
  let str = String(val).replace(/rp/gi, '').trim();
  if (!str || str === '-') return 0;
  str = str.replace(/,/g, '');
  const num = parseFloat(str);
  return Number.isNaN(num) ? 0 : num;
}

export function readPacDate(
  value: unknown,
  text: string,
  tabMonth: number
): { day: number; month: number | null; year: number | null } | null {
  const make = (day: number, month: number | null, year: number | null) =>
    day >= 1 && day <= 31
      ? { day, month: month && month >= 1 && month <= 12 ? month : null, year: year || null }
      : null;

  const pair = (a: number, b: number | undefined, year: number | null) => {
    if (b === undefined) return make(a, null, year);
    if (a === tabMonth && b !== tabMonth) return make(b, a, year);
    if (b > 12 && a <= 12) return make(b, a, year);
    return make(a, b, year);
  };

  const fullYear = (y: string | undefined): number | null => {
    if (!y) return null;
    return y.length === 2 ? 2000 + Number(y) : Number(y);
  };

  const monthOf = (word: string): number | null => {
    const found = PAC_MONTH_DEFS.find((x) => (x.keys as readonly string[]).includes(word));
    return found ? found.num : null;
  };

  if (typeof value === 'number' && value > 30000 && value < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86400000);
    if (!Number.isNaN(d.getTime())) {
      return pair(d.getUTCDate(), d.getUTCMonth() + 1, d.getUTCFullYear());
    }
  }

  const t = String(text || '')
    .toLowerCase()
    .trim()
    .replace(/^['"`]+/, '')
    .replace(
      /^(senin|selasa|rabu|kamis|jum['’`]?at|sabtu|minggu|ahad|monday|tuesday|wednesday|thursday|friday|saturday|sunday|sen|sel|rab|kam|jum|sab|min|mon|tue|wed|thu|fri|sat|sun)\b[\s,.]*/,
      ''
    )
    .replace(/^(tanggal|tgl)\b[\s.:]*/, '');

  let m = t.match(/^(\d{4})\s*[/\\\-.]\s*(\d{1,2})\s*[/\\\-.]\s*(\d{1,2})/);
  if (m) return pair(Number(m[3]), Number(m[2]), Number(m[1]));

  m = t.match(/^(\d{2})(\d{2})(\d{4})$/);
  if (m) return pair(Number(m[1]), Number(m[2]), Number(m[3]));

  m = t.match(
    /^(\d{1,2})(?:\s*[/\\\-.,]+\s*|\s+)(\d{1,2})(?!\d)(?:\s*[/\\\-.,]*\s*(\d{4}|\d{2})(?!\d))?/
  );
  if (m) return pair(Number(m[1]), Number(m[2]), fullYear(m[3]));

  const yearInText = (t.match(/(?:19|20)\d{2}/) || [])[0];

  m = t.match(/^([a-z]{3,})[\s.,\-/]*(\d{1,2})(?!\d)/);
  if (m && monthOf(m[1])) return make(Number(m[2]), monthOf(m[1]), fullYear(yearInText));

  m = t.match(/^(\d{1,2})(?!\d)[\s.,\-/]*([a-z]*)/);
  if (!m) return null;
  const shortYear = (t.match(/^\d{1,2}[\s.,\-/]*[a-z]+[\s.,\-/']*(\d{2})(?!\d)/) || [])[1];
  return make(Number(m[1]), monthOf(m[2]), fullYear(yearInText || shortYear));
}

export function normalizePacFilter(f?: PacFilterInput | null): PacNormalizedFilter {
  const out: PacNormalizedFilter = { mode: 'all', months: [], from: null, to: null };
  if (!f || f.mode === 'all') return out;

  if (f.mode === 'months') {
    const list = Array.isArray(f.months)
      ? f.months.map(Number).filter((n) => n >= 1 && n <= 12)
      : [];
    const uniq = Array.from(new Set(list)).sort((a, b) => a - b);
    if (uniq.length === 0) throw new Error('Pilih minimal satu bulan.');
    if (uniq.length === 12) return out;
    out.mode = 'months';
    out.months = uniq;
    return out;
  }

  if (f.mode === 'range' && f.from && f.to) {
    const fm = Number(f.from.m);
    const fd = Number(f.from.d);
    const tm = Number(f.to.m);
    const td = Number(f.to.d);
    const ok =
      [fm, tm].every((n) => n >= 1 && n <= 12) && [fd, td].every((n) => n >= 1 && n <= 31);
    if (!ok) throw new Error('Rentang tanggal tidak valid.');
    out.mode = 'range';
    out.from = { m: fm, d: fd };
    out.to = { m: tm, d: td };
    return out;
  }

  throw new Error('Filter periode tidak dikenali.');
}

function rangeKeys(f: PacNormalizedFilter): { fk: number; tk: number } {
  return {
    fk: (f.from?.m || 0) * 100 + (f.from?.d || 0),
    tk: (f.to?.m || 0) * 100 + (f.to?.d || 0),
  };
}

export function pacInRange(m: number, d: number, f: PacNormalizedFilter): boolean {
  const key = m * 100 + d;
  const k = rangeKeys(f);
  return k.fk <= k.tk ? key >= k.fk && key <= k.tk : key >= k.fk || key <= k.tk;
}

export function pacMonthAllowed(num: number, f: PacNormalizedFilter): boolean {
  if (f.mode === 'all') return true;
  if (num === 99) return false;
  if (f.mode === 'months') return f.months.indexOf(num) !== -1;
  const k = rangeKeys(f);
  return k.fk <= k.tk
    ? num >= (f.from?.m || 0) && num <= (f.to?.m || 0)
    : num >= (f.from?.m || 0) || num <= (f.to?.m || 0);
}

export function extractCoreItem(rawRincian: string): { key: string; displayName: string } {
  let text = String(rawRincian)
    .toLowerCase()
    .replace(/fotocopy/g, 'foto copy')
    .replace(/\bcabe\b/g, 'cabai')
    .replace(/\bkresek\b/g, 'plastik')
    .replace(/\belpiji\b/g, 'gas')
    .replace(/\blpg\b/g, 'gas');

  text = text
    .replace(
      /^(pembelian|beli|biaya|bayar|uang|keperluan|tambahan|isi\s+ulang|refill|service|servis|perbaikan)\s+/g,
      ''
    )
    .replace(
      /\b\d+([.,]\d+)?\s*(kg|gr|gram|ons|liter|ltr|ml|pcs|pack|pak|dus|box|ikat|bungkus|bks|bh|buah|roll|slop|galon|tabung|btl|botol|lembar|lbr|meter|m)\b/g,
      ' '
    )
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!text) {
    const fallback = String(rawRincian).trim();
    return { key: fallback.toLowerCase(), displayName: fallback };
  }

  const tokens = text.split(' ');
  const twoWordPrefixes = new Set([
    'foto',
    'air',
    'buku',
    'kertas',
    'plastik',
    'sabun',
    'tisu',
    'tissue',
    'kantong',
    'tali',
    'selang',
    'lampu',
    'kuas',
    'pisau',
    'es',
  ]);

  let coreKey = tokens[0];
  if (tokens.length > 1 && twoWordPrefixes.has(tokens[0])) {
    coreKey = `${tokens[0]} ${tokens[1]}`;
  }

  const displayName = coreKey.replace(/\b\w/g, (c) => c.toUpperCase());
  return { key: coreKey, displayName };
}

export function calcSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  if (!a || !b) return 0;
  if (a.startsWith(b) || b.startsWith(a)) return 0.9;

  const matrix: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 0; j <= b.length; j++) matrix[0][j] = j;

  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
    }
  }
  const maxLen = Math.max(a.length, b.length);
  return 1 - matrix[a.length][b.length] / maxLen;
}

export function shouldSkipSheetPrecheck(sheetName: string, flt: PacNormalizedFilter): boolean {
  const lower = sheetName.trim().toLowerCase();
  if (PAC_EXCLUDED_SHEETS.some((ex) => lower === ex || lower.includes(ex))) {
    return true;
  }
  const preInfo = detectMonthInfo(sheetName.trim(), '', '');
  if (preInfo.num !== 99 && !pacMonthAllowed(preInfo.num, flt)) {
    return true;
  }
  return false;
}

export function analyzeStoreSheets(
  fileName: string,
  sheets: PacRawSheetPayload[],
  filterInput?: PacFilterInput | null
): PacStoreAnalysisResult {
  const flt = normalizePacFilter(filterInput);
  const monthlyResults: PacMonthResult[] = [];
  const skippedSheets: string[] = [];

  for (const sheet of sheets) {
    const rawSheetName = sheet.sheetName.trim();
    const { displayValues, rawValues, bgColors } = sheet;

    if (displayValues.length < 5) continue;

    let headerRowIdx = -1;
    const colMap = {
      tanggal: 0,
      rincian: 1,
      ket: 2,
      harga: 3,
      qty: 4,
      uangMasuk: 5,
      uangKeluar: 6,
      kategori: 9,
    };

    for (let r = 0; r < Math.min(displayValues.length, 10); r++) {
      const rowUpper = (displayValues[r] || []).map((c) => String(c || '').toUpperCase().trim());
      const idxRincian = rowUpper.findIndex((c) => c.includes('RINCIAN'));
      const idxHarga = rowUpper.findIndex((c) => c.includes('HARGA'));

      if (idxRincian !== -1 && idxHarga !== -1) {
        headerRowIdx = r;
        const idxTgl = rowUpper.findIndex((c) => c.includes('TANGGAL') || c === 'TGL');
        const idxKet = rowUpper.findIndex((c) => c === 'KET' || c.includes('KETERANGAN'));
        const idxQty = rowUpper.findIndex((c) => c.includes('QTY'));
        const idxMasuk = rowUpper.findIndex((c) => c.includes('MASUK'));
        const idxKeluar = rowUpper.findIndex((c) => c.includes('KELUAR'));
        const idxKat = rowUpper.findIndex((c) => c.includes('KATEGORI'));

        if (idxTgl !== -1) colMap.tanggal = idxTgl;
        colMap.rincian = idxRincian;
        if (idxKet !== -1) colMap.ket = idxKet;
        colMap.harga = idxHarga;
        if (idxQty !== -1) colMap.qty = idxQty;
        if (idxMasuk !== -1) colMap.uangMasuk = idxMasuk;
        if (idxKeluar !== -1) colMap.uangKeluar = idxKeluar;
        if (idxKat !== -1) colMap.kategori = idxKat;
        break;
      }
    }

    if (headerRowIdx === -1) continue;

    // Deteksi warna legenda non-pengeluaran di kolom K (index 10)
    const nonExpenseColors = new Set<string>(['#00ff00', '#ffff00', '#00ffff']);
    for (let r = 0; r < Math.min(5, displayValues.length); r++) {
      const rowDisp = displayValues[r] || [];
      if (rowDisp.length >= 11) {
        const legText = String(rowDisp[10] || '').toLowerCase().trim();
        const legBg = String(bgColors[r]?.[10] || '').toLowerCase();
        if (
          ['cash', 'setoran', 'selisih kasir'].some((k) => legText.includes(k)) &&
          legBg &&
          legBg !== '#ffffff'
        ) {
          nonExpenseColors.add(legBg);
        }
      }
    }

    const bannerText = displayValues.slice(0, headerRowIdx).flat().join(' ');
    let sampleDateText = '';
    let lastValidDate = '';
    let lastValidValue: string | number | boolean | null = '';
    let expenses: PacExpenseRow[] = [];
    const dateValues = new Map<PacExpenseRow, unknown>();

    for (let r = headerRowIdx + 1; r < displayValues.length; r++) {
      const dispRow = displayValues[r] || [];
      const valRow = rawValues[r] || [];
      const bgRincian = String(bgColors[r]?.[colMap.rincian] || '').toLowerCase();

      const tglCell = String(dispRow[colMap.tanggal] || '').trim();
      if (tglCell) {
        lastValidDate = tglCell;
        lastValidValue = valRow[colMap.tanggal] ?? null;
        if (!sampleDateText) sampleDateText = tglCell;
      }

      const rincian = String(dispRow[colMap.rincian] || '').trim();
      if (!rincian) continue;

      const lowerRincian = rincian.toLowerCase();
      const kategori =
        colMap.kategori < dispRow.length ? String(dispRow[colMap.kategori] || '').trim() : '';
      const lowerKat = kategori.toLowerCase();

      if (
        nonExpenseColors.has(bgRincian) ||
        lowerKat.includes('setoran') ||
        lowerKat === 'cash' ||
        lowerKat.startsWith('in -') ||
        lowerRincian === 'setoran' ||
        lowerRincian === 'cash' ||
        lowerRincian === 'selisih kasir' ||
        lowerRincian === 'saldo awal' ||
        lowerRincian.startsWith('total')
      ) {
        continue;
      }

      const ket = colMap.ket < dispRow.length ? String(dispRow[colMap.ket] || '').trim() : '';
      const harga = parsePacNumber(valRow[colMap.harga]);
      const qtyRaw = colMap.qty < valRow.length ? parsePacNumber(valRow[colMap.qty]) : 1;
      const qty = qtyRaw > 0 ? qtyRaw : 1;
      const uangKeluar =
        colMap.uangKeluar < valRow.length ? parsePacNumber(valRow[colMap.uangKeluar]) : 0;

      let nominal = harga;
      if (nominal <= 0 && uangKeluar > 0) {
        nominal = uangKeluar;
      } else if (qty > 1 && uangKeluar === harga * qty) {
        nominal = uangKeluar;
      }

      if (nominal <= 0) continue;

      const item: PacExpenseRow = {
        tanggal: tglCell || lastValidDate || '-',
        rincian,
        ket: ket || '-',
        harga,
        qty,
        total: nominal,
        kategori: kategori || 'LAINNYA',
      };
      expenses.push(item);
      dateValues.set(item, lastValidValue);
    }

    const monthInfo = detectMonthInfo(rawSheetName, bannerText, sampleDateText);

    if (!pacMonthAllowed(monthInfo.num, flt)) {
      if (monthInfo.num === 99) skippedSheets.push(rawSheetName);
      continue;
    }

    const days = new Map<PacExpenseRow, number>();
    expenses.forEach((e) => {
      const d = readPacDate(dateValues.get(e), e.tanggal, monthInfo.num);
      if (!d) return;
      days.set(e, d.day);
      const month = d.month || (monthInfo.num <= 12 ? monthInfo.num : null);
      if (month) {
        e.tanggal = `${pacPad2(d.day)}/${pacPad2(month)}${d.year ? `/${d.year}` : ''}`;
      }
    });

    if (flt.mode === 'range') {
      const wholeMonthInside =
        pacInRange(monthInfo.num, 1, flt) && pacInRange(monthInfo.num, 31, flt);
      expenses = expenses.filter((e) => {
        const day = days.get(e);
        if (day === undefined) return wholeMonthInside;
        return pacInRange(monthInfo.num, day, flt);
      });
    }

    const totalPengeluaran = expenses.reduce((sum, item) => sum + item.total, 0);

    const groupedList: PacExpenseGroup[] = [];
    expenses.forEach((item) => {
      const core = extractCoreItem(item.rincian);
      let targetGroup = groupedList.find(
        (g) => g.key === core.key || calcSimilarity(g.key, core.key) >= 0.82
      );

      if (!targetGroup) {
        targetGroup = {
          key: core.key,
          rincian: core.displayName,
          kategori: item.kategori,
          total: 0,
          totalQty: 0,
          frekuensi: 0,
          details: [],
        };
        groupedList.push(targetGroup);
      }

      item.coreKey = core.key;
      item.coreName = core.displayName;
      item.kelompok = targetGroup.rincian;

      targetGroup.total += item.total;
      targetGroup.totalQty = (targetGroup.totalQty || 0) + item.qty;
      targetGroup.frekuensi += 1;
      targetGroup.details.push({
        tanggal: item.tanggal,
        originalName: item.rincian,
        ket: item.ket,
        qty: item.qty,
        total: item.total,
      });
    });

    const allGroupedSorted = groupedList.sort((a, b) => b.total - a.total);
    const top3Grouped = allGroupedSorted.slice(0, 3);
    const sortedTx = [...expenses].sort((a, b) => b.total - a.total);
    const top3Transactions = sortedTx.slice(0, 3);

    monthlyResults.push({
      monthNum: monthInfo.num,
      monthLabel: monthInfo.label,
      monthShort: monthInfo.short,
      originalSheetName: rawSheetName,
      transactionCount: expenses.length,
      uniqueItemCount: allGroupedSorted.length,
      totalPengeluaran,
      top3Grouped,
      top3Transactions,
      allExpenses: sortedTx,
    });
  }

  monthlyResults.sort((a, b) => a.monthNum - b.monthNum);

  const activeMonths = monthlyResults.filter((m) => m.totalPengeluaran > 0);
  const grandTotal = monthlyResults.reduce((sum, m) => sum + m.totalPengeluaran, 0);
  const avgMonthly = activeMonths.length > 0 ? grandTotal / activeMonths.length : 0;

  let peakMonth: { label: string; total: number } | null = null;
  let highestGroupedItem: PacStoreAnalysisResult['highestGroupedItem'] = null;

  monthlyResults.forEach((m) => {
    if (m.totalPengeluaran > 0 && (!peakMonth || m.totalPengeluaran > peakMonth.total)) {
      peakMonth = { label: m.monthLabel, total: m.totalPengeluaran };
    }
    if (m.top3Grouped && m.top3Grouped.length > 0) {
      const topGrp = m.top3Grouped[0];
      if (!highestGroupedItem || topGrp.total > highestGroupedItem.total) {
        highestGroupedItem = {
          rincian: topGrp.rincian,
          frekuensi: topGrp.frekuensi,
          monthLabel: m.monthLabel,
          total: topGrp.total,
        };
      }
    }
  });

  return {
    fileName,
    grandTotal,
    avgMonthly,
    activeMonthCount: activeMonths.length,
    peakMonth,
    highestGroupedItem,
    months: monthlyResults,
    filter: flt,
    skippedSheets,
  };
}

export function groupPacExpenses(expenses: PacExpenseRow[]): PacExpenseGroup[] {
  const groups: PacExpenseGroup[] = [];
  const byKey = new Map<string, PacExpenseGroup>();

  expenses.forEach((e) => {
    const coreKey = e.coreKey || extractCoreItem(e.rincian).key;
    const coreName = e.coreName || extractCoreItem(e.rincian).displayName;
    let g = byKey.get(coreKey);
    if (!g) {
      g = groups.find((x) => calcSimilarity(x.key, coreKey) >= 0.82);
      if (!g) {
        g = { key: coreKey, rincian: coreName, total: 0, frekuensi: 0, details: [] };
        groups.push(g);
      }
      byKey.set(coreKey, g);
    }
    e.kelompokGabungan = g.rincian;
    g.total += e.total;
    g.frekuensi += 1;
    g.details.push({
      tanggal: e.tanggal,
      originalName: e.rincian,
      ket: e.ket,
      qty: e.qty,
      total: e.total,
      bulan: e.bulan,
    });
  });

  return groups.sort((a, b) => b.total - a.total);
}

export function combinePacStores(
  stores: Array<{ storeName: string; result: PacStoreAnalysisResult }>,
  failedStores: Array<{ storeName: string; message: string }>,
  filter: PacNormalizedFilter,
  filterLabel: string
): PacDashboardData {
  const byMonth = new Map<
    string | number,
    {
      monthNum: number;
      monthLabel: string;
      monthShort: string;
      originalSheetName: string;
      allExpenses: PacExpenseRow[];
    }
  >();
  const skippedSheets: string[] = [];

  stores.forEach((s) => {
    (s.result.skippedSheets || []).forEach((t) => skippedSheets.push(`${s.storeName} / ${t}`));
    s.result.months.forEach((m) => {
      const key = m.monthNum < 99 ? m.monthNum : m.monthLabel;
      if (!byMonth.has(key)) {
        byMonth.set(key, {
          monthNum: m.monthNum,
          monthLabel: m.monthLabel,
          monthShort: m.monthShort,
          originalSheetName: `all_store ${m.monthLabel}`,
          allExpenses: [],
        });
      }
      const target = byMonth.get(key)!.allExpenses;
      m.allExpenses.forEach((e) => target.push({ ...e, store: s.storeName }));
    });
  });

  const months: PacMonthResult[] = Array.from(byMonth.values())
    .sort((a, b) => a.monthNum - b.monthNum)
    .map((m) => {
      m.allExpenses.sort((a, b) => b.total - a.total);
      const groups = groupPacExpenses(m.allExpenses);
      return {
        monthNum: m.monthNum,
        monthLabel: m.monthLabel,
        monthShort: m.monthShort,
        originalSheetName: m.originalSheetName,
        transactionCount: m.allExpenses.length,
        uniqueItemCount: groups.length,
        totalPengeluaran: m.allExpenses.reduce((t, e) => t + e.total, 0),
        top3Grouped: groups.slice(0, 3),
        top3Transactions: m.allExpenses.slice(0, 3),
        allExpenses: m.allExpenses,
      };
    });

  const active = months.filter((m) => m.totalPengeluaran > 0);
  const grandTotal = months.reduce((t, m) => t + m.totalPengeluaran, 0);
  let peakMonth: { label: string; total: number } | null = null;
  let highestGroupedItem: PacDashboardData['highestGroupedItem'] = null;

  active.forEach((m) => {
    if (!peakMonth || m.totalPengeluaran > peakMonth.total) {
      peakMonth = { label: m.monthLabel, total: m.totalPengeluaran };
    }
    const g = m.top3Grouped[0];
    if (g && (!highestGroupedItem || g.total > highestGroupedItem.total)) {
      highestGroupedItem = {
        rincian: g.rincian,
        frekuensi: g.frekuensi,
        monthLabel: m.monthLabel,
        total: g.total,
      };
    }
  });

  return {
    isAll: true,
    storeName: 'All Store',
    filterLabel,
    months,
    stores,
    failedStores,
    skippedSheets,
    grandTotal,
    avgMonthly: active.length ? grandTotal / active.length : 0,
    activeMonthCount: active.length,
    peakMonth,
    highestGroupedItem,
    filter,
  };
}

export function pacCompressMonths(arr: number[]): string {
  const short = (n: number) => PAC_SHORT_MONTHS[n - 1]?.s || String(n);
  const out: string[] = [];
  let i = 0;
  while (i < arr.length) {
    let j = i;
    while (j + 1 < arr.length && arr[j + 1] === arr[j] + 1) j++;
    out.push(
      j - i >= 2
        ? `${short(arr[i])}–${short(arr[j])}`
        : arr
            .slice(i, j + 1)
            .map(short)
            .join(', ')
    );
    i = j + 1;
  }
  return out.join(', ');
}

export function pacFilterLabel(f: PacFilterInput | PacNormalizedFilter): string {
  if (f.mode === 'all') return 'Semua bulan';
  if (f.mode === 'months') {
    return `${pacCompressMonths(f.months)} (${f.months.length} bulan)`;
  }
  if (f.from && f.to) {
    return `${f.from.d} ${PAC_SHORT_MONTHS[f.from.m - 1]?.s || ''} → ${f.to.d} ${
      PAC_SHORT_MONTHS[f.to.m - 1]?.s || ''
    }`;
  }
  return 'Semua bulan';
}
