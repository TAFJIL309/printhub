import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireAuth, requirePermission } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { toPaise } from '@/lib/format';
import { logAudit } from '@/lib/db/transactions';

export async function GET(_req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const { id } = await context.params;
  const db = getAsyncDb(auth.user.workspaceMode);

  const product = await db
    .prepare(
      `SELECT p.*, pc.name AS category_name FROM products p
       LEFT JOIN product_categories pc ON pc.id = p.category_id
       WHERE p.id = ? AND p.business_id = ?`
    )
    .get(id, auth.user.businessId);
  if (!product) return NextResponse.json({ error: 'Product not found' }, { status: 404 });

  const [branchStock, movements, priceHistory] = await Promise.all([
    db
      .prepare(
        `SELECT b.name AS branch_name, i.qty_on_hand, i.qty_damaged, i.avg_cost_paise
         FROM inventory i JOIN branches b ON b.id = i.branch_id
         WHERE i.item_type = 'product' AND i.item_id = ?`
      )
      .all(id),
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
  const body = (await req.json()) as Record<string, unknown>;
  const db = getAsyncDb(auth.user.workspaceMode);

  const existing = await db
    .prepare('SELECT * FROM products WHERE id = ? AND business_id = ?')
    .get<Record<string, unknown>>(id, auth.user.businessId);
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const sellPaise = body.sellingPriceRupees !== undefined ? toPaise(Number(body.sellingPriceRupees)) : Number(existing.selling_price_paise);
  await db
    .prepare(
      `UPDATE products SET name = ?, selling_price_paise = ?, mrp_paise = ?, wholesale_price_paise = ?,
       min_stock = ?, rack_number = ?, is_active = ?, updated_at = datetime('now') WHERE id = ?`
    )
    .run(
      String(body.name ?? existing.name),
      sellPaise,
      body.mrpRupees !== undefined ? toPaise(Number(body.mrpRupees)) : Number(existing.mrp_paise),
      body.wholesalePriceRupees !== undefined ? toPaise(Number(body.wholesalePriceRupees)) : Number(existing.wholesale_price_paise),
      body.minStock !== undefined ? Number(body.minStock) : Number(existing.min_stock),
      String(body.rackNumber ?? existing.rack_number ?? ''),
      body.isActive !== undefined ? (body.isActive ? 1 : 0) : (existing.is_active ? 1 : 0),
      id
    );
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
  });
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission('manage_inventory');
  if (auth.error) return auth.error;
  const { id } = await context.params;
  const db = getAsyncDb(auth.user.workspaceMode);
  await db
    .prepare("UPDATE products SET deleted_at = datetime('now'), is_active = 0 WHERE id = ? AND business_id = ?")
    .run(id, auth.user.businessId);
  return NextResponse.json({ ok: true });
}
