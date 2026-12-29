import { NextResponse } from 'next/server';
import { requireAuth, requirePermission } from '@/lib/auth';
import { getAsyncDb, parseJsonValue } from '@/lib/db/adapter';
import { updateSaleAtomic } from '@/lib/db/transactions';
import { editSaleSchema } from '@/lib/validation';
import { getErrorMessage } from '@/lib/http';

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

  const [items, payments, business, bank, upi, prefRow, advAdjustRow] = await Promise.all([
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
    db
      .prepare(
        "SELECT COALESCE(SUM(credit_paise), 0) AS adv_paise FROM customer_ledger WHERE business_id = ? AND reference_type = 'advance_adjust' AND reference_id = ?"
      )
      .get<{ adv_paise: number }>(auth.user.businessId, String(sale.id)),
  ]);

  return NextResponse.json({
    sale,
    items,
    payments,
    business,
    bank,
    upi,
    advanceAdjustedPaise: Math.max(0, Number(advAdjustRow?.adv_paise || 0)),
    preferences: prefRow ? parseJsonValue(prefRow.value_json, {}) : {},
  });
}

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission('edit_bills');
  if (auth.error) return auth.error;
  const { id } = await context.params;
  const cleanId = decodeURIComponent(id).trim();
  const db = getAsyncDb(auth.user.workspaceMode);

  let saleId = cleanId;
  if (UUID_RE.test(cleanId)) {
    const invRow = await db
      .prepare('SELECT sale_id FROM invoices WHERE id = ? AND business_id = ? LIMIT 1')
      .get<{ sale_id: string }>(cleanId, auth.user.businessId);
    if (invRow?.sale_id) saleId = invRow.sale_id;
  } else {
    const byNum = await db
      .prepare('SELECT id FROM sales WHERE invoice_number = ? AND business_id = ? LIMIT 1')
      .get<{ id: string }>(cleanId, auth.user.businessId);
    if (byNum?.id) saleId = byNum.id;
  }

  try {
    const body = await req.json();
    const parsed = editSaleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid invoice edit payload' },
        { status: 400 }
      );
    }

    const result = await updateSaleAtomic(db, {
      saleId,
      businessId: auth.user.businessId,
      userId: auth.user.userId,
      userName: auth.user.name,
      ...parsed.data,
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}
