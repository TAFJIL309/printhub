import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { hashPassword, requireAuth, requirePermission } from '@/lib/auth';
import { getDbDir } from '@/lib/db';
import { getAsyncDb, parseJsonValue } from '@/lib/db/adapter';
import { createBackupSnapshot, logAudit } from '@/lib/db/transactions';
import { getBackendStatus } from '@/lib/supabase/status';

export async function GET(req: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const db = getAsyncDb(auth.user.workspaceMode);
  const url = new URL(req.url);
  const section = url.searchParams.get('section') || 'overview';

  if (section === 'search') {
    const q = (url.searchParams.get('q') || '').trim().toLowerCase();
    if (!q) return NextResponse.json({ results: [] });
    const invoices = await db.prepare(`SELECT id, invoice_number AS title, 'Invoice' AS kind, '/invoices/' || id AS href FROM sales WHERE business_id = ? AND lower(invoice_number) LIKE ? LIMIT 5`).all<Record<string, unknown>>(auth.user.businessId, `%${q}%`);
    const customers = await db.prepare(`SELECT id, name AS title, 'Customer' AS kind, '/customers/' || id AS href FROM customers WHERE business_id = ? AND lower(name) LIKE ? LIMIT 5`).all<Record<string, unknown>>(auth.user.businessId, `%${q}%`);
    const products = await db.prepare(`SELECT id, name AS title, 'Product' AS kind, '/products/' || id AS href FROM products WHERE business_id = ? AND (lower(name) LIKE ? OR lower(sku) LIKE ?) LIMIT 5`).all<Record<string, unknown>>(auth.user.businessId, `%${q}%`, `%${q}%`);
    const orders = await db.prepare(`SELECT id, order_number || ' · ' || service_type AS title, 'Print Order' AS kind, '/jobs/' || id AS href FROM print_orders WHERE business_id = ? AND (lower(order_number) LIKE ? OR lower(service_type) LIKE ?) LIMIT 5`).all<Record<string, unknown>>(auth.user.businessId, `%${q}%`, `%${q}%`);
    return NextResponse.json({ results: [...invoices, ...customers, ...products, ...orders] });
  }

  if (section === 'notifications') {
    const notifications = await db.prepare('SELECT * FROM notifications WHERE business_id = ? ORDER BY created_at DESC LIMIT 60').all(auth.user.businessId);
    const templates = await db.prepare('SELECT * FROM message_templates WHERE business_id = ? ORDER BY code, language').all(auth.user.businessId);
    return NextResponse.json({ notifications, templates, backend: getBackendStatus() });
  }

  if (section === 'permissions') {
    const roles = await db.prepare('SELECT * FROM roles WHERE business_id = ? ORDER BY is_system DESC, name ASC').all<Record<string, unknown>>(auth.user.businessId);
    const permissions = await db.prepare('SELECT * FROM permissions ORDER BY category, key').all();
    const rolePerms = await db.prepare('SELECT rp.role_id, p.key FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id').all<{ role_id: string; key: string }>();
    const users = await db
      .prepare(
        `SELECT u.id, u.name, u.email, u.mobile, u.is_owner, u.is_active, u.last_login_at,
                GROUP_CONCAT(r.name, ', ') AS role_names
         FROM users u
         LEFT JOIN user_roles ur ON ur.user_id = u.id
         LEFT JOIN roles r ON r.id = ur.role_id
         WHERE u.business_id = ? AND u.deleted_at IS NULL
         GROUP BY u.id, u.name, u.email, u.mobile, u.is_owner, u.is_active, u.last_login_at`
      )
      .all(auth.user.businessId);
    const mpRow = await db
      .prepare("SELECT key FROM business_settings WHERE business_id = ? AND key = 'master_password_hash' LIMIT 1")
      .get<{ key: string }>(auth.user.businessId);
    const offlineRow = await db
      .prepare("SELECT value_json FROM business_settings WHERE business_id = ? AND key = 'offline_counter_login' LIMIT 1")
      .get<{ value_json: unknown }>(auth.user.businessId);
    const offlineParsed = offlineRow
      ? parseJsonValue<Record<string, unknown> | null>(offlineRow.value_json, null)
      : null;
    const offlineLogin =
      offlineParsed && offlineParsed.loginId && offlineParsed.hashHex
        ? {
            configured: true,
            loginId: String(offlineParsed.displayId || offlineParsed.loginId),
            updatedAt: String(offlineParsed.updatedAt || ''),
          }
        : { configured: false, loginId: '', updatedAt: '' };
    return NextResponse.json({
      roles: roles.map((r) => ({ ...r, permissions: rolePerms.filter((rp) => rp.role_id === r.id).map((rp) => rp.key) })),
      permissions,
      users,
      masterPasswordSet: Boolean(mpRow),
      offlineLogin,
    });
  }

  if (section === 'logs') {
    if (!auth.user.isOwner && !auth.user.permissions.has('change_settings')) {
      return NextResponse.json({ error: 'Permission denied: Owner or Admin required.' }, { status: 403 });
    }
    const logs = await db.prepare('SELECT * FROM audit_logs WHERE business_id = ? ORDER BY created_at DESC LIMIT 120').all(auth.user.businessId);
    return NextResponse.json({ logs });
  }

  if (section === 'backups') {
    if (!auth.user.isOwner && !auth.user.permissions.has('change_settings')) {
      return NextResponse.json({ error: 'Permission denied: Owner or Admin required.' }, { status: 403 });
    }
    const downloadFile = url.searchParams.get('download');
    if (downloadFile) {
      const safe = path.basename(downloadFile);
      if (!safe.endsWith('.json') || safe.includes('..')) {
        return NextResponse.json({ error: 'Invalid backup filename.' }, { status: 400 });
      }
      const fp = path.join(getDbDir(), 'backups', safe);
      if (!fs.existsSync(fp)) return NextResponse.json({ error: 'Backup file not found' }, { status: 404 });
      return new NextResponse(fs.readFileSync(fp), {
        headers: {
          'Content-Type': 'application/json',
          'Content-Disposition': `attachment; filename="${safe}"`,
        },
      });
    }
    const backups = await db.prepare('SELECT * FROM backup_history WHERE business_id = ? ORDER BY created_at DESC LIMIT 30').all(auth.user.businessId);
    return NextResponse.json({ backups });
  }

  const business = await db.prepare('SELECT * FROM businesses WHERE id = ?').get(auth.user.businessId);
  const settingsRows = await db.prepare('SELECT key, value_json FROM business_settings WHERE business_id = ?').all<{ key: string; value_json: unknown }>(auth.user.businessId);
  const settings: Record<string, unknown> = {};
  for (const r of settingsRows) settings[r.key] = parseJsonValue(r.value_json, r.value_json);
  return NextResponse.json({ business, settings, backend: getBackendStatus() });
}

export async function POST(req: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const body = (await req.json()) as Record<string, unknown>;
  const db = getAsyncDb(auth.user.workspaceMode);

  if (body.action === 'mark_notifications_read') {
    await db.prepare('UPDATE notifications SET is_read = 1 WHERE business_id = ?').run(auth.user.businessId);
    return NextResponse.json({ ok: true });
  }

  if (body.action === 'update_settings') {
    if (!auth.user.isOwner && !auth.user.permissions.has('change_settings')) {
      return NextResponse.json({ error: 'Permission denied: change_settings required.' }, { status: 403 });
    }
    if (body.business) {
      const b = body.business as Record<string, unknown>;
      await db
        .prepare(
          `UPDATE businesses SET name = ?, tagline = ?, mobile = ?, email = ?, address = ?, gstin = ?, gst_enabled = ?, default_language = ?, logo_url = ?, signature_url = ?, updated_at = datetime('now') WHERE id = ?`
        )
        .run(
          String(b.name || 'PRINT HUB'), String(b.tagline || ''), String(b.mobile || ''), String(b.email || ''),
          String(b.address || ''), b.gstin ? String(b.gstin) : null, b.gst_enabled ? 1 : 0,
          String(b.default_language || 'en'), b.logo_url ? String(b.logo_url) : null,
          b.signature_url ? String(b.signature_url) : null, auth.user.businessId
        );
    }
    if (body.settingKey && body.settingValue !== undefined) {
      await db
        .prepare(
          `INSERT INTO business_settings (id, business_id, key, value_json, updated_at) VALUES (?, ?, ?, ?, datetime('now'))
           ON CONFLICT(business_id, key) DO UPDATE SET value_json = excluded.value_json, updated_at = datetime('now')`
        )
        .run(crypto.randomUUID(), auth.user.businessId, String(body.settingKey), JSON.stringify(body.settingValue));
    }
    await logAudit(db, { businessId: auth.user.businessId, userId: auth.user.userId, userName: auth.user.name, action: 'UPDATE_SETTINGS', entityType: 'business_settings' });
    return NextResponse.json({ ok: true });
  }

  if (body.action === 'toggle_permission') {
    if (!auth.user.isOwner) {
      return NextResponse.json({ error: 'Only the Owner can modify role permissions.' }, { status: 403 });
    }
    const perm = await db.prepare('SELECT id FROM permissions WHERE key = ?').get<{ id: string }>(String(body.permKey));
    if (!perm) return NextResponse.json({ error: 'Permission not found' }, { status: 404 });
    if (body.enabled) {
      await db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)').run(String(body.roleId), perm.id);
    } else {
      await db.prepare('DELETE FROM role_permissions WHERE role_id = ? AND permission_id = ?').run(String(body.roleId), perm.id);
    }
    await logAudit(db, { businessId: auth.user.businessId, userId: auth.user.userId, userName: auth.user.name, action: 'TOGGLE_PERMISSION', entityType: 'role', entityId: String(body.roleId), details: { permKey: body.permKey, enabled: body.enabled } });
    return NextResponse.json({ ok: true });
  }

  if (body.action === 'add_authorized_user') {
    if (!auth.user.isOwner) {
      return NextResponse.json({ error: 'Only the Owner can add authorized login accounts.' }, { status: 403 });
    }
    const email = String(body.email || '').trim().toLowerCase();
    const name = String(body.name || '').trim() || email.split('@')[0] || 'User';
    const roleSlug = String(body.roleSlug || 'owner').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 });
    }

    const role = await db
      .prepare('SELECT id, slug, name FROM roles WHERE business_id = ? AND lower(slug) = ? LIMIT 1')
      .get<{ id: string; slug: string; name: string }>(auth.user.businessId, roleSlug);
    if (!role) {
      return NextResponse.json({ error: 'Selected role was not found.' }, { status: 400 });
    }
    const isOwnerRole = role.slug === 'owner';
    const existing = await db
      .prepare('SELECT id, business_id, deleted_at FROM users WHERE lower(email) = ? LIMIT 1')
      .get<{ id: string; business_id: string; deleted_at: string | null }>(email);

    let userId: string;
    if (existing) {
      if (existing.business_id !== auth.user.businessId) {
        return NextResponse.json({ error: 'This email is already assigned to another workspace.' }, { status: 409 });
      }
      userId = existing.id;
      await db
        .prepare(
          `UPDATE users
           SET name = ?, is_owner = ?, is_active = 1, deleted_at = NULL, updated_at = datetime('now')
           WHERE id = ?`
        )
        .run(name, isOwnerRole ? 1 : 0, userId);
      await db.prepare('DELETE FROM user_roles WHERE user_id = ?').run(userId);
    } else {
      userId = crypto.randomUUID();
      await db
        .prepare(
          `INSERT INTO users (id, business_id, default_branch_id, name, email, is_owner, is_active)
           VALUES (?, ?, ?, ?, ?, ?, 1)`
        )
        .run(userId, auth.user.businessId, auth.user.defaultBranchId, name, email, isOwnerRole ? 1 : 0);
    }

    await db
      .prepare('INSERT OR IGNORE INTO user_roles (user_id, role_id, branch_id) VALUES (?, ?, ?)')
      .run(userId, role.id, auth.user.defaultBranchId);

    await logAudit(db, {
      businessId: auth.user.businessId,
      userId: auth.user.userId,
      userName: auth.user.name,
      action: 'ADD_AUTHORIZED_USER',
      entityType: 'user',
      entityId: userId,
      details: { email, role: role.slug },
    });
    return NextResponse.json({ ok: true, id: userId, email, name, role: role.name }, { status: 201 });
  }

  if (body.action === 'set_master_password') {
    if (!auth.user.isOwner) {
      return NextResponse.json({ error: 'Only the Owner can set or change the Master Password.' }, { status: 403 });
    }
    const newPassword = String(body.password || '');
    if (newPassword.length < 6) {
      return NextResponse.json({ error: 'Master Password kam se kam 6 characters ka hona chahiye.' }, { status: 400 });
    }
    const mpHash = hashPassword(newPassword);
    await db
      .prepare(
        `INSERT INTO business_settings (id, business_id, key, value_json, updated_at) VALUES (?, ?, 'master_password_hash', ?, datetime('now'))
         ON CONFLICT(business_id, key) DO UPDATE SET value_json = excluded.value_json, updated_at = datetime('now')`
      )
      .run(crypto.randomUUID(), auth.user.businessId, JSON.stringify(mpHash));
    await logAudit(db, {
      businessId: auth.user.businessId,
      userId: auth.user.userId,
      userName: auth.user.name,
      action: 'SET_MASTER_PASSWORD',
      entityType: 'business_settings',
    });
    return NextResponse.json({ ok: true });
  }

  if (body.action === 'remove_master_password') {
    if (!auth.user.isOwner) {
      return NextResponse.json({ error: 'Only the Owner can disable the Master Password.' }, { status: 403 });
    }
    await db
      .prepare("DELETE FROM business_settings WHERE business_id = ? AND key = 'master_password_hash'")
      .run(auth.user.businessId);
    await logAudit(db, {
      businessId: auth.user.businessId,
      userId: auth.user.userId,
      userName: auth.user.name,
      action: 'REMOVE_MASTER_PASSWORD',
      entityType: 'business_settings',
    });
    return NextResponse.json({ ok: true });
  }

  if (body.action === 'set_offline_login') {
    if (!auth.user.isOwner) {
      return NextResponse.json({ error: 'Only the Owner can manage Offline Counter Login.' }, { status: 403 });
    }
    const rawDisplayId = String(body.displayId || body.loginId || '').trim();
    const loginId = rawDisplayId.toLowerCase();
    if (loginId.length < 3 || loginId.length > 40) {
      return NextResponse.json({ error: 'Offline Login ID 3 se 40 characters ke beech honi chahiye.' }, { status: 400 });
    }
    if (!/^[a-z0-9._@-]+$/.test(loginId)) {
      return NextResponse.json({ error: 'Login ID me sirf letters, numbers, dot (.), underscore (_), @ ya dash (-) use karein.' }, { status: 400 });
    }

    const incomingVerifier = body.verifier as Record<string, unknown> | undefined;
    let nextRecord: Record<string, unknown>;

    if (incomingVerifier && incomingVerifier.saltHex && incomingVerifier.hashHex) {
      const saltHex = String(incomingVerifier.saltHex);
      const hashHex = String(incomingVerifier.hashHex);
      const iterations = Math.min(250000, Math.max(50000, Number(incomingVerifier.iterations) || 100000));
      if (!/^[0-9a-f]{32}$/i.test(saltHex) || !/^[0-9a-f]{64}$/i.test(hashHex)) {
        return NextResponse.json({ error: 'Invalid password verifier format.' }, { status: 400 });
      }
      nextRecord = {
        loginId,
        displayId: rawDisplayId,
        saltHex: saltHex.toLowerCase(),
        hashHex: hashHex.toLowerCase(),
        iterations,
        updatedAt: new Date().toISOString(),
      };
    } else {
      // Allow updating Login ID only while keeping existing password verifier intact
      const existingRow = await db
        .prepare("SELECT value_json FROM business_settings WHERE business_id = ? AND key = 'offline_counter_login' LIMIT 1")
        .get<{ value_json: unknown }>(auth.user.businessId);
      const existing = existingRow
        ? parseJsonValue<Record<string, unknown> | null>(existingRow.value_json, null)
        : null;
      if (!existing?.saltHex || !existing?.hashHex) {
        return NextResponse.json({ error: 'Pehli baar Offline Password set karna zaroori hai.' }, { status: 400 });
      }
      nextRecord = {
        loginId,
        displayId: rawDisplayId,
        saltHex: String(existing.saltHex),
        hashHex: String(existing.hashHex),
        iterations: Number(existing.iterations) || 100000,
        updatedAt: new Date().toISOString(),
      };
    }

    await db
      .prepare(
        `INSERT INTO business_settings (id, business_id, key, value_json, updated_at) VALUES (?, ?, 'offline_counter_login', ?, datetime('now'))
         ON CONFLICT(business_id, key) DO UPDATE SET value_json = excluded.value_json, updated_at = datetime('now')`
      )
      .run(crypto.randomUUID(), auth.user.businessId, JSON.stringify(nextRecord));
    await logAudit(db, {
      businessId: auth.user.businessId,
      userId: auth.user.userId,
      userName: auth.user.name,
      action: 'SET_OFFLINE_LOGIN',
      entityType: 'business_settings',
      details: { loginId, passwordChanged: Boolean(incomingVerifier?.hashHex) },
    });
    return NextResponse.json({ ok: true, verifier: nextRecord });
  }

  if (body.action === 'remove_offline_login') {
    if (!auth.user.isOwner) {
      return NextResponse.json({ error: 'Only the Owner can disable Offline Counter Login.' }, { status: 403 });
    }
    await db
      .prepare("DELETE FROM business_settings WHERE business_id = ? AND key = 'offline_counter_login'")
      .run(auth.user.businessId);
    await logAudit(db, {
      businessId: auth.user.businessId,
      userId: auth.user.userId,
      userName: auth.user.name,
      action: 'REMOVE_OFFLINE_LOGIN',
      entityType: 'business_settings',
    });
    return NextResponse.json({ ok: true });
  }

  if (body.action === 'update_authorized_user') {
    if (!auth.user.isOwner) {
      return NextResponse.json({ error: 'Only the Owner can edit authorized accounts.' }, { status: 403 });
    }
    const targetId = String(body.targetUserId || '');
    const name = String(body.name || '').trim();
    const email = body.email !== undefined ? String(body.email).trim().toLowerCase() : '';
    const newPassword = body.newPassword !== undefined ? String(body.newPassword) : '';
    const roleSlug = body.roleSlug ? String(body.roleSlug).trim().toLowerCase() : '';
    if (!targetId || !name) {
      return NextResponse.json({ error: 'User ID and name are required.' }, { status: 400 });
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 });
    }
    if (newPassword && newPassword.length < 6) {
      return NextResponse.json({ error: 'Password kam se kam 6 characters ka hona chahiye.' }, { status: 400 });
    }
    const target = await db
      .prepare('SELECT id, email, is_owner FROM users WHERE id = ? AND business_id = ? AND deleted_at IS NULL LIMIT 1')
      .get<{ id: string; email: string; is_owner: number | boolean }>(targetId, auth.user.businessId);
    if (!target) {
      return NextResponse.json({ error: 'User not found.' }, { status: 404 });
    }

    const nextEmail = email || target.email;
    if (nextEmail.toLowerCase() !== target.email.toLowerCase()) {
      const dup = await db
        .prepare('SELECT id FROM users WHERE lower(email) = ? AND id != ? AND deleted_at IS NULL LIMIT 1')
        .get<{ id: string }>(nextEmail.toLowerCase(), targetId);
      if (dup) {
        return NextResponse.json({ error: 'Ye email pehle se dusre account me maujood hai.' }, { status: 409 });
      }
    }

    const pwHash = newPassword ? hashPassword(newPassword) : null;

    if (roleSlug) {
      const role = await db
        .prepare('SELECT id, slug, name FROM roles WHERE business_id = ? AND lower(slug) = ? LIMIT 1')
        .get<{ id: string; slug: string; name: string }>(auth.user.businessId, roleSlug);
      if (!role) {
        return NextResponse.json({ error: 'Selected role was not found.' }, { status: 400 });
      }
      const nextIsOwner = role.slug === 'owner';
      if (Boolean(target.is_owner) && !nextIsOwner) {
        const otherOwners = await db
          .prepare('SELECT COUNT(*) AS cnt FROM users WHERE business_id = ? AND is_owner = 1 AND is_active = 1 AND deleted_at IS NULL AND id != ?')
          .get<{ cnt: number }>(auth.user.businessId, targetId);
        if (Number(otherOwners?.cnt || 0) === 0) {
          return NextResponse.json({ error: 'Kam se kam ek Owner account rehna zaroori hai.' }, { status: 400 });
        }
      }
      if (pwHash) {
        await db
          .prepare("UPDATE users SET name = ?, email = ?, is_owner = ?, password_hash = ?, updated_at = datetime('now') WHERE id = ? AND business_id = ?")
          .run(name, nextEmail, nextIsOwner ? 1 : 0, pwHash, targetId, auth.user.businessId);
      } else {
        await db
          .prepare("UPDATE users SET name = ?, email = ?, is_owner = ?, updated_at = datetime('now') WHERE id = ? AND business_id = ?")
          .run(name, nextEmail, nextIsOwner ? 1 : 0, targetId, auth.user.businessId);
      }
      await db.prepare('DELETE FROM user_roles WHERE user_id = ?').run(targetId);
      await db
        .prepare('INSERT OR IGNORE INTO user_roles (user_id, role_id, branch_id) VALUES (?, ?, ?)')
        .run(targetId, role.id, auth.user.defaultBranchId);
    } else if (pwHash) {
      await db
        .prepare("UPDATE users SET name = ?, email = ?, password_hash = ?, updated_at = datetime('now') WHERE id = ? AND business_id = ?")
        .run(name, nextEmail, pwHash, targetId, auth.user.businessId);
    } else {
      await db
        .prepare("UPDATE users SET name = ?, email = ?, updated_at = datetime('now') WHERE id = ? AND business_id = ?")
        .run(name, nextEmail, targetId, auth.user.businessId);
    }

    await logAudit(db, {
      businessId: auth.user.businessId,
      userId: auth.user.userId,
      userName: auth.user.name,
      action: 'UPDATE_AUTHORIZED_USER',
      entityType: 'user',
      entityId: targetId,
      details: { email: nextEmail, name, roleSlug: roleSlug || undefined, passwordChanged: Boolean(pwHash) },
    });
    return NextResponse.json({ ok: true, id: targetId, name, email: nextEmail });
  }

  if (body.action === 'toggle_user_active') {
    if (!auth.user.isOwner) {
      return NextResponse.json({ error: 'Only the Owner can change user access.' }, { status: 403 });
    }
    const targetId = String(body.targetUserId || '');
    const active = Boolean(body.active);
    if (!targetId) return NextResponse.json({ error: 'targetUserId required' }, { status: 400 });
    if (targetId === auth.user.userId && !active) {
      return NextResponse.json({ error: 'Aap apne hi active account ko pause nahi kar sakte.' }, { status: 400 });
    }
    await db
      .prepare("UPDATE users SET is_active = ?, updated_at = datetime('now') WHERE id = ? AND business_id = ? AND deleted_at IS NULL")
      .run(active ? 1 : 0, targetId, auth.user.businessId);
    if (!active) {
      await db.prepare("UPDATE user_sessions SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL").run(targetId);
    }
    await logAudit(db, {
      businessId: auth.user.businessId,
      userId: auth.user.userId,
      userName: auth.user.name,
      action: active ? 'ACTIVATE_USER' : 'PAUSE_USER',
      entityType: 'user',
      entityId: targetId,
    });
    return NextResponse.json({ ok: true });
  }

  if (body.action === 'remove_authorized_user') {
    if (!auth.user.isOwner) {
      return NextResponse.json({ error: 'Only the Owner can remove authorized accounts.' }, { status: 403 });
    }
    const targetId = String(body.targetUserId || '');
    if (!targetId) return NextResponse.json({ error: 'targetUserId required' }, { status: 400 });
    const target = await db
      .prepare('SELECT id, email, is_owner FROM users WHERE id = ? AND business_id = ? AND deleted_at IS NULL LIMIT 1')
      .get<{ id: string; email: string; is_owner: number | boolean }>(targetId, auth.user.businessId);
    if (!target) return NextResponse.json({ error: 'User not found.' }, { status: 404 });

    if (Boolean(target.is_owner)) {
      const otherOwners = await db
        .prepare('SELECT COUNT(*) AS cnt FROM users WHERE business_id = ? AND is_owner = 1 AND is_active = 1 AND deleted_at IS NULL AND id != ?')
        .get<{ cnt: number }>(auth.user.businessId, targetId);
      if (Number(otherOwners?.cnt || 0) === 0) {
        return NextResponse.json({ error: 'Kam se kam ek Owner account rehna zaroori hai.' }, { status: 400 });
      }
    }

    await db
      .prepare("UPDATE users SET is_active = 0, deleted_at = datetime('now'), updated_at = datetime('now') WHERE id = ? AND business_id = ?")
      .run(targetId, auth.user.businessId);
    await db
      .prepare("UPDATE user_sessions SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL")
      .run(targetId);

    await logAudit(db, {
      businessId: auth.user.businessId,
      userId: auth.user.userId,
      userName: auth.user.name,
      action: 'REMOVE_AUTHORIZED_USER',
      entityType: 'user',
      entityId: targetId,
      details: { email: target.email, removedSelf: targetId === auth.user.userId },
    });
    return NextResponse.json({ ok: true, removedSelf: targetId === auth.user.userId });
  }

  if (body.action === 'create_backup') {
    const authAdmin = await requirePermission('change_settings');
    if (authAdmin.error) return authAdmin.error;
    const snap = await createBackupSnapshot(db, auth.user.workspaceMode, auth.user.businessId, auth.user.userId, auth.user.name, 'manual');
    return NextResponse.json({ ok: true, backup: snap }, { status: 201 });
  }

  if (body.action === 'save_template') {
    if (!auth.user.isOwner && !auth.user.permissions.has('change_settings')) {
      return NextResponse.json({ error: 'Permission denied: change_settings required.' }, { status: 403 });
    }
    await db.prepare('UPDATE message_templates SET title = ?, body = ? WHERE id = ? AND business_id = ?').run(
      String(body.title), String(body.body), String(body.id), auth.user.businessId
    );
    return NextResponse.json({ ok: true });
  }

  if (body.action === 'update_profile') {
    await db.prepare("UPDATE users SET name = ?, mobile = ?, updated_at = datetime('now') WHERE id = ?").run(
      String(body.name || auth.user.name), String(body.mobile || ''), auth.user.userId
    );
    return NextResponse.json({ ok: true });
  }

  if (body.action === 'change_own_password') {
    const newPassword = String(body.newPassword || '');
    if (newPassword.length < 6) {
      return NextResponse.json({ error: 'Password kam se kam 6 characters ka hona chahiye.' }, { status: 400 });
    }
    const pwHash = hashPassword(newPassword);
    await db
      .prepare("UPDATE users SET password_hash = ?, failed_login_attempts = 0, locked_until = NULL, updated_at = datetime('now') WHERE id = ? AND business_id = ?")
      .run(pwHash, auth.user.userId, auth.user.businessId);
    await logAudit(db, {
      businessId: auth.user.businessId,
      userId: auth.user.userId,
      userName: auth.user.name,
      action: 'CHANGE_PASSWORD',
      entityType: 'user',
      entityId: auth.user.userId,
    });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: 'Unknown admin action' }, { status: 400 });
}
