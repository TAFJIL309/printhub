import { NextResponse } from 'next/server';
import { requireAuth, requirePermission } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { postJournalEntry } from '@/lib/db/accounting';
import { logAudit } from '@/lib/db/transactions';

export async function GET(req: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const db = getAsyncDb(auth.user.workspaceMode);
  const url = new URL(req.url);
  const q = (url.searchParams.get('q') || '').trim().toLowerCase();
  const status = url.searchParams.get('status') || '';
  const branchId = url.searchParams.get('branchId') || '';

  const conds = ['s.business_id = ?'];
  const args: string[] = [auth.user.businessId];
  if (status) { conds.push('s.payment_status = ?'); args.push(status); }
  if (branchId) { conds.push('s.branch_id = ?'); args.push(branchId); }
  if (q) {
    conds.push('(lower(s.invoice_number) LIKE ? OR lower(c.name) LIKE ? OR lower(COALESCE(c.mobile,\'\')) LIKE ?)');
    args.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }

  const rows = await db
    .prepare(
      `SELECT s.*, c.name AS customer_name, c.mobile AS customer_mobile, b.name AS branch_name,
              (SELECT COUNT(*) FROM sale_items si WHERE si.sale_id = s.id) AS item_count
       FROM sales s
       JOIN customers c ON c.id = s.customer_id
       JOIN branches b ON b.id = s.branch_id
       WHERE ${conds.join(' AND ')}
       ORDER BY s.sale_date DESC LIMIT 200`
    )
    .all(...args);
  return NextResponse.json({ invoices: rows });
}

export async function DELETE(req: Request) {
  const auth = await requirePermission('cancel_bills');
  if (auth.error) return auth.error;
  const body = (await req.json().catch(() => ({}))) as { saleId?: string; reason?: string };
  if (!body.saleId || !body.reason) {
    return NextResponse.json({ error: 'saleId and cancellation reason are required.' }, { status: 400 });
  }
  const db = getAsyncDb(auth.user.workspaceMode);
  const sale = await db
    .prepare('SELECT * FROM sales WHERE id = ? AND business_id = ?')
    .get<Record<string, unknown>>(body.saleId, auth.user.businessId);
  if (!sale) return NextResponse.json({ error: 'Invoice not found' }, { status: 404 });
  if (sale.status === 'cancelled') return NextResponse.json({ error: 'Already cancelled' }, { status: 400 });

  await db.transaction(async () => {
    await db.prepare("UPDATE sales SET status = 'cancelled', cancel_reason = ? WHERE id = ?").run(body.reason, body.saleId);

    const items = await db
      .prepare("SELECT * FROM sale_items WHERE sale_id = ? AND item_type = 'product'")
      .all<Record<string, unknown>>(body.saleId);
    for (const it of items) {
      if (it.item_id) {
        await db
          .prepare("UPDATE inventory SET qty_on_hand = qty_on_hand + ? WHERE branch_id = ? AND item_type = 'product' AND item_id = ?")
          .run(Number(it.qty), String(sale.branch_id), String(it.item_id));
      }
    }
    if (Number(sale.due_paise) > 0) {
      await db
        .prepare('UPDATE customers SET outstanding_paise = MAX(0, outstanding_paise - ?) WHERE id = ?')
        .run(Number(sale.due_paise), String(sale.customer_id));
    }
    const revAmt = Number(sale.grand_total_paise) - Number(sale.tax_paise);
    await postJournalEntry(db, {
      businessId: auth.user.businessId,
      branchId: String(sale.branch_id),
      referenceType: 'sale_cancel',
      referenceId: body.saleId,
      isReversal: true,
      narration: `Cancel Invoice ${sale.invoice_number}: ${body.reason}`,
      createdBy: auth.user.userId,
      lines: [
        { accountCode: '4010', debitPaise: revAmt },
        ...(Number(sale.tax_paise) > 0 ? [{ accountCode: '2100', debitPaise: Number(sale.tax_paise) }] : []),
        { accountCode: '1100', creditPaise: Number(sale.grand_total_paise) },
      ],
    });
    await logAudit(db, {
      businessId: auth.user.businessId,
      userId: auth.user.userId,
      userName: auth.user.name,
      action: 'CANCEL_INVOICE',
      entityType: 'sale',
      entityId: body.saleId,
      details: { invoiceNumber: sale.invoice_number, reason: body.reason },
    });
  });

  return NextResponse.json({ ok: true });
}
