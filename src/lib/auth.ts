import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { getAsyncDb, isPostgresMode } from './db/adapter';
import type { WorkspaceMode } from './db';
import type { PermissionKey } from './constants';

const SESSION_COOKIE = 'ph_session';
const WORKSPACE_COOKIE = 'ph_workspace';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Persistent login duration — stays signed in until user explicitly clicks Logout (365 days, sliding renewed). */
export const PERSISTENT_SESSION_DAYS = 365;
export const PERSISTENT_SESSION_MS = PERSISTENT_SESSION_DAYS * 24 * 60 * 60 * 1000;
export const PERSISTENT_SESSION_MAX_AGE = PERSISTENT_SESSION_DAYS * 24 * 60 * 60;
/** Renew DB expiry + cookie whenever less than 330 days remain. */
export const SESSION_RENEW_THRESHOLD_MS = 330 * 24 * 60 * 60 * 1000;

const globalForSecret = globalThis as typeof globalThis & { __phEphemeralSecret?: string };

function getSessionSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim() || process.env.SUPABASE_JWT_SECRET?.trim();
  if (envSecret) return envSecret;
  if (process.env.VERCEL) {
    throw new Error('SESSION_SECRET or SUPABASE_JWT_SECRET must be set in production environment.');
  }
  // Local-only ephemeral random key (zero hardcoded secrets in source code)
  if (!globalForSecret.__phEphemeralSecret) {
    globalForSecret.__phEphemeralSecret = crypto.randomBytes(32).toString('hex');
  }
  return globalForSecret.__phEphemeralSecret;
}

export function isSecureRequest(req?: Request): boolean {
  if (req) {
    const fwdProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
    if (fwdProto) return fwdProto === 'https';
    try {
      return new URL(req.url).protocol === 'https:';
    } catch {
      return false;
    }
  }
  return Boolean(process.env.NEXT_PUBLIC_APP_URL?.startsWith('https://'));
}

export function verifyPasswordLocal(password: string, storedHash: string | null): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const derived = crypto.scryptSync(password, salt, 64);
  const stored = Buffer.from(keyHex, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export interface SessionPayload {
  sid: string;
  uid: string;
  bid: string;
  mode: WorkspaceMode;
  exp: number;
}

export function signSessionToken(payload: SessionPayload): string {
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(data)
    .digest('base64url');
  return `${data}.${sig}`;
}

export function verifySessionToken(token: string | undefined): SessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const [data, sig] = token.split('.');
  const expected = crypto
    .createHmac('sha256', getSessionSecret())
    .update(data)
    .digest('base64url');
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export interface AuthUserContext {
  sessionId: string;
  userId: string;
  businessId: string;
  workspaceMode: WorkspaceMode;
  name: string;
  email: string;
  mobile: string | null;
  isOwner: boolean;
  defaultBranchId: string | null;
  roles: string[];
  permissions: Set<string>;
}

export async function getWorkspaceModeFromCookie(): Promise<WorkspaceMode> {
  if (isPostgresMode()) return 'production';
  const jar = await cookies();
  return jar.get(WORKSPACE_COOKIE)?.value === 'production' ? 'production' : 'demo';
}

export type AuthStateResult =
  | { status: 'authenticated'; user: AuthUserContext; expiresAtMs: number }
  | { status: 'unauthenticated' }
  | { status: 'error' };

export async function getCurrentUserState(): Promise<AuthStateResult> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  const payload = verifySessionToken(token);
  if (!payload) return { status: 'unauthenticated' };

  // Reject stale SQLite demo cookies or malformed non-UUID IDs when running on PostgreSQL
  if (isPostgresMode()) {
    if (payload.mode !== 'production' || !UUID_RE.test(payload.sid) || !UUID_RE.test(payload.uid)) {
      return { status: 'unauthenticated' };
    }
  }

  try {
    const db = getAsyncDb(payload.mode);
    const [row, roleRows] = await Promise.all([
      db
        .prepare(
          `SELECT s.id AS sid, s.revoked_at, s.expires_at,
                  u.id, u.business_id, u.default_branch_id, u.name, u.email, u.mobile, u.is_owner, u.is_active, u.deleted_at
           FROM user_sessions s
           JOIN users u ON u.id = s.user_id
           WHERE s.id = ? AND s.user_id = ?`
        )
        .get<{
          sid: string;
          revoked_at: string | null;
          expires_at: string;
          id: string;
          business_id: string;
          default_branch_id: string | null;
          name: string;
          email: string;
          mobile: string | null;
          is_owner: number | boolean;
          is_active: number | boolean;
          deleted_at: string | null;
        }>(payload.sid, payload.uid),
      db
        .prepare(
          `SELECT r.slug, p.key AS perm_key
           FROM user_roles ur
           JOIN roles r ON r.id = ur.role_id
           LEFT JOIN role_permissions rp ON rp.role_id = r.id
           LEFT JOIN permissions p ON p.id = rp.permission_id
           WHERE ur.user_id = ?`
        )
        .all<{ slug: string; perm_key: string | null }>(payload.uid),
    ]);

    if (!row || row.revoked_at) return { status: 'unauthenticated' };
    const expiresAtMs = row.expires_at ? new Date(row.expires_at).getTime() : payload.exp;
    if (expiresAtMs <= Date.now()) return { status: 'unauthenticated' };
    if (!row.is_active || row.deleted_at) return { status: 'unauthenticated' };

    const roles = Array.from(new Set(roleRows.map((r) => r.slug)));
    const permissions = new Set(roleRows.map((r) => r.perm_key).filter(Boolean) as string[]);

    return {
      status: 'authenticated',
      expiresAtMs,
      user: {
        sessionId: row.sid,
        userId: row.id,
        businessId: row.business_id,
        workspaceMode: payload.mode,
        name: row.name,
        email: row.email,
        mobile: row.mobile,
        isOwner: Boolean(row.is_owner),
        defaultBranchId: row.default_branch_id,
        roles,
        permissions,
      },
    };
  } catch (err) {
    console.error('[auth] getCurrentUserState lookup failed:', err instanceof Error ? err.message : err);
    return { status: 'error' };
  }
}

export async function getCurrentUser(): Promise<AuthUserContext | null> {
  const state = await getCurrentUserState();
  return state.status === 'authenticated' ? state.user : null;
}

export function hasPermission(user: AuthUserContext, perm: PermissionKey): boolean {
  return user.isOwner || user.permissions.has(perm);
}

export async function requireAuth(): Promise<{ user: AuthUserContext; error?: never } | { user?: never; error: NextResponse }> {
  const user = await getCurrentUser();
  if (!user) {
    return {
      error: NextResponse.json({ error: 'Authentication required. Please log in.' }, { status: 401 }),
    };
  }
  return { user };
}

export async function requirePermission(perm: PermissionKey): Promise<{ user: AuthUserContext; error?: never } | { user?: never; error: NextResponse }> {
  const res = await requireAuth();
  if (res.error) return res;
  if (!hasPermission(res.user, perm)) {
    return {
      error: NextResponse.json(
        { error: `Permission denied: "${perm}" is required for this action.` },
        { status: 403 }
      ),
    };
  }
  return res;
}

export function setSessionCookies(
  response: NextResponse,
  token: string,
  mode: WorkspaceMode,
  _rememberMe = true,
  req?: Request
) {
  response.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(req),
    path: '/',
    maxAge: PERSISTENT_SESSION_MAX_AGE,
  });
  response.cookies.set(WORKSPACE_COOKIE, mode, {
    httpOnly: false,
    sameSite: 'lax',
    secure: isSecureRequest(req),
    path: '/',
    maxAge: PERSISTENT_SESSION_MAX_AGE,
  });
}

export function clearSessionCookie(response: NextResponse) {
  response.cookies.set(SESSION_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
}
