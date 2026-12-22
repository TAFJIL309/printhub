import { NextResponse } from 'next/server';
import { clearSessionCookie, getCurrentUser } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { createSupabaseServerClient } from '@/lib/supabase/status';

export async function POST() {
  const user = await getCurrentUser();
  if (user) {
    const db = getAsyncDb(user.workspaceMode);
    await db.prepare("UPDATE user_sessions SET revoked_at = datetime('now') WHERE id = ?").run(user.sessionId);
  }
  const supabase = await createSupabaseServerClient().catch(() => null);
  if (supabase) {
    await supabase.auth.signOut().catch(() => undefined);
  }
  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res);
  return res;
}
