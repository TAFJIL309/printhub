import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireAuth, requirePermission } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { purchaseSchema } from '@/lib/validation';
import { receivePurchaseAtomic } from '@/lib/db/transactions';
import { nextTableCode } from '@/lib/db/sequences';
import { toPaise, todayISOIST } from '@/lib/format';
import { getErrorMessage } from '@/lib/http';

export async function GET(req: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const db = getAsyncDb(auth.user.workspaceMode);
  const url = new URL(req.url);
  const singleId = url.searchParams.get('id');
  const supplierFilter = url.searchParams.get('supplierId');

  if (singleId) {
    const pur = await db
      .prepare('SELECT id, invoice_number, bill_file_url FROM purchases WHERE id = ? AND business_id = ? LIMIT 1')
      .get(singleId, auth.user.businessId);
    if (!pur) return NextResponse.json({ error: 'Purchase not found' }, { status: 404 });
    const items = await db
      .prepare('SELECT * FROM purchase_items WHERE purchase_id = ? ORDER BY id ASC')
      .all(singleId);
    return NextResponse.json({ purchase: pur, items });
  }

  const [purchases, purchaseOrders, returns] = await Promise.all([
    db
      .prepare(
        `SELECT p.*, s.name AS supplier_name, s.mobile AS supplier_mobile, b.name AS branch_name,
                (SELECT COUNT(*) FROM purchase_items pi WHERE pi.purchase_id = p.id) AS item_count
         FROM purchases p JOIN suppliers s ON s.id = p.supplier_id JOIN branches b ON b.id = p.branch_id
         WHERE p.business_id = ? ${supplierFilter ? 'AND p.supplier_id = ?' : ''}
         ORDER BY p.purchase_date DESC, p.created_at DESC LIMIT 200`
      )
      .all(...(supplierFilter ? [auth.user.businessId, supplierFilter] : [auth.user.businessId])),
    db
      .prepare(
        `SELECT po.*, s.name AS supplier_name, b.name AS branch_name
         FROM purchase_orders po JOIN suppliers s ON s.id = po.supplier_id JOIN branches b ON b.id = po.branch_id
         WHERE po.business_id = ? ORDER BY po.created_at DESC LIMIT 50`
      )
      .all(auth.user.businessId),
    db
      .prepare(
        `SELECT pr.*, s.name AS supplier_name, p.invoice_number
         FROM purchase_returns pr JOIN suppliers s ON s.id = pr.supplier_id JOIN purchases p ON p.id = pr.purchase_id
         WHERE pr.business_id = ? ORDER BY pr.created_at DESC LIMIT 50`
      )
      .all(auth.user.businessId),
  ]);
  return NextResponse.json({ purchases, purchaseOrders, returns });
}

export async function POST(req: Request) {
  const auth = await requirePermission('manage_inventory');
  if (auth.error) return auth.error;
  try {
    const body = await req.json();
    const db = getAsyncDb(auth.user.workspaceMode);

    if (body.kind === 'po') {
      const id = crypto.randomUUID();
      const poNumber = await nextTableCode(db, {
        table: 'purchase_orders',
        column: 'po_number',
        businessId: auth.user.businessId,
        prefix: 'PO-',
        startAt: 1,
        pad: 4,
      });
      await db
        .prepare(
          `INSERT INTO purchase_orders (id, business_id, branch_id, supplier_id, po_number, order_date, expected_date, total_paise, status, notes, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?, ?)`
        )
        .run(id, auth.user.businessId, body.branchId, body.supplierId, poNumber, todayISOIST(), body.expectedDate || null, toPaise(Number(body.totalRupees || 0)), body.notes || null, auth.user.userId);
      return NextResponse.json({ ok: true, id, poNumber }, { status: 201 });
    }

    if (body.kind === 'return') {
      const pur = await db
        .prepare('SELECT * FROM purchases WHERE id = ? AND business_id = ?')
        .get<Record<string, unknown>>(body.purchaseId, auth.user.businessId);
      if (!pur) return NextResponse.json({ error: 'Purchase not found' }, { status: 404 });
      const amtPaise = toPaise(Number(body.totalRupees || 0));
      const id = crypto.randomUUID();
      const returnNumber = await nextTableCode(db, {
        table: 'purchase_returns',
        column: 'return_number',
        businessId: auth.user.businessId,
        prefix: 'PRET-',
        startAt: 1,
        pad: 4,
      });
      await db.transaction(async () => {
        await db
          .prepare(
            `INSERT INTO purchase_returns (id, business_id, purchase_id, supplier_id, return_number, total_paise, reason, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(id, auth.user.businessId, body.purchaseId, String(pur.supplier_id), returnNumber, amtPaise, String(body.reason || 'Damaged / Returned'), auth.user.userId);
        await db
          .prepare('UPDATE suppliers SET outstanding_paise = MAX(0, outstanding_paise - ?) WHERE id = ?')
          .run(amtPaise, String(pur.supplier_id));
      });
      return NextResponse.json({ ok: true, id, returnNumber }, { status: 201 });
    }

    // Smart Auto-Resolve: auto-create missing Supplier and/or Products from scanned PDF/Excel/Photo bill
    let resolvedSupplierId = String(body.supplierId || '').trim();
    let autoCreatedSupplier = false;
    let autoCreatedProducts = 0;

    if (!resolvedSupplierId && body.autoSupplier && typeof body.autoSupplier === 'object') {
      const sup = body.autoSupplier as Record<string, unknown>;
      const supName = String(sup.name || '').trim();
      const supMobile = String(sup.mobile || '').replace(/\D/g, '').slice(-10);
      const supGstin = String(sup.gstin || '').trim().toUpperCase();
      const supAddr = String(sup.address || '').trim();

      if (!supName && !supMobile && !supGstin) {
        return NextResponse.json({ error: 'Select a supplier or provide scanned supplier details.' }, { status: 400 });
      }

      let foundSup: { id: string } | undefined;
      if (supGstin) {
        foundSup = await db
          .prepare('SELECT id FROM suppliers WHERE business_id = ? AND upper(COALESCE(gstin,\'\')) = ? AND deleted_at IS NULL LIMIT 1')
          .get<{ id: string }>(auth.user.businessId, supGstin);
      }
      if (!foundSup && supMobile.length === 10) {
        foundSup = await db
          .prepare("SELECT id FROM suppliers WHERE business_id = ? AND replace(replace(replace(COALESCE(mobile,''),' ',''),'-',''),'+','') LIKE ? AND deleted_at IS NULL LIMIT 1")
          .get<{ id: string }>(auth.user.businessId, `%${supMobile}`);
      }
      if (!foundSup && supName) {
        foundSup = await db
          .prepare('SELECT id FROM suppliers WHERE business_id = ? AND lower(name) = lower(?) AND deleted_at IS NULL LIMIT 1')
          .get<{ id: string }>(auth.user.businessId, supName);
      }

      if (foundSup) {
        resolvedSupplierId = foundSup.id;
      } else {
        const supCode = await nextTableCode(db, {
          table: 'suppliers',
          column: 'supplier_code',
          businessId: auth.user.businessId,
          prefix: 'SUP-',
          startAt: 1,
          pad: 3,
        });
        resolvedSupplierId = crypto.randomUUID();
        await db
          .prepare(
            `INSERT INTO suppliers (id, business_id, supplier_code, name, company_name, mobile, whatsapp, address, gstin, opening_balance_paise, outstanding_paise)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0)`
          )
          .run(
            resolvedSupplierId,
            auth.user.businessId,
            supCode,
            supName || `Supplier ${supMobile || supCode}`,
            supName || null,
            supMobile || null,
            supMobile || null,
            supAddr || null,
            supGstin || null
          );
        autoCreatedSupplier = true;
      }
    }

    const branchId = String(body.branchId || auth.user.defaultBranchId || '').trim() ||
      (await db.prepare('SELECT id FROM branches WHERE business_id = ? ORDER BY is_head_office DESC, code ASC LIMIT 1').get<{ id: string }>(auth.user.businessId))?.id || '';

    const allSkuRows = await db
      .prepare('SELECT sku FROM products WHERE business_id = ?')
      .all<{ sku: string }>(auth.user.businessId);
    const usedSkus = new Set(allSkuRows.map((r) => String(r.sku || '').trim().toLowerCase()).filter(Boolean));
    const nextUniqueSku = (desired: string): string => {
      const base = desired.trim() || `SKU-${Date.now().toString().slice(-5)}`;
      let candidate = base;
      let n = 2;
      while (usedSkus.has(candidate.toLowerCase())) {
        candidate = `${base}-${n}`;
        n += 1;
      }
      usedSkus.add(candidate.toLowerCase());
      return candidate;
    };

    const rawItems = Array.isArray(body.items) ? (body.items as Array<Record<string, unknown>>) : [];
    const resolvedItems = [];
    for (let i = 0; i < rawItems.length; i++) {
      const it = rawItems[i];
      const itemType = it.itemType === 'raw_material' ? 'raw_material' : 'product';
      let itemId = String(it.itemId || '').trim();
      const itemName = String(it.itemName || '').trim();
      const unitCost = Math.max(0, Number(it.unitPriceRupees || 0));
      const unit = String(it.unit || 'pcs');
      const taxRate = Math.max(0, Number(it.taxRate || 0));

      if (!itemId && itemName) {
        if (itemType === 'raw_material') {
          const rm = await db
            .prepare('SELECT id FROM raw_materials WHERE business_id = ? AND lower(name) = lower(?) LIMIT 1')
            .get<{ id: string }>(auth.user.businessId, itemName);
          if (rm) {
            itemId = rm.id;
          } else {
            itemId = crypto.randomUUID();
            await db
              .prepare(
                `INSERT INTO raw_materials (id, business_id, code, name, material_type, unit, cost_per_unit_paise, current_qty, min_qty)
                 VALUES (?, ?, ?, ?, 'flex_roll', ?, ?, 0, 10)`
              )
              .run(itemId, auth.user.businessId, `RM-${Date.now().toString().slice(-5)}-${i}`, itemName, unit, toPaise(unitCost));
            autoCreatedProducts++;
          }
        } else {
          const reqSku = String(it.sku || '').trim();
          const matchBySku = reqSku && !reqSku.toLowerCase().startsWith('imp-');
          const prod = matchBySku
            ? await db
                .prepare('SELECT id FROM products WHERE business_id = ? AND deleted_at IS NULL AND (lower(name) = lower(?) OR lower(sku) = lower(?)) LIMIT 1')
                .get<{ id: string }>(auth.user.businessId, itemName, reqSku)
            : await db
                .prepare('SELECT id FROM products WHERE business_id = ? AND lower(name) = lower(?) AND deleted_at IS NULL LIMIT 1')
                .get<{ id: string }>(auth.user.businessId, itemName);
          if (prod) {
            itemId = prod.id;
          } else {
            itemId = crypto.randomUUID();
            const sku = nextUniqueSku(reqSku || `SKU-${Date.now().toString().slice(-5)}-${i + 1}`);
            const barcode = `PH${Date.now().toString().slice(-7)}${String(i).padStart(2, '0')}${Math.floor(Math.random() * 90 + 10)}`;
            const costP = toPaise(unitCost);
            const customSell = Number(it.sellingPriceRupees || 0);
            const customMrp = Number(it.mrpRupees || 0);
            const sellP = customSell > 0 ? toPaise(customSell) : Math.max(costP, toPaise(Math.round(unitCost * 1.2)));
            const mrpP = customMrp > 0 ? toPaise(customMrp) : sellP;
            const hsnCode = String(it.hsnCode || '').trim() || null;
            // opening_stock = 0 so receivePurchaseAtomic adds the exact purchased qty once
            await db
              .prepare(
                `INSERT INTO products (id, business_id, supplier_id, sku, barcode, name, hsn_code, purchase_price_paise, cost_price_paise, mrp_paise, selling_price_paise, wholesale_price_paise, opening_stock, min_stock, max_stock, unit, gst_rate, is_active)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 5, 200, ?, ?, 1)`
              )
              .run(itemId, auth.user.businessId, resolvedSupplierId || null, sku, barcode, itemName, hsnCode, costP, costP, mrpP, sellP, costP, unit, taxRate);
            await db
              .prepare("INSERT INTO inventory (id, business_id, branch_id, item_type, item_id, qty_on_hand, avg_cost_paise) VALUES (?, ?, ?, 'product', ?, 0, ?)")
              .run(crypto.randomUUID(), auth.user.businessId, branchId, itemId, costP);
            await db
              .prepare("INSERT INTO product_barcodes (id, product_id, barcode, format, is_primary) VALUES (?, ?, ?, 'CODE128', 1)")
              .run(crypto.randomUUID(), itemId, barcode);
            autoCreatedProducts++;
          }
        }
      }

      resolvedItems.push({
        itemType,
        itemId,
        itemName: itemName || 'Item',
        qty: Number(it.qty || 0),
        unitPriceRupees: unitCost,
        sellingPriceRupees: Number(it.sellingPriceRupees || 0) > 0 ? Number(it.sellingPriceRupees) : undefined,
        mrpRupees: Number(it.mrpRupees || 0) > 0 ? Number(it.mrpRupees) : undefined,
        discountRupees: Number(it.discountRupees || 0),
        taxRate,
      });
    }

    const parsed = purchaseSchema.safeParse({
      ...body,
      branchId,
      supplierId: resolvedSupplierId,
      items: resolvedItems,
    });
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid purchase' }, { status: 400 });
    const result = await receivePurchaseAtomic(db, {
      ...parsed.data,
      businessId: auth.user.businessId,
      userId: auth.user.userId,
      userName: auth.user.name,
    });
    return NextResponse.json(
      { ok: true, ...result, autoCreatedSupplier, autoCreatedProducts },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}
