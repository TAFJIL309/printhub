import zlib from 'node:zlib';
import { NextResponse } from 'next/server';
import { extractImages, getDocumentProxy } from 'unpdf';
import { requirePermission } from '@/lib/auth';
import { parseProductsFromText } from '@/lib/document-parser';
import { getErrorMessage } from '@/lib/http';

// Pure-Node PNG encoder (zero native canvas deps — works on Windows, Linux & Vercel serverless!)
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const tBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([tBuf, data])), 0);
  return Buffer.concat([len, tBuf, data, crcBuf]);
}

function encodeRawImageToPngDataUrl(
  rawData: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  channels: number
): string {
  // Nearest-neighbor downscale if a scanned image is gigantic (> 1800px wide) to stay fast & light
  const maxW = 1800;
  let outW = width;
  let outH = height;
  if (width > maxW) {
    const ratio = maxW / width;
    outW = maxW;
    outH = Math.max(1, Math.round(height * ratio));
  }

  const rowStride = 1 + outW * 3;
  const rawScanlines = Buffer.alloc(rowStride * outH);
  for (let y = 0; y < outH; y++) {
    const srcY = Math.min(height - 1, Math.floor((y * height) / outH));
    const dstRow = y * rowStride;
    rawScanlines[dstRow] = 0; // filter: None
    for (let x = 0; x < outW; x++) {
      const srcX = Math.min(width - 1, Math.floor((x * width) / outW));
      const srcIdx = (srcY * width + srcX) * channels;
      const dstIdx = dstRow + 1 + x * 3;
      if (channels === 1) {
        const g = rawData[srcIdx];
        rawScanlines[dstIdx] = g;
        rawScanlines[dstIdx + 1] = g;
        rawScanlines[dstIdx + 2] = g;
      } else if (channels === 4) {
        const a = rawData[srcIdx + 3] / 255;
        rawScanlines[dstIdx] = Math.round(rawData[srcIdx] * a + 255 * (1 - a));
        rawScanlines[dstIdx + 1] = Math.round(rawData[srcIdx + 1] * a + 255 * (1 - a));
        rawScanlines[dstIdx + 2] = Math.round(rawData[srcIdx + 2] * a + 255 * (1 - a));
      } else {
        rawScanlines[dstIdx] = rawData[srcIdx];
        rawScanlines[dstIdx + 1] = rawData[srcIdx + 1];
        rawScanlines[dstIdx + 2] = rawData[srcIdx + 2];
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(outW, 0);
  ihdr.writeUInt32BE(outH, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(rawScanlines, { level: 3 });
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString('base64')}`;
}

async function extractTableTextByCoords(pdf: Awaited<ReturnType<typeof getDocumentProxy>>): Promise<string> {
  const pageTexts: string[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    const positioned: Array<{ x: number; y: number; w: number; str: string }> = [];
    for (const item of tc.items as Array<Record<string, unknown>>) {
      const str = String(item.str || '').trim();
      if (!str) continue;
      const tf = item.transform as number[] | undefined;
      const x = tf ? Number(tf[4] || 0) : 0;
      const y = tf ? Number(tf[5] || 0) : 0;
      const w = Number(item.width || 0);
      positioned.push({ x, y, w, str });
    }
    // Sort top-to-bottom (descending Y in PDF coords), then left-to-right (ascending X)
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
        if (i === 0) {
          lineStr = cur.str;
        } else {
          const prev = ln.items[i - 1];
          const gap = cur.x - (prev.x + prev.w);
          // Separate wide table columns with " | " so invoice parser gets exact cells
          lineStr += gap >= 12 ? ` | ${cur.str}` : gap >= 2 ? ` ${cur.str}` : cur.str;
        }
      }
      return lineStr.trim();
    });

    pageTexts.push(formatted.filter(Boolean).join('\n'));
  }
  return pageTexts.join('\n').trim();
}

export async function POST(req: Request) {
  const auth = await requirePermission('manage_inventory');
  if (auth.error) return auth.error;

  try {
    const form = await req.formData();
    const file = form.get('file') as File | null;
    if (!file) {
      return NextResponse.json({ error: 'Please select a PDF file.' }, { status: 400 });
    }
    if (file.size > 15 * 1024 * 1024) {
      return NextResponse.json({ error: 'PDF exceeds 15 MB limit.' }, { status: 400 });
    }
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      return NextResponse.json({ error: 'Only .pdf files are accepted here.' }, { status: 400 });
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const pdf = await getDocumentProxy(bytes);
    const totalPages = pdf.numPages;

    const rawText = await extractTableTextByCoords(pdf);
    const isScannedLikely = rawText.replace(/[|\s]/g, '').length < 30;
    const products = isScannedLikely ? [] : parseProductsFromText(rawText);

    // If scanned PDF (or embedded text failed to yield rows), extract page bitmaps as PNGs for auto-OCR!
    const scannedPages: string[] = [];
    if (isScannedLikely || products.length === 0) {
      const maxPagesToScan = Math.min(totalPages, 4);
      for (let p = 1; p <= maxPagesToScan; p++) {
        try {
          const imgs = await extractImages(pdf, p);
          // Pick largest substantive image per page (ignore tiny logos/icons)
          const bigImgs = imgs
            .filter((im) => im.width >= 260 && im.height >= 200)
            .sort((a, b) => b.width * b.height - a.width * a.height);
          const pick = bigImgs[0];
          if (pick) {
            scannedPages.push(encodeRawImageToPngDataUrl(pick.data, pick.width, pick.height, pick.channels));
          }
        } catch {
          // continue safely to next page
        }
      }
    }

    return NextResponse.json({
      ok: true,
      fileName: file.name,
      totalPages,
      rawText,
      isScannedLikely,
      scannedPages,
      products,
    });
  } catch (err) {
    return NextResponse.json(
      { error: `Could not read PDF: ${getErrorMessage(err)}` },
      { status: 400 }
    );
  }
}
