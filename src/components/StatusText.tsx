import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileSearch,
  MinusCircle,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import type {
  AnomalySeverity,
  AnomalyStatus,
  DeliveryNoteStatus,
  FindingSeverity,
  FindingStatus,
} from '../types/costControl';

/**
 * Zero-pill semantic status indicators: crisp icon + explicit text label without capsule clutter.
 */
export function DeliveryStatusLabel({ status }: { status: DeliveryNoteStatus }) {
  switch (status) {
    case 'Sesuai':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          Sesuai
        </span>
      );
    case 'Anomali':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 whitespace-nowrap">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          Anomali
        </span>
      );
    case 'Ditolak':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 whitespace-nowrap">
          <XCircle className="w-3.5 h-3.5 shrink-0" />
          Ditolak
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap">
          <Clock className="w-3.5 h-3.5 shrink-0" />
          Perlu Cek
        </span>
      );
  }
}

export function SeverityLabel({ severity }: { severity: AnomalySeverity | FindingSeverity }) {
  if (severity === 'Tinggi' || severity === 'Kritis') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 whitespace-nowrap">
        <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
        {severity}
      </span>
    );
  }
  if (severity === 'Sedang' || severity === 'Mayor') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 whitespace-nowrap">
        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
        {severity}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 whitespace-nowrap">
      <MinusCircle className="w-3.5 h-3.5 shrink-0" />
      {severity}
    </span>
  );
}

export function AnomalyStatusLabel({ status }: { status: AnomalyStatus }) {
  switch (status) {
    case 'Eskalasi':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-800 whitespace-nowrap">
          <FileSearch className="w-3.5 h-3.5 shrink-0" />
          Eskalasi ke Finding
        </span>
      );
    case 'Ditinjau':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap">
          <Clock className="w-3.5 h-3.5 shrink-0" />
          Ditinjau
        </span>
      );
    case 'Diabaikan':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 whitespace-nowrap">
          <MinusCircle className="w-3.5 h-3.5 shrink-0" />
          Diabaikan
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 whitespace-nowrap">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          Terdeteksi
        </span>
      );
  }
}

export function FindingStatusLabel({ status }: { status: FindingStatus }) {
  switch (status) {
    case 'Selesai':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          Selesai
        </span>
      );
    case 'Verifikasi Vendor':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-800 whitespace-nowrap">
          <FileSearch className="w-3.5 h-3.5 shrink-0" />
          Verifikasi Vendor
        </span>
      );
    case 'Investigasi':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap">
          <Clock className="w-3.5 h-3.5 shrink-0" />
          Investigasi
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 whitespace-nowrap">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          Terbuka
        </span>
      );
  }
}
