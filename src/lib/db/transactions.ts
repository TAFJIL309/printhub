import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AsyncDb } from './adapter';
import { parseJsonValue } from './postgres';
import { getDbDir, type WorkspaceMode } from './index';
import { postJournalEntry } from './accounting';
import {
  computeNextPrefixedNumber,
  nextPrintOrderNumber,
  nextSalesReturnPair,
} from './sequences';
import { toPaise, todayISOIST } from '../format';

export async function logAudit(
  db: AsyncDb,
  params: {
    businessId: string;
    userId?: string | null;
    userName?: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    details?: Record<string, unknown>;
    ip?: string | null;
  }
) {
  await db
    .prepare(
      `INSERT INTO audit_logs (id, business_id, user_id, user_name, action, entity_type, entity_id, details_json, ip_address)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      crypto.randomUUID(),
      params.businessId,
      params.userId ?? null,
      params.userName ?? 'System',
      params.action,
      params.entityType,
      params.entityId ?? null,
      JSON.stringify(params.details ?? {}),
      params.ip ?? null
    );
}

async function nextBranchInvoiceNumber(
  db: AsyncDb,
  branchId: string,
  businessId: string
): Promise<string> {
  const row = await db
    .prepare('SELECT invoice_prefix, invoice_seq FROM branches WHERE id = ?')
    .get<{ invoice_prefix: string; invoice_seq: number }>(branchId);
  if (!row) throw new Error('Branch not found');
  const prefix = `${row.invoice_prefix}-`;
  const [saleRows, invRows] = await Promise.all([
    db
      .prepare('SELECT invoice_number FROM sales WHERE business_id = ? AND invoice_number LIKE ?')
      .all<{ invoice_number: string }>(businessId, `${prefix}%`),
    db
      .prepare('SELECT invoice_number FROM invoices WHERE business_id = ? AND invoice_number LIKE ?')
      .all<{ invoice_number: string }>(businessId, `${prefix}%`),
  ]);
  const candidate = computeNextPrefixedNumber(
    [...saleRows.map((r) => r.invoice_number), ...invRows.map((r) => r.invoice_number)],
    { prefix, startAt: Math.max(1, Number(row.invoice_seq || 1)), pad: 4 }
  );
  const usedSeq = Number(candidate.slice(prefix.length)) || Number(row.invoice_seq || 1);
  await db.prepare('UPDATE branches SET invoice_seq = ? WHERE id = ?').run(usedSeq + 1, branchId);
  return candidate;
}

export interface CompleteSalePayload {
  businessId: string;
  branchId: string;
  customerId: string;
  userId: string;
  userName: string;
  salespersonName?: string;
  isGstInvoice: boolean;
  taxInclusive: boolean;
  overallDiscountRupees: number;
  overallDiscountPercent: number;
  deliveryChargeRupees: number;
  designChargeRupees: number;
  installationChargeRupees: number;
  additionalChargesRupees: number;
  applyRoundOff: boolean;
  notes?: string;
  idempotencyKey: string;
  bankAccountId?: string | null;
  upiAccountId?: string | null;
  createPrintJob?: boolean;
  deliveryDate?: string;
  items: Array<{
    itemType: 'product' | 'service';
    itemId?: string | null;
    itemName: string;
    hsnSac?: string | null;
    pricingUnit?: string | null;
    widthFt?: number | null;
    heightFt?: number | null;
    areaSqFt?: number | null;
    qty: number;
    unitPriceRupees: number;
    unitCostRupees?: number;
    discountRupees?: number;
    discountPercent?: number;
    taxRate?: number;
    extraChargesRupees?: number;
    metadata?: Record<string, unknown>;
  }>;
  payments: Array<{
    method: string;
    amountRupees: number;
    referenceNumber?: string;
    bankAccountId?: string | null;
    upiAccountId?: string | null;
  }>;
}

export interface CompleteSaleResult {
  saleId: string;
  invoiceId: string;
  invoiceNumber: string;
  grandTotalPaise: number;
  paidPaise: number;
  duePaise: number;
  paymentStatus: string;
  printOrderNumber: string | null;
  duplicatePrevented: boolean;
}

export interface UpdateSalePayload {
  saleId: string;
  businessId: string;
  userId: string;
  userName: string;
  customerId: string;
  saleDate?: string;
  salespersonName?: string;
  isGstInvoice: boolean;
  taxInclusive: boolean;
  overallDiscountRupees: number;
  overallDiscountPercent: number;
  deliveryChargeRupees: number;
  designChargeRupees: number;
  installationChargeRupees: number;
  additionalChargesRupees: number;
  applyRoundOff: boolean;
  notes?: string;
  bankAccountId?: string | null;
  upiAccountId?: string | null;
  items: CompleteSalePayload['items'];
  payments: CompleteSalePayload['payments'];
}

interface PreparedSaleItem {
  itemType: 'product' | 'service';
  itemId?: string | null;
  itemName: string;
  hsnSac?: string | null;
  pricingUnit?: string | null;
  widthFt?: number | null;
  heightFt?: number | null;
  areaSqFt?: number | null;
  qty: number;
  unitPriceRupees: number;
  unitCostRupees?: number;
  discountRupees?: number;
  discountPercent?: number;
  taxRate: number;
  extraChargesRupees?: number;
  metadata?: Record<string, unknown>;
  effectiveQty: number;
  unitPricePaise: number;
  unitCostPaise: number;
  discPaise: number;
  extraPaise: number;
  lineTax: number;
  lineTaxable: number;
  lineTotal: number;
}

async function computeSaleItemsAndTotals(
  db: AsyncDb,
  params: {
    businessId: string;
    branchId: string;
    isGstInvoice: boolean;
    taxInclusive: boolean;
    overallDiscountRupees: number;
    overallDiscountPercent: number;
    deliveryChargeRupees: number;
    designChargeRupees: number;
    installationChargeRupees: number;
    additionalChargesRupees: number;
    applyRoundOff: boolean;
    items: CompleteSalePayload['items'];
    payments: CompleteSalePayload['payments'];
  }
) {
  let subtotalPaise = 0;
  let itemDiscountPaise = 0;
  let totalItemTaxPaise = 0;
  let totalCogsPaise = 0;
  let totalExtraOnItemsPaise = 0;

  const preparedItems: PreparedSaleItem[] = [];
  for (const item of params.items) {
    const effectiveQty = item.areaSqFt && item.areaSqFt > 0 ? item.areaSqFt : item.qty;
    const unitPricePaise = toPaise(item.unitPriceRupees);
    let unitCostPaise = toPaise(item.unitCostRupees ?? 0);

    if (item.itemType === 'product' && item.itemId) {
      const prod = await db
        .prepare('SELECT cost_price_paise, name FROM products WHERE id = ? AND business_id = ?')
        .get<{ cost_price_paise: number; name: string }>(item.itemId, params.businessId);
      if (prod && unitCostPaise === 0) unitCostPaise = Number(prod.cost_price_paise);

      const inv = await db
        .prepare('SELECT id, qty_on_hand FROM inventory WHERE branch_id = ? AND item_type = ? AND item_id = ?')
        .get<{ id: string; qty_on_hand: number }>(params.branchId, 'product', item.itemId);
      const available = inv ? Number(inv.qty_on_hand) : 0;
      if (available < item.qty) {
        throw new Error(
          `Insufficient stock for "${item.itemName}". Available: ${available}, requested: ${item.qty}`
        );
      }
    } else if (item.itemType === 'service' && item.itemId) {
      const svc = await db
        .prepare('SELECT cost_price_paise FROM services WHERE id = ? AND business_id = ?')
        .get<{ cost_price_paise: number }>(item.itemId, params.businessId);
      if (svc && unitCostPaise === 0) unitCostPaise = Number(svc.cost_price_paise);
    }

    const lineGross = Math.round(effectiveQty * unitPricePaise);
    const discPaise = Math.min(
      lineGross,
      item.discountPercent
        ? Math.round((lineGross * item.discountPercent) / 100)
        : toPaise(item.discountRupees ?? 0)
    );
    const extraPaise = toPaise(item.extraChargesRupees ?? 0);
    const lineNet = lineGross - discPaise + extraPaise;
    const gstRate = params.isGstInvoice ? Math.max(0, Number(item.taxRate ?? 0)) : 0;

    let lineTaxable = lineNet;
    let lineTax = 0;
    if (gstRate > 0) {
      if (params.taxInclusive) {
        lineTaxable = Math.round(lineNet / (1 + gstRate / 100));
        lineTax = lineNet - lineTaxable;
      } else {
        lineTax = Math.round((lineNet * gstRate) / 100);
      }
    }

    const lineTotal = params.taxInclusive ? lineNet : lineNet + lineTax;
    const lineCogs = Math.round(effectiveQty * unitCostPaise);

    subtotalPaise += lineGross;
    itemDiscountPaise += discPaise;
    totalExtraOnItemsPaise += extraPaise;
    totalItemTaxPaise += lineTax;
    totalCogsPaise += lineCogs;

    preparedItems.push({
      ...item,
      effectiveQty,
      unitPricePaise,
      unitCostPaise,
      discPaise,
      extraPaise,
      taxRate: gstRate,
      lineTax,
      lineTaxable,
      lineTotal,
    });
  }

  const deliveryPaise = toPaise(params.deliveryChargeRupees);
  const designPaise = toPaise(params.designChargeRupees);
  const installPaise = toPaise(params.installationChargeRupees);
  const addChargesPaise = toPaise(params.additionalChargesRupees) + totalExtraOnItemsPaise;

  const baseBeforeOverallDisc =
    subtotalPaise - itemDiscountPaise + deliveryPaise + designPaise + installPaise + addChargesPaise;

  const overallDiscPaise = Math.min(
    baseBeforeOverallDisc,
    params.overallDiscountPercent > 0
      ? Math.round((baseBeforeOverallDisc * params.overallDiscountPercent) / 100)
      : toPaise(params.overallDiscountRupees)
  );

  const netBeforeTax = Math.max(0, baseBeforeOverallDisc - overallDiscPaise);
  const taxPaise = params.isGstInvoice ? totalItemTaxPaise : 0;
  const cgstPaise = Math.floor(taxPaise / 2);
  const sgstPaise = taxPaise - cgstPaise;
  const taxablePaise = params.taxInclusive ? netBeforeTax - taxPaise : netBeforeTax;
  const unroundedTotal = params.taxInclusive ? netBeforeTax : netBeforeTax + taxPaise;
  const roundedTotal = params.applyRoundOff
    ? Math.round(unroundedTotal / 100) * 100
    : unroundedTotal;
  const roundOffPaise = roundedTotal - unroundedTotal;

  const paidPaise = Math.min(
    roundedTotal,
    params.payments
      .filter((p) => p.method !== 'credit')
      .reduce((sum, p) => sum + toPaise(p.amountRupees), 0)
  );
  const duePaise = Math.max(0, roundedTotal - paidPaise);
  const paymentStatus = duePaise === 0 ? 'paid' : paidPaise > 0 ? 'partial' : 'unpaid';

  return {
    preparedItems,
    subtotalPaise,
    itemDiscountPaise,
    deliveryPaise,
    designPaise,
    installPaise,
    addChargesPaise,
    overallDiscPaise,
    taxablePaise,
    cgstPaise,
    sgstPaise,
    taxPaise,
    roundOffPaise,
    roundedTotal,
    totalCogsPaise,
    paidPaise,
    duePaise,
    paymentStatus,
  };
}

async function insertSaleItemsAndDeductStock(
  db: AsyncDb,
  params: {
    saleId: string;
    invoiceNumber: string;
    businessId: string;
    branchId: string;
    userId: string;
    preparedItems: PreparedSaleItem[];
    movementNotePrefix?: string;
  }
) {
  let hasServiceItem = false;
  let firstServiceItem: PreparedSaleItem | null = null;

  for (const item of params.preparedItems) {
    if (item.itemType === 'service') {
      hasServiceItem = true;
      if (!firstServiceItem) firstServiceItem = item;
    }

    await db
      .prepare(
        `INSERT INTO sale_items (
          id, sale_id, item_type, item_id, item_name, hsn_sac, pricing_unit,
          width_ft, height_ft, area_sqft, qty, unit_price_paise, unit_cost_paise,
          discount_paise, tax_rate, tax_paise, extra_charges_paise, line_total_paise, metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        crypto.randomUUID(),
        params.saleId,
        item.itemType,
        item.itemId ?? null,
        item.itemName,
        item.hsnSac ?? null,
        item.pricingUnit ?? null,
        item.widthFt ?? null,
        item.heightFt ?? null,
        item.areaSqFt ?? null,
        item.qty,
        item.unitPricePaise,
        item.unitCostPaise,
        item.discPaise,
        item.taxRate,
        item.lineTax,
        item.extraPaise,
        item.lineTotal,
        JSON.stringify(item.metadata ?? {})
      );

    if (item.itemType === 'product' && item.itemId) {
      await db
        .prepare(
          `UPDATE inventory SET qty_on_hand = qty_on_hand - ?, updated_at = datetime('now')
           WHERE branch_id = ? AND item_type = 'product' AND item_id = ?`
        )
        .run(item.qty, params.branchId, item.itemId);

      await db
        .prepare(
          `INSERT INTO stock_movements (id, business_id, branch_id, item_type, item_id, movement_type, qty_delta, unit_cost_paise, reference_type, reference_id, notes, created_by)
           VALUES (?, ?, ?, 'product', ?, 'sale', ?, ?, 'sale', ?, ?, ?)`
        )
        .run(
          crypto.randomUUID(),
          params.businessId,
          params.branchId,
          item.itemId,
          -item.qty,
          item.unitCostPaise,
          params.saleId,
          `${params.movementNotePrefix || 'Sold on'} ${params.invoiceNumber}`,
          params.userId
        );
    }
  }

  return { hasServiceItem, firstServiceItem };
}

async function recordSalePaymentsAndJournalDebits(
  db: AsyncDb,
  params: {
    saleId: string;
    invoiceNumber: string;
    saleDate: string;
    businessId: string;
    branchId: string;
    customerId: string;
    userId: string;
    bankAccountId?: string | null;
    upiAccountId?: string | null;
    roundedTotal: number;
    duePaise: number;
    payments: CompleteSalePayload['payments'];
  }
) {
  const journalDebits: Array<{ accountCode: string; debitPaise: number; description?: string }> = [];
  const existingSalePayRows = await db
    .prepare('SELECT payment_number FROM payments WHERE business_id = ? AND payment_number LIKE ?')
    .all<{ payment_number: string }>(params.businessId, `PAY-${params.invoiceNumber}-%`);
  const usedSalePays = existingSalePayRows.map((r) => r.payment_number);

  let remainingPaidBudget = params.roundedTotal;
  for (let idx = 0; idx < params.payments.length; idx++) {
    const p = params.payments[idx];
    if (p.method === 'credit' || p.amountRupees <= 0 || remainingPaidBudget <= 0) continue;
    const rawPaise = toPaise(p.amountRupees);
    const amtPaise = Math.min(remainingPaidBudget, rawPaise);
    remainingPaidBudget -= amtPaise;
    if (amtPaise <= 0) continue;

    const payId = crypto.randomUUID();
    const payNum = computeNextPrefixedNumber(usedSalePays, {
      prefix: `PAY-${params.invoiceNumber}-`,
      startAt: idx + 1,
    });
    usedSalePays.push(payNum);
    await db
      .prepare(
        `INSERT INTO payments (id, business_id, branch_id, payment_number, direction, party_type, party_id, method, bank_account_id, upi_account_id, amount_paise, reference_number, provider_status, payment_date, created_by)
         VALUES (?, ?, ?, ?, 'in', 'customer', ?, ?, ?, ?, ?, ?, 'verified_manual', ?, ?)`
      )
      .run(
        payId,
        params.businessId,
        params.branchId,
        payNum,
        params.customerId,
        p.method,
        p.bankAccountId ?? params.bankAccountId ?? null,
        p.upiAccountId ?? params.upiAccountId ?? null,
        amtPaise,
        p.referenceNumber ?? null,
        params.saleDate,
        params.userId
      );
    await db
      .prepare(
        `INSERT INTO payment_allocations (id, payment_id, target_type, target_id, allocated_paise)
         VALUES (?, ?, 'sale', ?, ?)`
      )
      .run(crypto.randomUUID(), payId, params.saleId, amtPaise);

    if (['bank_transfer', 'debit_card', 'credit_card', 'cheque'].includes(p.method)) {
      const bId = p.bankAccountId ?? params.bankAccountId;
      if (bId) {
        await db
          .prepare('UPDATE bank_accounts SET current_balance_paise = current_balance_paise + ? WHERE id = ?')
          .run(amtPaise, bId);
      }
      journalDebits.push({ accountCode: '1010', debitPaise: amtPaise, description: `Payment (${p.method}) ${params.invoiceNumber}` });
    } else if (['upi', 'qr'].includes(p.method)) {
      journalDebits.push({ accountCode: '1020', debitPaise: amtPaise, description: `UPI ${params.invoiceNumber}` });
    } else {
      journalDebits.push({ accountCode: '1000', debitPaise: amtPaise, description: `Cash ${params.invoiceNumber}` });
    }
  }

  if (params.duePaise > 0) {
    journalDebits.push({ accountCode: '1100', debitPaise: params.duePaise, description: `Receivable ${params.invoiceNumber}` });
  }

  return journalDebits;
}

export async function completeSaleAtomic(
  db: AsyncDb,
  payload: CompleteSalePayload
): Promise<CompleteSaleResult> {
  return db.transaction(async () => {
    const existing = await db
      .prepare('SELECT response_json FROM idempotency_keys WHERE key = ? AND business_id = ?')
      .get<{ response_json: unknown }>(payload.idempotencyKey, payload.businessId);
    if (existing) {
      return {
        ...(parseJsonValue<Partial<CompleteSaleResult>>(existing.response_json, {}) as CompleteSaleResult),
        duplicatePrevented: true,
      };
    }

    const invoiceNumber = await nextBranchInvoiceNumber(db, payload.branchId, payload.businessId);
    const saleId = crypto.randomUUID();
    const {
      preparedItems,
      subtotalPaise,
      itemDiscountPaise,
      deliveryPaise,
      designPaise,
      installPaise,
      addChargesPaise,
      overallDiscPaise,
      taxablePaise,
      cgstPaise,
      sgstPaise,
      taxPaise,
      roundOffPaise,
      roundedTotal,
      totalCogsPaise,
      paidPaise,
      duePaise,
      paymentStatus,
    } = await computeSaleItemsAndTotals(db, payload);

    const saleDate = new Date().toISOString();
    await db
      .prepare(
        `INSERT INTO sales (
          id, business_id, branch_id, customer_id, invoice_number, sale_date, billed_by,
          salesperson_name, is_gst_invoice, tax_inclusive, subtotal_paise, item_discount_paise,
          overall_discount_paise, additional_charges_paise, delivery_charge_paise,
          design_charge_paise, installation_charge_paise, taxable_paise, cgst_paise,
          sgst_paise, igst_paise, tax_paise, round_off_paise, grand_total_paise,
          cogs_paise, paid_paise, due_paise, payment_status, status, idempotency_key, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?)`
      )
      .run(
        saleId,
        payload.businessId,
        payload.branchId,
        payload.customerId,
        invoiceNumber,
        saleDate,
        payload.userId,
        payload.salespersonName ?? payload.userName,
        payload.isGstInvoice ? 1 : 0,
        payload.taxInclusive ? 1 : 0,
        subtotalPaise,
        itemDiscountPaise,
        overallDiscPaise,
        addChargesPaise,
        deliveryPaise,
        designPaise,
        installPaise,
        taxablePaise,
        cgstPaise,
        sgstPaise,
        taxPaise,
        roundOffPaise,
        roundedTotal,
        totalCogsPaise,
        paidPaise,
        duePaise,
        paymentStatus,
        payload.idempotencyKey,
        payload.notes ?? null
      );

    const { hasServiceItem, firstServiceItem } = await insertSaleItemsAndDeductStock(db, {
      saleId,
      invoiceNumber,
      businessId: payload.businessId,
      branchId: payload.branchId,
      userId: payload.userId,
      preparedItems,
    });

    const invoiceId = crypto.randomUUID();
    await db
      .prepare(
        `INSERT INTO invoices (id, business_id, branch_id, sale_id, invoice_number, invoice_type, template_format, bank_account_id, upi_account_id, issued_at)
         VALUES (?, ?, ?, ?, ?, ?, 'a4', ?, ?, ?)`
      )
      .run(
        invoiceId,
        payload.businessId,
        payload.branchId,
        saleId,
        invoiceNumber,
        payload.isGstInvoice ? 'gst' : 'non_gst',
        payload.bankAccountId ?? null,
        payload.upiAccountId ?? null,
        saleDate
      );

    const cust = await db
      .prepare('SELECT outstanding_paise, loyalty_points, name, gstin FROM customers WHERE id = ?')
      .get<{
        outstanding_paise: number;
        loyalty_points: number;
        name: string;
        gstin: string | null;
      }>(payload.customerId);
    if (!cust) throw new Error('Customer not found');

    const newCustOut = Number(cust.outstanding_paise) + duePaise;
    const earnedPoints = Math.floor(roundedTotal / 10000);
    await db
      .prepare(
        `UPDATE customers SET outstanding_paise = ?, loyalty_points = loyalty_points + ?, updated_at = datetime('now') WHERE id = ?`
      )
      .run(newCustOut, earnedPoints, payload.customerId);

    await db
      .prepare(
        `INSERT INTO customer_ledger (id, business_id, customer_id, entry_date, entry_type, reference_type, reference_id, description, debit_paise, credit_paise, balance_after_paise, created_by)
         VALUES (?, ?, ?, ?, 'sale', 'sale', ?, ?, ?, ?, ?, ?)`
      )
      .run(
        crypto.randomUUID(),
        payload.businessId,
        payload.customerId,
        saleDate,
        saleId,
        `Invoice ${invoiceNumber}`,
        roundedTotal,
        paidPaise,
        newCustOut,
        payload.userId
      );

    const journalDebits = await recordSalePaymentsAndJournalDebits(db, {
      saleId,
      invoiceNumber,
      saleDate,
      businessId: payload.businessId,
      branchId: payload.branchId,
      customerId: payload.customerId,
      userId: payload.userId,
      bankAccountId: payload.bankAccountId,
      upiAccountId: payload.upiAccountId,
      roundedTotal,
      duePaise,
      payments: payload.payments,
    });

    if (payload.isGstInvoice && taxPaise > 0) {
      await db
        .prepare(
          `INSERT INTO tax_records (id, business_id, branch_id, record_type, reference_id, invoice_number, party_gstin, taxable_paise, cgst_paise, sgst_paise, igst_paise, record_date)
           VALUES (?, ?, ?, 'output_sale', ?, ?, ?, ?, ?, ?, 0, ?)`
        )
        .run(
          crypto.randomUUID(),
          payload.businessId,
          payload.branchId,
          saleId,
          invoiceNumber,
          cust.gstin,
          taxablePaise,
          cgstPaise,
          sgstPaise,
          todayISOIST()
        );
    }

    const revenueCredit = roundedTotal - taxPaise;
    const journalLines = [
      ...journalDebits,
      { accountCode: '4000', creditPaise: revenueCredit, description: `Net Sales ${invoiceNumber}` },
    ];
    if (taxPaise > 0) {
      journalLines.push({ accountCode: '2100', creditPaise: taxPaise, description: `Output GST ${invoiceNumber}` });
    }
    if (totalCogsPaise > 0) {
      journalLines.push({ accountCode: '5000', debitPaise: totalCogsPaise, description: `COGS ${invoiceNumber}` });
      journalLines.push({ accountCode: '1200', creditPaise: totalCogsPaise, description: `Inventory Reduction ${invoiceNumber}` });
    }
    await postJournalEntry(db, {
      businessId: payload.businessId,
      branchId: payload.branchId,
      entryDate: saleDate,
      referenceType: 'sale',
      referenceId: saleId,
      narration: `POS Sale ${invoiceNumber} (${cust.name})`,
      createdBy: payload.userId,
      lines: journalLines,
    });

    let printOrderNumber: string | null = null;
    if (payload.createPrintJob && hasServiceItem && firstServiceItem) {
      printOrderNumber = await nextPrintOrderNumber(db, payload.businessId);
      const orderId = crypto.randomUUID();
      const dimStr =
        firstServiceItem.widthFt && firstServiceItem.heightFt
          ? `${firstServiceItem.widthFt} × ${firstServiceItem.heightFt} ft`
          : null;
      await db
        .prepare(
          `INSERT INTO print_orders (id, business_id, branch_id, customer_id, sale_id, service_id, order_number, service_type, dimensions, width_ft, height_ft, qty, delivery_date, priority, status, order_amount_paise, advance_paise, remaining_paise)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'normal', 'new_order', ?, ?, ?)`
        )
        .run(
          orderId,
          payload.businessId,
          payload.branchId,
          payload.customerId,
          saleId,
          firstServiceItem.itemId ?? null,
          printOrderNumber,
          firstServiceItem.itemName,
          dimStr,
          firstServiceItem.widthFt ?? null,
          firstServiceItem.heightFt ?? null,
          firstServiceItem.qty,
          payload.deliveryDate ?? todayISOIST(),
          roundedTotal,
          paidPaise,
          duePaise
        );
      await db
        .prepare(
          `INSERT INTO production_jobs (id, business_id, print_order_id, job_card_number, stage, qr_payload)
           VALUES (?, ?, ?, ?, 'new_order', ?)`
        )
        .run(crypto.randomUUID(), payload.businessId, orderId, `JC-${printOrderNumber}`, `PRINTHUB:JOB:${printOrderNumber}`);
    }

    for (const item of preparedItems) {
      if (item.itemType === 'product' && item.itemId) {
        const st = await db
          .prepare(
            `SELECT p.name, p.min_stock, i.qty_on_hand
             FROM products p JOIN inventory i ON i.item_id = p.id AND i.item_type = 'product' AND i.branch_id = ?
             WHERE p.id = ?`
          )
          .get<{ name: string; min_stock: number; qty_on_hand: number }>(payload.branchId, item.itemId);
        if (st && Number(st.qty_on_hand) <= Number(st.min_stock)) {
          await db
            .prepare(
              `INSERT INTO notifications (id, business_id, branch_id, category, title, message, severity, link_url)
               VALUES (?, ?, ?, 'low_stock', ?, ?, 'warning', '/inventory')`
            )
            .run(
              crypto.randomUUID(),
              payload.businessId,
              payload.branchId,
              `Low Stock: ${st.name}`,
              `Remaining stock is ${st.qty_on_hand} (minimum level: ${st.min_stock}).`
            );
        }
      }
    }

    await logAudit(db, {
      businessId: payload.businessId,
      userId: payload.userId,
      userName: payload.userName,
      action: 'CREATE_SALE',
      entityType: 'sale',
      entityId: saleId,
      details: { invoiceNumber, grandTotalPaise: roundedTotal, paidPaise, duePaise, printOrderNumber },
    });

    const result: CompleteSaleResult = {
      saleId,
      invoiceId,
      invoiceNumber,
      grandTotalPaise: roundedTotal,
      paidPaise,
      duePaise,
      paymentStatus,
      printOrderNumber,
      duplicatePrevented: false,
    };

    await db
      .prepare('INSERT INTO idempotency_keys (key, business_id, response_json) VALUES (?, ?, ?)')
      .run(payload.idempotencyKey, payload.businessId, JSON.stringify(result));

    return result;
  });
}

export async function updateSaleAtomic(
  db: AsyncDb,
  payload: UpdateSalePayload
): Promise<{
  saleId: string;
  invoiceNumber: string;
  grandTotalPaise: number;
  paidPaise: number;
  duePaise: number;
  paymentStatus: string;
}> {
  return db.transaction(async () => {
    const existing = await db
      .prepare('SELECT * FROM sales WHERE id = ? AND business_id = ?')
      .get<Record<string, unknown>>(payload.saleId, payload.businessId);
    if (!existing) throw new Error('Invoice not found');
    if (existing.status === 'cancelled') {
      throw new Error('Cancelled invoice cannot be edited.');
    }

    const retRow = await db
      .prepare('SELECT COUNT(*) AS c FROM sales_returns WHERE sale_id = ? AND business_id = ?')
      .get<{ c: number }>(payload.saleId, payload.businessId);
    if (Number(retRow?.c || 0) > 0) {
      throw new Error('Cannot edit an invoice that already has sales returns.');
    }

    const invoiceNumber = String(existing.invoice_number);
    const branchId = String(existing.branch_id);
    const oldCustomerId = String(existing.customer_id);
    const oldDuePaise = Number(existing.due_paise || 0);
    const oldGrandTotalPaise = Number(existing.grand_total_paise || 0);

    // 1. Restore previous product stock before validating & deducting updated items
    const oldItems = await db
      .prepare("SELECT * FROM sale_items WHERE sale_id = ? AND item_type = 'product'")
      .all<Record<string, unknown>>(payload.saleId);
    for (const oi of oldItems) {
      if (oi.item_id) {
        await db
          .prepare(
            `UPDATE inventory SET qty_on_hand = qty_on_hand + ?, updated_at = datetime('now')
             WHERE branch_id = ? AND item_type = 'product' AND item_id = ?`
          )
          .run(Number(oi.qty), branchId, String(oi.item_id));
        await db
          .prepare(
            `INSERT INTO stock_movements (id, business_id, branch_id, item_type, item_id, movement_type, qty_delta, unit_cost_paise, reference_type, reference_id, notes, created_by)
             VALUES (?, ?, ?, 'product', ?, 'adjustment_in', ?, ?, 'sale_edit', ?, ?, ?)`
          )
          .run(
            crypto.randomUUID(),
            payload.businessId,
            branchId,
            String(oi.item_id),
            Number(oi.qty),
            Number(oi.unit_cost_paise || 0),
            payload.saleId,
            `Edit restore ${invoiceNumber}`,
            payload.userId
          );
      }
    }

    // 2. Recompute totals & verify stock for updated items
    const {
      preparedItems,
      subtotalPaise,
      itemDiscountPaise,
      deliveryPaise,
      designPaise,
      installPaise,
      addChargesPaise,
      overallDiscPaise,
      taxablePaise,
      cgstPaise,
      sgstPaise,
      taxPaise,
      roundOffPaise,
      roundedTotal,
      totalCogsPaise,
      paidPaise: rawDirectPaidPaise,
    } = await computeSaleItemsAndTotals(db, {
      ...payload,
      branchId,
    });

    const advAdjustRow = await db
      .prepare(
        "SELECT COALESCE(SUM(credit_paise), 0) AS adv_paise FROM customer_ledger WHERE business_id = ? AND reference_type = 'advance_adjust' AND reference_id = ?"
      )
      .get<{ adv_paise: number }>(payload.businessId, payload.saleId);
    const advAdjustedPaise = Math.max(0, Number(advAdjustRow?.adv_paise || 0));

    if (advAdjustedPaise > 0 && payload.customerId !== oldCustomerId) {
      throw new Error('Cannot change customer on an invoice that has pre-adjusted Print Order advance.');
    }
    if (roundedTotal < advAdjustedPaise) {
      throw new Error(
        `Grand Total (₹${(roundedTotal / 100).toFixed(2)}) cannot be less than pre-adjusted Print Order advance (₹${(advAdjustedPaise / 100).toFixed(2)}).`
      );
    }

    const maxDirectPaidBudget = Math.max(0, roundedTotal - advAdjustedPaise);
    const directPaidPaise = Math.min(rawDirectPaidPaise, maxDirectPaidBudget);
    const paidPaise = directPaidPaise + advAdjustedPaise;
    const duePaise = Math.max(0, roundedTotal - paidPaise);
    const paymentStatus = duePaise === 0 ? 'paid' : paidPaise > 0 ? 'partial' : 'unpaid';

    const existingSaleDate = String(existing.sale_date || new Date().toISOString());
    const nextSaleDate = payload.saleDate?.trim()
      ? payload.saleDate.trim().length === 10
        ? existingSaleDate.slice(0, 10) === payload.saleDate.trim()
          ? existingSaleDate
          : `${payload.saleDate.trim()}T12:00:00.000Z`
        : payload.saleDate.trim()
      : existingSaleDate;

    // 3. Replace sale_items & deduct updated product stock
    await db.prepare('DELETE FROM sale_items WHERE sale_id = ?').run(payload.saleId);
    await insertSaleItemsAndDeductStock(db, {
      saleId: payload.saleId,
      invoiceNumber,
      businessId: payload.businessId,
      branchId,
      userId: payload.userId,
      preparedItems,
      movementNotePrefix: 'Edited sale on',
    });

    // 4. Reverse previous payments linked exclusively to this sale, then insert updated payments
    const oldAllocs = await db
      .prepare(
        `SELECT pa.id AS alloc_id, pa.payment_id, pa.allocated_paise, p.bank_account_id, p.method, p.amount_paise
         FROM payment_allocations pa
         JOIN payments p ON p.id = pa.payment_id
         WHERE pa.target_type = 'sale' AND pa.target_id = ?`
      )
      .all<Record<string, unknown>>(payload.saleId);

    for (const oa of oldAllocs) {
      const cntRow = await db
        .prepare('SELECT COUNT(*) AS c FROM payment_allocations WHERE payment_id = ?')
        .get<{ c: number }>(String(oa.payment_id));
      await db.prepare('DELETE FROM payment_allocations WHERE id = ?').run(String(oa.alloc_id));
      if (Number(cntRow?.c || 0) <= 1) {
        const bId = oa.bank_account_id ? String(oa.bank_account_id) : null;
        if (bId && ['bank_transfer', 'debit_card', 'credit_card', 'cheque'].includes(String(oa.method))) {
          await db
            .prepare('UPDATE bank_accounts SET current_balance_paise = current_balance_paise - ? WHERE id = ?')
            .run(Number(oa.amount_paise || 0), bId);
        }
        await db.prepare('DELETE FROM payments WHERE id = ?').run(String(oa.payment_id));
      }
    }

    const journalDebits = await recordSalePaymentsAndJournalDebits(db, {
      saleId: payload.saleId,
      invoiceNumber,
      saleDate: nextSaleDate,
      businessId: payload.businessId,
      branchId,
      customerId: payload.customerId,
      userId: payload.userId,
      bankAccountId: payload.bankAccountId,
      upiAccountId: payload.upiAccountId,
      roundedTotal: maxDirectPaidBudget,
      duePaise: Math.max(0, roundedTotal - directPaidPaise),
      payments: payload.payments,
    });

    // 5. Update customer outstanding balance & post customer_ledger delta cleanly
    const oldCust = await db
      .prepare('SELECT outstanding_paise, name, gstin FROM customers WHERE id = ?')
      .get<{ outstanding_paise: number; name: string; gstin: string | null }>(oldCustomerId);
    if (!oldCust) throw new Error('Customer not found');
    const oldCustRevertedOut = Math.max(0, Number(oldCust.outstanding_paise || 0) - oldDuePaise);

    let targetCustGstin: string | null = oldCust.gstin;
    let targetCustName = oldCust.name;

    if (payload.customerId === oldCustomerId) {
      const newCustOut = oldCustRevertedOut + duePaise;
      await db
        .prepare("UPDATE customers SET outstanding_paise = ?, updated_at = datetime('now') WHERE id = ?")
        .run(newCustOut, oldCustomerId);
      const deltaDue = duePaise - oldDuePaise;
      if (deltaDue !== 0 || roundedTotal !== oldGrandTotalPaise) {
        await db
          .prepare(
            `INSERT INTO customer_ledger (id, business_id, customer_id, entry_date, entry_type, reference_type, reference_id, description, debit_paise, credit_paise, balance_after_paise, created_by)
             VALUES (?, ?, ?, ?, 'adjustment', 'sale', ?, ?, ?, ?, ?, ?)`
          )
          .run(
            crypto.randomUUID(),
            payload.businessId,
            oldCustomerId,
            new Date().toISOString(),
            payload.saleId,
            `Edited Invoice ${invoiceNumber}`,
            deltaDue > 0 ? deltaDue : 0,
            deltaDue < 0 ? Math.abs(deltaDue) : 0,
            newCustOut,
            payload.userId
          );
      }
    } else {
      await db
        .prepare("UPDATE customers SET outstanding_paise = ?, updated_at = datetime('now') WHERE id = ?")
        .run(oldCustRevertedOut, oldCustomerId);
      if (oldDuePaise > 0) {
        await db
          .prepare(
            `INSERT INTO customer_ledger (id, business_id, customer_id, entry_date, entry_type, reference_type, reference_id, description, debit_paise, credit_paise, balance_after_paise, created_by)
             VALUES (?, ?, ?, ?, 'adjustment', 'sale', ?, ?, 0, ?, ?, ?)`
          )
          .run(
            crypto.randomUUID(),
            payload.businessId,
            oldCustomerId,
            new Date().toISOString(),
            payload.saleId,
            `Reassigned Invoice ${invoiceNumber}`,
            oldDuePaise,
            oldCustRevertedOut,
            payload.userId
          );
      }
      const newCust = await db
        .prepare('SELECT outstanding_paise, name, gstin FROM customers WHERE id = ?')
        .get<{ outstanding_paise: number; name: string; gstin: string | null }>(payload.customerId);
      if (!newCust) throw new Error('Selected customer not found');
      targetCustGstin = newCust.gstin;
      targetCustName = newCust.name;
      const newCustOut = Number(newCust.outstanding_paise || 0) + duePaise;
      await db
        .prepare("UPDATE customers SET outstanding_paise = ?, updated_at = datetime('now') WHERE id = ?")
        .run(newCustOut, payload.customerId);
      await db
        .prepare(
          `INSERT INTO customer_ledger (id, business_id, customer_id, entry_date, entry_type, reference_type, reference_id, description, debit_paise, credit_paise, balance_after_paise, created_by)
           VALUES (?, ?, ?, ?, 'sale', 'sale', ?, ?, ?, ?, ?, ?)`
        )
        .run(
          crypto.randomUUID(),
          payload.businessId,
          payload.customerId,
          nextSaleDate,
          payload.saleId,
          `Invoice ${invoiceNumber} (Edited)`,
          roundedTotal,
          paidPaise,
          newCustOut,
          payload.userId
        );
    }

    // 6. Update sales, invoices, tax_records & synced print_orders
    await db
      .prepare(
        `UPDATE sales
         SET customer_id = ?, sale_date = ?, salesperson_name = ?,
             is_gst_invoice = ?, tax_inclusive = ?,
             subtotal_paise = ?, item_discount_paise = ?, overall_discount_paise = ?,
             additional_charges_paise = ?, delivery_charge_paise = ?,
             design_charge_paise = ?, installation_charge_paise = ?,
             taxable_paise = ?, cgst_paise = ?, sgst_paise = ?, tax_paise = ?,
             round_off_paise = ?, grand_total_paise = ?, cogs_paise = ?,
             paid_paise = ?, due_paise = ?, payment_status = ?, notes = ?
         WHERE id = ? AND business_id = ?`
      )
      .run(
        payload.customerId,
        nextSaleDate,
        payload.salespersonName ?? payload.userName,
        payload.isGstInvoice ? 1 : 0,
        payload.taxInclusive ? 1 : 0,
        subtotalPaise,
        itemDiscountPaise,
        overallDiscPaise,
        addChargesPaise,
        deliveryPaise,
        designPaise,
        installPaise,
        taxablePaise,
        cgstPaise,
        sgstPaise,
        taxPaise,
        roundOffPaise,
        roundedTotal,
        totalCogsPaise,
        paidPaise,
        duePaise,
        paymentStatus,
        payload.notes ?? null,
        payload.saleId,
        payload.businessId
      );

    await db
      .prepare('UPDATE invoices SET invoice_type = ? WHERE sale_id = ? AND business_id = ?')
      .run(payload.isGstInvoice ? 'gst' : 'non_gst', payload.saleId, payload.businessId);

    await db
      .prepare("DELETE FROM tax_records WHERE business_id = ? AND record_type = 'output_sale' AND reference_id = ?")
      .run(payload.businessId, payload.saleId);
    if (payload.isGstInvoice && taxPaise > 0) {
      await db
        .prepare(
          `INSERT INTO tax_records (id, business_id, branch_id, record_type, reference_id, invoice_number, party_gstin, taxable_paise, cgst_paise, sgst_paise, igst_paise, record_date)
           VALUES (?, ?, ?, 'output_sale', ?, ?, ?, ?, ?, ?, 0, ?)`
        )
        .run(
          crypto.randomUUID(),
          payload.businessId,
          branchId,
          payload.saleId,
          invoiceNumber,
          targetCustGstin,
          taxablePaise,
          cgstPaise,
          sgstPaise,
          nextSaleDate.slice(0, 10)
        );
    }

    // 7. Reverse any active un-reversed journal entries for this sale & post updated entry
    const activeJournals = await db
      .prepare(
        `SELECT je.id
         FROM journal_entries je
         WHERE je.business_id = ? AND je.reference_id = ?
           AND je.reference_type IN ('sale', 'sale_edit') AND je.is_reversal = 0
           AND NOT EXISTS (
             SELECT 1 FROM journal_entries rev WHERE rev.reversed_entry_id = je.id
           )`
      )
      .all<{ id: string }>(payload.businessId, payload.saleId);

    for (const prevJe of activeJournals) {
      const prevLines = await db
        .prepare(
          `SELECT jl.debit_paise, jl.credit_paise, a.code AS account_code
           FROM journal_lines jl
           JOIN accounts a ON a.id = jl.account_id
           WHERE jl.journal_entry_id = ?`
        )
        .all<{ debit_paise: number; credit_paise: number; account_code: string }>(prevJe.id);
      if (prevLines.length > 0) {
        await postJournalEntry(db, {
          businessId: payload.businessId,
          branchId,
          entryDate: new Date().toISOString(),
          referenceType: 'sale_edit',
          referenceId: payload.saleId,
          isReversal: true,
          reversedEntryId: prevJe.id,
          narration: `Reverse prior entry for Edit ${invoiceNumber}`,
          createdBy: payload.userId,
          lines: prevLines.map((l) => ({
            accountCode: l.account_code,
            debitPaise: Number(l.credit_paise || 0),
            creditPaise: Number(l.debit_paise || 0),
          })),
        });
      }
    }

    const revenueCredit = roundedTotal - taxPaise;
    const newJournalLines: Array<{
      accountCode: string;
      debitPaise?: number;
      creditPaise?: number;
      description?: string;
    }> = [
      ...journalDebits,
      { accountCode: '4000', creditPaise: revenueCredit, description: `Edited Net Sales ${invoiceNumber}` },
    ];
    if (taxPaise > 0) {
      newJournalLines.push({ accountCode: '2100', creditPaise: taxPaise, description: `Edited GST ${invoiceNumber}` });
    }
    if (totalCogsPaise > 0) {
      newJournalLines.push({ accountCode: '5000', debitPaise: totalCogsPaise, description: `Edited COGS ${invoiceNumber}` });
      newJournalLines.push({ accountCode: '1200', creditPaise: totalCogsPaise, description: `Edited Inventory ${invoiceNumber}` });
    }
    await postJournalEntry(db, {
      businessId: payload.businessId,
      branchId,
      entryDate: nextSaleDate,
      referenceType: 'sale_edit',
      referenceId: payload.saleId,
      narration: `Edited Invoice ${invoiceNumber} (${targetCustName})`,
      createdBy: payload.userId,
      lines: newJournalLines,
    });

    // Keep linked print order financial figures in sync if this sale originated from a Print Order
    await db
      .prepare(
        `UPDATE print_orders
         SET customer_id = ?, order_amount_paise = ?, advance_paise = ?, remaining_paise = ?, updated_at = datetime('now')
         WHERE sale_id = ? AND business_id = ?`
      )
      .run(payload.customerId, roundedTotal, paidPaise, duePaise, payload.saleId, payload.businessId);

    await logAudit(db, {
      businessId: payload.businessId,
      userId: payload.userId,
      userName: payload.userName,
      action: 'EDIT_INVOICE',
      entityType: 'sale',
      entityId: payload.saleId,
      details: {
        invoiceNumber,
        oldGrandTotalPaise,
        grandTotalPaise: roundedTotal,
        paidPaise,
        duePaise,
      },
    });

    return {
      saleId: payload.saleId,
      invoiceNumber,
      grandTotalPaise: roundedTotal,
      paidPaise,
      duePaise,
      paymentStatus,
    };
  });
}

export async function receivePurchaseAtomic(
  db: AsyncDb,
  params: {
    businessId: string;
    branchId: string;
    supplierId: string;
    invoiceNumber: string;
    purchaseDate: string;
    discountRupees: number;
    transportRupees: number;
    otherChargesRupees: number;
    paidRupees: number;
    paymentMode: string;
    status: 'pending_receipt' | 'partial' | 'received';
    billFileUrl?: string | null;
    notes?: string;
    userId: string;
    userName: string;
    items: Array<{
      itemType: 'product' | 'raw_material';
      itemId: string;
      itemName: string;
      qty: number;
      unitPriceRupees: number;
      sellingPriceRupees?: number;
      mrpRupees?: number;
      discountRupees: number;
      taxRate: number;
    }>;
  }
) {
  return db.transaction(async () => {
    const purchaseId = crypto.randomUUID();
    let subtotalPaise = 0;
    let taxPaise = 0;

    const prepared = params.items.map((it) => {
      const unitPaise = toPaise(it.unitPriceRupees);
      const discPaise = toPaise(it.discountRupees);
      const lineSub = Math.max(0, Math.round(it.qty * unitPaise) - discPaise);
      const lineTax = Math.round((lineSub * it.taxRate) / 100);
      subtotalPaise += lineSub;
      taxPaise += lineTax;
      return { ...it, unitPaise, discPaise, lineTax, lineTotal: lineSub + lineTax };
    });

    const discountPaise = toPaise(params.discountRupees);
    const transportPaise = toPaise(params.transportRupees);
    const otherPaise = toPaise(params.otherChargesRupees);
    const totalPaise = Math.max(0, subtotalPaise - discountPaise + taxPaise + transportPaise + otherPaise);
    const paidPaise = Math.min(totalPaise, toPaise(params.paidRupees));
    const duePaise = Math.max(0, totalPaise - paidPaise);

    await db
      .prepare(
        `INSERT INTO purchases (
          id, business_id, branch_id, supplier_id, invoice_number, purchase_date,
          subtotal_paise, discount_paise, tax_paise, transport_paise, other_charges_paise,
          total_paise, paid_paise, due_paise, payment_mode, status, bill_file_url, notes, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        purchaseId,
        params.businessId,
        params.branchId,
        params.supplierId,
        params.invoiceNumber,
        params.purchaseDate,
        subtotalPaise,
        discountPaise,
        taxPaise,
        transportPaise,
        otherPaise,
        totalPaise,
        paidPaise,
        duePaise,
        params.paymentMode,
        params.status,
        params.billFileUrl ?? null,
        params.notes ?? null,
        params.userId
      );

    for (const it of prepared) {
      await db
        .prepare(
          `INSERT INTO purchase_items (id, purchase_id, item_type, item_id, item_name, qty, received_qty, unit_price_paise, discount_paise, tax_rate, tax_paise, total_paise)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          crypto.randomUUID(),
          purchaseId,
          it.itemType,
          it.itemId,
          it.itemName,
          it.qty,
          params.status === 'received' ? it.qty : 0,
          it.unitPaise,
          it.discPaise,
          it.taxRate,
          it.lineTax,
          it.lineTotal
        );

      if (params.status === 'received') {
        const existingInv = await db
          .prepare('SELECT id, qty_on_hand, avg_cost_paise FROM inventory WHERE branch_id = ? AND item_type = ? AND item_id = ?')
          .get<{ id: string; qty_on_hand: number; avg_cost_paise: number }>(params.branchId, it.itemType, it.itemId);

        if (existingInv) {
          const oldQty = Math.max(0, Number(existingInv.qty_on_hand));
          const newQty = oldQty + it.qty;
          const newAvgCost = Math.round((oldQty * Number(existingInv.avg_cost_paise) + it.qty * it.unitPaise) / Math.max(1, newQty));
          await db
            .prepare("UPDATE inventory SET qty_on_hand = ?, avg_cost_paise = ?, updated_at = datetime('now') WHERE id = ?")
            .run(newQty, newAvgCost, existingInv.id);
        } else {
          await db
            .prepare('INSERT INTO inventory (id, business_id, branch_id, item_type, item_id, qty_on_hand, avg_cost_paise) VALUES (?, ?, ?, ?, ?, ?, ?)')
            .run(crypto.randomUUID(), params.businessId, params.branchId, it.itemType, it.itemId, it.qty, it.unitPaise);
        }

        if (it.itemType === 'product') {
          const editedSellPaise =
            it.sellingPriceRupees !== undefined && Number(it.sellingPriceRupees) > 0
              ? toPaise(it.sellingPriceRupees)
              : 0;
          const editedMrpPaise =
            it.mrpRupees !== undefined && Number(it.mrpRupees) > 0
              ? toPaise(it.mrpRupees)
              : editedSellPaise;
          await db
            .prepare(
              `UPDATE products
               SET purchase_price_paise = ?,
                   cost_price_paise = ?,
                   selling_price_paise = CASE WHEN ? > 0 THEN ? ELSE selling_price_paise END,
                   mrp_paise = CASE WHEN ? > 0 THEN ? ELSE mrp_paise END,
                   updated_at = datetime('now')
               WHERE id = ?`
            )
            .run(it.unitPaise, it.unitPaise, editedSellPaise, editedSellPaise, editedMrpPaise, editedMrpPaise, it.itemId);
          if (editedSellPaise > 0) {
            await db
              .prepare("INSERT INTO product_prices (id, product_id, price_type, price_paise, changed_by) VALUES (?, ?, 'retail', ?, ?)")
              .run(crypto.randomUUID(), it.itemId, editedSellPaise, params.userId);
          }
        } else {
          await db
            .prepare(
              "UPDATE raw_materials SET current_qty = current_qty + ?, remaining_area_sqft = COALESCE(remaining_area_sqft, 0) + ?, cost_per_unit_paise = ?, updated_at = datetime('now') WHERE id = ?"
            )
            .run(it.qty, it.qty, it.unitPaise, it.itemId);
        }

        await db
          .prepare(
            `INSERT INTO stock_movements (id, business_id, branch_id, item_type, item_id, movement_type, qty_delta, unit_cost_paise, reference_type, reference_id, notes, created_by)
             VALUES (?, ?, ?, ?, ?, 'purchase', ?, ?, 'purchase', ?, ?, ?)`
          )
          .run(crypto.randomUUID(), params.businessId, params.branchId, it.itemType, it.itemId, it.qty, it.unitPaise, purchaseId, `Purchase ${params.invoiceNumber}`, params.userId);
      }
    }

    const sup = await db
      .prepare('SELECT outstanding_paise, name, gstin FROM suppliers WHERE id = ?')
      .get<{ outstanding_paise: number; name: string; gstin: string | null }>(params.supplierId);
    if (!sup) throw new Error('Supplier not found');

    const newSupOut = Number(sup.outstanding_paise) + duePaise;
    await db
      .prepare("UPDATE suppliers SET outstanding_paise = ?, updated_at = datetime('now') WHERE id = ?")
      .run(newSupOut, params.supplierId);
    await db
      .prepare(
        `INSERT INTO supplier_ledger (id, business_id, supplier_id, entry_type, reference_type, reference_id, description, debit_paise, credit_paise, balance_after_paise, created_by)
         VALUES (?, ?, ?, 'purchase', 'purchase', ?, ?, ?, ?, ?, ?)`
      )
      .run(crypto.randomUUID(), params.businessId, params.supplierId, purchaseId, `Purchase Bill ${params.invoiceNumber}`, paidPaise, totalPaise, newSupOut, params.userId);

    const invDebit = totalPaise - taxPaise;
    const jLines: Array<{ accountCode: string; debitPaise?: number; creditPaise?: number }> = [
      { accountCode: '1200', debitPaise: invDebit },
    ];
    if (taxPaise > 0) jLines.push({ accountCode: '1300', debitPaise: taxPaise });
    if (paidPaise > 0) {
      jLines.push({
        accountCode: params.paymentMode === 'cash' ? '1000' : params.paymentMode === 'upi' ? '1020' : '1010',
        creditPaise: paidPaise,
      });
    }
    if (duePaise > 0) jLines.push({ accountCode: '2000', creditPaise: duePaise });
    await postJournalEntry(db, {
      businessId: params.businessId,
      branchId: params.branchId,
      referenceType: 'purchase',
      referenceId: purchaseId,
      narration: `Purchase ${params.invoiceNumber} from ${sup.name}`,
      createdBy: params.userId,
      lines: jLines,
    });

    if (taxPaise > 0) {
      await db
        .prepare(
          `INSERT INTO tax_records (id, business_id, branch_id, record_type, reference_id, invoice_number, party_gstin, taxable_paise, cgst_paise, sgst_paise, record_date)
           VALUES (?, ?, ?, 'input_purchase', ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(crypto.randomUUID(), params.businessId, params.branchId, purchaseId, params.invoiceNumber, sup.gstin, invDebit, Math.floor(taxPaise / 2), taxPaise - Math.floor(taxPaise / 2), params.purchaseDate);
    }

    await logAudit(db, {
      businessId: params.businessId,
      userId: params.userId,
      userName: params.userName,
      action: 'CREATE_PURCHASE',
      entityType: 'purchase',
      entityId: purchaseId,
      details: { invoiceNumber: params.invoiceNumber, totalPaise, paidPaise, duePaise },
    });

    return { purchaseId, totalPaise, paidPaise, duePaise };
  });
}

export async function processSalesReturnAtomic(
  db: AsyncDb,
  params: {
    businessId: string;
    saleId: string;
    reason: string;
    refundMethod: string;
    userId: string;
    userName: string;
    items: Array<{ saleItemId: string; qty: number; isDamaged: boolean }>;
  }
) {
  return db.transaction(async () => {
    const sale = await db
      .prepare('SELECT * FROM sales WHERE id = ? AND business_id = ?')
      .get<Record<string, unknown>>(params.saleId, params.businessId);
    if (!sale) throw new Error('Sale not found');

    const { returnNumber, creditNoteNumber } = await nextSalesReturnPair(db, params.businessId);
    const returnId = crypto.randomUUID();
    let totalRefundPaise = 0;
    let totalCostRestored = 0;

    const prepared = [];
    for (const req of params.items) {
      const si = await db
        .prepare('SELECT * FROM sale_items WHERE id = ? AND sale_id = ?')
        .get<Record<string, unknown>>(req.saleItemId, params.saleId);
      if (!si) throw new Error('Sale item not found');
      const maxReturnable = Number(si.qty) - Number(si.returned_qty);
      if (req.qty <= 0 || req.qty > maxReturnable) {
        throw new Error(`Cannot return ${req.qty} of "${si.item_name}". Max returnable: ${maxReturnable}`);
      }
      const perUnitTotal = Math.round(Number(si.line_total_paise) / Number(si.qty));
      const refundPaise = Math.round(perUnitTotal * req.qty);
      totalRefundPaise += refundPaise;
      if (!req.isDamaged && si.item_type === 'product') {
        totalCostRestored += Math.round(Number(si.unit_cost_paise) * req.qty);
      }
      prepared.push({ req, si, refundPaise });
    }

    await db
      .prepare(
        `INSERT INTO sales_returns (id, business_id, sale_id, customer_id, return_number, reason, refund_method, total_refund_paise, credit_note_number, approved_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        returnId,
        params.businessId,
        params.saleId,
        String(sale.customer_id),
        returnNumber,
        params.reason,
        params.refundMethod,
        totalRefundPaise,
        creditNoteNumber,
        params.userId
      );

    for (const { req, si, refundPaise } of prepared) {
      await db
        .prepare(
          'INSERT INTO return_items (id, return_id, sale_item_id, item_name, qty, refund_paise, is_damaged) VALUES (?, ?, ?, ?, ?, ?, ?)'
        )
        .run(crypto.randomUUID(), returnId, req.saleItemId, String(si.item_name), req.qty, refundPaise, req.isDamaged ? 1 : 0);

      await db.prepare('UPDATE sale_items SET returned_qty = returned_qty + ? WHERE id = ?').run(req.qty, req.saleItemId);

      if (si.item_type === 'product' && si.item_id) {
        if (req.isDamaged) {
          await db
            .prepare(
              "UPDATE inventory SET qty_damaged = qty_damaged + ?, updated_at = datetime('now') WHERE branch_id = ? AND item_type = 'product' AND item_id = ?"
            )
            .run(req.qty, String(sale.branch_id), String(si.item_id));
        } else {
          await db
            .prepare(
              "UPDATE inventory SET qty_on_hand = qty_on_hand + ?, updated_at = datetime('now') WHERE branch_id = ? AND item_type = 'product' AND item_id = ?"
            )
            .run(req.qty, String(sale.branch_id), String(si.item_id));
        }
        await db
          .prepare(
            `INSERT INTO stock_movements (id, business_id, branch_id, item_type, item_id, movement_type, qty_delta, unit_cost_paise, reference_type, reference_id, notes, created_by)
             VALUES (?, ?, ?, 'product', ?, ?, ?, ?, 'sales_return', ?, ?, ?)`
          )
          .run(
            crypto.randomUUID(),
            params.businessId,
            String(sale.branch_id),
            String(si.item_id),
            req.isDamaged ? 'damaged' : 'sale_return',
            req.qty,
            Number(si.unit_cost_paise),
            returnId,
            `${returnNumber}${req.isDamaged ? ' (Damaged stock)' : ''}`,
            params.userId
          );
      }
    }

    const remCheck = await db
      .prepare('SELECT SUM(qty - returned_qty) AS rem FROM sale_items WHERE sale_id = ?')
      .get<{ rem: number }>(params.saleId);
    await db
      .prepare('UPDATE sales SET status = ?, payment_status = ? WHERE id = ?')
      .run(
        Number(remCheck?.rem || 0) <= 0 ? 'returned' : 'partial_return',
        Number(remCheck?.rem || 0) <= 0 ? 'refunded' : String(sale.payment_status),
        params.saleId
      );

    const cust = await db
      .prepare('SELECT outstanding_paise FROM customers WHERE id = ?')
      .get<{ outstanding_paise: number }>(String(sale.customer_id));
    const creditApply = params.refundMethod === 'ledger_credit' ? totalRefundPaise : 0;
    const newOut = Math.max(0, Number(cust?.outstanding_paise || 0) - creditApply);
    await db.prepare('UPDATE customers SET outstanding_paise = ? WHERE id = ?').run(newOut, String(sale.customer_id));
    await db
      .prepare(
        `INSERT INTO customer_ledger (id, business_id, customer_id, entry_type, reference_type, reference_id, description, credit_paise, balance_after_paise, created_by)
         VALUES (?, ?, ?, 'return', 'sales_return', ?, ?, ?, ?, ?)`
      )
      .run(crypto.randomUUID(), params.businessId, String(sale.customer_id), returnId, `Return ${returnNumber} (${creditNoteNumber})`, totalRefundPaise, newOut, params.userId);

    const refundAccount =
      params.refundMethod === 'ledger_credit'
        ? '1100'
        : params.refundMethod === 'upi'
        ? '1020'
        : params.refundMethod === 'bank_transfer'
        ? '1010'
        : '1000';
    const jLines = [
      { accountCode: '4010', debitPaise: totalRefundPaise },
      { accountCode: refundAccount, creditPaise: totalRefundPaise },
    ];
    if (totalCostRestored > 0) {
      jLines.push({ accountCode: '1200', debitPaise: totalCostRestored });
      jLines.push({ accountCode: '5000', creditPaise: totalCostRestored });
    }
    await postJournalEntry(db, {
      businessId: params.businessId,
      branchId: String(sale.branch_id),
      referenceType: 'sales_return',
      referenceId: returnId,
      narration: `Sales Return ${returnNumber} against ${sale.invoice_number}`,
      createdBy: params.userId,
      lines: jLines,
    });

    await logAudit(db, {
      businessId: params.businessId,
      userId: params.userId,
      userName: params.userName,
      action: 'SALES_RETURN',
      entityType: 'sales_return',
      entityId: returnId,
      details: { returnNumber, totalRefundPaise, reason: params.reason },
    });

    return { returnId, returnNumber, creditNoteNumber, totalRefundPaise };
  });
}

export async function recordPaymentWithAllocations(
  db: AsyncDb,
  params: {
    businessId: string;
    branchId: string;
    partyType: 'customer' | 'supplier';
    partyId: string;
    method: string;
    bankAccountId?: string | null;
    upiAccountId?: string | null;
    amountRupees: number;
    referenceNumber?: string;
    notes?: string;
    allocations: Array<{ targetType: 'sale' | 'purchase' | 'print_order'; targetId: string; amountRupees: number }>;
    userId: string;
    userName: string;
  }
) {
  return db.transaction(async () => {
    const amountPaise = toPaise(params.amountRupees);
    if (amountPaise <= 0) throw new Error('Payment amount must be greater than zero');

    const prefix = params.partyType === 'customer' ? 'RCPT' : 'SPAY';
    const existingPays = await db
      .prepare('SELECT payment_number FROM payments WHERE business_id = ? AND payment_number LIKE ?')
      .all<{ payment_number: string }>(params.businessId, `${prefix}-%`);
    const payNum = computeNextPrefixedNumber(
      existingPays.map((r) => r.payment_number),
      { prefix: `${prefix}-`, startAt: 1, pad: 5 }
    );
    const paymentId = crypto.randomUUID();
    const direction = params.partyType === 'customer' ? 'in' : 'out';

    await db
      .prepare(
        `INSERT INTO payments (id, business_id, branch_id, payment_number, direction, party_type, party_id, method, bank_account_id, upi_account_id, amount_paise, reference_number, provider_status, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'verified_manual', ?, ?)`
      )
      .run(
        paymentId,
        params.businessId,
        params.branchId,
        payNum,
        direction,
        params.partyType,
        params.partyId,
        params.method,
        params.bankAccountId ?? null,
        params.upiAccountId ?? null,
        amountPaise,
        params.referenceNumber ?? null,
        params.notes ?? null,
        params.userId
      );

    for (const alloc of params.allocations) {
      const aPaise = toPaise(alloc.amountRupees);
      if (aPaise <= 0) continue;
      await db
        .prepare('INSERT INTO payment_allocations (id, payment_id, target_type, target_id, allocated_paise) VALUES (?, ?, ?, ?, ?)')
        .run(crypto.randomUUID(), paymentId, alloc.targetType, alloc.targetId, aPaise);

      if (alloc.targetType === 'sale') {
        const s = await db
          .prepare('SELECT paid_paise, due_paise FROM sales WHERE id = ?')
          .get<{ paid_paise: number; due_paise: number }>(alloc.targetId);
        if (s) {
          const apply = Math.min(Number(s.due_paise), aPaise);
          const newDue = Math.max(0, Number(s.due_paise) - apply);
          await db
            .prepare('UPDATE sales SET paid_paise = paid_paise + ?, due_paise = ?, payment_status = ? WHERE id = ?')
            .run(apply, newDue, newDue === 0 ? 'paid' : 'partial', alloc.targetId);
        }
      } else if (alloc.targetType === 'purchase') {
        const p = await db
          .prepare('SELECT due_paise FROM purchases WHERE id = ?')
          .get<{ due_paise: number }>(alloc.targetId);
        if (p) {
          const apply = Math.min(Number(p.due_paise), aPaise);
          const newDue = Math.max(0, Number(p.due_paise) - apply);
          await db
            .prepare('UPDATE purchases SET paid_paise = paid_paise + ?, due_paise = ? WHERE id = ?')
            .run(apply, newDue, alloc.targetId);
        }
      }
    }

    const acctCode = ['bank_transfer', 'debit_card', 'credit_card', 'cheque'].includes(params.method)
      ? '1010'
      : ['upi', 'qr'].includes(params.method)
      ? '1020'
      : '1000';

    if (params.partyType === 'customer') {
      const c = await db
        .prepare('SELECT outstanding_paise, name FROM customers WHERE id = ?')
        .get<{ outstanding_paise: number; name: string }>(params.partyId);
      if (!c) throw new Error('Customer not found');
      const newOut = Number(c.outstanding_paise) - amountPaise;
      await db.prepare('UPDATE customers SET outstanding_paise = ? WHERE id = ?').run(newOut, params.partyId);
      await db
        .prepare(
          `INSERT INTO customer_ledger (id, business_id, customer_id, entry_type, reference_type, reference_id, description, credit_paise, balance_after_paise, created_by)
           VALUES (?, ?, ?, 'payment', 'payment', ?, ?, ?, ?, ?)`
        )
        .run(crypto.randomUUID(), params.businessId, params.partyId, paymentId, `Received ${payNum} via ${params.method}`, amountPaise, newOut, params.userId);

      await postJournalEntry(db, {
        businessId: params.businessId,
        branchId: params.branchId,
        referenceType: 'payment',
        referenceId: paymentId,
        narration: `Customer Payment ${payNum} - ${c.name}`,
        createdBy: params.userId,
        lines: [
          { accountCode: acctCode, debitPaise: amountPaise },
          { accountCode: '1100', creditPaise: amountPaise },
        ],
      });
      if (params.bankAccountId && acctCode === '1010') {
        await db
          .prepare('UPDATE bank_accounts SET current_balance_paise = current_balance_paise + ? WHERE id = ?')
          .run(amountPaise, params.bankAccountId);
      }
    } else {
      const s = await db
        .prepare('SELECT outstanding_paise, name FROM suppliers WHERE id = ?')
        .get<{ outstanding_paise: number; name: string }>(params.partyId);
      if (!s) throw new Error('Supplier not found');
      const newOut = Number(s.outstanding_paise) - amountPaise;
      await db.prepare('UPDATE suppliers SET outstanding_paise = ? WHERE id = ?').run(newOut, params.partyId);
      await db
        .prepare(
          `INSERT INTO supplier_ledger (id, business_id, supplier_id, entry_type, reference_type, reference_id, description, debit_paise, balance_after_paise, created_by)
           VALUES (?, ?, ?, 'payment', 'payment', ?, ?, ?, ?, ?)`
        )
        .run(crypto.randomUUID(), params.businessId, params.partyId, paymentId, `Paid ${payNum} via ${params.method}`, amountPaise, newOut, params.userId);

      await postJournalEntry(db, {
        businessId: params.businessId,
        branchId: params.branchId,
        referenceType: 'payment',
        referenceId: paymentId,
        narration: `Supplier Payment ${payNum} - ${s.name}`,
        createdBy: params.userId,
        lines: [
          { accountCode: '2000', debitPaise: amountPaise },
          { accountCode: acctCode, creditPaise: amountPaise },
        ],
      });
      if (params.bankAccountId && acctCode === '1010') {
        await db
          .prepare('UPDATE bank_accounts SET current_balance_paise = current_balance_paise - ? WHERE id = ?')
          .run(amountPaise, params.bankAccountId);
      }
    }

    await logAudit(db, {
      businessId: params.businessId,
      userId: params.userId,
      userName: params.userName,
      action: params.partyType === 'customer' ? 'RECEIVE_PAYMENT' : 'PAY_SUPPLIER',
      entityType: 'payment',
      entityId: paymentId,
      details: { paymentNumber: payNum, amountPaise, method: params.method },
    });

    return { paymentId, paymentNumber: payNum, amountPaise };
  });
}

export async function createBackupSnapshot(
  db: AsyncDb,
  mode: WorkspaceMode,
  businessId: string,
  userId: string,
  userName: string,
  type: 'manual' | 'scheduled' | 'pre_restore' = 'manual'
) {
  const tableQueries: Array<[string, string, unknown[]]> = [
    ['businesses', 'SELECT * FROM businesses WHERE id = ?', [businessId]],
    ['branches', 'SELECT * FROM branches WHERE business_id = ?', [businessId]],
    ['warehouses', 'SELECT * FROM warehouses WHERE business_id = ?', [businessId]],
    ['customers', 'SELECT * FROM customers WHERE business_id = ?', [businessId]],
    ['suppliers', 'SELECT * FROM suppliers WHERE business_id = ?', [businessId]],
    ['product_categories', 'SELECT * FROM product_categories WHERE business_id = ?', [businessId]],
    ['products', 'SELECT * FROM products WHERE business_id = ?', [businessId]],
    ['raw_materials', 'SELECT * FROM raw_materials WHERE business_id = ?', [businessId]],
    ['services', 'SELECT * FROM services WHERE business_id = ?', [businessId]],
    ['service_rates', 'SELECT * FROM service_rates WHERE service_id IN (SELECT id FROM services WHERE business_id = ?)', [businessId]],
    ['inventory', 'SELECT * FROM inventory WHERE business_id = ?', [businessId]],
    ['stock_movements', 'SELECT * FROM stock_movements WHERE business_id = ?', [businessId]],
    ['sales', 'SELECT * FROM sales WHERE business_id = ?', [businessId]],
    ['sale_items', 'SELECT * FROM sale_items WHERE sale_id IN (SELECT id FROM sales WHERE business_id = ?)', [businessId]],
    ['invoices', 'SELECT * FROM invoices WHERE business_id = ?', [businessId]],
    ['sales_returns', 'SELECT * FROM sales_returns WHERE business_id = ?', [businessId]],
    ['return_items', 'SELECT * FROM return_items WHERE return_id IN (SELECT id FROM sales_returns WHERE business_id = ?)', [businessId]],
    ['quotations', 'SELECT * FROM quotations WHERE business_id = ?', [businessId]],
    ['quotation_items', 'SELECT * FROM quotation_items WHERE quotation_id IN (SELECT id FROM quotations WHERE business_id = ?)', [businessId]],
    ['purchases', 'SELECT * FROM purchases WHERE business_id = ?', [businessId]],
    ['purchase_items', 'SELECT * FROM purchase_items WHERE purchase_id IN (SELECT id FROM purchases WHERE business_id = ?)', [businessId]],
    ['print_orders', 'SELECT * FROM print_orders WHERE business_id = ?', [businessId]],
    ['production_jobs', 'SELECT * FROM production_jobs WHERE business_id = ?', [businessId]],
    ['machines', 'SELECT * FROM machines WHERE business_id = ?', [businessId]],
    ['machine_maintenance', 'SELECT * FROM machine_maintenance WHERE business_id = ?', [businessId]],
    ['employees', 'SELECT * FROM employees WHERE business_id = ?', [businessId]],
    ['attendance', 'SELECT * FROM attendance WHERE business_id = ?', [businessId]],
    ['salary_payments', 'SELECT * FROM salary_payments WHERE business_id = ?', [businessId]],
    ['bank_accounts', 'SELECT * FROM bank_accounts WHERE business_id = ?', [businessId]],
    ['upi_accounts', 'SELECT * FROM upi_accounts WHERE business_id = ?', [businessId]],
    ['payments', 'SELECT * FROM payments WHERE business_id = ?', [businessId]],
    ['payment_allocations', 'SELECT * FROM payment_allocations WHERE payment_id IN (SELECT id FROM payments WHERE business_id = ?)', [businessId]],
    ['expenses', 'SELECT * FROM expenses WHERE business_id = ?', [businessId]],
    ['accounts', 'SELECT * FROM accounts WHERE business_id = ?', [businessId]],
    ['journal_entries', 'SELECT * FROM journal_entries WHERE business_id = ?', [businessId]],
    ['journal_lines', 'SELECT * FROM journal_lines WHERE journal_entry_id IN (SELECT id FROM journal_entries WHERE business_id = ?)', [businessId]],
    ['cash_closings', 'SELECT * FROM cash_closings WHERE business_id = ?', [businessId]],
    ['tax_records', 'SELECT * FROM tax_records WHERE business_id = ?', [businessId]],
    ['message_templates', 'SELECT * FROM message_templates WHERE business_id = ?', [businessId]],
    ['business_settings', 'SELECT * FROM business_settings WHERE business_id = ?', [businessId]],
    ['customer_ledger', 'SELECT * FROM customer_ledger WHERE business_id = ?', [businessId]],
    ['supplier_ledger', 'SELECT * FROM supplier_ledger WHERE business_id = ?', [businessId]],
  ];

  const payload: Record<string, unknown[]> = {};
  const chunkSize = 6;
  for (let i = 0; i < tableQueries.length; i += chunkSize) {
    const chunk = tableQueries.slice(i, i + chunkSize);
    const results = await Promise.all(
      chunk.map(async ([tbl, sql, args]) => [tbl, await db.prepare(sql).all<unknown>(...args)] as const)
    );
    for (const [tbl, rows] of results) payload[tbl] = rows;
  }

  const serialized = JSON.stringify({
    app: 'PRINT HUB – SMART ERP PRO',
    schemaVersion: 2,
    workspaceMode: mode,
    businessId,
    exportedAt: new Date().toISOString(),
    tables: payload,
  });
  const checksum = crypto.createHash('sha256').update(serialized).digest('hex');
  const backupDir = path.join(getDbDir(), 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const fileName = `printhub_${db.dialect}_${mode}_${Date.now()}.json`;
  const filePath = path.join(backupDir, fileName);
  fs.writeFileSync(filePath, serialized, 'utf8');

  const id = crypto.randomUUID();
  await db
    .prepare(
      `INSERT INTO backup_history (id, business_id, backup_type, file_name, size_bytes, checksum, status, created_by)
       VALUES (?, ?, ?, ?, ?, ?, 'completed', ?)`
    )
    .run(id, businessId, type, fileName, Buffer.byteLength(serialized), checksum, userId);

  await logAudit(db, {
    businessId,
    userId,
    userName,
    action: 'BACKUP_CREATED',
    entityType: 'backup',
    entityId: id,
    details: { fileName, sizeBytes: Buffer.byteLength(serialized), checksum },
  });

  return { id, fileName, sizeBytes: Buffer.byteLength(serialized), checksum, createdAt: new Date().toISOString() };
}
