import type { Timestamp } from 'firebase/firestore';

export type CostCategory =
  | 'Material'
  | 'Logistik'
  | 'Subkontraktor'
  | 'Alat Berat'
  | 'Consumable'
  | 'Lainnya';

export type DeliveryNoteStatus = 'Perlu Cek' | 'Sesuai' | 'Anomali' | 'Ditolak';

export type AnomalyType =
  | 'Selisih Kuantitas'
  | 'Lonjakan Harga'
  | 'Duplikasi Surat Jalan'
  | 'Anomali Tanggal'
  | 'Overbudget Biaya'
  | 'Dokumen Tidak Lengkap';

export type AnomalySeverity = 'Tinggi' | 'Sedang' | 'Rendah';
export type AnomalySource = 'Aturan Sistem' | 'Analisa AI';
export type AnomalyStatus = 'Terdeteksi' | 'Ditinjau' | 'Eskalasi' | 'Diabaikan';

export type FindingSeverity = 'Kritis' | 'Mayor' | 'Minor';
export type FindingStatus = 'Terbuka' | 'Investigasi' | 'Verifikasi Vendor' | 'Selesai';

export const COST_CATEGORIES: CostCategory[] = [
  'Material',
  'Logistik',
  'Subkontraktor',
  'Alat Berat',
  'Consumable',
  'Lainnya',
];

export const DELIVERY_NOTE_STATUSES: DeliveryNoteStatus[] = [
  'Perlu Cek',
  'Sesuai',
  'Anomali',
  'Ditolak',
];

export const ANOMALY_TYPES: AnomalyType[] = [
  'Selisih Kuantitas',
  'Lonjakan Harga',
  'Duplikasi Surat Jalan',
  'Anomali Tanggal',
  'Overbudget Biaya',
  'Dokumen Tidak Lengkap',
];

export const ANOMALY_SEVERITIES: AnomalySeverity[] = ['Tinggi', 'Sedang', 'Rendah'];
export const ANOMALY_STATUSES: AnomalyStatus[] = ['Terdeteksi', 'Ditinjau', 'Eskalasi', 'Diabaikan'];
export const FINDING_SEVERITIES: FindingSeverity[] = ['Kritis', 'Mayor', 'Minor'];
export const FINDING_STATUSES: FindingStatus[] = [
  'Terbuka',
  'Investigasi',
  'Verifikasi Vendor',
  'Selesai',
];

// Blueprint-synchronized maximum lengths (verbatim from firebase-blueprint.json)
export const BLUEPRINT_LIMITS = {
  idPattern: /^[a-zA-Z0-9_-]+$/,
  ownerIdMax: 128,
  sjNumberMax: 64,
  poNumberMax: 64,
  dateMax: 20,
  vendorMax: 120,
  projectMax: 120,
  itemNameMax: 160,
  unitMax: 24,
  analystNameMax: 80,
  notesMax: 1000,
  descriptionMax: 1000,
  recommendationMax: 1000,
  findingCodeMax: 32,
  titleMax: 180,
  rootCauseMax: 1000,
  actionPlanMax: 1000,
  periodLabelMax: 80,
  executiveSummaryMax: 4000,
  recapListMaxItems: 8,
  recapListItemMax: 500,
} as const;

export interface DeliveryNote {
  id: string;
  ownerId: string;
  sjNumber: string;
  poNumber: string;
  date: string;
  poDate: string;
  vendor: string;
  project: string;
  itemName: string;
  category: CostCategory;
  unit: string;
  poQty: number;
  sjQty: number;
  poUnitPrice: number;
  sjUnitPrice: number;
  poTotal: number;
  sjTotal: number;
  varianceAmount: number;
  analystName: string;
  status: DeliveryNoteStatus;
  notes: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type DeliveryNoteInput = Omit<
  DeliveryNote,
  'id' | 'ownerId' | 'poTotal' | 'sjTotal' | 'varianceAmount' | 'createdAt' | 'updatedAt'
>;

export interface Anomaly {
  id: string;
  ownerId: string;
  deliveryNoteId: string;
  sjNumber: string;
  vendor: string;
  project: string;
  anomalyType: AnomalyType;
  severity: AnomalySeverity;
  financialImpact: number;
  description: string;
  recommendation: string;
  source: AnomalySource;
  status: AnomalyStatus;
  analystName: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type AnomalyInput = Omit<Anomaly, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>;

export interface Finding {
  id: string;
  ownerId: string;
  findingCode: string;
  deliveryNoteId: string;
  sjNumber: string;
  title: string;
  vendor: string;
  project: string;
  severity: FindingSeverity;
  financialImpact: number;
  savedAmount: number;
  rootCause: string;
  actionPlan: string;
  analystName: string;
  dueDate: string;
  status: FindingStatus;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type FindingInput = Omit<Finding, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>;

export interface AnalystRecap {
  id: string;
  ownerId: string;
  title: string;
  periodLabel: string;
  analystScope: string;
  totalNotes: number;
  anomalyCount: number;
  findingCount: number;
  totalPoValue: number;
  totalSjValue: number;
  totalVariance: number;
  totalSaved: number;
  executiveSummary: string;
  keyRisks: string[];
  recommendations: string[];
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type AnalystRecapInput = Omit<AnalystRecap, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>;

export function clampString(val: unknown, maxLen: number, fallback = ''): string {
  const s = typeof val === 'string' ? val.trim() : '';
  if (!s) return fallback.slice(0, maxLen);
  return s.slice(0, maxLen);
}

export function clampNonNegativeNumber(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100) / 100;
}

export function clampNumber(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

export function normalizeEnum<T extends string>(val: unknown, allowed: readonly T[], fallback: T): T {
  return typeof val === 'string' && (allowed as readonly string[]).includes(val)
    ? (val as T)
    : fallback;
}
