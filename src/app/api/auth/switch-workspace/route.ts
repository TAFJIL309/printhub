import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import type { WorkspaceMode } from '@/lib/db';
import { getAsyncDb, isPostgresMode } from '@/lib/db/adapter';
import { setSessionCookies, signSessionToken } from '@/lib/auth';

export async function POST(req: Request) {
  if (isPostgresMode() || process.env.VERCEL || process.env.NODE_ENV === 'production') {
    return NextResponse.json({ error: 'Demo workspace switching is disabled in production.' }, { status: 403 });
  }

  const body = (await req.json().catch(() => ({}))) as { mode?: string };
  const target: WorkspaceMode = body.mode === 'production' ? 'production' : 'demo';
  const db = getAsyncDb(target);

  if (target === 'demo') {
    const owner = await db
      .prepare('SELECT id, business_id, default_branch_id, name, email FROM users WHERE is_owner = 1 LIMIT 1')
      .get<{
        id: string;
        business_id: string;
        default_branch_id: string;
        name: string;
        email: string;
      }>();
    if (!owner) {
      return NextResponse.json({ error: 'Demo owner not found' }, { status: 404 });
    }
    const sid = crypto.randomUUID();
    const exp = Date.now() + 7 * 24 * 60 * 60 * 1000;
    await db
      .prepare(
        `INSERT INTO user_sessions (id, user_id, device_name, ip_address, expires_at)
         VALUES (?, ?, 'Demo Session', '127.0.0.1', ?)`
      )
      .run(sid, owner.id, new Date(exp).toISOString());
    const token = signSessionToken({ sid, uid: owner.id, bid: owner.business_id, mode: 'demo', exp });
    const res = NextResponse.json({ ok: true, workspaceMode: 'demo', user: owner });
    setSessionCookies(res, token, 'demo', true, req);
    return res;
  }

  return NextResponse.json({ ok: true, requiresLogin: true, workspaceMode: 'production' });
}
