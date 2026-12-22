import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { isSupabaseStorageConfigured, uploadToSupabaseBucket } from '@/lib/supabase/storage';
import { getErrorMessage } from '@/lib/http';

function getMediaRoot(): string {
  const root = path.resolve(process.env.UPLOAD_STORAGE_DIR || path.join(process.cwd(), 'uploads'), 'product-images');
  fs.mkdirSync(root, { recursive: true });
  return root;
}

export async function POST(req: Request) {
  const auth = await requirePermission('manage_inventory');
  if (auth.error) return auth.error;

  try {
    const body = (await req.json()) as { productId?: string; productName?: string; category?: string };
    const productName = String(body.productName || '').trim();
    const productId = String(body.productId || '').trim();
    const category = String(body.category || '').trim();

    if (!productName || productName.length < 2) {
      return NextResponse.json({ error: 'Enter a product name first.' }, { status: 400 });
    }

    const prompt = encodeURIComponent(
      `commercial studio product photo of ${productName}${category ? ` (${category})` : ''}, centered on pure clean white background, crisp professional ecommerce lighting, realistic, sharp focus, no text, no watermark, no logo`
    );
    const seed = Math.floor(Math.random() * 999999);
    const genUrl = `https://image.pollinations.ai/prompt/${prompt}?width=512&height=512&nologo=true&seed=${seed}`;

    const imgRes = await fetch(genUrl, {
      signal: AbortSignal.timeout(22000),
      headers: { 'User-Agent': 'PrintHubERP/1.3' },
    });
    if (!imgRes.ok) {
      return NextResponse.json(
        { error: `Image generator returned HTTP ${imgRes.status}. Please try again in a few seconds.` },
        { status: 502 }
      );
    }

    const contentType = (imgRes.headers.get('content-type') || 'image/jpeg').split(';')[0].trim().toLowerCase();
    if (!contentType.startsWith('image/')) {
      return NextResponse.json({ error: 'Generated response was not a valid image.' }, { status: 502 });
    }

    const ext = contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : 'jpg';
    const bytes = Buffer.from(await imgRes.arrayBuffer());
    if (bytes.length < 1000 || bytes.length > 5 * 1024 * 1024) {
      return NextResponse.json({ error: 'Generated image size was invalid.' }, { status: 502 });
    }

    const fileName = `auto-${crypto.randomUUID()}.${ext}`;
    let publicUrl = `/api/products/media?file=${encodeURIComponent(fileName)}`;
    let storage: 'supabase' | 'local' = 'local';

    if (isSupabaseStorageConfigured()) {
      await uploadToSupabaseBucket('product-images', `${auth.user.businessId}/${fileName}`, bytes, contentType);
      publicUrl = `/api/products/media?biz=${encodeURIComponent(auth.user.businessId)}&file=${encodeURIComponent(fileName)}`;
      storage = 'supabase';
    } else {
      fs.writeFileSync(path.join(getMediaRoot(), fileName), bytes);
    }

    if (productId) {
      const db = getAsyncDb(auth.user.workspaceMode);
      await db
        .prepare("UPDATE products SET image_url = ?, updated_at = datetime('now') WHERE id = ? AND business_id = ?")
        .run(publicUrl, productId, auth.user.businessId);
    }

    return NextResponse.json(
      {
        ok: true,
        url: publicUrl,
        storage,
        sizeKb: Math.max(1, Math.round(bytes.length / 1024)),
      },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: `Auto image failed: ${getErrorMessage(err)}` },
      { status: 500 }
    );
  }
}
