import { NextResponse } from 'next/server';
import { clearSessionCookie, getCurrentUser } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';

export async function POST() {
  const user = await getCurrentUser();
  if (user) {
    const db = getAsyncDb(user.workspaceMode);
    await db.prepare("UPDATE user_sessions SET revoked_at = datetime('now') WHERE id = ?").run(user.sessionId);
  }
  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res);
  return res;
}
