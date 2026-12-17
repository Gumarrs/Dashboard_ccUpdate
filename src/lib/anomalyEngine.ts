import type {
  AnomalyInput,
  DeliveryNote,
  DeliveryNoteInput,
  FindingInput,
} from '../types/costControl';
import { formatIDR, formatNumber } from './formatters';

export interface DetectedAnomalyCandidate extends AnomalyInput {
  fingerprint: string;
}

/**
 * Deterministic rule engine to detect Cost Control anomalies across Surat Jalan records.
 */
export function runDeterministicAnomalyScan(notes: DeliveryNote[]): DetectedAnomalyCandidate[] {
  const candidates: DetectedAnomalyCandidate[] = [];
  const sjCounts = new Map<string, DeliveryNote[]>();

  for (const n of notes) {
    const key = n.sjNumber.trim().toUpperCase();
    const list = sjCounts.get(key) ?? [];
    list.push(n);
    sjCounts.set(key, list);
  }

  // Average unit price per normalized itemName for cross-vendor price spike check
  const itemPriceMap = new Map<string, number[]>();
  for (const n of notes) {
    if (n.poUnitPrice > 0) {
      const key = n.itemName.trim().toLowerCase();
      const arr = itemPriceMap.get(key) ?? [];
      arr.push(n.poUnitPrice);
      itemPriceMap.set(key, arr);
    }
  }

  for (const n of notes) {
    // 1. Duplicate SJ Number
    const dupGroup = sjCounts.get(n.sjNumber.trim().toUpperCase()) ?? [];
    if (dupGroup.length > 1) {
      candidates.push({
        fingerprint: `${n.id}::Duplikasi Surat Jalan`,
        deliveryNoteId: n.id,
        sjNumber: n.sjNumber,
        vendor: n.vendor,
        project: n.project,
        anomalyType: 'Duplikasi Surat Jalan',
        severity: 'Tinggi',
        financialImpact: Math.max(0, n.sjTotal),
        description: `Nomor Surat Jalan ${n.sjNumber} tercatat sebanyak ${dupGroup.length} kali dalam sistem (Vendor: ${n.vendor}, nilai ${formatIDR(n.sjTotal)}). Berisiko menyebabkan pembayaran ganda (double billing).`,
        recommendation:
          'Bekukan proses verifikasi invoice terkait, cocokkan fisik tanda terima gudang, dan batalkan entri duplikat.',
        source: 'Aturan Sistem',
        status: 'Terdeteksi',
        analystName: n.analystName,
      });
    }

    // 2. Quantity Variance (SJ Qty != PO Qty)
    if (n.poQty > 0 && n.sjQty !== n.poQty) {
      const diffQty = n.sjQty - n.poQty;
      const pct = Math.abs(diffQty / n.poQty) * 100;
      const impact = Math.abs(diffQty) * Math.max(n.sjUnitPrice, n.poUnitPrice);
      const severity = pct >= 10 || impact >= 15_000_000 ? 'Tinggi' : pct >= 5 ? 'Sedang' : 'Rendah';

      candidates.push({
        fingerprint: `${n.id}::Selisih Kuantitas`,
        deliveryNoteId: n.id,
        sjNumber: n.sjNumber,
        vendor: n.vendor,
        project: n.project,
        anomalyType: 'Selisih Kuantitas',
        severity,
        financialImpact: Math.round(impact),
        description: `Kuantitas Surat Jalan (${formatNumber(n.sjQty)} ${n.unit}) ${diffQty > 0 ? 'melebihi' : 'kurang dari'} PO (${formatNumber(n.poQty)} ${n.unit}) sebesar ${formatNumber(Math.abs(diffQty))} ${n.unit} (${pct.toFixed(1)}%).`,
        recommendation:
          diffQty > 0
            ? 'Konfirmasi persetujuan Addendum PO atau terbitkan Berita Acara Kelebihan Kirim sebelum menyetujui tagihan.'
            : 'Pastikan tagihan vendor dipotong sesuai kuantitas aktual diterima di lokasi proyek.',
        source: 'Aturan Sistem',
        status: 'Terdeteksi',
        analystName: n.analystName,
      });
    }

    // 3. Unit Price Markup (SJ Unit Price > PO Unit Price by > 2%)
    if (n.poUnitPrice > 0 && n.sjUnitPrice > n.poUnitPrice * 1.02) {
      const priceDiff = n.sjUnitPrice - n.poUnitPrice;
      const pct = (priceDiff / n.poUnitPrice) * 100;
      const impact = priceDiff * Math.max(n.sjQty, 1);
      const severity = pct >= 10 || impact >= 10_000_000 ? 'Tinggi' : 'Sedang';

      candidates.push({
        fingerprint: `${n.id}::Lonjakan Harga`,
        deliveryNoteId: n.id,
        sjNumber: n.sjNumber,
        vendor: n.vendor,
        project: n.project,
        anomalyType: 'Lonjakan Harga',
        severity,
        financialImpact: Math.round(impact),
        description: `Harga satuan pada Surat Jalan/Tagihan (${formatIDR(n.sjUnitPrice)}/${n.unit}) lebih tinggi ${pct.toFixed(1)}% dibandingkan kontrak PO (${formatIDR(n.poUnitPrice)}/${n.unit}).`,
        recommendation:
          'Minta klarifikasi tertulis ke Procurement & Vendor; wajib gunakan harga PO kecuali ada Price Adjustment resmi.',
        source: 'Aturan Sistem',
        status: 'Terdeteksi',
        analystName: n.analystName,
      });
    }

    // 4. Date Discrepancy (SJ Date earlier than PO Date)
    if (n.date && n.poDate && n.date < n.poDate) {
      candidates.push({
        fingerprint: `${n.id}::Anomali Tanggal`,
        deliveryNoteId: n.id,
        sjNumber: n.sjNumber,
        vendor: n.vendor,
        project: n.project,
        anomalyType: 'Anomali Tanggal',
        severity: 'Sedang',
        financialImpact: Math.max(0, Math.abs(n.varianceAmount)),
        description: `Tanggal Surat Jalan (${n.date}) mendahului tanggal penerbitan PO (${n.poDate}). Mengindikasikan pembelian tanpa otorisasi PO awal (PO susulan / backdated).`,
        recommendation:
          'Lakukan audit kepatuhan pengadaan dan minta persetujuan deviasi dari Project Manager.',
        source: 'Aturan Sistem',
        status: 'Terdeteksi',
        analystName: n.analystName,
      });
    }

    // 5. Overbudget Total (> Rp 10.000.000 positive variance)
    if (n.varianceAmount >= 10_000_000 && n.sjQty === n.poQty && n.sjUnitPrice <= n.poUnitPrice * 1.02) {
      candidates.push({
        fingerprint: `${n.id}::Overbudget Biaya`,
        deliveryNoteId: n.id,
        sjNumber: n.sjNumber,
        vendor: n.vendor,
        project: n.project,
        anomalyType: 'Overbudget Biaya',
        severity: 'Tinggi',
        financialImpact: Math.round(n.varianceAmount),
        description: `Total realisasi Surat Jalan (${formatIDR(n.sjTotal)}) melampaui anggaran PO (${formatIDR(n.poTotal)}) sebesar ${formatIDR(n.varianceAmount)}.`,
        recommendation: 'Tahan persetujuan pembayaran dan lakukan rekonsiliasi rincian biaya tambahan.',
        source: 'Aturan Sistem',
        status: 'Terdeteksi',
        analystName: n.analystName,
      });
    }

    // 6. Incomplete Document check
    if (!n.poNumber.trim() || n.poQty === 0 || n.sjQty === 0) {
      candidates.push({
        fingerprint: `${n.id}::Dokumen Tidak Lengkap`,
        deliveryNoteId: n.id,
        sjNumber: n.sjNumber,
        vendor: n.vendor,
        project: n.project,
        anomalyType: 'Dokumen Tidak Lengkap',
        severity: 'Rendah',
        financialImpact: 0,
        description: `Data referensi PO atau kuantitas pengiriman pada ${n.sjNumber} bernilai 0 atau belum lengkap untuk rekonsiliasi penuh.`,
        recommendation: 'Lengkapi salinan PO dan bukti timbang/tanda terima gudang sebelum verifikasi.',
        source: 'Aturan Sistem',
        status: 'Terdeteksi',
        analystName: n.analystName,
      });
    }
  }

  return candidates;
}

/**
 * Curated, realistic Indonesian Cost Control sample dataset (loaded strictly on explicit user click).
 */
export function buildSimulationDataset(defaultAnalyst: string): {
  notes: DeliveryNoteInput[];
  findingTemplates: Array<{
    noteIndex: number;
    finding: Omit<FindingInput, 'deliveryNoteId' | 'sjNumber' | 'vendor' | 'project'>;
  }>;
} {
  const a1 = defaultAnalyst || 'Raka Pratama';
  const a2 = 'Nadia Kusuma';
  const a3 = 'Budi Santoso';

  const notes: DeliveryNoteInput[] = [
    {
      sjNumber: 'SJ-2026-1101',
      poNumber: 'PO-KTR-8841',
      date: '2026-12-02',
      poDate: '2026-11-28',
      vendor: 'PT Baja Nusantara Mandiri',
      project: 'Gedung Operasional Cikarang',
      itemName: 'Besi Beton Ulir D16 SNI',
      category: 'Material',
      unit: 'Batang',
      poQty: 1200,
      sjQty: 1380,
      poUnitPrice: 145000,
      sjUnitPrice: 145000,
      analystName: a1,
      status: 'Anomali',
      notes: 'Pengiriman melebihi kuantitas PO sebanyak 180 batang tanpa Addendum resmi.',
    },
    {
      sjNumber: 'SJ-2026-1104',
      poNumber: 'PO-KTR-8852',
      date: '2026-12-04',
      poDate: '2026-12-01',
      vendor: 'PT Beton Prima ReadyMix',
      project: 'Gedung Operasional Cikarang',
      itemName: 'Ready Mix Concrete K-350',
      category: 'Material',
      unit: 'm3',
      poQty: 180,
      sjQty: 180,
      poUnitPrice: 1120000,
      sjUnitPrice: 1265000,
      analystName: a2,
      status: 'Anomali',
      notes: 'Harga satuan di surat jalan/proforma naik 12,9% dibanding harga kontrak PO.',
    },
    {
      sjNumber: 'SJ-2026-1108',
      poNumber: 'PO-LOG-4410',
      date: '2026-12-05',
      poDate: '2026-12-08',
      vendor: 'CV Trans Karya Logistik',
      project: 'Gudang Distribusi Surabaya',
      itemName: 'Sewa Truk Wingbox Jakarta-Surabaya',
      category: 'Logistik',
      unit: 'Ritase',
      poQty: 12,
      sjQty: 12,
      poUnitPrice: 7800000,
      sjUnitPrice: 7800000,
      analystName: a3,
      status: 'Anomali',
      notes: 'Tanggal pengiriman mendahului penerbitan PO (PO susulan / backdated).',
    },
    {
      sjNumber: 'SJ-2026-1112',
      poNumber: 'PO-KTR-8869',
      date: '2026-12-07',
      poDate: '2026-12-03',
      vendor: 'PT Karya Elektro Teknik',
      project: 'Renovasi Plant Karawang',
      itemName: 'Kabel NYY 4x70mm Supreme',
      category: 'Material',
      unit: 'Meter',
      poQty: 650,
      sjQty: 650,
      poUnitPrice: 310000,
      sjUnitPrice: 310000,
      analystName: a1,
      status: 'Sesuai',
      notes: 'Kuantitas, spesifikasi, dan harga satuan 100% sesuai PO dan BAST gudang.',
    },
    {
      sjNumber: 'SJ-2026-1115',
      poNumber: 'PO-EQP-3190',
      date: '2026-12-09',
      poDate: '2026-12-04',
      vendor: 'PT Alat Berat Sejahtera',
      project: 'Gudang Distribusi Surabaya',
      itemName: 'Sewa Mobile Crane 50 Ton',
      category: 'Alat Berat',
      unit: 'Jam',
      poQty: 160,
      sjQty: 184,
      poUnitPrice: 850000,
      sjUnitPrice: 920000,
      analystName: a2,
      status: 'Anomali',
      notes: 'Terdapat lembur 24 jam dan eskalasi tarif Rp 70.000/jam tanpa persetujuan Cost Control.',
    },
    {
      sjNumber: 'SJ-2026-1115',
      poNumber: 'PO-EQP-3190',
      date: '2026-12-09',
      poDate: '2026-12-04',
      vendor: 'PT Alat Berat Sejahtera',
      project: 'Gudang Distribusi Surabaya',
      itemName: 'Sewa Mobile Crane 50 Ton (Salinan)',
      category: 'Alat Berat',
      unit: 'Jam',
      poQty: 160,
      sjQty: 184,
      poUnitPrice: 850000,
      sjUnitPrice: 920000,
      analystName: a2,
      status: 'Anomali',
      notes: 'Indikasi duplikasi penginputan nomor surat jalan dari batch tagihan berbeda.',
    },
    {
      sjNumber: 'SJ-2026-1120',
      poNumber: 'PO-SUB-5021',
      date: '2026-12-11',
      poDate: '2026-12-06',
      vendor: 'PT Sinergi Panel Surya',
      project: 'Renovasi Plant Karawang',
      itemName: 'Instalasi Panel Distribusi MDP',
      category: 'Subkontraktor',
      unit: 'Paket',
      poQty: 2,
      sjQty: 2,
      poUnitPrice: 84500000,
      sjUnitPrice: 84500000,
      analystName: a3,
      status: 'Sesuai',
      notes: 'Sudah diverifikasi bersama tim QA/QC proyek.',
    },
    {
      sjNumber: 'SJ-2026-1124',
      poNumber: 'PO-CSM-7704',
      date: '2026-12-13',
      poDate: '2026-12-10',
      vendor: 'CV Mitra Safety Industri',
      project: 'Gedung Operasional Cikarang',
      itemName: 'Paket APD Proyek & Helm SNI',
      category: 'Consumable',
      unit: 'Set',
      poQty: 250,
      sjQty: 250,
      poUnitPrice: 185000,
      sjUnitPrice: 185000,
      analystName: a1,
      status: 'Perlu Cek',
      notes: 'Menunggu tanda tangan kepala gudang untuk verifikasi akhir.',
    },
  ];

  const findingTemplates = [
    {
      noteIndex: 0,
      finding: {
        findingCode: 'FND-2026-001',
        title: 'Kelebihan Pengiriman Besi Beton D16 Tanpa Addendum PO',
        severity: 'Mayor' as const,
        financialImpact: 26100000,
        savedAmount: 26100000,
        rootCause: 'Tim lapangan memesan tambahan langsung ke vendor tanpa konfirmasi perubahan PO ke Procurement.',
        actionPlan: 'Retur 180 batang kelebihan atau terbitkan memo potongan invoice sebesar Rp 26.100.000.',
        analystName: a1,
        dueDate: '2026-12-20',
        status: 'Selesai' as const,
      },
    },
    {
      noteIndex: 1,
      finding: {
        findingCode: 'FND-2026-002',
        title: 'Markup Harga Satuan Ready Mix K-350 Sebesar 12,9%',
        severity: 'Kritis' as const,
        financialImpact: 26100000,
        savedAmount: 18500000,
        rootCause: 'Vendor menerapkan tarif baru secara sepihak tanpa klausul eskalasi harga pada kontrak PO.',
        actionPlan: 'Negosiasi ulang invoice ke harga kontrak PO-KTR-8852 dan tahan pembayaran hingga credit note diterbitkan.',
        analystName: a2,
        dueDate: '2026-12-22',
        status: 'Verifikasi Vendor' as const,
      },
    },
    {
      noteIndex: 4,
      finding: {
        findingCode: 'FND-2026-003',
        title: 'Duplikasi Surat Jalan & Eskalasi Jam Lembur Mobile Crane 50T',
        severity: 'Kritis' as const,
        financialImpact: 33280000,
        savedAmount: 0,
        rootCause: 'Timesheet operator belum direkonsiliasi dengan log pengawas lapangan dan terdapat input ganda SJ-2026-1115.',
        actionPlan: 'Audit silang log alat berat harian, hapus duplikat SJ, dan verifikasi tarif lembur sesuai kontrak.',
        analystName: a2,
        dueDate: '2026-12-24',
        status: 'Investigasi' as const,
      },
    },
  ];

  return { notes, findingTemplates };
}
