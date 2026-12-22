'use client';

import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';

export function QrCodeImage({ value, size = 120, className = '' }: { value: string; size?: number; className?: string }) {
  const [src, setSrc] = useState<string>('');

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value || 'PRINT HUB', {
      width: size,
      margin: 1,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setSrc(url);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [value, size]);

  if (!src) {
    return (
      <div
        className={`bg-surface-high rounded-lg animate-pulse ${className}`}
        style={{ width: size, height: size }}
      />
    );
  }
  return <img src={src} alt="QR Code" width={size} height={size} className={`rounded-lg border border-slate-200 bg-white ${className}`} />;
}
