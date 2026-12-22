import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { requireAuth, requirePermission } from '@/lib/auth';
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
    return NextResponse.json({
      roles: roles.map((r) => ({ ...r, permissions: rolePerms.filter((rp) => rp.role_id === r.id).map((rp) => rp.key) })),
      permissions,
      users,
    });
  }

  if (section === 'logs') {
    const logs = await db.prepare('SELECT * FROM audit_logs WHERE business_id = ? ORDER BY created_at DESC LIMIT 120').all(auth.user.businessId);
    return NextResponse.json({ logs });
  }

  if (section === 'backups') {
    const downloadFile = url.searchParams.get('download');
    if (downloadFile) {
      const safe = path.basename(downloadFile);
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

  if (body.action === 'create_backup') {
    const authAdmin = await requirePermission('change_settings');
    if (authAdmin.error) return authAdmin.error;
    const snap = await createBackupSnapshot(db, auth.user.workspaceMode, auth.user.businessId, auth.user.userId, auth.user.name, 'manual');
    return NextResponse.json({ ok: true, backup: snap }, { status: 201 });
  }

  if (body.action === 'save_template') {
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

  return NextResponse.json({ error: 'Unknown admin action' }, { status: 400 });
}
