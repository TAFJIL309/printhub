import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { logAudit } from '@/lib/db/transactions';
import {
  normalizeOrderSubmission,
  recordOrderAdvancePayments,
  resolveOrCreateOrderCustomer,
} from '@/lib/db/print-orders';
import { toPaise } from '@/lib/format';
import { printOrderSchema } from '@/lib/validation';
import { getErrorMessage, isUuid } from '@/lib/http';

export async function GET(_req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const { id } = await context.params;
  const cleanId = id.trim();
  const db = getAsyncDb(auth.user.workspaceMode);

  const order = await db
    .prepare(
      `SELECT po.*, c.name AS customer_name, c.mobile AS customer_mobile, c.address AS customer_address,
              d.name AS designer_name, op.name AS operator_name, m.name AS machine_name,
              pj.job_card_number, pj.qr_payload, b.name AS branch_name
       FROM print_orders po
       JOIN customers c ON c.id = po.customer_id
       JOIN branches b ON b.id = po.branch_id
       LEFT JOIN employees d ON d.id = po.assigned_designer_id
       LEFT JOIN employees op ON op.id = po.assigned_operator_id
       LEFT JOIN machines m ON m.id = po.machine_id
       LEFT JOIN production_jobs pj ON pj.print_order_id = po.id
       WHERE ${isUuid(cleanId) ? 'po.id = ?' : 'po.order_number = ?'} AND po.business_id = ?`
    )
    .get<Record<string, unknown>>(cleanId, auth.user.businessId);
  if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 });

  const [consumptions, files] = await Promise.all([
    db
      .prepare(
        `SELECT mc.*, rm.name AS material_name, rm.unit FROM material_consumption mc
         JOIN raw_materials rm ON rm.id = mc.raw_material_id WHERE mc.print_order_id = ?`
      )
      .all(String(order.id)),
    db.prepare('SELECT * FROM design_files WHERE print_order_id = ? ORDER BY created_at DESC').all(String(order.id)),
  ]);

  return NextResponse.json({ order, consumptions, files });
}

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const { id } = await context.params;
  if (!isUuid(id)) return NextResponse.json({ error: 'Order not found' }, { status: 404 });
  const body = (await req.json()) as Record<string, unknown> & {
    action?: string;
    status?: string;
    customerApproved?: boolean;
    consumeMaterialId?: string;
    qtyUsed?: number;
    wastageQty?: number;
    offcutQty?: number;
  };
  const db = getAsyncDb(auth.user.workspaceMode);

  try {
    if (body.action === 'edit' || body.serviceType !== undefined || Array.isArray(body.items)) {
      const parsed = printOrderSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid order data' }, { status: 400 });
      }
      const d = parsed.data;
      const editResult = await db.transaction(async () => {
        const existing = await db
          .prepare('SELECT * FROM print_orders WHERE id = ? AND business_id = ?')
          .get<Record<string, unknown>>(id, auth.user.businessId);
        if (!existing) throw new Error('Order not found');

        const { customerId, customerName, customerMobile, customerCreated } =
          await resolveOrCreateOrderCustomer(db, {
            businessId: auth.user.businessId,
            customerId: d.customerId,
            customerName: d.customerName,
            customerMobile: d.customerMobile,
            customerAddress: d.customerAddress,
          });

        const norm = normalizeOrderSubmission(d);
        const orderNumber = String(existing.order_number);
        const branchId = String(existing.branch_id);

        let advPaise = Math.min(norm.amtPaise, Number(existing.advance_paise || 0));
        if (!existing.sale_id) {
          const splitPays = (d.advancePayments || []).filter((p) => Number(p.amountRupees) > 0);
          const rawAdvPaise =
            splitPays.length > 0
              ? splitPays.reduce((sum, p) => sum + toPaise(p.amountRupees), 0)
              : toPaise(d.advanceRupees);
          advPaise = Math.min(norm.amtPaise, rawAdvPaise);

          await db
            .prepare('DELETE FROM payments WHERE business_id = ? AND (payment_number = ? OR payment_number LIKE ?)')
            .run(auth.user.businessId, `ADV-${orderNumber}`, `ADV-${orderNumber}-%`);

          if (splitPays.length > 0 || advPaise > 0) {
            await recordOrderAdvancePayments(db, {
              businessId: auth.user.businessId,
              branchId,
              customerId,
              orderNumber,
              userId: auth.user.userId,
              advPaise,
              advanceMethod: d.advanceMethod,
              splitPays,
            });
          }
        }
        const remPaise = Math.max(0, norm.amtPaise - advPaise);

        await db
          .prepare(
            `UPDATE print_orders
             SET customer_id = ?, service_id = ?, service_type = ?, dimensions = ?,
                 width_ft = ?, height_ft = ?, qty = ?, delivery_date = ?, delivery_time = ?,
                 priority = ?, material = ?, instructions = ?, order_amount_paise = ?,
                 advance_paise = ?, remaining_paise = ?, items_json = ?, updated_at = datetime('now')
             WHERE id = ? AND business_id = ?`
          )
          .run(
            existing.sale_id ? String(existing.customer_id) : customerId,
            norm.finalServiceId,
            norm.finalServiceType,
            norm.finalDimensions || null,
            norm.finalWidthFt,
            norm.finalHeightFt,
            norm.finalQty,
            d.deliveryDate || null,
            d.deliveryTime || null,
            d.priority,
            norm.finalMaterial,
            d.instructions || null,
            norm.amtPaise,
            advPaise,
            remPaise,
            norm.itemsJson,
            id,
            auth.user.businessId
          );

        await logAudit(db, {
          businessId: auth.user.businessId,
          userId: auth.user.userId,
          userName: auth.user.name,
          action: 'EDIT_PRINT_ORDER',
          entityType: 'print_order',
          entityId: id,
          details: { orderNumber, serviceType: norm.finalServiceType, amtPaise: norm.amtPaise, advPaise },
        });

        return {
          orderId: id,
          orderNumber,
          customerId,
          customerName,
          customerMobile,
          customerCreated,
          linkedSaleId: existing.sale_id ? String(existing.sale_id) : null,
        };
      });
      return NextResponse.json({ ok: true, ...editResult });
    }

    await db.transaction(async () => {
      if (body.status) {
        await db
          .prepare("UPDATE print_orders SET status = ?, updated_at = datetime('now') WHERE id = ? AND business_id = ?")
          .run(body.status, id, auth.user.businessId);
        await db.prepare('UPDATE production_jobs SET stage = ? WHERE print_order_id = ?').run(body.status, id);
        await logAudit(db, { businessId: auth.user.businessId, userId: auth.user.userId, userName: auth.user.name, action: 'ORDER_STATUS_CHANGE', entityType: 'print_order', entityId: id, details: { status: body.status } });
      }
      if (body.customerApproved !== undefined) {
        await db.prepare('UPDATE print_orders SET customer_approved = ? WHERE id = ?').run(body.customerApproved ? 1 : 0, id);
      }
      if (body.consumeMaterialId && body.qtyUsed && body.qtyUsed > 0) {
        if (!isUuid(body.consumeMaterialId)) throw new Error('Raw material not found');
        const rm = await db
          .prepare('SELECT * FROM raw_materials WHERE id = ? AND business_id = ?')
          .get<Record<string, unknown>>(body.consumeMaterialId, auth.user.businessId);
        if (!rm) throw new Error('Raw material not found');
        const totalDeduct = body.qtyUsed + (body.wastageQty || 0);
        if (Number(rm.current_qty) < totalDeduct) {
          throw new Error(`Insufficient raw material "${rm.name}". Available: ${rm.current_qty}, needed: ${totalDeduct}`);
        }
        const costPaise = Math.round(totalDeduct * Number(rm.cost_per_unit_paise));
        await db
          .prepare(
            `UPDATE raw_materials SET current_qty = current_qty - ?, remaining_area_sqft = CASE WHEN remaining_area_sqft IS NOT NULL THEN MAX(0, remaining_area_sqft - ?) ELSE NULL END, wastage_qty = wastage_qty + ?, offcut_qty = offcut_qty + ?, updated_at = datetime('now') WHERE id = ?`
          )
          .run(totalDeduct, totalDeduct, body.wastageQty || 0, body.offcutQty || 0, body.consumeMaterialId);
        await db
          .prepare(
            'INSERT INTO material_consumption (id, business_id, print_order_id, raw_material_id, qty_used, wastage_qty, offcut_qty, cost_paise, consumed_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
          )
          .run(crypto.randomUUID(), auth.user.businessId, id, body.consumeMaterialId, body.qtyUsed, body.wastageQty || 0, body.offcutQty || 0, costPaise, auth.user.userId);
      }
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}
