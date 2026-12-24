import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { requireAuth, requirePermission } from '@/lib/auth';
import {
  downloadFromSupabaseBucket,
  isSupabaseStorageConfigured,
  uploadToSupabaseBucket,
} from '@/lib/supabase/storage';

const ALLOWED_TYPES: Record<string, { ext: string; mime: string }> = {
  'application/pdf': { ext: 'pdf', mime: 'application/pdf' },
  'image/jpeg': { ext: 'jpg', mime: 'image/jpeg' },
  'image/jpg': { ext: 'jpg', mime: 'image/jpeg' },
  'image/png': { ext: 'png', mime: 'image/png' },
  'image/webp': { ext: 'webp', mime: 'image/webp' },
};

const EXT_MIME: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

function getBillsRoot(businessId: string): string {
  const safeBiz = path.basename(businessId || 'default');
  const root = path.resolve(process.env.UPLOAD_STORAGE_DIR || path.join(process.cwd(), 'uploads'), 'purchase-bills', safeBiz);
  fs.mkdirSync(root, { recursive: true });
  return root;
}

export async function GET(req: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const url = new URL(req.url);
  const file = path.basename(url.searchParams.get('file') || '');
  const biz = path.basename(url.searchParams.get('biz') || auth.user.businessId);
  const download = url.searchParams.get('download') === '1';

  if (!file) return NextResponse.json({ error: 'file required' }, { status: 400 });
  if (biz !== auth.user.businessId) {
    return NextResponse.json({ error: 'Access denied to this bill copy.' }, { status: 403 });
  }

  const ext = path.extname(file).toLowerCase();
  const contentType = EXT_MIME[ext] || 'application/octet-stream';
  const disposition = download ? `attachment; filename="${file.replace(/"/g, '')}"` : `inline; filename="${file.replace(/"/g, '')}"`;

  if (isSupabaseStorageConfigured()) {
    const cloudBuf = await downloadFromSupabaseBucket('purchase-bills', `${biz}/${file}`);
    if (cloudBuf) {
      return new NextResponse(new Uint8Array(cloudBuf), {
        headers: {
          'Content-Type': contentType,
          'Content-Disposition': disposition,
          'Cache-Control': 'private, max-age=3600',
        },
      });
    }
  }

  const fullPath = path.join(getBillsRoot(biz), file);
  if (!fs.existsSync(fullPath)) return NextResponse.json({ error: 'Bill copy not found' }, { status: 404 });
  const buf = fs.readFileSync(fullPath);
  return new NextResponse(buf, {
    headers: {
      'Content-Type': contentType,
      'Content-Disposition': disposition,
      'Cache-Control': 'private, max-age=3600',
    },
  });
}

export async function POST(req: Request) {
  const auth = await requirePermission('manage_inventory');
  if (auth.error) return auth.error;

  try {
    const form = await req.formData();
    const file = form.get('file') as File | null;
    if (!file) return NextResponse.json({ error: 'Select a PDF or photo bill copy to upload.' }, { status: 400 });
    if (file.size > 15 * 1024 * 1024) return NextResponse.json({ error: 'Bill file exceeds 15 MB limit.' }, { status: 400 });

    const byMime = ALLOWED_TYPES[file.type];
    const rawExt = path.extname(file.name || '').toLowerCase();
    const fallbackMime = EXT_MIME[rawExt];
    const ext = byMime?.ext || (fallbackMime ? rawExt.slice(1) : '');
    const mime = byMime?.mime || fallbackMime || '';

    if (!ext || !mime) {
      return NextResponse.json({ error: 'Only PDF, JPG, PNG, or WebP bill copies are supported.' }, { status: 400 });
    }

    const fileName = `${crypto.randomUUID()}.${ext}`;
    const bytes = Buffer.from(await file.arrayBuffer());
    let storage: 'supabase' | 'local' = 'local';

    if (isSupabaseStorageConfigured()) {
      await uploadToSupabaseBucket('purchase-bills', `${auth.user.businessId}/${fileName}`, bytes, mime);
      storage = 'supabase';
    } else {
      fs.writeFileSync(path.join(getBillsRoot(auth.user.businessId), fileName), bytes);
    }

    const publicUrl = `/api/purchases/bill-file?biz=${encodeURIComponent(auth.user.businessId)}&file=${encodeURIComponent(fileName)}`;
    return NextResponse.json(
      { ok: true, url: publicUrl, fileName: file.name || fileName, mime, storage, sizeKb: Math.max(1, Math.round(bytes.length / 1024)) },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to upload bill copy.' },
      { status: 400 }
    );
  }
}
