import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { customerSchema } from '@/lib/validation';
import { toPaise } from '@/lib/format';
import { logAudit } from '@/lib/db/transactions';
import { nextTableCode } from '@/lib/db/sequences';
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
    const code = await nextTableCode(db, {
      table: 'customers',
      column: 'customer_code',
      businessId: auth.user.businessId,
      prefix: 'CUST-',
      startAt: 1,
      pad: 4,
    });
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

export async function PATCH(req: Request) {
  const auth = await requirePermission('access_customer_data');
  if (auth.error) return auth.error;
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const id = String(body.id || '');
    if (!id) return NextResponse.json({ error: 'Customer ID required' }, { status: 400 });
    const db = getAsyncDb(auth.user.workspaceMode);
    const existing = await db
      .prepare('SELECT * FROM customers WHERE id = ? AND business_id = ? AND deleted_at IS NULL LIMIT 1')
      .get<Record<string, unknown>>(id, auth.user.businessId);
    if (!existing) return NextResponse.json({ error: 'Customer not found' }, { status: 404 });

    await db
      .prepare(
        `UPDATE customers
         SET name = ?, mobile = ?, whatsapp = ?, email = ?, address = ?, business_name = ?, gstin = ?, category = ?, credit_limit_paise = ?, notes = ?, updated_at = datetime('now')
         WHERE id = ? AND business_id = ?`
      )
      .run(
        String(body.name ?? existing.name),
        body.mobile !== undefined ? (body.mobile ? String(body.mobile) : null) : existing.mobile,
        body.whatsapp !== undefined ? (body.whatsapp ? String(body.whatsapp) : null) : existing.whatsapp,
        body.email !== undefined ? (body.email ? String(body.email) : null) : existing.email,
        body.address !== undefined ? (body.address ? String(body.address) : null) : existing.address,
        body.businessName !== undefined ? (body.businessName ? String(body.businessName) : null) : existing.business_name,
        body.gstin !== undefined ? (body.gstin ? String(body.gstin) : null) : existing.gstin,
        String(body.category ?? existing.category ?? 'retail'),
        body.creditLimitRupees !== undefined ? toPaise(Number(body.creditLimitRupees)) : Number(existing.credit_limit_paise || 0),
        body.notes !== undefined ? (body.notes ? String(body.notes) : null) : existing.notes,
        id,
        auth.user.businessId
      );
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}

export async function DELETE(req: Request) {
  const auth = await requirePermission('access_customer_data');
  if (auth.error) return auth.error;
  try {
    const id = new URL(req.url).searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'Customer ID required' }, { status: 400 });
    const db = getAsyncDb(auth.user.workspaceMode);
    const cust = await db
      .prepare('SELECT id, is_walkin, name FROM customers WHERE id = ? AND business_id = ? LIMIT 1')
      .get<{ id: string; is_walkin: number | boolean; name: string }>(id, auth.user.businessId);
    if (!cust) return NextResponse.json({ error: 'Customer not found' }, { status: 404 });
    if (Boolean(cust.is_walkin)) {
      return NextResponse.json({ error: 'Default Walk-in Customer delete nahi kar sakte.' }, { status: 400 });
    }

    const [salesRef, ordersRef, quotesRef, returnsRef] = await Promise.all([
      db.prepare('SELECT COUNT(*) AS c FROM sales WHERE business_id = ? AND customer_id = ?').get<{ c: number }>(auth.user.businessId, id),
      db.prepare('SELECT COUNT(*) AS c FROM print_orders WHERE business_id = ? AND customer_id = ?').get<{ c: number }>(auth.user.businessId, id),
      db.prepare('SELECT COUNT(*) AS c FROM quotations WHERE business_id = ? AND customer_id = ?').get<{ c: number }>(auth.user.businessId, id),
      db.prepare('SELECT COUNT(*) AS c FROM sales_returns WHERE business_id = ? AND customer_id = ?').get<{ c: number }>(auth.user.businessId, id),
    ]);
    const salesCount = Number(salesRef?.c || 0);
    const ordersCount = Number(ordersRef?.c || 0);
    const quotesCount = Number(quotesRef?.c || 0);
    const returnsCount = Number(returnsRef?.c || 0);
    const totalRefs = salesCount + ordersCount + quotesCount + returnsCount;

    if (totalRefs > 0) {
      const parts: string[] = [];
      if (salesCount > 0) parts.push(`${salesCount} bill`);
      if (ordersCount > 0) parts.push(`${ordersCount} print order`);
      if (quotesCount > 0) parts.push(`${quotesCount} quotation`);
      if (returnsCount > 0) parts.push(`${returnsCount} return`);
      return NextResponse.json(
        {
          error: `Is customer ke ${parts.join(', ')} hain, isliye delete nahi kar sakte.`,
          refs: { sales: salesCount, printOrders: ordersCount, quotations: quotesCount, returns: returnsCount },
        },
        { status: 409 }
      );
    }

    await db.transaction(async () => {
      await db.prepare('DELETE FROM customers WHERE id = ? AND business_id = ?').run(id, auth.user.businessId);
      await logAudit(db, {
        businessId: auth.user.businessId,
        userId: auth.user.userId,
        userName: auth.user.name,
        action: 'DELETE_CUSTOMER',
        entityType: 'customer',
        entityId: id,
        details: { name: cust.name, mode: 'hard_delete' },
      });
    });
    return NextResponse.json({ ok: true, mode: 'hard_delete' });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}
