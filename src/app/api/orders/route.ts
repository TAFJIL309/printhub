import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { printOrderSchema } from '@/lib/validation';
import { toPaise } from '@/lib/format';
import { logAudit } from '@/lib/db/transactions';
import { nextPrintOrderNumber } from '@/lib/db/sequences';
import {
  normalizeOrderSubmission,
  recordOrderAdvancePayments,
  resolveOrCreateOrderCustomer,
} from '@/lib/db/print-orders';
import { getErrorMessage } from '@/lib/http';

export async function GET(req: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const db = getAsyncDb(auth.user.workspaceMode);
  const status = new URL(req.url).searchParams.get('status') || '';

  const rows = await db
    .prepare(
      `SELECT po.*, c.name AS customer_name, c.mobile AS customer_mobile, c.address AS customer_address,
              d.name AS designer_name, op.name AS operator_name, m.name AS machine_name,
              pj.id AS job_id, pj.job_card_number, pj.qr_payload,
              inv.id AS invoice_id, inv.invoice_number,
              (SELECT COUNT(*) FROM design_files df WHERE df.print_order_id = po.id) AS design_file_count
       FROM print_orders po
       JOIN customers c ON c.id = po.customer_id
       LEFT JOIN employees d ON d.id = po.assigned_designer_id
       LEFT JOIN employees op ON op.id = po.assigned_operator_id
       LEFT JOIN machines m ON m.id = po.machine_id
       LEFT JOIN production_jobs pj ON pj.print_order_id = po.id
       LEFT JOIN invoices inv ON inv.sale_id = po.sale_id
       WHERE po.business_id = ? ${status ? 'AND po.status = ?' : ''}
       ORDER BY po.created_at DESC`
    )
    .all(...(status ? [auth.user.businessId, status] : [auth.user.businessId]));
  return NextResponse.json({ orders: rows });
}

export async function POST(req: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  try {
    const body = await req.json();
    const parsed = printOrderSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid order' }, { status: 400 });
    const d = parsed.data;
    const db = getAsyncDb(auth.user.workspaceMode);

    const result = await db.transaction(async () => {
      // Resolve branch (fallback to head office / default branch if omitted)
      let branchId = d.branchId && d.branchId.trim() ? d.branchId.trim() : '';
      if (!branchId) {
        const br = await db
          .prepare('SELECT id FROM branches WHERE business_id = ? ORDER BY is_head_office DESC, code ASC LIMIT 1')
          .get<{ id: string }>(auth.user.businessId);
        if (!br) throw new Error('No branch configured. Please complete shop setup first.');
        branchId = br.id;
      }

      // Resolve or auto-create customer from Name + Mobile right inside Print Order
      const { customerId, customerName, customerMobile, customerCreated } =
        await resolveOrCreateOrderCustomer(db, {
          businessId: auth.user.businessId,
          customerId: d.customerId,
          customerName: d.customerName,
          customerMobile: d.customerMobile,
          customerAddress: d.customerAddress,
        });

      const norm = normalizeOrderSubmission(d);
      const orderNumber = await nextPrintOrderNumber(db, auth.user.businessId);
      const orderId = crypto.randomUUID();
      const splitPays = (d.advancePayments || []).filter((p) => Number(p.amountRupees) > 0);
      const rawAdvPaise =
        splitPays.length > 0
          ? splitPays.reduce((sum, p) => sum + toPaise(p.amountRupees), 0)
          : toPaise(d.advanceRupees);
      const advPaise = Math.min(norm.amtPaise, rawAdvPaise);
      const remPaise = Math.max(0, norm.amtPaise - advPaise);

      await db
        .prepare(
          `INSERT INTO print_orders (id, business_id, branch_id, customer_id, service_id, order_number, service_type, dimensions, width_ft, height_ft, qty, delivery_date, delivery_time, priority, status, material, instructions, order_amount_paise, advance_paise, remaining_paise, assigned_designer_id, assigned_operator_id, machine_id, items_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new_order', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          orderId,
          auth.user.businessId,
          branchId,
          customerId,
          norm.finalServiceId,
          orderNumber,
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
          d.assignedDesignerId || null,
          d.assignedOperatorId || null,
          d.machineId || null,
          norm.itemsJson
        );

      const jobCardNumber = `JC-${orderNumber}`;
      await db
        .prepare('INSERT INTO production_jobs (id, business_id, print_order_id, job_card_number, stage, machine_id, qr_payload) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(crypto.randomUUID(), auth.user.businessId, orderId, jobCardNumber, 'new_order', d.machineId || null, `PRINTHUB:JOB:${orderNumber}`);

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

      await logAudit(db, { businessId: auth.user.businessId, userId: auth.user.userId, userName: auth.user.name, action: 'CREATE_PRINT_ORDER', entityType: 'print_order', entityId: orderId, details: { orderNumber, serviceType: norm.finalServiceType, amtPaise: norm.amtPaise, customerCreated } });
      return { orderId, orderNumber, jobCardNumber, customerId, customerName, customerMobile, customerCreated };
    });

    return NextResponse.json({ ok: true, ...result }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}

export async function DELETE(req: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  try {
    const id = new URL(req.url).searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'Order ID required' }, { status: 400 });
    const db = getAsyncDb(auth.user.workspaceMode);
    const po = await db
      .prepare('SELECT id, order_number, sale_id FROM print_orders WHERE id = ? AND business_id = ? LIMIT 1')
      .get<{ id: string; order_number: string; sale_id: string | null }>(id, auth.user.businessId);
    if (!po) return NextResponse.json({ error: 'Print order not found' }, { status: 404 });
    await db.transaction(async () => {
      await db.prepare('DELETE FROM production_jobs WHERE print_order_id = ?').run(id);
      if (!po.sale_id) {
        await db
          .prepare('DELETE FROM payments WHERE business_id = ? AND (payment_number = ? OR payment_number LIKE ?)')
          .run(auth.user.businessId, `ADV-${po.order_number}`, `ADV-${po.order_number}-%`);
      }
      await db.prepare('DELETE FROM print_orders WHERE id = ? AND business_id = ?').run(id, auth.user.businessId);
      await logAudit(db, {
        businessId: auth.user.businessId,
        userId: auth.user.userId,
        userName: auth.user.name,
        action: 'DELETE_PRINT_ORDER',
        entityType: 'print_order',
        entityId: id,
        details: { orderNumber: po.order_number },
      });
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}
