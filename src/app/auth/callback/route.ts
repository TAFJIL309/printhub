import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/status';
import { getAsyncDb, isPostgresMode } from '@/lib/db/adapter';
import { PERSISTENT_SESSION_MS, setSessionCookies, signSessionToken } from '@/lib/auth';
import { logAudit } from '@/lib/db/transactions';
import { getClientIp } from '@/lib/http';

function resolveOrigin(req: Request): string {
  const fwdHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const fwdProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  if (fwdHost) {
    return `${fwdProto || 'https'}://${fwdHost}`;
  }
  return new URL(req.url).origin;
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const origin = resolveOrigin(req);
  const code = url.searchParams.get('code');
  const oauthErr = url.searchParams.get('error');

  if (oauthErr || !code) {
    return NextResponse.redirect(`${origin}/login?error=oauth_failed`);
  }

  try {
    const supabase = await createSupabaseServerClient();
    if (!supabase) {
      return NextResponse.redirect(`${origin}/login?error=google_disabled`);
    }

    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    const supaUser = data?.user;
    const email = supaUser?.email?.trim().toLowerCase();
    if (error || !supaUser || !email) {
      return NextResponse.redirect(`${origin}/login?error=oauth_failed`);
    }

    const mode = isPostgresMode() ? 'production' : 'production';
    const db = getAsyncDb(mode);
    const biz = await db.prepare('SELECT id FROM businesses LIMIT 1').get<{ id: string }>();
    if (!biz) {
      await supabase.auth.signOut().catch(() => undefined);
      return NextResponse.redirect(`${origin}/login?error=no_business`);
    }

    const ip = getClientIp(req);
    const ua = req.headers.get('user-agent') || 'Browser';
    const deviceName = ua.includes('Electron')
      ? 'PRINT HUB Desktop'
      : ua.includes('Android')
      ? 'Android Mobile'
      : ua.includes('iPhone')
      ? 'iPhone'
      : 'Desktop Browser';

    const user = await db
      .prepare('SELECT * FROM users WHERE lower(email) = ? AND deleted_at IS NULL LIMIT 1')
      .get<Record<string, unknown>>(email);

    // Strict allowlist: only authorized PRINT HUB staff/owner emails can access the ERP
    if (!user) {
      await db
        .prepare(
          `INSERT INTO login_history (id, business_id, email, status, reason, ip_address, device_name)
           VALUES (?, ?, ?, 'failed', 'Unauthorized Google account', ?, ?)`
        )
        .run(crypto.randomUUID(), biz.id, email, ip, deviceName);
      await supabase.auth.signOut().catch(() => undefined);
      return NextResponse.redirect(`${origin}/login?error=unauthorized&email=${encodeURIComponent(email)}`);
    }

    if (!user.is_active) {
      await supabase.auth.signOut().catch(() => undefined);
      return NextResponse.redirect(`${origin}/login?error=inactive`);
    }

    const expiresMs = Date.now() + PERSISTENT_SESSION_MS;
    const sessionId = crypto.randomUUID();
    const avatarUrl =
      typeof supaUser.user_metadata?.avatar_url === 'string'
        ? supaUser.user_metadata.avatar_url
        : typeof supaUser.user_metadata?.picture === 'string'
        ? supaUser.user_metadata.picture
        : null;

    await db
      .prepare(
        `INSERT INTO user_sessions (id, user_id, device_name, ip_address, user_agent, expires_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(sessionId, String(user.id), deviceName, ip, ua.slice(0, 240), new Date(expiresMs).toISOString());

    await db
      .prepare(
        `UPDATE users
         SET failed_login_attempts = 0,
             locked_until = NULL,
             last_login_at = datetime('now'),
             auth_user_id = COALESCE(auth_user_id, ?),
             avatar_url = COALESCE(?, avatar_url)
         WHERE id = ?`
      )
      .run(supaUser.id, avatarUrl, String(user.id));

    await db
      .prepare(
        `INSERT INTO login_history (id, business_id, user_id, email, status, reason, ip_address, device_name)
         VALUES (?, ?, ?, ?, 'success', 'Google Sign-In', ?, ?)`
      )
      .run(crypto.randomUUID(), biz.id, String(user.id), email, ip, deviceName);

    await logAudit(db, {
      businessId: String(user.business_id),
      userId: String(user.id),
      userName: String(user.name),
      action: 'LOGIN',
      entityType: 'user',
      entityId: String(user.id),
      details: { mode, method: 'google', deviceName },
      ip,
    });

    const token = signSessionToken({
      sid: sessionId,
      uid: String(user.id),
      bid: String(user.business_id),
      mode,
      exp: expiresMs,
    });

    const response = NextResponse.redirect(`${origin}/dashboard`);
    setSessionCookies(response, token, mode, true, req);
    return response;
  } catch (err) {
    console.error('[auth/callback] Google OAuth failed:', err instanceof Error ? err.message : err);
    return NextResponse.redirect(`${origin}/login?error=oauth_failed`);
  }
}
