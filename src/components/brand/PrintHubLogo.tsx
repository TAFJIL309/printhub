'use client';

import React from 'react';

interface PrintHubLogoProps {
  compact?: boolean;
  showSubline?: boolean;
  darkText?: boolean;
  /** Always renders PRINT HUB in pure solid black (#000000) regardless of dark mode — ideal for monochrome/thermal prints. */
  forceBlack?: boolean;
  /** Always renders dark navy + electric blue + vibrant CMYK regardless of dark mode — ideal for white/ivory paper invoices & PDFs. */
  forceLightPaper?: boolean;
  className?: string;
}

/**
 * Faithful vector recreation of the original PRINT HUB isometric CMYK ribbon logo
 * preserving Golden Yellow (#FACC15), Magenta (#EC4899), Cyan (#06B6D4),
 * Electric Blue (#2563EB), and Deep Navy / Black (#0F172A / #000000).
 */
export function PrintHubLogo({
  compact = false,
  showSubline = false,
  darkText = false,
  forceBlack = false,
  forceLightPaper = false,
  className = '',
}: PrintHubLogoProps) {
  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        width={compact ? 34 : 40}
        height={compact ? 34 : 40}
        viewBox="0 0 64 64"
        fill="none"
        aria-label="PRINT HUB Logo"
        className="shrink-0"
      >
        <path d="M12 16L30 6L46 15L28 25L12 16Z" fill="#FACC15" />
        <path d="M12 16L28 25V41L12 32V16Z" fill="#EF4444" opacity="0.08" />
        <path d="M12 20L24 27V54L12 47V20Z" fill="#06B6D4" />
        <path d="M30 24L48 14V44L30 54V24Z" fill={forceBlack ? '#000000' : '#0F172A'} />
        <path d="M22 25L38 16L48 22L28 33L22 25Z" fill="#EC4899" />
        <path d="M28 33L42 25V42L28 50V33Z" fill={forceBlack ? '#1E293B' : '#2563EB'} />
        <path d="M12 47L24 40V54L12 47Z" fill="#EC4899" opacity="0.92" />
      </svg>

      {!compact && (
        <div className="flex flex-col">
          <div className="font-display font-extrabold text-[19px] leading-[1.25] tracking-tight flex items-center pb-[2px]">
            <span
              className={
                forceBlack
                  ? 'text-black'
                  : forceLightPaper
                  ? 'text-[#0F172A]'
                  : darkText
                  ? 'text-white'
                  : 'text-deep-navy dark:text-white'
              }
              style={forceBlack ? { color: '#000000' } : forceLightPaper ? { color: '#0F172A' } : undefined}
            >
              PRINT
            </span>
            <span
              className={
                forceBlack
                  ? 'ml-1 text-black'
                  : forceLightPaper
                  ? 'ml-1 text-[#0E7490]'
                  : 'ml-1 text-electric-blue dark:text-cyan'
              }
              style={forceBlack ? { color: '#000000' } : forceLightPaper ? { color: '#0E7490' } : undefined}
            >
              HUB
            </span>
          </div>
          <div data-pdf-logo-bar="1" className="flex h-[3px] w-full overflow-hidden mt-1.5" style={{ borderRadius: '2px' }}>
            <span className="flex-1 bg-cyan" />
            <span className="flex-1 bg-magenta" />
            <span className="flex-1 bg-golden-yellow" />
            <span
              className={`flex-1 ${
                forceBlack
                  ? 'bg-black'
                  : forceLightPaper
                  ? 'bg-[#0F172A]'
                  : darkText
                  ? 'bg-white'
                  : 'bg-deep-navy dark:bg-blue-400'
              }`}
              style={forceBlack ? { backgroundColor: '#000000' } : forceLightPaper ? { backgroundColor: '#0F172A' } : undefined}
            />
          </div>
          {showSubline && (
            <span
              className={`text-[9.5px] font-semibold leading-[1.3] tracking-wide mt-1.5 ${
                forceBlack
                  ? 'text-slate-800'
                  : forceLightPaper
                  ? 'text-slate-600'
                  : darkText
                  ? 'text-slate-300'
                  : 'text-ink-subtle'
              }`}
              style={forceBlack ? { color: '#1E293B' } : forceLightPaper ? { color: '#475569' } : undefined}
            >
              All Types of Printing Solutions
            </span>
          )}
        </div>
      )}
    </div>
  );
}
