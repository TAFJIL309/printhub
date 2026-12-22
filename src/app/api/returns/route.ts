import { NextResponse } from 'next/server';
import { requireAuth, requirePermission } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { processSalesReturnAtomic } from '@/lib/db/transactions';
import { getErrorMessage } from '@/lib/http';

export async function GET() {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const db = getAsyncDb(auth.user.workspaceMode);
  const returns = await db
    .prepare(
      `SELECT sr.*, s.invoice_number, c.name AS customer_name
       FROM sales_returns sr JOIN sales s ON s.id = sr.sale_id JOIN customers c ON c.id = sr.customer_id
       WHERE sr.business_id = ? ORDER BY sr.return_date DESC`
    )
    .all(auth.user.businessId);
  return NextResponse.json({ returns });
}

export async function POST(req: Request) {
  const auth = await requirePermission('edit_bills');
  if (auth.error) return auth.error;
  try {
    const body = (await req.json()) as {
      saleId: string;
      reason: string;
      refundMethod: string;
      items: Array<{ saleItemId: string; qty: number; isDamaged: boolean }>;
    };
    const db = getAsyncDb(auth.user.workspaceMode);
    const result = await processSalesReturnAtomic(db, {
      ...body,
      businessId: auth.user.businessId,
      userId: auth.user.userId,
      userName: auth.user.name,
    });
    return NextResponse.json({ ok: true, ...result }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}
