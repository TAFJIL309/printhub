import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { getAsyncDb, parseJsonValue } from '@/lib/db/adapter';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const { id } = await context.params;
  const cleanId = decodeURIComponent(id).trim();
  const db = getAsyncDb(auth.user.workspaceMode);

  let targetSaleId: string | null = null;
  if (UUID_RE.test(cleanId)) {
    const invRow = await db
      .prepare('SELECT sale_id FROM invoices WHERE id = ? AND business_id = ? LIMIT 1')
      .get<{ sale_id: string }>(cleanId, auth.user.businessId);
    targetSaleId = invRow?.sale_id || cleanId;
  }

  const sale = await db
    .prepare(
      `SELECT s.*, c.name AS customer_name, c.mobile AS customer_mobile, c.whatsapp AS customer_whatsapp,
              c.address AS customer_address, c.gstin AS customer_gstin, c.outstanding_paise AS customer_outstanding_paise,
              b.name AS branch_name, b.address AS branch_address, b.mobile AS branch_mobile
       FROM sales s
       JOIN customers c ON c.id = s.customer_id
       JOIN branches b ON b.id = s.branch_id
       WHERE ${targetSaleId ? 's.id = ?' : 's.invoice_number = ?'} AND s.business_id = ? LIMIT 1`
    )
    .get<Record<string, unknown>>(targetSaleId || cleanId, auth.user.businessId);

  if (!sale) return NextResponse.json({ error: 'Invoice not found' }, { status: 404 });

  const [items, payments, business, bank, upi, prefRow] = await Promise.all([
    db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').all(String(sale.id)),
    db
      .prepare(
        `SELECT p.* FROM payments p JOIN payment_allocations pa ON pa.payment_id = p.id
         WHERE pa.target_type = 'sale' AND pa.target_id = ?`
      )
      .all(String(sale.id)),
    db.prepare('SELECT * FROM businesses WHERE id = ?').get(auth.user.businessId),
    db.prepare('SELECT * FROM bank_accounts WHERE business_id = ? AND is_default = 1 LIMIT 1').get(auth.user.businessId),
    db.prepare('SELECT * FROM upi_accounts WHERE business_id = ? AND is_default = 1 LIMIT 1').get(auth.user.businessId),
    db.prepare("SELECT value_json FROM business_settings WHERE business_id = ? AND key = 'invoice_preferences'").get<{ value_json: unknown }>(auth.user.businessId),
  ]);

  return NextResponse.json({
    sale,
    items,
    payments,
    business,
    bank,
    upi,
    preferences: prefRow ? parseJsonValue(prefRow.value_json, {}) : {},
  });
}
