import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/auth';
import { getDbDir } from '@/lib/db';
import { getAsyncDb } from '@/lib/db/adapter';
import { createBackupSnapshot, logAudit } from '@/lib/db/transactions';
import { getErrorMessage } from '@/lib/http';

/**
 * Non-destructive restore order:
 * `businesses`, `branches`, `users`, `roles`, `user_roles`, `role_permissions`,
 * `user_sessions`, `audit_logs`, and `backup_history` are NEVER deleted so
 * PostgreSQL ON DELETE CASCADE can never wipe owner logins, roles, or history.
 */
const INSERT_ORDER = [
  'warehouses', 'customers', 'suppliers', 'product_categories', 'products',
  'raw_materials', 'services', 'service_rates', 'inventory', 'stock_movements',
  'accounts', 'bank_accounts', 'upi_accounts', 'machines', 'machine_maintenance',
  'employees', 'attendance', 'salary_payments', 'sales', 'sale_items', 'invoices',
  'sales_returns', 'return_items', 'quotations', 'quotation_items', 'purchases',
  'purchase_items', 'print_orders', 'production_jobs', 'payments',
  'payment_allocations', 'expenses', 'journal_entries', 'journal_lines',
  'cash_closings', 'tax_records', 'message_templates', 'business_settings',
  'customer_ledger', 'supplier_ledger',
] as const;

const DELETE_ORDER = [...INSERT_ORDER].reverse();
const RESTORE_WHITELIST = new Set<string>(INSERT_ORDER);

// Child tables without a direct business_id column -> scoped delete via parent table
const CHILD_DELETE_SQL: Record<string, string> = {
  service_rates: 'DELETE FROM service_rates WHERE service_id IN (SELECT id FROM services WHERE business_id = ?)',
  sale_items: 'DELETE FROM sale_items WHERE sale_id IN (SELECT id FROM sales WHERE business_id = ?)',
  return_items: 'DELETE FROM return_items WHERE return_id IN (SELECT id FROM sales_returns WHERE business_id = ?)',
  quotation_items: 'DELETE FROM quotation_items WHERE quotation_id IN (SELECT id FROM quotations WHERE business_id = ?)',
  purchase_items: 'DELETE FROM purchase_items WHERE purchase_id IN (SELECT id FROM purchases WHERE business_id = ?)',
  payment_allocations: 'DELETE FROM payment_allocations WHERE payment_id IN (SELECT id FROM payments WHERE business_id = ?)',
  journal_lines: 'DELETE FROM journal_lines WHERE journal_entry_id IN (SELECT id FROM journal_entries WHERE business_id = ?)',
};

const USER_REF_COLS = new Set([
  'created_by', 'user_id', 'approved_by', 'assigned_designer_id',
  'assigned_operator_id', 'operator_id', 'closed_by',
]);

function serializeCell(val: unknown): unknown {
  if (val === undefined) return null;
  if (val !== null && typeof val === 'object') return JSON.stringify(val);
  return val;
}

export async function POST(req: Request) {
  const auth = await requirePermission('change_settings');
  if (auth.error) return auth.error;
  if (!auth.user.isOwner) {
    return NextResponse.json({ error: 'Only the Owner can restore backups.' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as { fileName?: string; confirm?: boolean };
    if (!body.confirm || !body.fileName) {
      return NextResponse.json({ error: 'Confirmation and backup fileName are required.' }, { status: 400 });
    }
    const safeName = path.basename(body.fileName);
    if (!safeName.endsWith('.json')) {
      return NextResponse.json({ error: 'Invalid backup file format.' }, { status: 400 });
    }
    const fp = path.join(getDbDir(), 'backups', safeName);
    if (!fs.existsSync(fp)) return NextResponse.json({ error: 'Backup file not found.' }, { status: 404 });

    const parsed = JSON.parse(fs.readFileSync(fp, 'utf8')) as {
      tables?: Record<string, Array<Record<string, unknown>>>;
    };
    if (!parsed || typeof parsed !== 'object' || !parsed.tables || typeof parsed.tables !== 'object') {
      return NextResponse.json({ error: 'Corrupt backup snapshot: missing tables payload.' }, { status: 400 });
    }
    const tables = parsed.tables;

    const db = getAsyncDb(auth.user.workspaceMode);
    const bizId = auth.user.businessId;

    // Always create a fresh safety snapshot before restoring
    await createBackupSnapshot(db, auth.user.workspaceMode, bizId, auth.user.userId, auth.user.name, 'pre_restore');

    const liveUsers = await db
      .prepare('SELECT id FROM users WHERE business_id = ?')
      .all<{ id: string }>(bizId);
    const validUserIds = new Set(liveUsers.map((u) => u.id));

    await db.transaction(async () => {
      if (db.dialect === 'sqlite') {
        await db.exec('PRAGMA foreign_keys = OFF');
      }

      // 1. Non-destructively update business profile if present in backup
      const bizRows = tables.businesses;
      if (Array.isArray(bizRows) && bizRows.length > 0) {
        const b = bizRows[0];
        await db
          .prepare(
            `UPDATE businesses
             SET name = ?, tagline = ?, mobile = ?, email = ?, address = ?, gstin = ?, gst_enabled = ?, updated_at = datetime('now')
             WHERE id = ?`
          )
          .run(
            String(b.name || 'PRINT HUB'),
            String(b.tagline || 'All Types of Printing Solutions'),
            String(b.mobile || ''),
            String(b.email || ''),
            String(b.address || ''),
            b.gstin ? String(b.gstin) : null,
            b.gst_enabled ? 1 : 0,
            bizId
          );
      }

      // 2. Upsert branches (never DELETE branches so users.default_branch_id FK stays intact)
      const branchRows = tables.branches;
      if (Array.isArray(branchRows)) {
        for (const br of branchRows) {
          if (!br?.id) continue;
          const existingBr = await db
            .prepare('SELECT id FROM branches WHERE id = ? AND business_id = ?')
            .get<{ id: string }>(String(br.id), bizId);
          if (existingBr) {
            await db
              .prepare(
                `UPDATE branches SET name = ?, address = ?, city = ?, state = ?, pincode = ?, mobile = ?, email = ?, invoice_prefix = ? WHERE id = ? AND business_id = ?`
              )
              .run(
                String(br.name || 'PRINT HUB – Barhi'),
                String(br.address || ''),
                String(br.city || 'Barhi'),
                String(br.state || 'Jharkhand'),
                String(br.pincode || '825405'),
                String(br.mobile || ''),
                String(br.email || ''),
                String(br.invoice_prefix || 'PH'),
                String(br.id),
                bizId
              );
          } else {
            const cols = Object.keys(br);
            const placeholders = cols.map(() => '?').join(', ');
            await db
              .prepare(`INSERT OR IGNORE INTO branches (${cols.join(', ')}) VALUES (${placeholders})`)
              .run(...cols.map((c) => (c === 'business_id' ? bizId : serializeCell(br[c]))));
          }
        }
      }

      // 3. Clear ONLY business-scoped data tables bottom-up (children before parents)
      for (const tbl of DELETE_ORDER) {
        if (tbl === 'service_rates') {
          if (Array.isArray(tables.services) || Array.isArray(tables.service_rates)) {
            await db.prepare(CHILD_DELETE_SQL.service_rates).run(bizId);
          }
          continue;
        }
        if (!Array.isArray(tables[tbl])) continue;
        const childSql = CHILD_DELETE_SQL[tbl];
        if (childSql) {
          await db.prepare(childSql).run(bizId);
        } else {
          await db.prepare(`DELETE FROM ${tbl} WHERE business_id = ?`).run(bizId);
        }
      }

      // 4. Re-insert business data top-down (parents before children)
      for (const tbl of INSERT_ORDER) {
        const rows = tables[tbl];
        if (!RESTORE_WHITELIST.has(tbl) || !Array.isArray(rows) || rows.length === 0) continue;
        const cols = Object.keys(rows[0]).filter(
          (c) => !(tbl === 'sale_items' && db.dialect === 'postgres' && c === 'metadata_json')
        );
        const mappedCols = cols.map((c) =>
          tbl === 'sale_items' && db.dialect === 'postgres' && c === 'metadata_json' ? 'metadata' : c
        );
        const placeholders = cols.map(() => '?').join(', ');
        const stmt = db.prepare(`INSERT INTO ${tbl} (${mappedCols.join(', ')}) VALUES (${placeholders})`);
        for (const r of rows) {
          await stmt.run(
            ...cols.map((c) => {
              if (c === 'business_id') return bizId;
              if (USER_REF_COLS.has(c) && r[c] && !validUserIds.has(String(r[c]))) return null;
              return serializeCell(r[c]);
            })
          );
        }
      }

      // 5. Backfill default service_rates if restoring an older v1 snapshot lacking service_rates
      if (!Array.isArray(tables.service_rates) && Array.isArray(tables.services)) {
        for (const s of tables.services) {
          if (!s?.id) continue;
          await db
            .prepare(
              `INSERT INTO service_rates (id, service_id, label, rate_paise, min_qty, is_default)
               VALUES (?, ?, 'Standard Rate', ?, 1, 1)`
            )
            .run(crypto.randomUUID(), String(s.id), Number(s.selling_price_paise || 0));
        }
      }

      if (db.dialect === 'sqlite') {
        await db.exec('PRAGMA foreign_keys = ON');
      }
    });

    await db
      .prepare(
        "INSERT INTO backup_history (id, business_id, backup_type, file_name, status, created_by) VALUES (?, ?, 'manual', ?, 'restored', ?)"
      )
      .run(crypto.randomUUID(), bizId, safeName, auth.user.userId);

    await logAudit(db, {
      businessId: bizId,
      userId: auth.user.userId,
      userName: auth.user.name,
      action: 'BACKUP_RESTORED',
      entityType: 'backup',
      details: { fileName: safeName },
    });
    return NextResponse.json({ ok: true, restored: safeName });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}
