'use client';

import React from 'react';
import { encodeCode39Bars, getCode39Width } from '@/lib/barcode';

export function Code39Barcode({
  value,
  height = 46,
  showText = true,
  className = '',
}: {
  value: string;
  height?: number;
  showText?: boolean;
  className?: string;
}) {
  const bars = encodeCode39Bars(value);
  const w = getCode39Width(value);

  return (
    <div className={`inline-flex flex-col items-center bg-white px-2 py-1.5 rounded-lg border border-slate-200 ${className}`}>
      <svg width={w} height={height} viewBox={`0 0 ${w} ${height}`} className="max-w-full h-auto">
        <rect x="0" y="0" width={w} height={height} fill="#FFFFFF" />
        {bars.map((b, i) => (
          <rect key={i} x={b.x} y={2} width={b.w} height={height - 4} fill="#0F172A" />
        ))}
      </svg>
      {showText && <span className="font-mono text-[10px] font-semibold tracking-widest text-slate-800 mt-1">{value}</span>}
    </div>
  );
}
