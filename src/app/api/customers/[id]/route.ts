import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { isUuid } from '@/lib/http';

export async function GET(_req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission('access_customer_data');
  if (auth.error) return auth.error;
  const { id } = await context.params;
  if (!isUuid(id)) return NextResponse.json({ error: 'Customer not found' }, { status: 404 });
  const db = getAsyncDb(auth.user.workspaceMode);

  const customer = await db.prepare('SELECT * FROM customers WHERE id = ? AND business_id = ?').get(id, auth.user.businessId);
  if (!customer) return NextResponse.json({ error: 'Customer not found' }, { status: 404 });

  const [ledger, invoices, orders, payments, returns, files] = await Promise.all([
    db.prepare('SELECT * FROM customer_ledger WHERE customer_id = ? ORDER BY entry_date DESC, created_at DESC').all(id),
    db.prepare('SELECT * FROM sales WHERE customer_id = ? ORDER BY sale_date DESC LIMIT 50').all(id),
    db.prepare('SELECT * FROM print_orders WHERE customer_id = ? ORDER BY created_at DESC LIMIT 30').all(id),
    db.prepare("SELECT * FROM payments WHERE party_type = 'customer' AND party_id = ? ORDER BY payment_date DESC LIMIT 30").all(id),
    db.prepare('SELECT * FROM sales_returns WHERE customer_id = ? ORDER BY return_date DESC LIMIT 20').all(id),
    db.prepare('SELECT * FROM design_files WHERE customer_id = ? ORDER BY created_at DESC LIMIT 20').all(id),
  ]);

  return NextResponse.json({ customer, ledger, invoices, orders, payments, returns, files });
}
