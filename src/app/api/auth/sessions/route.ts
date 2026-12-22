import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';

export async function GET() {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const db = getAsyncDb(auth.user.workspaceMode);
  const sessions = await db
    .prepare('SELECT id, device_name, ip_address, last_active_at, expires_at, revoked_at, created_at FROM user_sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 20')
    .all(auth.user.userId);
  const history = await db
    .prepare('SELECT id, email, status, reason, ip_address, device_name, created_at FROM login_history WHERE user_id = ? ORDER BY created_at DESC LIMIT 20')
    .all(auth.user.userId);
  return NextResponse.json({ currentSessionId: auth.user.sessionId, sessions, history });
}

export async function DELETE(req: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const { sessionId } = (await req.json().catch(() => ({}))) as { sessionId?: string };
  if (!sessionId) return NextResponse.json({ error: 'sessionId required' }, { status: 400 });
  const db = getAsyncDb(auth.user.workspaceMode);
  await db
    .prepare("UPDATE user_sessions SET revoked_at = datetime('now') WHERE id = ? AND user_id = ?")
    .run(sessionId, auth.user.userId);
  return NextResponse.json({ ok: true });
}
