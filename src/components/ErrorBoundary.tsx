import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
  isQuota: boolean;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '', isQuota: false };
  }

  static getDerivedStateFromError(error: Error): State {
    const raw = error?.message || 'Terjadi kesalahan tidak terduga.';
    let friendly = raw;
    let isQuota = false;

    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.error === 'string') {
        friendly = parsed.error;
        if (parsed.path) {
          friendly = `${parsed.error} (${parsed.operationType} pada ${parsed.path})`;
        }
      }
    } catch {
      // plain string error
    }

    if (friendly.toLowerCase().includes('quota exceeded')) {
      isQuota = true;
      friendly =
        'Kuota harian Firestore telah terlampaui. Kuota akan direset keesokan hari (tengah malam waktu Pasifik).';
    }

    return { hasError: true, message: friendly, isQuota };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('VeriCost ErrorBoundary caught:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white border border-slate-200 rounded-lg p-8">
            <div className="flex items-center gap-3 text-red-700 mb-3">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h2 className="text-lg font-semibold text-slate-900">
                {this.state.isQuota ? 'Batas Kuota Database Tercapai' : 'Terjadi Gangguan Aplikasi'}
              </h2>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed mb-6 break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Muat Ulang Halaman
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
