import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/auth';
import { getAsyncDb, parseJsonValue } from '@/lib/db/adapter';

export async function GET() {
  const auth = await requirePermission('create_bills');
  if (auth.error) return auth.error;
  const db = getAsyncDb(auth.user.workspaceMode);
  const rows = await db
    .prepare('SELECT * FROM held_bills WHERE business_id = ? ORDER BY created_at DESC LIMIT 25')
    .all<Record<string, unknown>>(auth.user.businessId);
  return NextResponse.json({
    heldBills: rows.map((r) => ({ ...r, payload: parseJsonValue(r.payload_json, {}) })),
  });
}

export async function POST(req: Request) {
  const auth = await requirePermission('create_bills');
  if (auth.error) return auth.error;
  const body = (await req.json()) as { branchId: string; label: string; payload: unknown };
  const db = getAsyncDb(auth.user.workspaceMode);
  const id = crypto.randomUUID();
  await db
    .prepare('INSERT INTO held_bills (id, business_id, branch_id, label, payload_json, created_by) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, auth.user.businessId, body.branchId, body.label || 'Held Bill', JSON.stringify(body.payload), auth.user.userId);
  return NextResponse.json({ ok: true, id }, { status: 201 });
}

export async function DELETE(req: Request) {
  const auth = await requirePermission('create_bills');
  if (auth.error) return auth.error;
  const url = new URL(req.url);
  const id = url.searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
  const db = getAsyncDb(auth.user.workspaceMode);
  await db.prepare('DELETE FROM held_bills WHERE id = ? AND business_id = ?').run(id, auth.user.businessId);
  return NextResponse.json({ ok: true });
}
