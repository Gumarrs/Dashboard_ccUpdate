export const RTA_DEFAULT_SHEET_ID = '1_xUcuuOPpNw6C8pwDQPsGrA8da_YTN5w-LglC6wrWvc';
export const RTA_DEFAULT_SHEET_NAME = 'RETUR BUAH';
export const RTA_HEADER_ROW = 1;

export const RTA_COL = {
  timestamp: 0,      // A  Timestamp
  area: 1,           // B  Pilih area
  kategori: 2,       // C  KATEGORI PENGAJUAN
  outlet: 3,         // D  NAMA OUTLET
  picRetur: 4,       // E  NAMA PIC
  jabatanRetur: 5,   // F  JABATAN
  poRetur: 6,        // G  TANGGAL PO
  datangRetur: 7,    // H  TANGGAL KEDATANGAN
  buahRetur: 8,      // I  BUAH / BAHAN BAKU RETUR
  qtySebelumnya: 9,  // J  QTY RETUR (sebelumnya)
  qty: 10,           // K  QTY
  alasanDetail: 11,  // L  ALASAN DETAIL BUAH DIRETUR
  fotoRetur: 12,     // M  UPLOAD FOTO BUAH BESERTA TIMBANGAN
  alasanRetur: 13,   // N  ALASAN RETUR
  buktiRetur: 14,    // O  BUKTI PENDUKUNG (retur)
  picIssue: 15,      // P  NAMA PIC
  jabatanIssue: 16,  // Q  JABATAN
  poIssue: 17,       // R  TANGGAL PO
  datangIssue: 18,   // S  TANGGAL KEDATANGAN
  buahIssue: 19,     // T  BUAH / BAHAN BAKU YANG DIRETUR
  kategoriIssue: 20, // U  KATEGORI ISSUE
  deskripsi: 21,     // V  DESKRIPSI PERMASALAHAN
  buktiIssue: 22,    // W  BUKTI PENDUKUNG
  followUp: 23,      // X  FOLLOW UP PURCHASING
  approval: 24,      // Y  APPROVAL (checkbox)
  progress: 25,      // Z  PROGRESS STATUS
} as const;

export type RtaJenis = 'Retur' | 'Issue Kualitas' | 'Retur + Issue';
export type RtaStatus = 'Belum Follow Up' | 'Menunggu Approval' | 'Approved';
export type RtaTabFilter = '' | 'Perlu Tindakan' | RtaStatus;

export interface RtaRow {
  row: number;
  timestamp: string;
  area: string;
  kategori: string;
  outlet: string;
  jenis: RtaJenis;
  pic: string;
  jabatan: string;
  tglPO: string;
  tglDatang: string;
  item: string;
  qtySebelumnya: string;
  qty: string;
  alasanDetail: string;
  alasanRetur: string;
  kategoriIssue: string;
  deskripsi: string;
  followUp: string;
  approved: boolean;
  status: RtaStatus;
  progress: string;
  images: string[];
  fotoIds: string[];
  buktiReturIds: string[];
  buktiIssueIds: string[];
}

export interface RtaDataset {
  rows: RtaRow[];
  updatedAt: string;
  sheetTitle?: string;
}

export const RTA_MONTH_NAMES = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;
