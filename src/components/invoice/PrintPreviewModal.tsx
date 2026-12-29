'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Printer, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { CleanPrintFormat } from '@/lib/bill-print';
import { Button } from '@/components/ui/primitives';

interface PrintPreviewModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  format?: CleanPrintFormat;
  onFormatChange?: (next: CleanPrintFormat) => void;
  availableFormats?: CleanPrintFormat[];
  onPrint: () => void;
  children: React.ReactNode;
}

export function PrintPreviewModal({
  open,
  onClose,
  title = 'Bill Print Preview',
  format = 'a4',
  onFormatChange,
  availableFormats,
  onPrint,
  children,
}: PrintPreviewModalProps) {
  const [zoom, setZoom] = useState(100);
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setZoom(100);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const formats = availableFormats || (['a4', 'a5', 'thermal_80', 'thermal_58'] as CleanPrintFormat[]);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-sm flex flex-col no-print"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      {/* Clean Preview Top Bar */}
      <div className="shrink-0 bg-white text-slate-900 border-b border-slate-200 px-3 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2.5 shadow-sm">
        <div className="min-w-0">
          <div className="font-display font-bold text-sm sm:text-base text-slate-900 truncate">{title}</div>
          <div className="text-[11px] text-slate-600">
            Sirf safed bill hi print hoga (side ka black ya dashboard print me nahi aayega)
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onFormatChange && (
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200">
              {formats.map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => onFormatChange(f)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                    format === f
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {f === 'thermal_80' ? '80mm' : f === 'thermal_58' ? '58mm' : f.toUpperCase()}
                </button>
              ))}
            </div>
          )}

          <div className="hidden sm:inline-flex items-center gap-1 rounded-lg bg-slate-100 px-1.5 py-0.5 border border-slate-200 text-xs">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(60, z - 10))}
              className="p-1 text-slate-600 hover:text-slate-900"
              title="Zoom out"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="font-mono text-[11px] w-10 text-center text-slate-800">{zoom}%</span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(130, z + 10))}
              className="p-1 text-slate-600 hover:text-slate-900"
              title="Zoom in"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>

          <Button size="sm" variant="emerald" onClick={onPrint}>
            <Printer className="h-4 w-4" /> Print Bill Now
          </Button>
          <Button size="sm" variant="outline" onClick={onClose} className="!bg-white !text-slate-800 !border-slate-300">
            <X className="h-4 w-4" /> Close
          </Button>
        </div>
      </div>

      {/* Pure White Paper Sheet Desk (never dark/black around the bill) */}
      <div
        ref={bodyRef}
        className="flex-1 overflow-auto p-4 sm:p-8"
        style={{ backgroundColor: '#F1F5F9' }}
      >
        <div
          className="mx-auto w-fit transition-transform origin-top bg-white p-3 sm:p-6 rounded-xl shadow-lg border border-slate-200"
          style={{
            transform: zoom === 100 ? undefined : `scale(${zoom / 100})`,
            marginBottom: zoom > 100 ? '48px' : undefined,
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
