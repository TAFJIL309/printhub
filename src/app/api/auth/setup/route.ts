import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getAsyncDb } from '@/lib/db/adapter';
import { ensureProductionBootstrap } from '@/lib/db/pg-bootstrap';
import { setupBusinessSchema } from '@/lib/validation';
import { hashPassword, PERSISTENT_SESSION_MS, setSessionCookies, signSessionToken } from '@/lib/auth';
import { getErrorMessage } from '@/lib/http';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = setupBusinessSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid setup data' }, { status: 400 });
    }

    const db = getAsyncDb('production');
    const existingOwner = await db
      .prepare('SELECT id FROM users WHERE is_owner = 1 AND deleted_at IS NULL LIMIT 1')
      .get<{ id: string }>();
    if (existingOwner) {
      return NextResponse.json(
        { error: 'Setup already completed. Please sign in with your Owner account.' },
        { status: 403 }
      );
    }

    const pwHash = hashPassword(parsed.data.ownerPassword);
    const { businessId, branchId, ownerId } = await ensureProductionBootstrap(db, {
      businessName: parsed.data.businessName,
      tagline: parsed.data.tagline || 'All Types of Printing Solutions',
      mobile: parsed.data.mobile,
      email: parsed.data.email,
      address: parsed.data.address,
      gstin: parsed.data.gstin || null,
      gstEnabled: Boolean(parsed.data.gstEnabled),
      ownerName: parsed.data.ownerName,
      ownerEmail: parsed.data.ownerEmail,
      passwordHash: pwHash,
    });

    await db
      .prepare(
        `UPDATE businesses SET name = ?, tagline = ?, mobile = ?, email = ?, address = ?, gstin = ?, gst_enabled = ?, updated_at = datetime('now') WHERE id = ?`
      )
      .run(
        parsed.data.businessName,
        parsed.data.tagline || 'All Types of Printing Solutions',
        parsed.data.mobile,
        parsed.data.email,
        parsed.data.address,
        parsed.data.gstin || null,
        parsed.data.gstEnabled ? 1 : 0,
        businessId
      );

    await db
      .prepare(
        `UPDATE users SET name = ?, email = ?, mobile = ?, password_hash = ?, updated_at = datetime('now') WHERE id = ?`
      )
      .run(
        parsed.data.ownerName,
        parsed.data.ownerEmail.trim().toLowerCase(),
        parsed.data.mobile,
        pwHash,
        ownerId
      );

    await db
      .prepare(
        `INSERT INTO business_settings (id, business_id, key, value_json) VALUES (?, ?, 'setup_completed', 'true')
         ON CONFLICT(business_id, key) DO UPDATE SET value_json = 'true', updated_at = datetime('now')`
      )
      .run(crypto.randomUUID(), businessId);

    const sessionId = crypto.randomUUID();
    const exp = Date.now() + PERSISTENT_SESSION_MS;
    await db
      .prepare(
        `INSERT INTO user_sessions (id, user_id, device_name, ip_address, expires_at)
         VALUES (?, ?, 'Setup Browser', '127.0.0.1', ?)`
      )
      .run(sessionId, ownerId, new Date(exp).toISOString());

    const token = signSessionToken({
      sid: sessionId,
      uid: ownerId,
      bid: businessId,
      mode: 'production',
      exp,
    });

    const res = NextResponse.json({
      ok: true,
      workspaceMode: 'production',
      backend: db.dialect,
      defaultBranchId: branchId,
    });
    setSessionCookies(res, token, 'production', true, req);
    return res;
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 500 });
  }
}
