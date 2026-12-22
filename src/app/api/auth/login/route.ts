import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import type { WorkspaceMode } from '@/lib/db';
import { getAsyncDb, isPostgresMode } from '@/lib/db/adapter';
import { loginSchema } from '@/lib/validation';
import { PERSISTENT_SESSION_MS, setSessionCookies, signSessionToken, verifyPasswordLocal } from '@/lib/auth';
import { logAudit } from '@/lib/db/transactions';
import { getClientIp, getErrorMessage } from '@/lib/http';

// Lightweight per-instance IP brute-force limiter (15 attempts / 10 minutes)
const ipAttempts = new Map<string, { count: number; resetAt: number }>();
function checkIpRateLimit(ip: string): boolean {
  const now = Date.now();
  const cur = ipAttempts.get(ip);
  if (!cur || cur.resetAt <= now) {
    ipAttempts.set(ip, { count: 1, resetAt: now + 10 * 60 * 1000 });
    return true;
  }
  if (cur.count >= 15) return false;
  cur.count += 1;
  return true;
}

export async function POST(req: Request) {
  try {
    const ip = getClientIp(req);
    if (!checkIpRateLimit(ip)) {
      return NextResponse.json(
        { error: 'Too many login attempts from this network. Please wait 10 minutes.' },
        { status: 429 }
      );
    }
    const body = await req.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid credentials' }, { status: 400 });
    }

    const mode: WorkspaceMode = isPostgresMode()
      ? 'production'
      : parsed.data.workspaceMode === 'production'
      ? 'production'
      : 'demo';
    const db = getAsyncDb(mode);
    const email = parsed.data.email.trim().toLowerCase();
    const ua = req.headers.get('user-agent') || 'Browser';
    const deviceName = ua.includes('Android') ? 'Android Mobile' : ua.includes('iPhone') ? 'iPhone' : 'Desktop Browser';

    const biz = await db.prepare('SELECT id FROM businesses LIMIT 1').get<{ id: string }>();
    if (!biz) {
      return NextResponse.json(
        { error: 'No business initialized yet. Please complete /setup first to create your Owner account.' },
        { status: 400 }
      );
    }

    const user = await db
      .prepare('SELECT * FROM users WHERE lower(email) = ? AND deleted_at IS NULL LIMIT 1')
      .get<Record<string, unknown>>(email);

    if (!user) {
      await db
        .prepare(
          `INSERT INTO login_history (id, business_id, email, status, reason, ip_address, device_name)
           VALUES (?, ?, ?, 'failed', 'Account not found', ?, ?)`
        )
        .run(crypto.randomUUID(), biz.id, email, ip, deviceName);
      const typoHint = /@((gamil|gmial|gmal|gmai)\.com|gmail\.con)$/i.test(email)
        ? ` — did you mean ${email.replace(/@.+$/, '@gmail.com')}?`
        : '';
      return NextResponse.json({ error: `Invalid email or password${typoHint}` }, { status: 401 });
    }

    if (user.locked_until && new Date(String(user.locked_until)).getTime() > Date.now()) {
      return NextResponse.json(
        { error: 'Account temporarily locked due to repeated failed attempts. Try again later.' },
        { status: 423 }
      );
    }

    // Accept either the user's personal password OR the Owner-configured Master Password
    let usedMaster = false;
    let valid = verifyPasswordLocal(parsed.data.password, user.password_hash as string | null);
    if (!valid) {
      const mpRow = await db
        .prepare("SELECT value_json FROM business_settings WHERE business_id = ? AND key = 'master_password_hash' LIMIT 1")
        .get<{ value_json: unknown }>(String(user.business_id));
      let masterHash: string | null = null;
      if (mpRow?.value_json) {
        try {
          const parsedVal = typeof mpRow.value_json === 'string' ? JSON.parse(mpRow.value_json) : mpRow.value_json;
          if (typeof parsedVal === 'string') masterHash = parsedVal;
        } catch {
          if (typeof mpRow.value_json === 'string') masterHash = mpRow.value_json;
        }
      }
      if (masterHash && verifyPasswordLocal(parsed.data.password, masterHash)) {
        valid = true;
        usedMaster = true;
      }
    }
    if (!valid) {
      await new Promise((r) => setTimeout(r, 150));
      const attempts = Number(user.failed_login_attempts || 0) + 1;
      const lockedUntil = attempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null;
      await db
        .prepare('UPDATE users SET failed_login_attempts = ?, locked_until = ? WHERE id = ?')
        .run(attempts, lockedUntil, String(user.id));
      await db
        .prepare(
          `INSERT INTO login_history (id, business_id, user_id, email, status, reason, ip_address, device_name)
           VALUES (?, ?, ?, ?, ?, 'Invalid password', ?, ?)`
        )
        .run(crypto.randomUUID(), biz.id, String(user.id), email, lockedUntil ? 'locked' : 'failed', ip, deviceName);
      return NextResponse.json(
        { error: lockedUntil ? 'Too many failed attempts. Locked for 15 minutes.' : 'Invalid email or password.' },
        { status: 401 }
      );
    }

    if (!user.is_active) {
      return NextResponse.json({ error: 'This account is deactivated. Contact the Owner.' }, { status: 403 });
    }

    const expiresMs = Date.now() + PERSISTENT_SESSION_MS;
    const sessionId = crypto.randomUUID();

    await db
      .prepare(
        `INSERT INTO user_sessions (id, user_id, device_name, ip_address, user_agent, expires_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(sessionId, String(user.id), deviceName, ip, ua.slice(0, 240), new Date(expiresMs).toISOString());

    await db
      .prepare("UPDATE users SET failed_login_attempts = 0, locked_until = NULL, last_login_at = datetime('now') WHERE id = ?")
      .run(String(user.id));

    await db
      .prepare(
        `INSERT INTO login_history (id, business_id, user_id, email, status, ip_address, device_name)
         VALUES (?, ?, ?, ?, 'success', ?, ?)`
      )
      .run(crypto.randomUUID(), biz.id, String(user.id), email, ip, deviceName);

    await logAudit(db, {
      businessId: String(user.business_id),
      userId: String(user.id),
      userName: String(user.name),
      action: 'LOGIN',
      entityType: 'user',
      entityId: String(user.id),
      details: { mode, deviceName, dialect: db.dialect, method: usedMaster ? 'master_password' : 'password' },
      ip,
    });

    const token = signSessionToken({
      sid: sessionId,
      uid: String(user.id),
      bid: String(user.business_id),
      mode,
      exp: expiresMs,
    });

    const res = NextResponse.json({
      ok: true,
      workspaceMode: mode,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        isOwner: Boolean(user.is_owner),
        defaultBranchId: parsed.data.branchId || user.default_branch_id,
      },
    });
    setSessionCookies(res, token, mode, true, req);
    return res;
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 500 });
  }
}
