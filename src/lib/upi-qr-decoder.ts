'use client';

import jsQR from 'jsqr';

export interface DecodedUpiQr {
  raw: string;
  upiId: string | null;
  payeeName: string | null;
}

const UPI_ID_RE = /\b([a-zA-Z0-9._-]{2,}@[a-zA-Z][a-zA-Z0-9]{1,})\b/;

export function parseUpiQrPayload(raw: string): DecodedUpiQr {
  const trimmed = raw.trim();
  if (!trimmed) return { raw: '', upiId: null, payeeName: null };

  // Standard UPI deep link: upi://pay?pa=name@bank&pn=Business%20Name&...
  if (/^upi:\/\//i.test(trimmed)) {
    try {
      const normalized = trimmed.replace(/^upi:\/\/pay\??/i, 'https://upi.local/?');
      const url = new URL(normalized);
      const pa = url.searchParams.get('pa')?.trim() || null;
      const pnRaw = url.searchParams.get('pn')?.trim() || null;
      const pn = pnRaw ? pnRaw.replace(/\+/g, ' ').trim() : null;
      return { raw: trimmed, upiId: pa, payeeName: pn };
    } catch {
      const paMatch = trimmed.match(/[?&]pa=([^&]+)/i);
      const pnMatch = trimmed.match(/[?&]pn=([^&]+)/i);
      return {
        raw: trimmed,
        upiId: paMatch ? decodeURIComponent(paMatch[1]) : null,
        payeeName: pnMatch ? decodeURIComponent(pnMatch[1].replace(/\+/g, ' ')) : null,
      };
    }
  }

  // Fallback: raw UPI handle inside QR text
  const m = trimmed.match(UPI_ID_RE);
  return { raw: trimmed, upiId: m ? m[1] : null, payeeName: null };
}

function tryJsQrFromCanvas(canvas: HTMLCanvasElement): string | null {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const { width, height } = canvas;
  const imgData = ctx.getImageData(0, 0, width, height);
  const direct = jsQR(imgData.data, width, height, { inversionAttempts: 'attemptBoth' });
  if (direct?.data) return direct.data;

  // High-contrast binarized fallback for dimly lit / glossy standee photos
  const data = new Uint8ClampedArray(imgData.data);
  for (let i = 0; i < data.length; i += 4) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const bw = lum > 135 ? 255 : 0;
    data[i] = bw;
    data[i + 1] = bw;
    data[i + 2] = bw;
  }
  const boosted = jsQR(data, width, height, { inversionAttempts: 'attemptBoth' });
  return boosted?.data || null;
}

function drawRegion(
  img: HTMLImageElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  maxDim: number
): HTMLCanvasElement {
  const scale = Math.min(1, maxDim / Math.max(sw, sh));
  const cw = Math.max(1, Math.round(sw * scale));
  const ch = Math.max(1, Math.round(sh * scale));
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, cw, ch);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, cw, ch);
  }
  return canvas;
}

export async function decodeUpiQrFromFile(file: File): Promise<DecodedUpiQr | null> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read uploaded image.'));
      el.src = objectUrl;
    });

    // 1. Try native BarcodeDetector when available
    if (typeof window !== 'undefined' && 'BarcodeDetector' in window) {
      try {
        const BD = (window as unknown as { BarcodeDetector: new (opts: { formats: string[] }) => { detect: (src: HTMLImageElement) => Promise<Array<{ rawValue?: string }>> } }).BarcodeDetector;
        const detector = new BD({ formats: ['qr_code'] });
        const found = await detector.detect(img);
        if (found?.[0]?.rawValue) {
          return parseUpiQrPayload(found[0].rawValue);
        }
      } catch {
        // Fallback to jsQR
      }
    }

    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;

    // 2. Full image scan (max 1400px)
    const fullCanvas = drawRegion(img, 0, 0, w, h, 1400);
    const fullHit = tryJsQrFromCanvas(fullCanvas);
    if (fullHit) return parseUpiQrPayload(fullHit);

    // 3. Center crop (72%) for PhonePe / GPay / Paytm poster screenshots with large borders
    const cw = Math.round(w * 0.72);
    const ch = Math.round(h * 0.72);
    const cx = Math.round((w - cw) / 2);
    const cy = Math.round((h - ch) / 2);
    const cropCanvas = drawRegion(img, cx, cy, cw, ch, 1200);
    const cropHit = tryJsQrFromCanvas(cropCanvas);
    if (cropHit) return parseUpiQrPayload(cropHit);

    // 4. Lower-center crop (many standee templates place QR slightly below header text)
    const ly = Math.min(h - ch, Math.round(h * 0.22));
    const lowerCanvas = drawRegion(img, cx, ly, cw, ch, 1200);
    const lowerHit = tryJsQrFromCanvas(lowerCanvas);
    if (lowerHit) return parseUpiQrPayload(lowerHit);

    return null;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
