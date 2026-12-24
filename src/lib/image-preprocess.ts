'use client';

/**
 * Client-side OCR Image Preprocessor
 * Upscales small receipt/invoice images and enhances grayscale contrast so
 * Tesseract.js extracts item names, quantities, rates & totals far more accurately.
 */
export async function preprocessImageForOcr(
  source: File | string,
  options: { binarize?: boolean; minWidth?: number; maxWidth?: number } = {}
): Promise<{ dataUrl: string; previewUrl: string; width: number; height: number }> {
  const { binarize = false, minWidth = 1600, maxWidth = 2400 } = options;

  const srcUrl =
    typeof source === 'string'
      ? source
      : await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(new Error('Failed to read image file'));
          reader.onload = () => resolve(String(reader.result));
          reader.readAsDataURL(source);
        });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image data'));
    el.src = srcUrl;
  });

  const naturalW = Math.max(1, img.naturalWidth || img.width);
  const naturalH = Math.max(1, img.naturalHeight || img.height);

  // Upscale low-res phone crops/scans up to minWidth, cap giant images at maxWidth
  let scale = 1;
  if (naturalW < minWidth) scale = Math.min(2.5, minWidth / naturalW);
  if (naturalW * scale > maxWidth) scale = maxWidth / naturalW;

  const width = Math.max(1, Math.round(naturalW * scale));
  const height = Math.max(1, Math.round(naturalH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { dataUrl: srcUrl, previewUrl: srcUrl, width: naturalW, height: naturalH };

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);

  const imgData = ctx.getImageData(0, 0, width, height);
  const d = imgData.data;
  const hist = new Uint32Array(256);
  const totalPixels = width * height;
  const gray = new Uint8Array(totalPixels);

  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const l = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    gray[p] = l;
    hist[l]++;
  }

  // Percentile contrast stretch (2% low, 96% high) to remove yellowish scan/shadow background
  let lo = 0;
  let hi = 255;
  let acc = 0;
  const loTarget = totalPixels * 0.02;
  const hiTarget = totalPixels * 0.96;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc >= loTarget) {
      lo = i;
      break;
    }
  }
  acc = 0;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc >= hiTarget) {
      hi = i;
      break;
    }
  }
  const span = Math.max(20, hi - lo);

  // Simple Otsu-ish adaptive cutoff when binarizing dark/noisy bills
  let sum = 0;
  for (let p = 0; p < totalPixels; p++) {
    const v = Math.min(255, Math.max(0, Math.round(((gray[p] - lo) * 255) / span)));
    gray[p] = v;
    sum += v;
  }
  const mean = sum / totalPixels;
  const cutoff = Math.min(210, Math.max(125, Math.round(mean * 0.84)));

  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    let v = gray[p];
    if (binarize) {
      v = v < cutoff ? 0 : 255;
    } else if (v > 220) {
      v = 255; // clean light paper background
    } else if (v < 95) {
      v = Math.max(0, Math.round(v * 0.72)); // deepen ink strokes
    }
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
    d[i + 3] = 255;
  }

  ctx.putImageData(imgData, 0, 0);
  const dataUrl = canvas.toDataURL('image/png');
  return { dataUrl, previewUrl: srcUrl, width, height };
}
