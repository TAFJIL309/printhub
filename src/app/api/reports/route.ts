import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { getProfitAndLoss } from '@/lib/db/accounting';

export async function GET(req: Request) {
  const auth = await requirePermission('export_reports');
  if (auth.error) return auth.error;
  const db = getAsyncDb(auth.user.workspaceMode);
  const url = new URL(req.url);
  const type = url.searchParams.get('type') || 'sales';
  const from = url.searchParams.get('from') || '';
  const to = url.searchParams.get('to') || '';
  const branchId = url.searchParams.get('branchId') || '';

  const dateCond = (col: string) => (from && to ? `AND date(${col}) BETWEEN date(?) AND date(?)` : '');
  const dateArgs = from && to ? [from, to] : [];
  const brCond = (col = 'branch_id') => (branchId ? `AND ${col} = ?` : '');
  const brArgs = branchId ? [branchId] : [];

  if (type === 'inventory') {
    const rows = await db
      .prepare(
        `SELECT p.sku, p.name, p.unit, p.min_stock, i.qty_on_hand, i.qty_damaged,
                i.avg_cost_paise, (i.qty_on_hand * i.avg_cost_paise) AS value_paise, b.name AS branch_name
         FROM inventory i JOIN products p ON p.id = i.item_id JOIN branches b ON b.id = i.branch_id
         WHERE i.business_id = ? AND i.item_type = 'product' ${brCond('i.branch_id')} ORDER BY value_paise DESC`
      )
      .all(auth.user.businessId, ...brArgs);
    return NextResponse.json({ type, rows });
  }

  if (type === 'gst') {
    const [output, input, salesAll] = await Promise.all([
      db.prepare(`SELECT * FROM tax_records WHERE business_id = ? AND record_type = 'output_sale' ${dateCond('record_date')} ORDER BY record_date DESC`).all(auth.user.businessId, ...dateArgs),
      db.prepare(`SELECT * FROM tax_records WHERE business_id = ? AND record_type = 'input_purchase' ${dateCond('record_date')} ORDER BY record_date DESC`).all(auth.user.businessId, ...dateArgs),
      db
        .prepare(
          `SELECT COUNT(*) AS bills, COALESCE(SUM(taxable_paise), 0) AS taxable, COALESCE(SUM(cgst_paise), 0) AS cgst,
                  COALESCE(SUM(sgst_paise), 0) AS sgst, COALESCE(SUM(igst_paise), 0) AS igst, COALESCE(SUM(tax_paise), 0) AS total_tax
           FROM sales WHERE business_id = ? AND status = 'completed' ${dateCond('sale_date')}`
        )
        .get(auth.user.businessId, ...dateArgs),
    ]);
    return NextResponse.json({ type, output, input, summary: salesAll });
  }

  if (type === 'production') {
    const rows = await db
      .prepare(
        `SELECT po.order_number, c.name AS customer_name, po.service_type, po.dimensions, po.qty,
                po.status, po.priority, po.delivery_date, po.order_amount_paise, e.name AS designer_name
         FROM print_orders po JOIN customers c ON c.id = po.customer_id
         LEFT JOIN employees e ON e.id = po.assigned_designer_id
         WHERE po.business_id = ? ${brCond('po.branch_id')} ORDER BY po.created_at DESC`
      )
      .all(auth.user.businessId, ...brArgs);
    return NextResponse.json({ type, rows });
  }

  if (type === 'financial') {
    const [pnl, expenses] = await Promise.all([
      getProfitAndLoss(db, auth.user.businessId, from || undefined, to || undefined),
      db.prepare(`SELECT * FROM expenses WHERE business_id = ? ${dateCond('expense_date')} ${brCond()} ORDER BY expense_date DESC`).all(auth.user.businessId, ...dateArgs, ...brArgs),
    ]);
    return NextResponse.json({ type, pnl, expenses });
  }

  if (type === 'dues') {
    const [customers, suppliers] = await Promise.all([
      db.prepare('SELECT customer_code, name, mobile, outstanding_paise FROM customers WHERE business_id = ? AND outstanding_paise > 0 ORDER BY outstanding_paise DESC').all(auth.user.businessId),
      db.prepare('SELECT supplier_code, name, mobile, outstanding_paise FROM suppliers WHERE business_id = ? AND outstanding_paise > 0 ORDER BY outstanding_paise DESC').all(auth.user.businessId),
    ]);
    return NextResponse.json({ type, customers, suppliers });
  }

  const rows = await db
    .prepare(
      `SELECT s.invoice_number, s.sale_date, c.name AS customer_name, b.name AS branch_name,
              s.subtotal_paise, s.tax_paise, s.grand_total_paise, s.cogs_paise, s.paid_paise, s.due_paise, s.payment_status
       FROM sales s JOIN customers c ON c.id = s.customer_id JOIN branches b ON b.id = s.branch_id
       WHERE s.business_id = ? AND s.status = 'completed' ${dateCond('s.sale_date')} ${brCond('s.branch_id')}
       ORDER BY s.sale_date DESC`
    )
    .all(auth.user.businessId, ...dateArgs, ...brArgs);
  return NextResponse.json({ type: 'sales', rows });
}
