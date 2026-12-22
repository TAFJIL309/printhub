import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import type { WorkspaceMode } from '@/lib/db';
import { getAsyncDb, isPostgresMode } from '@/lib/db/adapter';
import { loginSchema } from '@/lib/validation';
import { setSessionCookies, signSessionToken, verifyPasswordLocal } from '@/lib/auth';
import { logAudit } from '@/lib/db/transactions';
import { getClientIp, getErrorMessage } from '@/lib/http';

export async function POST(req: Request) {
  try {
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
    const ip = getClientIp(req);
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

    const valid = verifyPasswordLocal(parsed.data.password, user.password_hash as string | null);
    if (!valid) {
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

    const rememberMe = Boolean(parsed.data.rememberMe);
    const expiresMs = Date.now() + (rememberMe ? 30 : 1) * 24 * 60 * 60 * 1000;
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
      details: { mode, deviceName, dialect: db.dialect },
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
    setSessionCookies(res, token, mode, rememberMe, req);
    return res;
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 500 });
  }
}
