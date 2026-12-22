import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { customerSchema } from '@/lib/validation';
import { toPaise } from '@/lib/format';
import { getErrorMessage } from '@/lib/http';

export async function GET(req: Request) {
  const auth = await requirePermission('access_customer_data');
  if (auth.error) return auth.error;
  const db = getAsyncDb(auth.user.workspaceMode);
  const url = new URL(req.url);
  const q = (url.searchParams.get('q') || '').trim().toLowerCase();
  const mobile = (url.searchParams.get('mobile') || '').replace(/\D/g, '');

  if (mobile) {
    const match = await db
      .prepare(
        `SELECT * FROM customers WHERE business_id = ? AND deleted_at IS NULL
         AND replace(replace(replace(COALESCE(mobile,''),' ',''),'-',''),'+','') LIKE ? LIMIT 1`
      )
      .get(auth.user.businessId, `%${mobile.slice(-10)}%`);
    return NextResponse.json({ customer: match || null });
  }

  const rows = q
    ? await db
        .prepare(
          `SELECT c.*, (SELECT COUNT(*) FROM sales s WHERE s.customer_id = c.id AND s.status = 'completed') AS bill_count,
                  (SELECT COALESCE(SUM(s.grand_total_paise), 0) FROM sales s WHERE s.customer_id = c.id AND s.status = 'completed') AS total_purchases_paise
           FROM customers c
           WHERE c.business_id = ? AND c.deleted_at IS NULL
           AND (lower(c.name) LIKE ? OR lower(COALESCE(c.mobile,'')) LIKE ? OR lower(c.customer_code) LIKE ?)
           ORDER BY c.is_walkin DESC, c.outstanding_paise DESC, c.name ASC`
        )
        .all(auth.user.businessId, `%${q}%`, `%${q}%`, `%${q}%`)
    : await db
        .prepare(
          `SELECT c.*, (SELECT COUNT(*) FROM sales s WHERE s.customer_id = c.id AND s.status = 'completed') AS bill_count,
                  (SELECT COALESCE(SUM(s.grand_total_paise), 0) FROM sales s WHERE s.customer_id = c.id AND s.status = 'completed') AS total_purchases_paise
           FROM customers c
           WHERE c.business_id = ? AND c.deleted_at IS NULL
           ORDER BY c.is_walkin DESC, c.outstanding_paise DESC, c.name ASC`
        )
        .all(auth.user.businessId);
  return NextResponse.json({ customers: rows });
}

export async function POST(req: Request) {
  const auth = await requirePermission('access_customer_data');
  if (auth.error) return auth.error;
  try {
    const body = await req.json();
    const parsed = customerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid customer' }, { status: 400 });
    }
    const d = parsed.data;
    const db = getAsyncDb(auth.user.workspaceMode);
    const count = Number((await db.prepare('SELECT COUNT(*) AS c FROM customers WHERE business_id = ?').get<{ c: number }>(auth.user.businessId))?.c || 0);
    const code = `CUST-${String(count).padStart(3, '0')}`;
    const id = crypto.randomUUID();
    const openPaise = toPaise(d.openingBalanceRupees);

    await db.transaction(async () => {
      await db
        .prepare(
          `INSERT INTO customers (id, business_id, customer_code, name, mobile, whatsapp, email, address, business_name, gstin, category, credit_limit_paise, opening_balance_paise, outstanding_paise, due_date, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id, auth.user.businessId, code, d.name, d.mobile || null, d.whatsapp || d.mobile || null,
          d.email || null, d.address || null, d.businessName || null, d.gstin || null, d.category,
          toPaise(d.creditLimitRupees), openPaise, openPaise, d.dueDate || null, d.notes || null
        );
      if (openPaise !== 0) {
        await db
          .prepare(
            `INSERT INTO customer_ledger (id, business_id, customer_id, entry_type, description, debit_paise, credit_paise, balance_after_paise, created_by)
             VALUES (?, ?, ?, 'opening', 'Opening Balance', ?, ?, ?, ?)`
          )
          .run(crypto.randomUUID(), auth.user.businessId, id, openPaise > 0 ? openPaise : 0, openPaise < 0 ? Math.abs(openPaise) : 0, openPaise, auth.user.userId);
      }
    });
    const created = await db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
    return NextResponse.json({ ok: true, id, customer: created }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}
