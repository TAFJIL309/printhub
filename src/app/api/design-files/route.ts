import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import {
  downloadFromSupabaseBucket,
  isSupabaseStorageConfigured,
  uploadToSupabaseBucket,
} from '@/lib/supabase/storage';

const ALLOWED_EXTS = new Set(['jpg', 'jpeg', 'png', 'pdf', 'svg', 'cdr', 'psd', 'ai', 'webp']);

export async function GET(req: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const db = getAsyncDb(auth.user.workspaceMode);
  const url = new URL(req.url);
  const downloadId = url.searchParams.get('download');

  if (downloadId) {
    const rec = await db
      .prepare('SELECT * FROM design_files WHERE id = ? AND business_id = ?')
      .get<Record<string, unknown>>(downloadId, auth.user.businessId);
    if (!rec) return NextResponse.json({ error: 'File not found' }, { status: 404 });

    const storedPath = String(rec.storage_path);
    if (storedPath.startsWith('supabase:')) {
      const objPath = storedPath.slice('supabase:'.length);
      const buf = await downloadFromSupabaseBucket('design-files', objPath);
      if (!buf) return NextResponse.json({ error: 'File missing in Supabase Storage' }, { status: 404 });
      return new NextResponse(new Uint8Array(buf), {
        headers: {
          'Content-Type': String(rec.mime_type || 'application/octet-stream'),
          'Content-Disposition': `attachment; filename="${String(rec.file_name).replace(/"/g, '')}"`,
        },
      });
    }

    const fullPath = path.resolve(storedPath);
    const uploadRoot = path.resolve(process.env.UPLOAD_STORAGE_DIR || path.join(process.cwd(), 'uploads'));
    if (!fullPath.startsWith(uploadRoot) || !fs.existsSync(fullPath)) {
      return NextResponse.json({ error: 'File missing on disk' }, { status: 404 });
    }
    return new NextResponse(fs.readFileSync(fullPath), {
      headers: {
        'Content-Type': String(rec.mime_type || 'application/octet-stream'),
        'Content-Disposition': `attachment; filename="${String(rec.file_name).replace(/"/g, '')}"`,
      },
    });
  }

  const q = (url.searchParams.get('q') || '').trim().toLowerCase();
  const rows = await db
    .prepare(
      `SELECT df.*, c.name AS customer_name, c.mobile AS customer_mobile, po.order_number
       FROM design_files df
       LEFT JOIN customers c ON c.id = df.customer_id
       LEFT JOIN print_orders po ON po.id = df.print_order_id
       WHERE df.business_id = ? ${q ? "AND (lower(df.file_name) LIKE ? OR lower(COALESCE(c.name,'')) LIKE ? OR lower(COALESCE(c.mobile,'')) LIKE ?)" : ''}
       ORDER BY df.created_at DESC`
    )
    .all(...(q ? [auth.user.businessId, `%${q}%`, `%${q}%`, `%${q}%`] : [auth.user.businessId]));
  return NextResponse.json({ files: rows });
}

export async function POST(req: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const form = await req.formData();
  const file = form.get('file') as File | null;
  if (!file) return NextResponse.json({ error: 'Select a design file to upload.' }, { status: 400 });
  if (file.size > 25 * 1024 * 1024) return NextResponse.json({ error: 'File exceeds 25 MB limit.' }, { status: 400 });

  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (!ALLOWED_EXTS.has(ext)) {
    return NextResponse.json({ error: `Unsupported file type ".${ext}". Allowed: JPG, PNG, PDF, SVG, CDR, PSD, AI.` }, { status: 400 });
  }

  const id = crypto.randomUUID();
  const safeName = `${id}.${ext}`;
  const bytes = Buffer.from(await file.arrayBuffer());
  let storagePath = '';
  let storage: 'supabase' | 'local' = 'local';

  if (isSupabaseStorageConfigured()) {
    const objPath = `${auth.user.businessId}/${safeName}`;
    await uploadToSupabaseBucket('design-files', objPath, bytes, file.type || 'application/octet-stream');
    storagePath = `supabase:${objPath}`;
    storage = 'supabase';
  } else {
    const uploadRoot = path.resolve(process.env.UPLOAD_STORAGE_DIR || path.join(process.cwd(), 'uploads'));
    const dir = path.join(uploadRoot, auth.user.businessId);
    fs.mkdirSync(dir, { recursive: true });
    storagePath = path.join(dir, safeName);
    fs.writeFileSync(storagePath, bytes);
  }

  const db = getAsyncDb(auth.user.workspaceMode);
  await db
    .prepare(
      `INSERT INTO design_files (id, business_id, customer_id, print_order_id, file_name, file_ext, mime_type, file_size_bytes, storage_path, uploaded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      id, auth.user.businessId, (form.get('customerId') as string) || null, (form.get('printOrderId') as string) || null,
      file.name, ext, file.type || 'application/octet-stream', bytes.length, storagePath, auth.user.userId
    );
  await db
    .prepare('INSERT INTO design_versions (id, design_file_id, version_number, storage_path, notes, uploaded_by) VALUES (?, ?, 1, ?, ?, ?)')
    .run(crypto.randomUUID(), id, storagePath, (form.get('notes') as string) || 'Initial upload', auth.user.userId);

  return NextResponse.json({ ok: true, id, fileName: file.name, storage }, { status: 201 });
}

export async function PATCH(req: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const { id, approvalStatus } = (await req.json()) as { id: string; approvalStatus: string };
  const db = getAsyncDb(auth.user.workspaceMode);
  await db
    .prepare('UPDATE design_files SET approval_status = ? WHERE id = ? AND business_id = ?')
    .run(approvalStatus, id, auth.user.businessId);
  return NextResponse.json({ ok: true });
}
