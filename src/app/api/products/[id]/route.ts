import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireAuth, requirePermission } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { toPaise } from '@/lib/format';
import { logAudit } from '@/lib/db/transactions';
import { getErrorMessage, isUuid } from '@/lib/http';

export async function GET(_req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const { id } = await context.params;
  if (!isUuid(id)) return NextResponse.json({ error: 'Product not found' }, { status: 404 });
  const db = getAsyncDb(auth.user.workspaceMode);

  const product = await db
    .prepare(
      `SELECT p.*, pc.name AS category_name FROM products p
       LEFT JOIN product_categories pc ON pc.id = p.category_id
       WHERE p.id = ? AND p.business_id = ?`
    )
    .get(id, auth.user.businessId);
  if (!product) return NextResponse.json({ error: 'Product not found' }, { status: 404 });

  const branchStock = await db
    .prepare(
      `SELECT i.branch_id, b.name AS branch_name, i.qty_on_hand, i.qty_damaged, i.avg_cost_paise
       FROM inventory i JOIN branches b ON b.id = i.branch_id
       WHERE i.item_type = 'product' AND i.item_id = ?`
    )
    .all(id);
  const [movements, priceHistory] = await Promise.all([
    db
      .prepare(`SELECT * FROM stock_movements WHERE item_type = 'product' AND item_id = ? ORDER BY created_at DESC LIMIT 30`)
      .all(id),
    db
      .prepare('SELECT * FROM product_prices WHERE product_id = ? ORDER BY effective_from DESC LIMIT 20')
      .all(id),
  ]);

  return NextResponse.json({ product, branchStock, movements, priceHistory });
}

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission('manage_inventory');
  if (auth.error) return auth.error;
  const { id } = await context.params;
  if (!isUuid(id)) return NextResponse.json({ error: 'Product not found' }, { status: 404 });
  const body = (await req.json()) as Record<string, unknown>;
  const db = getAsyncDb(auth.user.workspaceMode);

  const existing = await db
    .prepare('SELECT * FROM products WHERE id = ? AND business_id = ?')
    .get<Record<string, unknown>>(id, auth.user.businessId);
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const sellPaise =
    body.sellingPriceRupees !== undefined
      ? toPaise(Number(body.sellingPriceRupees))
      : Number(existing.selling_price_paise);
  const costPaise =
    body.costPriceRupees !== undefined
      ? toPaise(Number(body.costPriceRupees))
      : Number(existing.cost_price_paise);
  const purchasePaise =
    body.purchasePriceRupees !== undefined
      ? toPaise(Number(body.purchasePriceRupees))
      : costPaise;

  const nextMinStock = body.minStock !== undefined ? Math.max(0, Number(body.minStock)) : Number(existing.min_stock ?? 5);
  const nextMaxStock = body.maxStock !== undefined ? Math.max(0, Number(body.maxStock)) : Number(existing.max_stock ?? 500);

  await db
    .prepare(
      `UPDATE products SET
        name = ?, sku = ?, barcode = ?, brand = ?, subcategory = ?, hsn_code = ?,
        description = ?, unit = ?, gst_rate = ?,
        purchase_price_paise = ?, cost_price_paise = ?,
        selling_price_paise = ?, mrp_paise = ?, wholesale_price_paise = ?,
        min_stock = ?, max_stock = ?, rack_number = ?, location = ?,
        is_active = ?, updated_at = datetime('now')
       WHERE id = ? AND business_id = ?`
    )
    .run(
      String(body.name ?? existing.name).trim(),
      String(body.sku ?? existing.sku).trim(),
      body.barcode !== undefined ? (String(body.barcode || '').trim() || null) : existing.barcode,
      String(body.brand ?? existing.brand ?? '').trim(),
      String(body.subcategory ?? existing.subcategory ?? '').trim(),
      String(body.hsnCode ?? existing.hsn_code ?? '').trim(),
      String(body.description ?? existing.description ?? '').trim(),
      String(body.unit ?? existing.unit ?? 'pcs').trim() || 'pcs',
      body.gstRate !== undefined ? Math.max(0, Number(body.gstRate)) : Number(existing.gst_rate ?? 0),
      purchasePaise,
      costPaise,
      sellPaise,
      body.mrpRupees !== undefined ? toPaise(Number(body.mrpRupees)) : Number(existing.mrp_paise),
      body.wholesalePriceRupees !== undefined ? toPaise(Number(body.wholesalePriceRupees)) : Number(existing.wholesale_price_paise),
      nextMinStock,
      nextMaxStock,
      String(body.rackNumber ?? existing.rack_number ?? '').trim(),
      String(body.location ?? existing.location ?? '').trim(),
      body.isActive !== undefined ? (body.isActive ? 1 : 0) : (existing.is_active ? 1 : 0),
      id,
      auth.user.businessId
    );

  // Optional direct stock adjustment right from the Product Edit form
  let adjustedQty: number | null = null;
  if (body.physicalQty !== undefined && body.physicalQty !== '' && body.physicalQty !== null) {
    const targetQty = Number(body.physicalQty);
    if (Number.isFinite(targetQty) && targetQty >= 0) {
      const targetBranchId =
        String(body.branchId || auth.user.defaultBranchId || '') ||
        String(
          (
            await db
              .prepare('SELECT id FROM branches WHERE business_id = ? AND is_active = 1 ORDER BY is_head_office DESC LIMIT 1')
              .get<{ id: string }>(auth.user.businessId)
          )?.id || ''
        );
      if (targetBranchId) {
        const inv = await db
          .prepare('SELECT id, qty_on_hand, avg_cost_paise FROM inventory WHERE branch_id = ? AND item_type = ? AND item_id = ?')
          .get<{ id: string; qty_on_hand: number; avg_cost_paise: number }>(targetBranchId, 'product', id);
        const sysQty = inv ? Number(inv.qty_on_hand) : 0;
        if (targetQty !== sysQty) {
          const delta = targetQty - sysQty;
          if (inv) {
            await db
              .prepare("UPDATE inventory SET qty_on_hand = ?, avg_cost_paise = ?, updated_at = datetime('now') WHERE id = ?")
              .run(targetQty, costPaise > 0 ? costPaise : Number(inv.avg_cost_paise || 0), inv.id);
          } else {
            await db
              .prepare('INSERT INTO inventory (id, business_id, branch_id, item_type, item_id, qty_on_hand, avg_cost_paise) VALUES (?, ?, ?, ?, ?, ?, ?)')
              .run(crypto.randomUUID(), auth.user.businessId, targetBranchId, 'product', id, targetQty, costPaise);
          }
          await db
            .prepare(
              `INSERT INTO stock_movements (id, business_id, branch_id, item_type, item_id, movement_type, qty_delta, unit_cost_paise, notes, created_by)
               VALUES (?, ?, ?, 'product', ?, ?, ?, ?, ?, ?)`
            )
            .run(
              crypto.randomUUID(),
              auth.user.businessId,
              targetBranchId,
              id,
              delta >= 0 ? 'adjustment_in' : 'adjustment_out',
              delta,
              costPaise,
              String(body.stockReason || 'Updated from Product Edit'),
              auth.user.userId
            );
          adjustedQty = targetQty;
        }
      }
    }
  }

  if (sellPaise !== Number(existing.selling_price_paise)) {
    await db
      .prepare("INSERT INTO product_prices (id, product_id, price_type, price_paise, changed_by) VALUES (?, ?, 'retail', ?, ?)")
      .run(crypto.randomUUID(), id, sellPaise, auth.user.userId);
  }
  await logAudit(db, {
    businessId: auth.user.businessId,
    userId: auth.user.userId,
    userName: auth.user.name,
    action: 'UPDATE_PRODUCT',
    entityType: 'product',
    entityId: id,
    details: { name: body.name ?? existing.name, sellPaise, adjustedQty },
  });
  return NextResponse.json({ ok: true, adjustedQty });
}

export async function DELETE(_req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission('manage_inventory');
  if (auth.error) return auth.error;
  try {
    const { id } = await context.params;
    if (!isUuid(id)) return NextResponse.json({ error: 'Product not found' }, { status: 404 });
    const db = getAsyncDb(auth.user.workspaceMode);
    const existing = await db
      .prepare('SELECT id, name, sku FROM products WHERE id = ? AND business_id = ? LIMIT 1')
      .get<{ id: string; name: string; sku: string }>(id, auth.user.businessId);
    if (!existing) return NextResponse.json({ error: 'Product not found' }, { status: 404 });

    let pastBillCount = 0;
    await db.transaction(async () => {
      const [saleRef, purchaseRef, quoteRef] = await Promise.all([
        db
          .prepare(
            `SELECT COUNT(*) AS c FROM sale_items si
             JOIN sales s ON s.id = si.sale_id
             WHERE s.business_id = ? AND si.item_type = 'product' AND si.item_id = ?`
          )
          .get<{ c: number }>(auth.user.businessId, id),
        db
          .prepare(
            `SELECT COUNT(*) AS c FROM purchase_items pi
             JOIN purchases p ON p.id = pi.purchase_id
             WHERE p.business_id = ? AND pi.item_type = 'product' AND pi.item_id = ?`
          )
          .get<{ c: number }>(auth.user.businessId, id),
        db
          .prepare(
            `SELECT COUNT(*) AS c FROM quotation_items qi
             JOIN quotations q ON q.id = qi.quotation_id
             WHERE q.business_id = ? AND qi.item_type = 'product' AND qi.item_id = ?`
          )
          .get<{ c: number }>(auth.user.businessId, id),
      ]);
      pastBillCount = Number(saleRef?.c || 0) + Number(purchaseRef?.c || 0) + Number(quoteRef?.c || 0);

      await db
        .prepare("DELETE FROM inventory WHERE business_id = ? AND item_type = 'product' AND item_id = ?")
        .run(auth.user.businessId, id);

      if (pastBillCount === 0) {
        await db
          .prepare("DELETE FROM stock_movements WHERE business_id = ? AND item_type = 'product' AND item_id = ?")
          .run(auth.user.businessId, id);
        await db
          .prepare("DELETE FROM stock_adjustments WHERE business_id = ? AND item_type = 'product' AND item_id = ?")
          .run(auth.user.businessId, id);
      }

      await db
        .prepare('DELETE FROM products WHERE id = ? AND business_id = ?')
        .run(id, auth.user.businessId);

      await logAudit(db, {
        businessId: auth.user.businessId,
        userId: auth.user.userId,
        userName: auth.user.name,
        action: 'DELETE_PRODUCT',
        entityType: 'product',
        entityId: id,
        details: { name: existing.name, sku: existing.sku, mode: 'hard_delete', pastBillCount },
      });
    });
    return NextResponse.json({ ok: true, mode: 'hard_delete', pastBillCount });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}
