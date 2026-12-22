import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { toPaise, todayISOIST } from '@/lib/format';
import { logAudit } from '@/lib/db/transactions';

export async function GET(req: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const db = getAsyncDb(auth.user.workspaceMode);
  const url = new URL(req.url);
  const date = url.searchParams.get('date') || todayISOIST();
  const branchId = url.searchParams.get('branchId') || auth.user.defaultBranchId || '';

  const [cs, ce, cp, cr, history] = await Promise.all([
    db.prepare(`SELECT COALESCE(SUM(amount_paise), 0) AS t FROM payments WHERE business_id = ? AND direction = 'in' AND method = 'cash' AND date(payment_date) = date(?) ${branchId ? 'AND branch_id = ?' : ''}`).get<{ t: number }>(auth.user.businessId, date, ...(branchId ? [branchId] : [])),
    db.prepare(`SELECT COALESCE(SUM(amount_paise), 0) AS t FROM expenses WHERE business_id = ? AND payment_mode = 'cash' AND date(expense_date) = date(?) ${branchId ? 'AND branch_id = ?' : ''}`).get<{ t: number }>(auth.user.businessId, date, ...(branchId ? [branchId] : [])),
    db.prepare(`SELECT COALESCE(SUM(paid_paise), 0) AS t FROM purchases WHERE business_id = ? AND payment_mode = 'cash' AND date(purchase_date) = date(?) ${branchId ? 'AND branch_id = ?' : ''}`).get<{ t: number }>(auth.user.businessId, date, ...(branchId ? [branchId] : [])),
    db.prepare(`SELECT COALESCE(SUM(total_refund_paise), 0) AS t FROM sales_returns WHERE business_id = ? AND refund_method = 'cash' AND date(return_date) = date(?)`).get<{ t: number }>(auth.user.businessId, date),
    db
      .prepare(
        `SELECT cc.*, b.name AS branch_name FROM cash_closings cc JOIN branches b ON b.id = cc.branch_id
         WHERE cc.business_id = ? ORDER BY cc.closing_date DESC LIMIT 30`
      )
      .all(auth.user.businessId),
  ]);

  return NextResponse.json({
    date,
    branchId,
    summary: {
      cashSalesPaise: Number(cs?.t || 0),
      cashExpensesPaise: Number(ce?.t || 0),
      cashPurchasesPaise: Number(cp?.t || 0),
      cashRefundsPaise: Number(cr?.t || 0),
    },
    history,
  });
}

export async function POST(req: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const body = (await req.json()) as Record<string, unknown>;
  const db = getAsyncDb(auth.user.workspaceMode);

  if (body.action === 'reopen' && body.id) {
    if (!auth.user.isOwner && !auth.user.permissions.has('change_settings')) {
      return NextResponse.json({ error: 'Owner approval required to reopen a closed day.' }, { status: 403 });
    }
    await db.prepare("UPDATE cash_closings SET status = 'reopened' WHERE id = ? AND business_id = ?").run(String(body.id), auth.user.businessId);
    await logAudit(db, { businessId: auth.user.businessId, userId: auth.user.userId, userName: auth.user.name, action: 'REOPEN_CASH_CLOSING', entityType: 'cash_closing', entityId: String(body.id), details: { reason: body.reason || 'Authorized reopen' } });
    return NextResponse.json({ ok: true });
  }

  const branchId = String(body.branchId || auth.user.defaultBranchId);
  const closingDate = String(body.closingDate || todayISOIST());
  const opening = toPaise(Number(body.openingCashRupees || 0));
  const cashSales = toPaise(Number(body.cashSalesRupees || 0));
  const dueCollected = toPaise(Number(body.dueCollectedRupees || 0));
  const cashPurchases = toPaise(Number(body.cashPurchasesRupees || 0));
  const supplierPayments = toPaise(Number(body.supplierPaymentsRupees || 0));
  const cashExpenses = toPaise(Number(body.cashExpensesRupees || 0));
  const cashRefunds = toPaise(Number(body.cashRefundsRupees || 0));
  const withdrawals = toPaise(Number(body.withdrawalsRupees || 0));
  const deposits = toPaise(Number(body.depositsRupees || 0));
  const actualCounted = toPaise(Number(body.actualCountedRupees || 0));

  const expected = opening + cashSales + dueCollected - cashPurchases - supplierPayments - cashExpenses - cashRefunds - withdrawals + deposits;
  const variance = actualCounted - expected;
  const id = crypto.randomUUID();

  await db
    .prepare(
      `INSERT INTO cash_closings (id, business_id, branch_id, closing_date, opening_cash_paise, cash_sales_paise, due_collected_paise, cash_purchases_paise, supplier_payments_paise, cash_expenses_paise, cash_refunds_paise, withdrawals_paise, deposits_paise, expected_closing_paise, actual_counted_paise, variance_paise, status, notes, closed_by, approved_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'closed', ?, ?, ?)
       ON CONFLICT(branch_id, closing_date) DO UPDATE SET
         opening_cash_paise = excluded.opening_cash_paise, cash_sales_paise = excluded.cash_sales_paise,
         expected_closing_paise = excluded.expected_closing_paise, actual_counted_paise = excluded.actual_counted_paise,
         variance_paise = excluded.variance_paise, status = 'closed', notes = excluded.notes`
    )
    .run(id, auth.user.businessId, branchId, closingDate, opening, cashSales, dueCollected, cashPurchases, supplierPayments, cashExpenses, cashRefunds, withdrawals, deposits, expected, actualCounted, variance, String(body.notes || ''), auth.user.userId, auth.user.userId);

  await logAudit(db, { businessId: auth.user.businessId, userId: auth.user.userId, userName: auth.user.name, action: 'CLOSE_CASH_DAY', entityType: 'cash_closing', entityId: id, details: { closingDate, expected, actualCounted, variance } });
  return NextResponse.json({ ok: true, id, expectedClosingPaise: expected, variancePaise: variance }, { status: 201 });
}
