'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, FileSpreadsheet, Layers, ScanLine, Upload, X } from 'lucide-react';
import { cn } from '@/components/ui/primitives';

export function ImportMenu({
  onQuickFileChange,
  align = 'right',
}: {
  onQuickFileChange?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  align?: 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onOutside);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onOutside);
    };
  }, []);

  return (
    <div ref={wrapRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[10px] border border-surface-border bg-surface-card hover:bg-surface-high text-xs font-semibold text-ink transition-colors whitespace-nowrap"
      >
        <Upload className="h-3.5 w-3.5 text-electric-blue" />
        <span>Import</span>
        <ChevronDown className={cn('h-3.5 w-3.5 text-ink-subtle transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <>
          {/* Mobile backdrop for clean thumb-friendly bottom sheet */}
          <div
            className="sm:hidden fixed inset-0 z-40 bg-black/40 backdrop-blur-[1px]"
            onClick={() => setOpen(false)}
          />
          <div
            className={cn(
              // Mobile: clamped bottom sheet — NEVER clips off left or right screen edge!
              'fixed left-3 right-3 bottom-20 max-h-[70vh] overflow-y-auto z-50',
              // Desktop: crisp anchored dropdown popover
              'sm:absolute sm:left-auto sm:right-auto sm:bottom-auto sm:mt-1.5 sm:w-72 sm:max-w-[calc(100vw-24px)]',
              align === 'right' ? 'sm:right-0' : 'sm:left-0',
              'rounded-2xl border border-surface-border bg-surface-card shadow-glass p-2 animate-fade-up space-y-1'
            )}
          >
            <div className="flex items-center justify-between px-2.5 pt-1 pb-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-ink-subtle">
                Import &amp; Stock Options
              </span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="sm:hidden p-1 rounded-lg text-ink-subtle hover:text-ink hover:bg-surface-high"
                aria-label="Close import menu"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <Link
              href="/inventory/bulk"
              onClick={() => setOpen(false)}
              className="flex items-start gap-2.5 p-2.5 rounded-xl hover:bg-surface-high transition-colors group"
            >
              <div className="h-8 w-8 rounded-[9px] bg-emerald-500/15 dark:bg-emerald-500/20 text-emerald-green flex items-center justify-center shrink-0">
                <Layers className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-ink group-hover:text-electric-blue transition-colors">
                  1. Bulk Stock Update
                </div>
                <div className="text-[11px] text-ink-subtle leading-snug">
                  Edit stock, prices &amp; photos in bulk (Web &amp; Mobile)
                </div>
              </div>
            </Link>

            <Link
              href="/inventory/import"
              onClick={() => setOpen(false)}
              className="flex items-start gap-2.5 p-2.5 rounded-xl hover:bg-surface-high transition-colors group"
            >
              <div className="h-8 w-8 rounded-[9px] bg-cyan-500/15 dark:bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 flex items-center justify-center shrink-0">
                <ScanLine className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-ink group-hover:text-electric-blue transition-colors">
                  2. Photo / PDF Import
                </div>
                <div className="text-[11px] text-ink-subtle leading-snug">
                  Scan bill photo (OCR), PDF, CSV or pasted list
                </div>
              </div>
            </Link>

            {onQuickFileChange && (
              <>
                <div className="h-px bg-surface-border mx-1.5 my-1" />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="w-full text-left flex items-start gap-2.5 p-2.5 rounded-xl hover:bg-surface-high transition-colors group"
                >
                  <div className="h-8 w-8 rounded-[9px] bg-blue-500/15 dark:bg-blue-500/20 text-electric-blue dark:text-blue-300 flex items-center justify-center shrink-0">
                    <FileSpreadsheet className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-ink group-hover:text-electric-blue transition-colors">
                      Quick CSV / Excel Upload
                    </div>
                    <div className="text-[11px] text-ink-subtle leading-snug">
                      Upload .csv, .xlsx or .xls directly
                    </div>
                  </div>
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".csv,.xlsx,.xls"
                  className="hidden"
                  onChange={(e) => {
                    setOpen(false);
                    onQuickFileChange(e);
                  }}
                />
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
