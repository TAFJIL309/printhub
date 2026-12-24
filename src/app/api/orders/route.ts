import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { printOrderSchema } from '@/lib/validation';
import { toPaise } from '@/lib/format';
import { logAudit } from '@/lib/db/transactions';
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
      let customerId = d.customerId && d.customerId.trim() ? d.customerId.trim() : '';
      let customerCreated = false;
      let customerName = (d.customerName || '').trim();
      let customerMobile = (d.customerMobile || '').trim();

      if (customerId) {
        const existing = await db
          .prepare('SELECT id, name, mobile FROM customers WHERE id = ? AND business_id = ? AND deleted_at IS NULL')
          .get<{ id: string; name: string; mobile: string | null }>(customerId, auth.user.businessId);
        if (existing) {
          customerName = existing.name;
          customerMobile = existing.mobile || customerMobile;
        } else {
          customerId = '';
        }
      }

      if (!customerId && customerMobile) {
        const digits = customerMobile.replace(/\D/g, '');
        if (digits.length >= 10) {
          const match = await db
            .prepare(
              `SELECT id, name, mobile FROM customers
               WHERE business_id = ? AND deleted_at IS NULL
                 AND replace(replace(replace(COALESCE(mobile,''),' ',''),'-',''),'+','') LIKE ?
               LIMIT 1`
            )
            .get<{ id: string; name: string; mobile: string | null }>(auth.user.businessId, `%${digits.slice(-10)}%`);
          if (match) {
            customerId = match.id;
            customerName = customerName || match.name;
            customerMobile = match.mobile || customerMobile;
          }
        }
      }

      if (!customerId) {
        if (!customerName || customerName.length < 2) {
          throw new Error('Customer Name is required to create a new print order.');
        }
        const existingCodes = await db
          .prepare('SELECT customer_code FROM customers WHERE business_id = ?')
          .all<{ customer_code: string }>(auth.user.businessId);
        let maxCustSeq = 0;
        for (const row of existingCodes) {
          const m = /^CUST-(\d+)$/i.exec(String(row.customer_code || '').trim());
          if (m) maxCustSeq = Math.max(maxCustSeq, Number(m[1]));
        }
        const custCode = `CUST-${String(maxCustSeq + 1).padStart(4, '0')}`;
        customerId = crypto.randomUUID();
        await db
          .prepare(
            `INSERT INTO customers (id, business_id, customer_code, name, mobile, whatsapp, address, category, credit_limit_paise, opening_balance_paise, outstanding_paise)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'retail', 0, 0, 0)`
          )
          .run(
            customerId,
            auth.user.businessId,
            custCode,
            customerName,
            customerMobile || null,
            customerMobile || null,
            d.customerAddress?.trim() || null
          );
        customerCreated = true;
      }

      // Pick a strictly unused PO number across print_orders AND advance payments (even after deletions!)
      const [existingOrders, existingAdvPayments] = await Promise.all([
        db.prepare('SELECT order_number FROM print_orders WHERE business_id = ?').all<{ order_number: string }>(auth.user.businessId),
        db
          .prepare("SELECT payment_number FROM payments WHERE business_id = ? AND payment_number LIKE 'ADV-PO-%'")
          .all<{ payment_number: string }>(auth.user.businessId),
      ]);
      const usedOrderNums = new Set<string>();
      const usedPayNums = new Set<string>();
      let maxPoSeq = 100;
      for (const r of existingOrders) {
        const num = String(r.order_number || '').trim();
        usedOrderNums.add(num);
        const m = /^PO-(\d+)$/i.exec(num);
        if (m) maxPoSeq = Math.max(maxPoSeq, Number(m[1]));
      }
      for (const r of existingAdvPayments) {
        const pn = String(r.payment_number || '').trim();
        usedPayNums.add(pn);
        const m = /^ADV-PO-(\d+)(?:-\d+)?$/i.exec(pn);
        if (m) maxPoSeq = Math.max(maxPoSeq, Number(m[1]));
      }
      let nextPoSeq = maxPoSeq + 1;
      let orderNumber = `PO-${nextPoSeq}`;
      while (usedOrderNums.has(orderNumber) || usedPayNums.has(`ADV-${orderNumber}`)) {
        nextPoSeq += 1;
        orderNumber = `PO-${nextPoSeq}`;
      }
      const orderId = crypto.randomUUID();
      const amtPaise = toPaise(d.orderAmountRupees);
      const splitPays = (d.advancePayments || []).filter((p) => Number(p.amountRupees) > 0);
      const rawAdvPaise =
        splitPays.length > 0
          ? splitPays.reduce((sum, p) => sum + toPaise(p.amountRupees), 0)
          : toPaise(d.advanceRupees);
      const advPaise = Math.min(amtPaise, rawAdvPaise);
      const remPaise = Math.max(0, amtPaise - advPaise);

      await db
        .prepare(
          `INSERT INTO print_orders (id, business_id, branch_id, customer_id, service_id, order_number, service_type, dimensions, width_ft, height_ft, qty, delivery_date, delivery_time, priority, status, material, instructions, order_amount_paise, advance_paise, remaining_paise, assigned_designer_id, assigned_operator_id, machine_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new_order', ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(orderId, auth.user.businessId, branchId, customerId, d.serviceId || null, orderNumber, d.serviceType, d.dimensions || (d.widthFt && d.heightFt ? `${d.widthFt} × ${d.heightFt} ft` : null), d.widthFt || null, d.heightFt || null, d.qty, d.deliveryDate || null, d.deliveryTime || null, d.priority, d.material || null, d.instructions || null, amtPaise, advPaise, remPaise, d.assignedDesignerId || null, d.assignedOperatorId || null, d.machineId || null);

      const jobCardNumber = `JC-${orderNumber}`;
      await db
        .prepare('INSERT INTO production_jobs (id, business_id, print_order_id, job_card_number, stage, machine_id, qr_payload) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(crypto.randomUUID(), auth.user.businessId, orderId, jobCardNumber, 'new_order', d.machineId || null, `PRINTHUB:JOB:${orderNumber}`);

      if (splitPays.length > 0) {
        let idx = 1;
        for (const sp of splitPays) {
          const spPaise = toPaise(sp.amountRupees);
          if (spPaise <= 0) continue;
          let advPayNum = idx === 1 ? `ADV-${orderNumber}` : `ADV-${orderNumber}-${idx}`;
          let bump = idx;
          while (usedPayNums.has(advPayNum)) {
            bump += 1;
            advPayNum = `ADV-${orderNumber}-${bump}`;
          }
          usedPayNums.add(advPayNum);
          await db
            .prepare(
              `INSERT INTO payments (id, business_id, branch_id, payment_number, direction, party_type, party_id, method, amount_paise, notes, created_by)
               VALUES (?, ?, ?, ?, 'in', 'customer', ?, ?, ?, ?, ?)`
            )
            .run(
              crypto.randomUUID(),
              auth.user.businessId,
              branchId,
              advPayNum,
              customerId,
              sp.method,
              spPaise,
              `Split advance (${sp.method.toUpperCase()}) for ${orderNumber}`,
              auth.user.userId
            );
          idx++;
        }
      } else if (advPaise > 0) {
        let advPayNum = `ADV-${orderNumber}`;
        let bump = 1;
        while (usedPayNums.has(advPayNum)) {
          bump += 1;
          advPayNum = `ADV-${orderNumber}-${bump}`;
        }
        await db
          .prepare(
            `INSERT INTO payments (id, business_id, branch_id, payment_number, direction, party_type, party_id, method, amount_paise, notes, created_by)
             VALUES (?, ?, ?, ?, 'in', 'customer', ?, ?, ?, ?, ?)`
          )
          .run(crypto.randomUUID(), auth.user.businessId, branchId, advPayNum, customerId, d.advanceMethod, advPaise, `Advance for ${orderNumber}`, auth.user.userId);
      }

      await logAudit(db, { businessId: auth.user.businessId, userId: auth.user.userId, userName: auth.user.name, action: 'CREATE_PRINT_ORDER', entityType: 'print_order', entityId: orderId, details: { orderNumber, serviceType: d.serviceType, amtPaise, customerCreated } });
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
