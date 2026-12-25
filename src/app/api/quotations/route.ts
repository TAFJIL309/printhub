import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { quotationSchema } from '@/lib/validation';
import { completeSaleAtomic } from '@/lib/db/transactions';
import { nextTableCode } from '@/lib/db/sequences';
import { toPaise } from '@/lib/format';
import { getErrorMessage, isUuid } from '@/lib/http';

export async function GET(req: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const db = getAsyncDb(auth.user.workspaceMode);
  const url = new URL(req.url);
  const id = url.searchParams.get('id');

  if (id) {
    if (!isUuid(id)) return NextResponse.json({ error: 'Quotation not found' }, { status: 404 });
    const q = await db
      .prepare(
        `SELECT q.*, c.name AS customer_name, c.mobile AS customer_mobile, c.address AS customer_address, c.gstin AS customer_gstin, b.name AS branch_name
         FROM quotations q JOIN customers c ON c.id = q.customer_id JOIN branches b ON b.id = q.branch_id
         WHERE q.id = ? AND q.business_id = ? LIMIT 1`
      )
      .get<Record<string, unknown>>(id, auth.user.businessId);
    if (!q) return NextResponse.json({ error: 'Quotation not found' }, { status: 404 });
    const [items, business] = await Promise.all([
      db.prepare('SELECT * FROM quotation_items WHERE quotation_id = ?').all(id),
      db.prepare('SELECT * FROM businesses WHERE id = ?').get(auth.user.businessId),
    ]);
    return NextResponse.json({ quotation: { ...q, items }, business });
  }

  const quotes = await db
    .prepare(
      `SELECT q.*, c.name AS customer_name, c.mobile AS customer_mobile, c.address AS customer_address, c.gstin AS customer_gstin, b.name AS branch_name
       FROM quotations q JOIN customers c ON c.id = q.customer_id JOIN branches b ON b.id = q.branch_id
       WHERE q.business_id = ? ORDER BY q.created_at DESC`
    )
    .all<Record<string, unknown>>(auth.user.businessId);
  const enriched = await Promise.all(
    quotes.map(async (q) => ({
      ...q,
      items: await db.prepare('SELECT * FROM quotation_items WHERE quotation_id = ?').all(String(q.id)),
    }))
  );
  return NextResponse.json({ quotations: enriched });
}

export async function POST(req: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  try {
    const body = await req.json();
    const db = getAsyncDb(auth.user.workspaceMode);

    if (body.action === 'convert' && body.quotationId) {
      if (!isUuid(String(body.quotationId))) return NextResponse.json({ error: 'Quotation not found' }, { status: 404 });
      const q = await db
        .prepare('SELECT * FROM quotations WHERE id = ? AND business_id = ?')
        .get<Record<string, unknown>>(body.quotationId, auth.user.businessId);
      if (!q) return NextResponse.json({ error: 'Quotation not found' }, { status: 404 });
      const items = await db
        .prepare('SELECT * FROM quotation_items WHERE quotation_id = ?')
        .all<Record<string, unknown>>(body.quotationId);
      const sale = await completeSaleAtomic(db, {
        businessId: auth.user.businessId,
        branchId: String(q.branch_id),
        customerId: String(q.customer_id),
        userId: auth.user.userId,
        userName: auth.user.name,
        isGstInvoice: Number(q.tax_paise) > 0,
        taxInclusive: false,
        overallDiscountRupees: Number(q.discount_paise) / 100,
        overallDiscountPercent: 0,
        deliveryChargeRupees: 0,
        designChargeRupees: 0,
        installationChargeRupees: 0,
        additionalChargesRupees: 0,
        applyRoundOff: true,
        idempotencyKey: `quote-conv-${body.quotationId}`,
        createPrintJob: true,
        items: items.map((it) => ({
          itemType: it.item_type as 'product' | 'service',
          itemId: it.item_id as string | null,
          itemName: String(it.item_name),
          widthFt: it.width_ft as number | null,
          heightFt: it.height_ft as number | null,
          qty: Number(it.qty),
          unitPriceRupees: Number(it.unit_price_paise) / 100,
          discountRupees: Number(it.discount_paise) / 100,
          taxRate: Number(it.tax_rate || 0),
        })),
        payments: [{ method: 'credit', amountRupees: Number(q.grand_total_paise) / 100 }],
      });
      await db
        .prepare("UPDATE quotations SET status = 'converted_invoice', converted_sale_id = ? WHERE id = ?")
        .run(sale.saleId, body.quotationId);
      return NextResponse.json({ ok: true, ...sale });
    }

    const parsed = quotationSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid quotation' }, { status: 400 });
    const d = parsed.data;
    const quoteNumber = await nextTableCode(db, {
      table: 'quotations',
      column: 'quote_number',
      businessId: auth.user.businessId,
      prefix: 'QT-',
      startAt: 1,
      pad: 4,
    });
    const qId = crypto.randomUUID();
    let subtotalPaise = 0;
    let taxPaise = 0;

    const prepared = d.items.map((it) => {
      const unitP = toPaise(it.unitPriceRupees);
      const discP = toPaise(it.discountRupees);
      const lineSub = Math.max(0, Math.round(it.qty * unitP) - discP);
      const lineTax = Math.round((lineSub * it.taxRate) / 100);
      subtotalPaise += lineSub;
      taxPaise += lineTax;
      return { ...it, unitP, discP, lineTotal: lineSub + lineTax };
    });
    const grandTotalPaise = Math.max(0, subtotalPaise - toPaise(d.discountRupees) + taxPaise);

    await db.transaction(async () => {
      await db
        .prepare(
          `INSERT INTO quotations (id, business_id, branch_id, customer_id, quote_number, valid_until, subtotal_paise, discount_paise, tax_paise, grand_total_paise, status, terms, notes, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'sent', ?, ?, ?)`
        )
        .run(qId, auth.user.businessId, d.branchId, d.customerId, quoteNumber, d.validUntil || null, subtotalPaise, toPaise(d.discountRupees), taxPaise, grandTotalPaise, d.terms || null, d.notes || null, auth.user.userId);
      for (const it of prepared) {
        await db
          .prepare(
            `INSERT INTO quotation_items (id, quotation_id, item_type, item_id, item_name, width_ft, height_ft, qty, unit_price_paise, discount_paise, tax_rate, line_total_paise)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(crypto.randomUUID(), qId, it.itemType, it.itemId || null, it.itemName, it.widthFt || null, it.heightFt || null, it.qty, it.unitP, it.discP, it.taxRate, it.lineTotal);
      }
    });
    return NextResponse.json({ ok: true, id: qId, quoteNumber }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}

export async function PATCH(req: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const id = String(body.id || '');
    if (!id) return NextResponse.json({ error: 'Quotation ID required' }, { status: 400 });
    if (!isUuid(id)) return NextResponse.json({ error: 'Quotation not found' }, { status: 404 });
    const db = getAsyncDb(auth.user.workspaceMode);
    const old = await db
      .prepare('SELECT * FROM quotations WHERE id = ? AND business_id = ? LIMIT 1')
      .get<Record<string, unknown>>(id, auth.user.businessId);
    if (!old) return NextResponse.json({ error: 'Quotation not found' }, { status: 404 });

    await db
      .prepare(
        `UPDATE quotations SET valid_until = ?, status = ?, terms = ?, notes = ? WHERE id = ? AND business_id = ?`
      )
      .run(
        body.validUntil !== undefined ? (body.validUntil ? String(body.validUntil) : null) : old.valid_until,
        String(body.status ?? old.status ?? 'sent'),
        body.terms !== undefined ? (body.terms ? String(body.terms) : null) : old.terms,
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
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  try {
    const id = new URL(req.url).searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'Quotation ID required' }, { status: 400 });
    if (!isUuid(id)) return NextResponse.json({ error: 'Quotation not found' }, { status: 404 });
    const db = getAsyncDb(auth.user.workspaceMode);
    const existing = await db
      .prepare('SELECT id FROM quotations WHERE id = ? AND business_id = ? LIMIT 1')
      .get<{ id: string }>(id, auth.user.businessId);
    if (!existing) return NextResponse.json({ error: 'Quotation not found' }, { status: 404 });
    await db.transaction(async () => {
      await db.prepare('DELETE FROM quotation_items WHERE quotation_id = ?').run(id);
      await db.prepare('DELETE FROM quotations WHERE id = ? AND business_id = ?').run(id, auth.user.businessId);
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}
