import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireAuth, requirePermission } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { purchaseSchema } from '@/lib/validation';
import { receivePurchaseAtomic } from '@/lib/db/transactions';
import { toPaise, todayISOIST } from '@/lib/format';
import { getErrorMessage } from '@/lib/http';

export async function GET() {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const db = getAsyncDb(auth.user.workspaceMode);
  const [purchases, purchaseOrders, returns] = await Promise.all([
    db
      .prepare(
        `SELECT p.*, s.name AS supplier_name, b.name AS branch_name
         FROM purchases p JOIN suppliers s ON s.id = p.supplier_id JOIN branches b ON b.id = p.branch_id
         WHERE p.business_id = ? ORDER BY p.purchase_date DESC, p.created_at DESC LIMIT 100`
      )
      .all(auth.user.businessId),
    db
      .prepare(
        `SELECT po.*, s.name AS supplier_name, b.name AS branch_name
         FROM purchase_orders po JOIN suppliers s ON s.id = po.supplier_id JOIN branches b ON b.id = po.branch_id
         WHERE po.business_id = ? ORDER BY po.created_at DESC LIMIT 50`
      )
      .all(auth.user.businessId),
    db
      .prepare(
        `SELECT pr.*, s.name AS supplier_name, p.invoice_number
         FROM purchase_returns pr JOIN suppliers s ON s.id = pr.supplier_id JOIN purchases p ON p.id = pr.purchase_id
         WHERE pr.business_id = ? ORDER BY pr.created_at DESC LIMIT 50`
      )
      .all(auth.user.businessId),
  ]);
  return NextResponse.json({ purchases, purchaseOrders, returns });
}

export async function POST(req: Request) {
  const auth = await requirePermission('manage_inventory');
  if (auth.error) return auth.error;
  try {
    const body = await req.json();
    const db = getAsyncDb(auth.user.workspaceMode);

    if (body.kind === 'po') {
      const count = Number((await db.prepare('SELECT COUNT(*) AS c FROM purchase_orders WHERE business_id = ?').get<{ c: number }>(auth.user.businessId))?.c || 0);
      const id = crypto.randomUUID();
      const poNumber = `PO-${String(count + 1).padStart(4, '0')}`;
      await db
        .prepare(
          `INSERT INTO purchase_orders (id, business_id, branch_id, supplier_id, po_number, order_date, expected_date, total_paise, status, notes, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?, ?)`
        )
        .run(id, auth.user.businessId, body.branchId, body.supplierId, poNumber, todayISOIST(), body.expectedDate || null, toPaise(Number(body.totalRupees || 0)), body.notes || null, auth.user.userId);
      return NextResponse.json({ ok: true, id, poNumber }, { status: 201 });
    }

    if (body.kind === 'return') {
      const count = Number((await db.prepare('SELECT COUNT(*) AS c FROM purchase_returns WHERE business_id = ?').get<{ c: number }>(auth.user.businessId))?.c || 0);
      const pur = await db
        .prepare('SELECT * FROM purchases WHERE id = ? AND business_id = ?')
        .get<Record<string, unknown>>(body.purchaseId, auth.user.businessId);
      if (!pur) return NextResponse.json({ error: 'Purchase not found' }, { status: 404 });
      const amtPaise = toPaise(Number(body.totalRupees || 0));
      const id = crypto.randomUUID();
      const returnNumber = `PRET-${String(count + 1).padStart(4, '0')}`;
      await db.transaction(async () => {
        await db
          .prepare(
            `INSERT INTO purchase_returns (id, business_id, purchase_id, supplier_id, return_number, total_paise, reason, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(id, auth.user.businessId, body.purchaseId, String(pur.supplier_id), returnNumber, amtPaise, String(body.reason || 'Damaged / Returned'), auth.user.userId);
        await db
          .prepare('UPDATE suppliers SET outstanding_paise = MAX(0, outstanding_paise - ?) WHERE id = ?')
          .run(amtPaise, String(pur.supplier_id));
      });
      return NextResponse.json({ ok: true, id, returnNumber }, { status: 201 });
    }

    const parsed = purchaseSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid purchase' }, { status: 400 });
    const result = await receivePurchaseAtomic(db, {
      ...parsed.data,
      businessId: auth.user.businessId,
      userId: auth.user.userId,
      userName: auth.user.name,
    });
    return NextResponse.json({ ok: true, ...result }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}
