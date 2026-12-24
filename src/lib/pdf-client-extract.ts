'use client';

export interface ClientPdfResult {
  fileName: string;
  totalPages: number;
  rawText: string;
  isScannedLikely: boolean;
  renderedPages: string[];
}

interface PdfJsTextItem {
  str?: string;
  transform?: number[];
  width?: number;
}

interface PdfJsViewport {
  width: number;
  height: number;
}

interface PdfJsPageProxy {
  getTextContent: () => Promise<{ items: PdfJsTextItem[] }>;
  getViewport: (opts: { scale: number }) => PdfJsViewport;
  render: (opts: { canvasContext: CanvasRenderingContext2D; viewport: PdfJsViewport }) => { promise: Promise<void> };
}

interface PdfJsDocProxy {
  numPages: number;
  getPage: (pageNumber: number) => Promise<PdfJsPageProxy>;
}

interface PdfJsLib {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument: (src: { data: Uint8Array; useSystemFonts?: boolean; isEvalSupported?: boolean }) => {
    promise: Promise<PdfJsDocProxy>;
  };
}

const PDFJS_SCRIPT_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
const PDFJS_WORKER_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

let pdfjsLoader: Promise<PdfJsLib> | null = null;

function loadPdfJs(): Promise<PdfJsLib> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('PDF.js browser loader only runs on client.'));
  }
  const win = window as unknown as { pdfjsLib?: PdfJsLib };
  if (win.pdfjsLib) {
    win.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
    return Promise.resolve(win.pdfjsLib);
  }
  if (!pdfjsLoader) {
    pdfjsLoader = new Promise<PdfJsLib>((resolve, reject) => {
      const existing = document.querySelector<HTMLScriptElement>(`script[src="${PDFJS_SCRIPT_URL}"]`);
      const onReady = () => {
        if (win.pdfjsLib) {
          win.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
          resolve(win.pdfjsLib);
        } else {
          pdfjsLoader = null;
          reject(new Error('PDF.js failed to initialize.'));
        }
      };
      if (existing) {
        existing.addEventListener('load', onReady, { once: true });
        existing.addEventListener('error', () => {
          pdfjsLoader = null;
          reject(new Error('Could not load PDF.js script.'));
        }, { once: true });
        return;
      }
      const script = document.createElement('script');
      script.src = PDFJS_SCRIPT_URL;
      script.async = true;
      script.crossOrigin = 'anonymous';
      script.onload = onReady;
      script.onerror = () => {
        pdfjsLoader = null;
        reject(new Error('Could not load PDF.js from CDN.'));
      };
      document.head.appendChild(script);
    });
  }
  return pdfjsLoader;
}

/**
 * Extracts coordinate-aligned table text from any PDF directly inside the browser
 * (zero webpack bloat, zero Vercel 4.5 MB limit).
 */
export async function extractPdfOnClient(
  file: File,
  opts?: { onProgress?: (msg: string) => void }
): Promise<ClientPdfResult> {
  const onProgress = opts?.onProgress;
  onProgress?.('Loading PDF analyzer in browser...');
  const pdfjs = await loadPdfJs();
  const bytes = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjs.getDocument({ data: bytes, useSystemFonts: true, isEvalSupported: false }).promise;
  const totalPages = pdf.numPages;

  const pageTexts: string[] = [];
  for (let p = 1; p <= totalPages; p++) {
    try {
      onProgress?.(`Reading text from PDF page ${p}/${totalPages}...`);
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      const positioned: Array<{ x: number; y: number; w: number; str: string }> = [];
      for (const item of tc.items) {
        const str = String(item.str || '').trim();
        if (!str) continue;
        const tf = item.transform;
        const x = tf ? Number(tf[4] || 0) : 0;
        const y = tf ? Number(tf[5] || 0) : 0;
        const w = Number(item.width || 0);
        positioned.push({ x, y, w, str });
      }
      positioned.sort((a, b) => (Math.abs(b.y - a.y) > 4 ? b.y - a.y : a.x - b.x));

      const lines: Array<{ y: number; items: typeof positioned }> = [];
      for (const it of positioned) {
        const last = lines[lines.length - 1];
        if (last && Math.abs(last.y - it.y) <= 4.5) {
          last.items.push(it);
        } else {
          lines.push({ y: it.y, items: [it] });
        }
      }

      const formatted = lines.map((ln) => {
        ln.items.sort((a, b) => a.x - b.x);
        let lineStr = '';
        for (let i = 0; i < ln.items.length; i++) {
          const cur = ln.items[i];
          if (i === 0) lineStr = cur.str;
          else {
            const prev = ln.items[i - 1];
            const gap = cur.x - (prev.x + prev.w);
            lineStr += gap >= 12 ? ` | ${cur.str}` : gap >= 2 ? ` ${cur.str}` : cur.str;
          }
        }
        return lineStr.trim();
      });

      pageTexts.push(formatted.filter(Boolean).join('\n'));
    } catch {
      // ignore per-page text issue and fall through to canvas rendering
    }
  }

  const rawText = pageTexts.join('\n').trim();
  const isScannedLikely = rawText.replace(/[|\s]/g, '').length < 30;

  return {
    fileName: file.name,
    totalPages,
    rawText,
    isScannedLikely,
    renderedPages: [],
  };
}

/**
 * Renders up to maxPages of ANY PDF (scanned JPEG, JPEG2000, CCITT fax, vector, rotated)
 * into sharp high-resolution PNG data URLs on browser <canvas> for accurate OCR!
 */
export async function renderPdfPagesToImages(
  file: File,
  opts?: { maxPages?: number; targetWidth?: number; onProgress?: (msg: string) => void }
): Promise<string[]> {
  const maxPages = opts?.maxPages ?? 4;
  const targetWidth = opts?.targetWidth ?? 1950;
  const onProgress = opts?.onProgress;

  const pdfjs = await loadPdfJs();
  const bytes = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjs.getDocument({ data: bytes, useSystemFonts: true, isEvalSupported: false }).promise;
  const count = Math.min(pdf.numPages, maxPages);
  const pages: string[] = [];

  for (let p = 1; p <= count; p++) {
    onProgress?.(`Rendering PDF page ${p}/${count} in high resolution...`);
    const page = await pdf.getPage(p);
    const baseVp = page.getViewport({ scale: 1 });
    const rawScale = baseVp.width > 0 ? targetWidth / baseVp.width : 2.2;
    const scale = Math.min(3.5, Math.max(1.5, rawScale));
    const vp = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(vp.width));
    canvas.height = Math.max(1, Math.floor(vp.height));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) continue;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    pages.push(canvas.toDataURL('image/png'));
    canvas.width = 0;
    canvas.height = 0;
  }

  return pages;
}
