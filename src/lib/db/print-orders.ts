import crypto from 'node:crypto';
import type { AsyncDb } from './adapter';
import { computeNextPrefixedNumber, nextTableCode } from './sequences';
import {
  computePrintOrderItemTotal,
  formatPrintOrderItemDims,
  summarizePrintOrderItems,
  type PrintOrderItemEntry,
} from '../print-order-items';
import { toPaise } from '../format';

export async function resolveOrCreateOrderCustomer(
  db: AsyncDb,
  params: {
    businessId: string;
    customerId?: string | null;
    customerName?: string | null;
    customerMobile?: string | null;
    customerAddress?: string | null;
  }
): Promise<{
  customerId: string;
  customerName: string;
  customerMobile: string;
  customerCreated: boolean;
}> {
  let customerId = params.customerId && params.customerId.trim() ? params.customerId.trim() : '';
  let customerCreated = false;
  let customerName = (params.customerName || '').trim();
  let customerMobile = (params.customerMobile || '').trim();

  if (customerId) {
    const existing = await db
      .prepare('SELECT id, name, mobile FROM customers WHERE id = ? AND business_id = ? AND deleted_at IS NULL')
      .get<{ id: string; name: string; mobile: string | null }>(customerId, params.businessId);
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
        .get<{ id: string; name: string; mobile: string | null }>(params.businessId, `%${digits.slice(-10)}%`);
      if (match) {
        customerId = match.id;
        customerName = customerName || match.name;
        customerMobile = match.mobile || customerMobile;
      }
    }
  }

  if (!customerId) {
    if (!customerName || customerName.length < 2) {
      throw new Error('Customer Name is required to save a print order.');
    }
    const custCode = await nextTableCode(db, {
      table: 'customers',
      column: 'customer_code',
      businessId: params.businessId,
      prefix: 'CUST-',
      startAt: 1,
      pad: 4,
    });
    customerId = crypto.randomUUID();
    await db
      .prepare(
        `INSERT INTO customers (id, business_id, customer_code, name, mobile, whatsapp, address, category, credit_limit_paise, opening_balance_paise, outstanding_paise)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'retail', 0, 0, 0)`
      )
      .run(
        customerId,
        params.businessId,
        custCode,
        customerName,
        customerMobile || null,
        customerMobile || null,
        params.customerAddress?.trim() || null
      );
    customerCreated = true;
  }

  return { customerId, customerName, customerMobile, customerCreated };
}

export function normalizeOrderSubmission(d: {
  serviceId?: string | null;
  serviceType: string;
  material?: string;
  dimensions?: string;
  widthFt?: number | null;
  heightFt?: number | null;
  qty: number;
  orderAmountRupees: number;
  items?: Array<{
    serviceId?: string | null;
    serviceType: string;
    material?: string;
    printQuality?: string;
    widthFt?: number;
    heightFt?: number;
    qty?: number;
    ratePerUnit?: number;
    isAreaMode?: boolean;
    designChargeRupees?: number;
    extraChargeRupees?: number;
    lineTotalRupees?: number;
    dimensions?: string;
    isCustomService?: boolean;
  }>;
}) {
  const normalizedItems: PrintOrderItemEntry[] =
    Array.isArray(d.items) && d.items.length > 0
      ? d.items.map((it) => {
          const entry: PrintOrderItemEntry = {
            serviceId: it.serviceId || null,
            serviceType: it.serviceType.trim() || d.serviceType,
            material: it.material || d.material || undefined,
            printQuality: it.printQuality || undefined,
            widthFt: Number(it.widthFt || 0),
            heightFt: Number(it.heightFt || 0),
            qty: Math.max(1, Number(it.qty || 1)),
            ratePerUnit: Number(it.ratePerUnit || 0),
            isAreaMode: Boolean(it.isAreaMode),
            designChargeRupees: Number(it.designChargeRupees || 0),
            extraChargeRupees: Number(it.extraChargeRupees || 0),
            dimensions: it.dimensions,
            isCustomService: Boolean(it.isCustomService),
          };
          return {
            ...entry,
            dimensions: entry.dimensions?.trim() || formatPrintOrderItemDims(entry),
            lineTotalRupees:
              it.lineTotalRupees !== undefined
                ? Number(it.lineTotalRupees)
                : computePrintOrderItemTotal(entry),
          };
        })
      : [];

  const summary = summarizePrintOrderItems(normalizedItems);
  const effectiveOrderRupees =
    normalizedItems.length > 0
      ? d.orderAmountRupees > 0
        ? d.orderAmountRupees
        : summary.totalAmountRupees
      : d.orderAmountRupees;
  const amtPaise = toPaise(effectiveOrderRupees);

  const finalServiceType = normalizedItems.length > 0 ? summary.primaryServiceType : d.serviceType;
  const finalDimensions =
    normalizedItems.length > 0
      ? summary.summaryDimensions
      : d.dimensions || (d.widthFt && d.heightFt ? `${d.widthFt} × ${d.heightFt} ft` : null);
  const finalWidthFt =
    normalizedItems.length === 1
      ? normalizedItems[0].widthFt || null
      : normalizedItems.length > 1
      ? null
      : d.widthFt || null;
  const finalHeightFt =
    normalizedItems.length === 1
      ? normalizedItems[0].heightFt || null
      : normalizedItems.length > 1
      ? null
      : d.heightFt || null;
  const finalQty = normalizedItems.length > 0 ? summary.totalQty : d.qty;
  const itemsJson = normalizedItems.length > 0 ? JSON.stringify(normalizedItems) : null;

  return {
    normalizedItems,
    summary,
    amtPaise,
    finalServiceType,
    finalDimensions,
    finalWidthFt,
    finalHeightFt,
    finalQty,
    finalServiceId: normalizedItems[0]?.serviceId || d.serviceId || null,
    finalMaterial: normalizedItems[0]?.material || d.material || null,
    itemsJson,
  };
}

export async function recordOrderAdvancePayments(
  db: AsyncDb,
  params: {
    businessId: string;
    branchId: string;
    customerId: string;
    orderNumber: string;
    userId: string;
    advPaise: number;
    advanceMethod: string;
    splitPays: Array<{ method: string; amountRupees: number }>;
  }
) {
  if (params.advPaise <= 0 && params.splitPays.length === 0) return;
  const existingAdvRows = await db
    .prepare('SELECT payment_number FROM payments WHERE business_id = ? AND (payment_number = ? OR payment_number LIKE ?)')
    .all<{ payment_number: string }>(
      params.businessId,
      `ADV-${params.orderNumber}`,
      `ADV-${params.orderNumber}-%`
    );
  const usedAdvList = existingAdvRows.map((r) => r.payment_number);
  const usedAdvSet = new Set(usedAdvList.map((v) => v.toUpperCase()));

  if (params.splitPays.length > 0) {
    let idx = 1;
    for (const sp of params.splitPays) {
      const spPaise = toPaise(sp.amountRupees);
      if (spPaise <= 0) continue;
      const advPayNum =
        idx === 1 && !usedAdvSet.has(`ADV-${params.orderNumber}`.toUpperCase())
          ? `ADV-${params.orderNumber}`
          : computeNextPrefixedNumber(usedAdvList, { prefix: `ADV-${params.orderNumber}-`, startAt: idx });
      usedAdvList.push(advPayNum);
      usedAdvSet.add(advPayNum.toUpperCase());
      await db
        .prepare(
          `INSERT INTO payments (id, business_id, branch_id, payment_number, direction, party_type, party_id, method, amount_paise, notes, created_by)
           VALUES (?, ?, ?, ?, 'in', 'customer', ?, ?, ?, ?, ?)`
        )
        .run(
          crypto.randomUUID(),
          params.businessId,
          params.branchId,
          advPayNum,
          params.customerId,
          sp.method,
          spPaise,
          `Split advance (${sp.method.toUpperCase()}) for ${params.orderNumber}`,
          params.userId
        );
      idx++;
    }
  } else if (params.advPaise > 0) {
    const advPayNum = !usedAdvSet.has(`ADV-${params.orderNumber}`.toUpperCase())
      ? `ADV-${params.orderNumber}`
      : computeNextPrefixedNumber(usedAdvList, { prefix: `ADV-${params.orderNumber}-`, startAt: 2 });
    await db
      .prepare(
        `INSERT INTO payments (id, business_id, branch_id, payment_number, direction, party_type, party_id, method, amount_paise, notes, created_by)
         VALUES (?, ?, ?, ?, 'in', 'customer', ?, ?, ?, ?, ?)`
      )
      .run(
        crypto.randomUUID(),
        params.businessId,
        params.branchId,
        advPayNum,
        params.customerId,
        params.advanceMethod,
        params.advPaise,
        `Advance for ${params.orderNumber}`,
        params.userId
      );
  }
}
