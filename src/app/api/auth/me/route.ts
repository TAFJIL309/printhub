import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import {
  clearSessionCookie,
  getCurrentUserState,
  PERSISTENT_SESSION_MS,
  SESSION_RENEW_THRESHOLD_MS,
  setSessionCookies,
  signSessionToken,
} from '@/lib/auth';
import { getAsyncDb, isPostgresMode } from '@/lib/db/adapter';
import { getPgPool } from '@/lib/db/postgres';
import { checkGoogleAuthEnabled, getBackendStatus } from '@/lib/supabase/status';
import { syncDueDateNotifications } from '@/lib/autopilot';

export async function GET(req: Request) {
  const jar = await cookies();
  const hadSessionCookie = Boolean(jar.get('ph_session')?.value);
  const [authState, googleAuthEnabled] = await Promise.all([
    getCurrentUserState(),
    checkGoogleAuthEnabled(),
  ]);

  // Never clear cookie on transient DB/network errors — keep user signed in
  if (authState.status === 'error') {
    return NextResponse.json(
      { authenticated: false, transientError: true, googleAuthEnabled },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (authState.status === 'unauthenticated') {
    let setupRequired = false;
    try {
      const prodDb = getAsyncDb('production');
      const [bizRow, userRow] = await Promise.all([
        prodDb.prepare('SELECT COUNT(*) AS cnt FROM businesses').get<{ cnt: number }>(),
        prodDb.prepare('SELECT COUNT(*) AS cnt FROM users WHERE deleted_at IS NULL').get<{ cnt: number }>(),
      ]);
      setupRequired = Number(bizRow?.cnt || 0) === 0 || Number(userRow?.cnt || 0) === 0;
    } catch {
      setupRequired = false;
    }
    const res = NextResponse.json(
      { authenticated: false, setupRequired, googleAuthEnabled },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
    if (hadSessionCookie) {
      clearSessionCookie(res);
    }
    return res;
  }

  const user = authState.user;
  const backend = getBackendStatus();
  let business: unknown = null;
  let branches: unknown[] = [];
  let unreadNotifications = 0;

  try {
    try {
      await syncDueDateNotifications(getAsyncDb(user.workspaceMode), user.businessId, {
        branchId: user.defaultBranchId,
      });
    } catch {
      // Non-blocking due-date notification sync
    }
    if (isPostgresMode()) {
      const { rows } = await getPgPool().query<{
        business: unknown;
        branches: unknown[];
        unread_count: number;
      }>(
        `SELECT
           (SELECT row_to_json(b) FROM businesses b WHERE b.id = $1) AS business,
           COALESCE((SELECT json_agg(row_to_json(r)) FROM (
             SELECT id, code, name, city, invoice_prefix, is_head_office, is_active
             FROM branches WHERE business_id = $1
             ORDER BY is_head_office DESC, code ASC
           ) r), '[]'::json) AS branches,
           (SELECT COUNT(*) FROM notifications WHERE business_id = $1 AND is_read = FALSE) AS unread_count`,
        [user.businessId]
      );
      business = rows[0]?.business ?? null;
      branches = rows[0]?.branches ?? [];
      unreadNotifications = Number(rows[0]?.unread_count || 0);
    } else {
      const db = getAsyncDb(user.workspaceMode);
      const [bizRow, brRows, unreadRow] = await Promise.all([
        db.prepare('SELECT * FROM businesses WHERE id = ?').get(user.businessId),
        db
          .prepare('SELECT id, code, name, city, invoice_prefix, is_head_office, is_active FROM branches WHERE business_id = ? ORDER BY is_head_office DESC, code ASC')
          .all(user.businessId),
        db
          .prepare('SELECT COUNT(*) AS cnt FROM notifications WHERE business_id = ? AND is_read = 0')
          .get<{ cnt: number }>(user.businessId),
      ]);
      business = bizRow ?? null;
      branches = brRows;
      unreadNotifications = Number(unreadRow?.cnt || 0);
    }
  } catch (err) {
    console.error('[auth/me] Failed loading workspace metadata:', err instanceof Error ? err.message : err);
    return NextResponse.json(
      { authenticated: false, transientError: true, googleAuthEnabled },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const res = NextResponse.json(
    {
      authenticated: true,
      googleAuthEnabled,
      user: {
        id: user.userId,
        name: user.name,
        email: user.email,
        mobile: user.mobile,
        isOwner: user.isOwner,
        defaultBranchId: user.defaultBranchId,
        roles: user.roles,
        permissions: Array.from(user.permissions),
      },
      workspaceMode: user.workspaceMode,
      business,
      branches,
      unreadNotifications,
      backend,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );

  // Sliding renewal: keep active users logged in forever (365-day rolling window)
  if (authState.expiresAtMs - Date.now() < SESSION_RENEW_THRESHOLD_MS) {
    const nextExpMs = Date.now() + PERSISTENT_SESSION_MS;
    const db = getAsyncDb(user.workspaceMode);
    db.prepare('UPDATE user_sessions SET expires_at = ?, last_active_at = datetime(\'now\') WHERE id = ?')
      .run(new Date(nextExpMs).toISOString(), user.sessionId)
      .catch(() => undefined);
    const refreshedToken = signSessionToken({
      sid: user.sessionId,
      uid: user.userId,
      bid: user.businessId,
      mode: user.workspaceMode,
      exp: nextExpMs,
    });
    setSessionCookies(res, refreshedToken, user.workspaceMode, true, req);
  }

  return res;
}
