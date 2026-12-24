import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { hasPermission, requireAuth, requirePermission } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { productSchema } from '@/lib/validation';
import { toPaise } from '@/lib/format';
import { logAudit } from '@/lib/db/transactions';
import { getErrorMessage } from '@/lib/http';

export async function GET(req: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const db = getAsyncDb(auth.user.workspaceMode);
  const url = new URL(req.url);
  const q = (url.searchParams.get('q') || '').trim().toLowerCase();
  const branchId = url.searchParams.get('branchId') || '';
  const canSeeCost = hasPermission(auth.user, 'view_purchase_prices');

  const conds = ['p.business_id = ?', 'p.deleted_at IS NULL'];
  const args: string[] = [auth.user.businessId];
  if (q) {
    conds.push('(lower(p.name) LIKE ? OR lower(p.sku) LIKE ? OR lower(COALESCE(p.barcode,\'\')) LIKE ? OR lower(COALESCE(p.brand,\'\')) LIKE ?)');
    args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }

  const rows = await db
    .prepare(
      `SELECT p.*, pc.name AS category_name,
              COALESCE(SUM(i.qty_on_hand), 0) AS current_stock,
              COALESCE(SUM(i.qty_damaged), 0) AS damaged_stock
       FROM products p
       LEFT JOIN product_categories pc ON pc.id = p.category_id
       LEFT JOIN inventory i ON i.item_id = p.id AND i.item_type = 'product' ${branchId ? 'AND i.branch_id = ?' : ''}
       WHERE ${conds.join(' AND ')}
       GROUP BY p.id, pc.name
       ORDER BY p.created_at DESC`
    )
    .all<Record<string, unknown>>(...(branchId ? [branchId, ...args] : args));

  const sanitized = rows.map((r) =>
    canSeeCost ? r : { ...r, purchase_price_paise: 0, cost_price_paise: 0 }
  );
  return NextResponse.json({ products: sanitized, canSeeCost });
}

export async function POST(req: Request) {
  const auth = await requirePermission('manage_inventory');
  if (auth.error) return auth.error;
  try {
    const body = await req.json();
    const parsed = productSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid product' }, { status: 400 });
    }
    const d = parsed.data;
    const db = getAsyncDb(auth.user.workspaceMode);

    let categoryId: string | null = null;
    if (d.categoryName) {
      const cat = await db
        .prepare("SELECT id FROM product_categories WHERE business_id = ? AND kind = 'product' AND lower(name) = lower(?)")
        .get<{ id: string }>(auth.user.businessId, d.categoryName);
      if (cat) {
        categoryId = cat.id;
      } else {
        categoryId = crypto.randomUUID();
        await db
          .prepare("INSERT INTO product_categories (id, business_id, kind, name) VALUES (?, ?, 'product', ?)")
          .run(categoryId, auth.user.businessId, d.categoryName);
      }
    }

    const id = crypto.randomUUID();
    const barcode = d.barcode || `PH${Date.now().toString().slice(-8)}`;
    const costPaise = toPaise(d.costPriceRupees ?? d.purchasePriceRupees);

    await db.transaction(async () => {
      await db
        .prepare(
          `INSERT INTO products (
            id, business_id, category_id, supplier_id, sku, barcode, name, subcategory, brand,
            hsn_code, description, image_url, purchase_price_paise, cost_price_paise, mrp_paise,
            selling_price_paise, wholesale_price_paise, opening_stock, min_stock, max_stock,
            unit, gst_rate, rack_number, location, is_active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id, auth.user.businessId, categoryId, d.supplierId ?? null, d.sku, barcode, d.name,
          d.subcategory ?? null, d.brand ?? null, d.hsnCode ?? null, d.description ?? null, d.imageUrl ?? null,
          toPaise(d.purchasePriceRupees), costPaise, toPaise(d.mrpRupees), toPaise(d.sellingPriceRupees),
          toPaise(d.wholesalePriceRupees), d.openingStock, d.minStock, d.maxStock, d.unit, d.gstRate,
          d.rackNumber ?? null, d.location ?? null, d.isActive ? 1 : 0
        );

      const br = d.branchId || auth.user.defaultBranchId || (await db.prepare('SELECT id FROM branches WHERE business_id = ? LIMIT 1').get<{ id: string }>(auth.user.businessId))?.id;
      if (!br) throw new Error('Branch not found');

      await db
        .prepare("INSERT INTO inventory (id, business_id, branch_id, item_type, item_id, qty_on_hand, avg_cost_paise) VALUES (?, ?, ?, 'product', ?, ?, ?)")
        .run(crypto.randomUUID(), auth.user.businessId, br, id, d.openingStock, costPaise);

      await db
        .prepare("INSERT INTO product_barcodes (id, product_id, barcode, format, is_primary) VALUES (?, ?, ?, 'CODE128', 1)")
        .run(crypto.randomUUID(), id, barcode);
      await db
        .prepare("INSERT INTO product_prices (id, product_id, price_type, price_paise, changed_by) VALUES (?, ?, 'retail', ?, ?)")
        .run(crypto.randomUUID(), id, toPaise(d.sellingPriceRupees), auth.user.userId);

      await logAudit(db, {
        businessId: auth.user.businessId,
        userId: auth.user.userId,
        userName: auth.user.name,
        action: 'CREATE_PRODUCT',
        entityType: 'product',
        entityId: id,
        details: { name: d.name, sku: d.sku, openingStock: d.openingStock },
      });
    });

    return NextResponse.json({ ok: true, id, barcode }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}

export async function DELETE(req: Request) {
  const auth = await requirePermission('manage_inventory');
  if (auth.error) return auth.error;
  try {
    const id = new URL(req.url).searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'Product ID required' }, { status: 400 });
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
