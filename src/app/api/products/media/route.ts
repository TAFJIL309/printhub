import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import {
  downloadFromSupabaseBucket,
  isSupabaseStorageConfigured,
  uploadToSupabaseBucket,
} from '@/lib/supabase/storage';

const ALLOWED_MIME: Record<string, string> = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
};

function getMediaRoot(): string {
  const root = path.resolve(process.env.UPLOAD_STORAGE_DIR || path.join(process.cwd(), 'uploads'), 'product-images');
  fs.mkdirSync(root, { recursive: true });
  return root;
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const file = path.basename(url.searchParams.get('file') || '');
  const biz = path.basename(url.searchParams.get('biz') || '');
  if (!file) return NextResponse.json({ error: 'file required' }, { status: 400 });

  const ext = path.extname(file).toLowerCase();
  const contentType = ext === '.webp' ? 'image/webp' : ext === '.png' ? 'image/png' : 'image/jpeg';

  if (isSupabaseStorageConfigured() && biz) {
    const cloudBuf = await downloadFromSupabaseBucket('product-images', `${biz}/${file}`);
    if (cloudBuf) {
      return new NextResponse(new Uint8Array(cloudBuf), {
        headers: { 'Content-Type': contentType, 'Cache-Control': 'public, max-age=31536000, immutable' },
      });
    }
  }

  const fullPath = path.join(getMediaRoot(), file);
  if (!fs.existsSync(fullPath)) return NextResponse.json({ error: 'Image not found' }, { status: 404 });
  const buf = fs.readFileSync(fullPath);
  return new NextResponse(buf, {
    headers: { 'Content-Type': contentType, 'Cache-Control': 'public, max-age=31536000, immutable' },
  });
}

export async function POST(req: Request) {
  const auth = await requirePermission('manage_inventory');
  if (auth.error) return auth.error;

  const form = await req.formData();
  const file = form.get('file') as File | null;
  const productId = String(form.get('productId') || '').trim();
  if (!file) return NextResponse.json({ error: 'Select a product photo to upload.' }, { status: 400 });
  if (file.size > 5 * 1024 * 1024) return NextResponse.json({ error: 'Photo exceeds 5 MB limit.' }, { status: 400 });

  const ext = ALLOWED_MIME[file.type];
  if (!ext) {
    return NextResponse.json({ error: 'Only WebP, JPEG, or PNG images are supported.' }, { status: 400 });
  }

  const fileName = `${crypto.randomUUID()}.${ext}`;
  const bytes = Buffer.from(await file.arrayBuffer());
  let storage: 'supabase' | 'local' = 'local';
  let publicUrl = `/api/products/media?file=${encodeURIComponent(fileName)}`;

  if (isSupabaseStorageConfigured()) {
    await uploadToSupabaseBucket('product-images', `${auth.user.businessId}/${fileName}`, bytes, file.type);
    storage = 'supabase';
    publicUrl = `/api/products/media?biz=${encodeURIComponent(auth.user.businessId)}&file=${encodeURIComponent(fileName)}`;
  } else {
    fs.writeFileSync(path.join(getMediaRoot(), fileName), bytes);
  }

  if (productId) {
    const db = getAsyncDb(auth.user.workspaceMode);
    await db
      .prepare("UPDATE products SET image_url = ?, updated_at = datetime('now') WHERE id = ? AND business_id = ?")
      .run(publicUrl, productId, auth.user.businessId);
  }

  return NextResponse.json({ ok: true, url: publicUrl, storage, sizeKb: Math.max(1, Math.round(bytes.length / 1024)) }, { status: 201 });
}
