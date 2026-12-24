'use client';

import React from 'react';

interface PrintHubLogoProps {
  compact?: boolean;
  showSubline?: boolean;
  /** True when rendered on a dark surface (e.g., dark sidebar, dark hero, login banner). */
  darkText?: boolean;
  /** Always renders PRINT HUB in pure solid black (#000000) — ideal for monochrome/thermal prints. */
  forceBlack?: boolean;
  /** Always renders deep-navy + vibrant CMYK regardless of dark mode — ideal for white/ivory paper invoices & PDFs. */
  forceLightPaper?: boolean;
  className?: string;
}

/**
 * Official PRINT HUB CMYK ribbon brand logo.
 * Automatically serves:
 *  - Dark ink version on light/ivory/paper surfaces
 *  - Crisp white version on dark surfaces
 *  - Pure black monochrome version for thermal/B&W receipts
 */
export function PrintHubLogo({
  compact = false,
  showSubline = false,
  darkText = false,
  forceBlack = false,
  forceLightPaper = false,
  className = '',
}: PrintHubLogoProps) {
  const heightClass = compact ? 'h-9 w-9' : 'h-8 sm:h-9 w-auto';

  const renderImg = () => {
    if (forceBlack) {
      return (
        <img
          src={compact ? '/images/printhub-mark-black.png' : '/images/printhub-logo-black.png'}
          alt="PRINT HUB"
          className={`${heightClass} object-contain shrink-0`}
        />
      );
    }
    if (forceLightPaper) {
      return (
        <img
          src={compact ? '/images/printhub-mark-dark.png' : '/images/printhub-logo-dark.png'}
          alt="PRINT HUB"
          className={`${heightClass} object-contain shrink-0`}
        />
      );
    }
    if (darkText) {
      return (
        <img
          src={compact ? '/images/printhub-mark-light.png' : '/images/printhub-logo-light.png'}
          alt="PRINT HUB"
          className={`${heightClass} object-contain shrink-0`}
        />
      );
    }
    return (
      <>
        <img
          src={compact ? '/images/printhub-mark-dark.png' : '/images/printhub-logo-dark.png'}
          alt="PRINT HUB"
          className={`${heightClass} object-contain shrink-0 block dark:hidden`}
        />
        <img
          src={compact ? '/images/printhub-mark-light.png' : '/images/printhub-logo-light.png'}
          alt="PRINT HUB"
          className={`${heightClass} object-contain shrink-0 hidden dark:block`}
        />
      </>
    );
  };

  return (
    <div className={`inline-flex flex-col items-start select-none ${className}`}>
      {renderImg()}
      {!compact && showSubline && (
        <span
          className={`text-[9.5px] font-semibold leading-[1.3] tracking-wide mt-1 ${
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
  );
}
