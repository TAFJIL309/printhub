'use client';

/**
 * Client-side Image Optimization Helper (Web & Mobile)
 * Resizes & compresses product photos into lightweight WebP/JPEG before upload
 * so catalog loads fast on mobile networks and saves disk storage.
 */
export async function optimizeImageForUpload(
  file: File,
  maxDimension = 800,
  quality = 0.82
): Promise<{ blob: Blob; dataUrl: string; width: number; height: number; originalKb: number; optimizedKb: number }> {
  const originalKb = Math.round(file.size / 1024);

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas context unavailable'));
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        const mime = canvas.toDataURL('image/webp').startsWith('data:image/webp')
          ? 'image/webp'
          : 'image/jpeg';

        canvas.toBlob(
          (blob) => {
            if (!blob) return reject(new Error('Image compression failed'));
            const dataUrl = canvas.toDataURL(mime, quality);
            resolve({
              blob,
              dataUrl,
              width,
              height,
              originalKb,
              optimizedKb: Math.max(1, Math.round(blob.size / 1024)),
            });
          },
          mime,
          quality
        );
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
