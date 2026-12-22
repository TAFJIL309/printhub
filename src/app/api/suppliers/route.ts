import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireAuth, requirePermission } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { supplierSchema } from '@/lib/validation';
import { toPaise } from '@/lib/format';
import { getErrorMessage } from '@/lib/http';

export async function GET(req: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const db = getAsyncDb(auth.user.workspaceMode);
  const id = new URL(req.url).searchParams.get('id');

  if (id) {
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
    const count = Number((await db.prepare('SELECT COUNT(*) AS c FROM suppliers WHERE business_id = ?').get<{ c: number }>(auth.user.businessId))?.c || 0);
    const id = crypto.randomUUID();
    const openPaise = toPaise(d.openingBalanceRupees);
    await db.transaction(async () => {
      await db
        .prepare(
          `INSERT INTO suppliers (id, business_id, supplier_code, name, company_name, mobile, whatsapp, email, address, gstin, bank_details, payment_terms, opening_balance_paise, outstanding_paise, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(id, auth.user.businessId, `SUP-${String(count + 1).padStart(3, '0')}`, d.name, d.companyName || null, d.mobile || null, d.whatsapp || d.mobile || null, d.email || null, d.address || null, d.gstin || null, d.bankDetails || null, d.paymentTerms || null, openPaise, openPaise, d.notes || null);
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
