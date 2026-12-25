import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireAuth, requirePermission } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { supplierSchema } from '@/lib/validation';
import { toPaise } from '@/lib/format';
import { logAudit } from '@/lib/db/transactions';
import { nextTableCode } from '@/lib/db/sequences';
import { getErrorMessage, isUuid } from '@/lib/http';

export async function GET(req: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const db = getAsyncDb(auth.user.workspaceMode);
  const id = new URL(req.url).searchParams.get('id');

  if (id) {
    if (!isUuid(id)) return NextResponse.json({ error: 'Supplier not found' }, { status: 404 });
    const supplier = await db.prepare('SELECT * FROM suppliers WHERE id = ? AND business_id = ?').get(id, auth.user.businessId);
    if (!supplier) return NextResponse.json({ error: 'Supplier not found' }, { status: 404 });
    const [ledger, purchases] = await Promise.all([
      db.prepare('SELECT * FROM supplier_ledger WHERE supplier_id = ? ORDER BY entry_date DESC').all(id),
      db.prepare('SELECT * FROM purchases WHERE supplier_id = ? ORDER BY purchase_date DESC').all(id),
    ]);
    return NextResponse.json({ supplier, ledger, purchases });
  }

  const rows = await db
    .prepare(
      `SELECT s.*, (SELECT COALESCE(SUM(p.total_paise), 0) FROM purchases p WHERE p.supplier_id = s.id) AS total_purchases_paise,
              (SELECT COALESCE(SUM(py.amount_paise), 0) FROM payments py WHERE py.party_type = 'supplier' AND py.party_id = s.id) AS total_paid_paise
       FROM suppliers s WHERE s.business_id = ? AND s.deleted_at IS NULL ORDER BY s.outstanding_paise DESC, s.name ASC`
    )
    .all(auth.user.businessId);
  return NextResponse.json({ suppliers: rows });
}

export async function POST(req: Request) {
  const auth = await requirePermission('manage_inventory');
  if (auth.error) return auth.error;
  try {
    const body = await req.json();
    const parsed = supplierSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid supplier' }, { status: 400 });
    const d = parsed.data;
    const db = getAsyncDb(auth.user.workspaceMode);
    const supCode = await nextTableCode(db, {
      table: 'suppliers',
      column: 'supplier_code',
      businessId: auth.user.businessId,
      prefix: 'SUP-',
      startAt: 1,
      pad: 3,
    });
    const id = crypto.randomUUID();
    const openPaise = toPaise(d.openingBalanceRupees);
    await db.transaction(async () => {
      await db
        .prepare(
          `INSERT INTO suppliers (id, business_id, supplier_code, name, company_name, mobile, whatsapp, email, address, gstin, bank_details, payment_terms, opening_balance_paise, outstanding_paise, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(id, auth.user.businessId, supCode, d.name, d.companyName || null, d.mobile || null, d.whatsapp || d.mobile || null, d.email || null, d.address || null, d.gstin || null, d.bankDetails || null, d.paymentTerms || null, openPaise, openPaise, d.notes || null);
      if (openPaise !== 0) {
        await db
          .prepare("INSERT INTO supplier_ledger (id, business_id, supplier_id, entry_type, description, credit_paise, balance_after_paise, created_by) VALUES (?, ?, ?, 'opening', 'Opening Balance', ?, ?, ?)")
          .run(crypto.randomUUID(), auth.user.businessId, id, openPaise, openPaise, auth.user.userId);
      }
    });
    return NextResponse.json({ ok: true, id }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}

export async function PATCH(req: Request) {
  const auth = await requirePermission('manage_inventory');
  if (auth.error) return auth.error;
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const id = String(body.id || '');
    if (!id) return NextResponse.json({ error: 'Supplier ID required' }, { status: 400 });
    if (!isUuid(id)) return NextResponse.json({ error: 'Supplier not found' }, { status: 404 });
    const db = getAsyncDb(auth.user.workspaceMode);
    const old = await db
      .prepare('SELECT * FROM suppliers WHERE id = ? AND business_id = ? AND deleted_at IS NULL LIMIT 1')
      .get<Record<string, unknown>>(id, auth.user.businessId);
    if (!old) return NextResponse.json({ error: 'Supplier not found' }, { status: 404 });
    await db
      .prepare(
        `UPDATE suppliers
         SET name = ?, company_name = ?, mobile = ?, whatsapp = ?, address = ?, gstin = ?, bank_details = ?, notes = ?, updated_at = datetime('now')
         WHERE id = ? AND business_id = ?`
      )
      .run(
        String(body.name ?? old.name),
        body.companyName !== undefined ? (body.companyName ? String(body.companyName) : null) : old.company_name,
        body.mobile !== undefined ? (body.mobile ? String(body.mobile) : null) : old.mobile,
        body.mobile !== undefined ? (body.mobile ? String(body.mobile) : null) : old.whatsapp,
        body.address !== undefined ? (body.address ? String(body.address) : null) : old.address,
        body.gstin !== undefined ? (body.gstin ? String(body.gstin) : null) : old.gstin,
        body.bankDetails !== undefined ? (body.bankDetails ? String(body.bankDetails) : null) : old.bank_details,
        body.notes !== undefined ? (body.notes ? String(body.notes) : null) : old.notes,
        id,
        auth.user.businessId
      );
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}

export async function DELETE(req: Request) {
  const auth = await requirePermission('manage_inventory');
  if (auth.error) return auth.error;
  try {
    const id = new URL(req.url).searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'Supplier ID required' }, { status: 400 });
    if (!isUuid(id)) return NextResponse.json({ error: 'Supplier not found' }, { status: 404 });
    const db = getAsyncDb(auth.user.workspaceMode);
    const sup = await db
      .prepare('SELECT id, name FROM suppliers WHERE id = ? AND business_id = ? LIMIT 1')
      .get<{ id: string; name: string }>(id, auth.user.businessId);
    if (!sup) return NextResponse.json({ error: 'Supplier not found' }, { status: 404 });

    const [purchRef, poRef, retRef] = await Promise.all([
      db.prepare('SELECT COUNT(*) AS c FROM purchases WHERE business_id = ? AND supplier_id = ?').get<{ c: number }>(auth.user.businessId, id),
      db.prepare('SELECT COUNT(*) AS c FROM purchase_orders WHERE business_id = ? AND supplier_id = ?').get<{ c: number }>(auth.user.businessId, id),
      db.prepare('SELECT COUNT(*) AS c FROM purchase_returns WHERE business_id = ? AND supplier_id = ?').get<{ c: number }>(auth.user.businessId, id),
    ]);
    const purchCount = Number(purchRef?.c || 0);
    const poCount = Number(poRef?.c || 0);
    const retCount = Number(retRef?.c || 0);
    const totalRefs = purchCount + poCount + retCount;

    if (totalRefs > 0) {
      const parts: string[] = [];
      if (purchCount > 0) parts.push(`${purchCount} purchase bill`);
      if (poCount > 0) parts.push(`${poCount} purchase order`);
      if (retCount > 0) parts.push(`${retCount} return`);
      return NextResponse.json(
        {
          error: `Is supplier ke ${parts.join(', ')} hain, isliye delete nahi kar sakte.`,
          refs: { purchases: purchCount, purchaseOrders: poCount, returns: retCount },
        },
        { status: 409 }
      );
    }

    await db.transaction(async () => {
      await db.prepare('DELETE FROM suppliers WHERE id = ? AND business_id = ?').run(id, auth.user.businessId);
      await logAudit(db, {
        businessId: auth.user.businessId,
        userId: auth.user.userId,
        userName: auth.user.name,
        action: 'DELETE_SUPPLIER',
        entityType: 'supplier',
        entityId: id,
        details: { name: sup.name, mode: 'hard_delete' },
      });
    });
    return NextResponse.json({ ok: true, mode: 'hard_delete' });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}
