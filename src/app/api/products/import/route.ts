import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { toPaise } from '@/lib/format';
import { logAudit } from '@/lib/db/transactions';
import { getErrorMessage } from '@/lib/http';

export async function POST(req: Request) {
  const auth = await requirePermission('manage_inventory');
  if (auth.error) return auth.error;
  try {
    const { rows, branchId, source = 'bulk_import', imageUrl } = (await req.json()) as {
      branchId?: string;
      source?: string;
      imageUrl?: string | null;
      rows: Array<{
        sku: string;
        name: string;
        barcode?: string;
        brand?: string;
        hsnCode?: string;
        purchasePrice?: number;
        mrp?: number;
        sellingPrice?: number;
        wholesalePrice?: number;
        openingStock?: number;
        minStock?: number;
        unit?: string;
        gstRate?: number;
        imageUrl?: string | null;
      }>;
    };
    if (!Array.isArray(rows) || rows.length === 0) {
      return NextResponse.json({ error: 'No product rows supplied.' }, { status: 400 });
    }
    const db = getAsyncDb(auth.user.workspaceMode);
    const targetBranch =
      branchId ||
      auth.user.defaultBranchId ||
      (await db.prepare('SELECT id FROM branches WHERE business_id = ? LIMIT 1').get<{ id: string }>(auth.user.businessId))?.id;
    if (!targetBranch) {
      return NextResponse.json({ error: 'Branch not found' }, { status: 400 });
    }

    let imported = 0;
    let updated = 0;

    await db.transaction(async () => {
      const allSkuRows = await db
        .prepare('SELECT sku FROM products WHERE business_id = ?')
        .all<{ sku: string }>(auth.user.businessId);
      const usedSkus = new Set(allSkuRows.map((x) => String(x.sku || '').trim().toLowerCase()).filter(Boolean));
      const nextUniqueSku = (desired: string): string => {
        const base = desired.trim() || `IMP-${Date.now().toString().slice(-5)}`;
        let candidate = base;
        let n = 2;
        while (usedSkus.has(candidate.toLowerCase())) {
          candidate = `${base}-${n}`;
          n += 1;
        }
        usedSkus.add(candidate.toLowerCase());
        return candidate;
      };

      for (const r of rows) {
        const cleanName = String(r.name || '').trim();
        const reqSku = String(r.sku || '').trim();
        if (!cleanName) continue;

        const qtyToAdd = Math.max(0, Number(r.openingStock || 0));
        const costP = toPaise(r.purchasePrice || 0);
        const sellP = toPaise(r.sellingPrice || r.purchasePrice || 0);
        const mrpP = toPaise(r.mrp || r.sellingPrice || r.purchasePrice || 0);
        const whP = toPaise(r.wholesalePrice || r.sellingPrice || 0);
        const img = r.imageUrl ?? imageUrl ?? null;

        const matchBySku = reqSku && !reqSku.toLowerCase().startsWith('imp-');
        const existing = matchBySku
          ? await db
              .prepare(
                'SELECT id, cost_price_paise FROM products WHERE business_id = ? AND deleted_at IS NULL AND (lower(sku) = lower(?) OR lower(name) = lower(?)) LIMIT 1'
              )
              .get<{ id: string; cost_price_paise: number }>(auth.user.businessId, reqSku, cleanName)
          : await db
              .prepare(
                'SELECT id, cost_price_paise FROM products WHERE business_id = ? AND deleted_at IS NULL AND lower(name) = lower(?) LIMIT 1'
              )
              .get<{ id: string; cost_price_paise: number }>(auth.user.businessId, cleanName);

        if (existing) {
          const inv = await db
            .prepare("SELECT id, qty_on_hand FROM inventory WHERE branch_id = ? AND item_type = 'product' AND item_id = ?")
            .get<{ id: string; qty_on_hand: number }>(targetBranch, existing.id);
          if (qtyToAdd > 0) {
            if (inv) {
              await db
                .prepare("UPDATE inventory SET qty_on_hand = qty_on_hand + ?, updated_at = datetime('now') WHERE id = ?")
                .run(qtyToAdd, inv.id);
            } else {
              await db
                .prepare("INSERT INTO inventory (id, business_id, branch_id, item_type, item_id, qty_on_hand, avg_cost_paise) VALUES (?, ?, ?, 'product', ?, ?, ?)")
                .run(crypto.randomUUID(), auth.user.businessId, targetBranch, existing.id, qtyToAdd, costP || existing.cost_price_paise);
            }
            await db
              .prepare(
                `INSERT INTO stock_movements (id, business_id, branch_id, item_type, item_id, movement_type, qty_delta, unit_cost_paise, notes, created_by)
                 VALUES (?, ?, ?, 'product', ?, 'adjustment_in', ?, ?, ?, ?)`
              )
              .run(crypto.randomUUID(), auth.user.businessId, targetBranch, existing.id, qtyToAdd, costP || existing.cost_price_paise, `Added via ${source}`, auth.user.userId);
          }
          // Update edited selling price, MRP & cost when supplied in import review table
          if (sellP > 0 || mrpP > 0 || costP > 0 || img) {
            await db
              .prepare(
                `UPDATE products
                 SET purchase_price_paise = CASE WHEN ? > 0 THEN ? ELSE purchase_price_paise END,
                     cost_price_paise = CASE WHEN ? > 0 THEN ? ELSE cost_price_paise END,
                     selling_price_paise = CASE WHEN ? > 0 THEN ? ELSE selling_price_paise END,
                     mrp_paise = CASE WHEN ? > 0 THEN ? ELSE mrp_paise END,
                     wholesale_price_paise = CASE WHEN ? > 0 THEN ? ELSE wholesale_price_paise END,
                     image_url = COALESCE(image_url, ?),
                     updated_at = datetime('now')
                 WHERE id = ? AND business_id = ?`
              )
              .run(
                costP,
                costP,
                costP,
                costP,
                r.sellingPrice !== undefined && Number(r.sellingPrice) > 0 ? sellP : 0,
                sellP,
                r.mrp !== undefined && Number(r.mrp) > 0 ? mrpP : 0,
                mrpP,
                r.wholesalePrice !== undefined && Number(r.wholesalePrice) > 0 ? whP : 0,
                whP,
                img,
                existing.id,
                auth.user.businessId
              );
            if (r.sellingPrice !== undefined && Number(r.sellingPrice) > 0) {
              await db
                .prepare("INSERT INTO product_prices (id, product_id, price_type, price_paise, changed_by) VALUES (?, ?, 'retail', ?, ?)")
                .run(crypto.randomUUID(), existing.id, sellP, auth.user.userId);
            }
          }
          updated += 1;
        } else {
          const id = crypto.randomUUID();
          const uniqueSku = nextUniqueSku(reqSku || `IMP-${Date.now().toString().slice(-5)}-${imported + updated}`);
          const bc = r.barcode || `PH${uniqueSku.replace(/[^A-Z0-9]/gi, '').slice(0, 10)}${imported}${Math.floor(Math.random() * 90 + 10)}`;
          await db
            .prepare(
              `INSERT INTO products (id, business_id, sku, barcode, name, brand, hsn_code, image_url, purchase_price_paise, cost_price_paise, mrp_paise, selling_price_paise, wholesale_price_paise, opening_stock, min_stock, unit, gst_rate)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(
              id, auth.user.businessId, uniqueSku, bc, cleanName, r.brand || null, r.hsnCode || null, img,
              costP, costP, mrpP, sellP, whP, qtyToAdd, Number(r.minStock || 5), r.unit || 'pcs', Number(r.gstRate || 0)
            );
          await db
            .prepare("INSERT INTO inventory (id, business_id, branch_id, item_type, item_id, qty_on_hand, avg_cost_paise) VALUES (?, ?, ?, 'product', ?, ?, ?)")
            .run(crypto.randomUUID(), auth.user.businessId, targetBranch, id, qtyToAdd, costP);
          await db
            .prepare("INSERT OR IGNORE INTO product_barcodes (id, product_id, barcode, format, is_primary) VALUES (?, ?, ?, 'CODE128', 1)")
            .run(crypto.randomUUID(), id, bc);
          if (qtyToAdd > 0) {
            await db
              .prepare(
                `INSERT INTO stock_movements (id, business_id, branch_id, item_type, item_id, movement_type, qty_delta, unit_cost_paise, notes, created_by)
                 VALUES (?, ?, ?, 'product', ?, 'opening', ?, ?, ?, ?)`
              )
              .run(crypto.randomUUID(), auth.user.businessId, targetBranch, id, qtyToAdd, costP, `Imported via ${source}`, auth.user.userId);
          }
          imported += 1;
        }
      }

      await logAudit(db, {
        businessId: auth.user.businessId,
        userId: auth.user.userId,
        userName: auth.user.name,
        action: 'IMPORT_PRODUCTS_STOCK',
        entityType: 'product',
        details: { source, imported, updated, branchId: targetBranch },
      });
    });

    return NextResponse.json({ ok: true, imported, updated }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}
