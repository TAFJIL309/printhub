import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePermission } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { toPaise } from '@/lib/format';
import { logAudit } from '@/lib/db/transactions';
import { getErrorMessage } from '@/lib/http';

const bulkItemSchema = z.object({
  id: z.string().min(1),
  stockQty: z.number().nonnegative('Negative stock is not allowed').optional(),
  sellingPriceRupees: z.number().nonnegative().optional(),
  mrpRupees: z.number().nonnegative().optional(),
  wholesalePriceRupees: z.number().nonnegative().optional(),
  minStock: z.number().nonnegative().optional(),
  rackNumber: z.string().max(40).optional(),
  imageUrl: z.string().max(400).nullable().optional(),
});

const bulkPayloadSchema = z.object({
  branchId: z.string().min(1),
  reason: z.string().max(200).optional(),
  items: z.array(bulkItemSchema).min(1, 'Select at least one product to update'),
});

export async function PATCH(req: Request) {
  const auth = await requirePermission('manage_inventory');
  if (auth.error) return auth.error;

  try {
    const body = await req.json();
    const parsed = bulkPayloadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid bulk update payload' },
        { status: 400 }
      );
    }

    const db = getAsyncDb(auth.user.workspaceMode);
    const { branchId, reason, items } = parsed.data;
    const noteText = reason?.trim() || 'Bulk stock & price update';

    const result = await db.transaction(async () => {
      let updatedProducts = 0;
      let stockChangedCount = 0;

      for (const item of items) {
        const prod = await db
          .prepare('SELECT * FROM products WHERE id = ? AND business_id = ? AND deleted_at IS NULL')
          .get<Record<string, unknown>>(item.id, auth.user.businessId);
        if (!prod) continue;

        const newSell = item.sellingPriceRupees !== undefined ? toPaise(item.sellingPriceRupees) : Number(prod.selling_price_paise);
        const newMrp = item.mrpRupees !== undefined ? toPaise(item.mrpRupees) : Number(prod.mrp_paise);
        const newWholesale = item.wholesalePriceRupees !== undefined ? toPaise(item.wholesalePriceRupees) : Number(prod.wholesale_price_paise);
        const newMin = item.minStock !== undefined ? item.minStock : Number(prod.min_stock);
        const newRack = item.rackNumber !== undefined ? item.rackNumber : String(prod.rack_number || '');
        const newImg = item.imageUrl !== undefined ? item.imageUrl : (prod.image_url as string | null);

        await db
          .prepare(
            `UPDATE products
             SET selling_price_paise = ?, mrp_paise = ?, wholesale_price_paise = ?,
                 min_stock = ?, rack_number = ?, image_url = ?, updated_at = datetime('now')
             WHERE id = ? AND business_id = ?`
          )
          .run(newSell, newMrp, newWholesale, newMin, newRack, newImg, item.id, auth.user.businessId);

        if (newSell !== Number(prod.selling_price_paise)) {
          await db
            .prepare("INSERT INTO product_prices (id, product_id, price_type, price_paise, changed_by) VALUES (?, ?, 'retail', ?, ?)")
            .run(crypto.randomUUID(), item.id, newSell, auth.user.userId);
        }

        if (item.stockQty !== undefined) {
          const inv = await db
            .prepare("SELECT id, qty_on_hand, avg_cost_paise FROM inventory WHERE branch_id = ? AND item_type = 'product' AND item_id = ?")
            .get<{ id: string; qty_on_hand: number; avg_cost_paise: number }>(branchId, item.id);

          const oldQty = inv ? Number(inv.qty_on_hand) : 0;
          const delta = Number((item.stockQty - oldQty).toFixed(4));

          if (delta !== 0 || !inv) {
            if (inv) {
              await db
                .prepare("UPDATE inventory SET qty_on_hand = ?, updated_at = datetime('now') WHERE id = ?")
                .run(item.stockQty, inv.id);
            } else {
              await db
                .prepare("INSERT INTO inventory (id, business_id, branch_id, item_type, item_id, qty_on_hand, avg_cost_paise) VALUES (?, ?, ?, 'product', ?, ?, ?)")
                .run(crypto.randomUUID(), auth.user.businessId, branchId, item.id, item.stockQty, Number(prod.cost_price_paise));
            }

            await db
              .prepare(
                `INSERT INTO stock_adjustments (id, business_id, branch_id, item_type, item_id, system_qty, physical_qty, delta_qty, reason, is_damaged, adjusted_by)
                 VALUES (?, ?, ?, 'product', ?, ?, ?, ?, ?, 0, ?)`
              )
              .run(crypto.randomUUID(), auth.user.businessId, branchId, item.id, oldQty, item.stockQty, delta, noteText, auth.user.userId);

            await db
              .prepare(
                `INSERT INTO stock_movements (id, business_id, branch_id, item_type, item_id, movement_type, qty_delta, unit_cost_paise, notes, created_by)
                 VALUES (?, ?, ?, 'product', ?, ?, ?, ?, ?, ?)`
              )
              .run(
                crypto.randomUUID(), auth.user.businessId, branchId, item.id,
                delta >= 0 ? 'adjustment_in' : 'adjustment_out', delta,
                inv?.avg_cost_paise ?? Number(prod.cost_price_paise), noteText, auth.user.userId
              );
            stockChangedCount += 1;
          }
        }
        updatedProducts += 1;
      }

      await logAudit(db, {
        businessId: auth.user.businessId,
        userId: auth.user.userId,
        userName: auth.user.name,
        action: 'BULK_STOCK_UPDATE',
        entityType: 'product',
        details: { branchId, updatedProducts, stockChangedCount, reason: noteText },
      });

      return { updatedProducts, stockChangedCount };
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}
