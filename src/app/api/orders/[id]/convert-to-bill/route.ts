import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { completeSaleAtomic, logAudit } from '@/lib/db/transactions';
import { postJournalEntry } from '@/lib/db/accounting';
import { toPaise } from '@/lib/format';
import {
  computePrintOrderItemArea,
  formatPrintOrderItemDims,
  parseOrderItemsFromRecord,
} from '@/lib/print-order-items';
import { getErrorMessage, isUuid } from '@/lib/http';

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const { id } = await context.params;

  try {
    const body = (await req.json().catch(() => ({}))) as {
      isGstInvoice?: boolean;
      markDelivered?: boolean;
      payments?: Array<{
        method: string;
        amountRupees: number;
        referenceNumber?: string;
        bankAccountId?: string | null;
        upiAccountId?: string | null;
      }>;
    };

    const cleanId = id.trim();
    const db = getAsyncDb(auth.user.workspaceMode);
    const order = await db
      .prepare(`SELECT * FROM print_orders WHERE ${isUuid(cleanId) ? 'id = ?' : 'order_number = ?'} AND business_id = ?`)
      .get<Record<string, unknown>>(cleanId, auth.user.businessId);
    if (!order) return NextResponse.json({ error: 'Print order not found.' }, { status: 404 });

    if (order.sale_id) {
      const existingInv = await db
        .prepare('SELECT id, invoice_number FROM invoices WHERE sale_id = ? LIMIT 1')
        .get<{ id: string; invoice_number: string }>(String(order.sale_id));
      return NextResponse.json({
        ok: true,
        alreadyConverted: true,
        saleId: String(order.sale_id),
        invoiceId: existingInv?.id || null,
        invoiceNumber: existingInv?.invoice_number || null,
      });
    }

    const orderTotalPaise = Number(order.order_amount_paise || 0);
    const advancePaise = Number(order.advance_paise || 0);
    const remainingPaise = Math.max(0, orderTotalPaise - advancePaise);
    const incomingPayments = (body.payments || [])
      .filter((p) => p.method !== 'credit' && Number(p.amountRupees) > 0)
      .map((p) => ({
        method: p.method,
        amountRupees: Math.min(Number(p.amountRupees), remainingPaise / 100),
        referenceNumber: p.referenceNumber,
        bankAccountId: p.bankAccountId ?? null,
        upiAccountId: p.upiAccountId ?? null,
      }));

    const parsedOrderItems = parseOrderItemsFromRecord(order);
    const saleItems = parsedOrderItems.map((it) => {
      const area = computePrintOrderItemArea(it);
      const qty = Math.max(1, Number(it.qty || 1));
      const extraRupees = Math.round(((it.designChargeRupees || 0) + (it.extraChargeRupees || 0)) * 100) / 100;
      const dimLabel = it.dimensions?.trim() || formatPrintOrderItemDims(it);
      const qualTag = it.printQuality?.trim() ? ` · ${it.printQuality.trim()}` : '';
      const nameWithDims = `${it.serviceType}${dimLabel ? ` (${dimLabel}${qualTag})` : qualTag ? ` (${qualTag.slice(3)})` : ''}`;
      return {
        itemType: 'service' as const,
        itemId: it.serviceId ? String(it.serviceId) : null,
        itemName: nameWithDims,
        pricingUnit: area > 0 ? 'sq_ft' : 'piece',
        widthFt: it.widthFt > 0 ? it.widthFt : null,
        heightFt: it.heightFt > 0 ? it.heightFt : null,
        areaSqFt: area > 0 ? area : null,
        qty,
        unitPriceRupees: Number(it.ratePerUnit || 0),
        discountRupees: 0,
        taxRate: 0,
        extraChargesRupees: extraRupees,
        metadata: {
          sourceOrderId: order.id,
          sourceOrderNumber: order.order_number,
          advanceAdjustedRupees: advancePaise / 100,
        },
      };
    });

    const itemsSumPaise = saleItems.reduce((sum, it) => {
      const effectiveQty = it.areaSqFt && it.areaSqFt > 0 ? it.areaSqFt : it.qty;
      return sum + Math.round(effectiveQty * toPaise(it.unitPriceRupees)) + toPaise(it.extraChargesRupees || 0);
    }, 0);
    const diffPaise = orderTotalPaise - itemsSumPaise;
    const overallDiscountRupees = diffPaise < 0 ? Math.abs(diffPaise) / 100 : 0;
    const additionalChargesRupees = diffPaise > 0 ? diffPaise / 100 : 0;

    // Create invoice + adjust advance + link print order inside ONE atomic transaction
    const converted = await db.transaction(async () => {
      const sale = await completeSaleAtomic(db, {
        businessId: auth.user.businessId,
        branchId: String(order.branch_id),
        customerId: String(order.customer_id),
        userId: auth.user.userId,
        userName: auth.user.name,
        isGstInvoice: Boolean(body.isGstInvoice),
        taxInclusive: false,
        overallDiscountRupees,
        overallDiscountPercent: 0,
        deliveryChargeRupees: 0,
        designChargeRupees: 0,
        installationChargeRupees: 0,
        additionalChargesRupees,
        applyRoundOff: diffPaise === 0,
        notes: `Converted from Print Order ${String(order.order_number)}${order.dimensions ? ` (${order.dimensions})` : ''}`,
        idempotencyKey: `order-bill-${String(order.id)}`,
        createPrintJob: false,
        items: saleItems,
        payments: incomingPayments,
      });

      let finalPaidPaise = sale.paidPaise;
      let finalDuePaise = sale.duePaise;

      if (advancePaise > 0) {
        const alreadyAdjusted = await db
          .prepare("SELECT id FROM customer_ledger WHERE business_id = ? AND reference_type = 'advance_adjust' AND reference_id = ? LIMIT 1")
          .get<{ id: string }>(auth.user.businessId, sale.saleId);

        if (!alreadyAdjusted) {
          const appliedAdv = Math.min(advancePaise, finalDuePaise);
          if (appliedAdv > 0) {
            finalPaidPaise += appliedAdv;
            finalDuePaise = Math.max(0, finalDuePaise - appliedAdv);
            const payStatus = finalDuePaise === 0 ? 'paid' : 'partial';

            await db
              .prepare('UPDATE sales SET paid_paise = ?, due_paise = ?, payment_status = ? WHERE id = ?')
              .run(finalPaidPaise, finalDuePaise, payStatus, sale.saleId);

            const cust = await db
              .prepare('SELECT outstanding_paise FROM customers WHERE id = ?')
              .get<{ outstanding_paise: number }>(String(order.customer_id));
            const newOut = Math.max(0, Number(cust?.outstanding_paise || 0) - appliedAdv);
            await db
              .prepare('UPDATE customers SET outstanding_paise = ? WHERE id = ?')
              .run(newOut, String(order.customer_id));

            await db
              .prepare(
                `INSERT INTO customer_ledger (id, business_id, customer_id, reference_type, reference_id, entry_type, description, debit_paise, credit_paise, balance_after_paise, created_by)
                 VALUES (?, ?, ?, 'advance_adjust', ?, 'adjustment', ?, 0, ?, ?, ?)`
              )
              .run(
                crypto.randomUUID(),
                auth.user.businessId,
                String(order.customer_id),
                sale.saleId,
                `Advance adjusted from ${String(order.order_number)}`,
                appliedAdv,
                newOut,
                auth.user.userId
              );

            // Find advance payment mode so Cash/UPI/Bank ledger stays exact
            const advPay = await db
              .prepare('SELECT method FROM payments WHERE business_id = ? AND payment_number = ? LIMIT 1')
              .get<{ method: string }>(auth.user.businessId, `ADV-${String(order.order_number)}`);
            const method = advPay?.method || 'cash';
            const cashCode = method === 'upi' || method === 'qr' ? '1020' : method === 'bank_transfer' ? '1010' : '1000';

            await postJournalEntry(db, {
              businessId: auth.user.businessId,
              branchId: String(order.branch_id),
              referenceType: 'advance_adjust',
              referenceId: sale.saleId,
              narration: `Advance from ${String(order.order_number)} adjusted against ${sale.invoiceNumber}`,
              createdBy: auth.user.userId,
              lines: [
                { accountCode: cashCode, debitPaise: appliedAdv, description: `Advance ${String(order.order_number)}` },
                { accountCode: '1100', creditPaise: appliedAdv, description: `Receivable cleared ${sale.invoiceNumber}` },
              ],
            });
          }
        }
      }

      const newStatus = body.markDelivered ? 'delivered' : String(order.status);
      await db
        .prepare(
          `UPDATE print_orders SET sale_id = ?, remaining_paise = ?, status = ?, updated_at = datetime('now') WHERE id = ?`
        )
        .run(sale.saleId, finalDuePaise, newStatus, String(order.id));
      if (body.markDelivered) {
        await db.prepare('UPDATE production_jobs SET stage = ? WHERE print_order_id = ?').run('delivered', String(order.id));
      }

      await logAudit(db, {
        businessId: auth.user.businessId,
        userId: auth.user.userId,
        userName: auth.user.name,
        action: 'CONVERT_ORDER_TO_BILL',
        entityType: 'print_order',
        entityId: String(order.id),
        details: {
          orderNumber: order.order_number,
          invoiceNumber: sale.invoiceNumber,
          advanceAdjustedPaise: toPaise(advancePaise / 100),
          finalDuePaise,
        },
      });

      return sale;
    });

    return NextResponse.json({
      ok: true,
      saleId: converted.saleId,
      invoiceId: converted.invoiceId,
      invoiceNumber: converted.invoiceNumber,
    });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}
