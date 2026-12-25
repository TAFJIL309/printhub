import crypto from 'node:crypto';
import type { AsyncDb } from './adapter';
import { logAudit } from './transactions';
import { isUuid } from '../http';

export type CustomerDeleteMode = 'strict' | 'reassign' | 'purge';

export interface CustomerDeleteResult {
  status: number;
  body: Record<string, unknown>;
}

function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ');
}

async function deleteJournalEntriesByRefs(db: AsyncDb, businessId: string, refIds: string[]) {
  if (refIds.length === 0) return;
  const ph = placeholders(refIds.length);
  const jeRows = await db
    .prepare(`SELECT id FROM journal_entries WHERE business_id = ? AND reference_id IN (${ph})`)
    .all<{ id: string }>(businessId, ...refIds);
  const jeIds = jeRows.map((r) => String(r.id));
  if (jeIds.length === 0) return;
  const jePh = placeholders(jeIds.length);
  await db
    .prepare(`UPDATE journal_entries SET reversed_entry_id = NULL WHERE business_id = ? AND reversed_entry_id IN (${jePh})`)
    .run(businessId, ...jeIds);
  await db.prepare(`DELETE FROM journal_lines WHERE journal_entry_id IN (${jePh})`).run(...jeIds);
  await db.prepare(`DELETE FROM journal_entries WHERE business_id = ? AND id IN (${jePh})`).run(businessId, ...jeIds);
}

async function deleteCustomerPayments(
  db: AsyncDb,
  businessId: string,
  customerId: string,
  extraTargetIds: string[] = []
) {
  const payRows = await db
    .prepare("SELECT id FROM payments WHERE business_id = ? AND party_type = 'customer' AND party_id = ?")
    .all<{ id: string }>(businessId, customerId);
  const payIds = payRows.map((r) => String(r.id));
  if (payIds.length > 0) {
    const ph = placeholders(payIds.length);
    await db.prepare(`DELETE FROM payment_allocations WHERE payment_id IN (${ph})`).run(...payIds);
    await deleteJournalEntriesByRefs(db, businessId, payIds);
    await db.prepare(`DELETE FROM payments WHERE business_id = ? AND id IN (${ph})`).run(businessId, ...payIds);
  }
  if (extraTargetIds.length > 0) {
    const tPh = placeholders(extraTargetIds.length);
    await db.prepare(`DELETE FROM payment_allocations WHERE target_id IN (${tPh})`).run(...extraTargetIds);
  }
}

/**
 * Safely deletes a customer with support for:
 * - 'strict': blocks (409) when historical bills/orders/quotations/returns exist
 * - 'reassign': moves historical records to Walk-in Customer and deletes the customer profile
 * - 'purge': Owner-only cascade removal of the customer and all linked bills, orders, payments, and ledger entries
 */
export async function deleteCustomerSafe(
  db: AsyncDb,
  opts: {
    businessId: string;
    customerId: string;
    mode?: string;
    userId: string;
    userName: string;
    isOwner: boolean;
    /** Skip UUID format check only for legacy non-UUID IDs in SQLite unit tests */
    allowNonUuidId?: boolean;
  }
): Promise<CustomerDeleteResult> {
  const id = opts.customerId.trim();
  const rawMode = (opts.mode || 'strict').trim().toLowerCase();
  const mode: CustomerDeleteMode =
    rawMode === 'reassign' ? 'reassign' : rawMode === 'purge' ? 'purge' : 'strict';

  if (!id) return { status: 400, body: { error: 'Customer ID required' } };
  if (!opts.allowNonUuidId && db.dialect === 'postgres' && !isUuid(id)) {
    return { status: 404, body: { error: 'Customer not found' } };
  }

  const cust = await db
    .prepare('SELECT id, is_walkin, name, outstanding_paise FROM customers WHERE id = ? AND business_id = ? LIMIT 1')
    .get<{ id: string; is_walkin: number | boolean; name: string; outstanding_paise: number }>(id, opts.businessId);
  if (!cust) return { status: 404, body: { error: 'Customer not found' } };
  if (Boolean(cust.is_walkin)) {
    return { status: 400, body: { error: 'Default Walk-in Customer delete nahi kar sakte.' } };
  }
  if (mode === 'purge' && !opts.isOwner) {
    return {
      status: 403,
      body: { error: 'Bills ke saath customer delete karne ke liye Owner permission zaroori hai.' },
    };
  }

  const [salesRef, ordersRef, quotesRef, returnsRef] = await Promise.all([
    db.prepare('SELECT COUNT(*) AS c FROM sales WHERE business_id = ? AND customer_id = ?').get<{ c: number }>(opts.businessId, id),
    db.prepare('SELECT COUNT(*) AS c FROM print_orders WHERE business_id = ? AND customer_id = ?').get<{ c: number }>(opts.businessId, id),
    db.prepare('SELECT COUNT(*) AS c FROM quotations WHERE business_id = ? AND customer_id = ?').get<{ c: number }>(opts.businessId, id),
    db.prepare('SELECT COUNT(*) AS c FROM sales_returns WHERE business_id = ? AND customer_id = ?').get<{ c: number }>(opts.businessId, id),
  ]);
  const salesCount = Number(salesRef?.c || 0);
  const ordersCount = Number(ordersRef?.c || 0);
  const quotesCount = Number(quotesRef?.c || 0);
  const returnsCount = Number(returnsRef?.c || 0);
  const totalRefs = salesCount + ordersCount + quotesCount + returnsCount;

  if (totalRefs > 0 && mode === 'strict') {
    const parts: string[] = [];
    if (salesCount > 0) parts.push(`${salesCount} bill`);
    if (ordersCount > 0) parts.push(`${ordersCount} print order`);
    if (quotesCount > 0) parts.push(`${quotesCount} quotation`);
    if (returnsCount > 0) parts.push(`${returnsCount} return`);
    return {
      status: 409,
      body: {
        error: `Is customer ke ${parts.join(', ')} maujood hain.`,
        refs: { sales: salesCount, printOrders: ordersCount, quotations: quotesCount, returns: returnsCount },
        outstandingPaise: Number(cust.outstanding_paise || 0),
        canReassign: true,
        canForceDelete: opts.isOwner,
      },
    };
  }

  await db.transaction(async () => {
    if (totalRefs > 0 && mode === 'reassign') {
      let walkin = await db
        .prepare('SELECT id FROM customers WHERE business_id = ? AND is_walkin = 1 LIMIT 1')
        .get<{ id: string }>(opts.businessId);
      if (!walkin) {
        const walkinId = crypto.randomUUID();
        await db
          .prepare(
            `INSERT INTO customers (id, business_id, customer_code, name, mobile, category, is_walkin)
             VALUES (?, ?, 'CUST-000', 'Walk-in Customer', '', 'walkin', 1)`
          )
          .run(walkinId, opts.businessId);
        walkin = { id: walkinId };
      }
      await db.prepare('UPDATE sales SET customer_id = ? WHERE business_id = ? AND customer_id = ?').run(walkin.id, opts.businessId, id);
      await db.prepare('UPDATE print_orders SET customer_id = ? WHERE business_id = ? AND customer_id = ?').run(walkin.id, opts.businessId, id);
      await db.prepare('UPDATE quotations SET customer_id = ? WHERE business_id = ? AND customer_id = ?').run(walkin.id, opts.businessId, id);
      await db.prepare('UPDATE sales_returns SET customer_id = ? WHERE business_id = ? AND customer_id = ?').run(walkin.id, opts.businessId, id);
      await db.prepare("UPDATE payments SET party_id = ? WHERE business_id = ? AND party_type = 'customer' AND party_id = ?").run(walkin.id, opts.businessId, id);
      await db.prepare('UPDATE design_files SET customer_id = NULL WHERE business_id = ? AND customer_id = ?').run(opts.businessId, id);
      await db.prepare('DELETE FROM customer_ledger WHERE business_id = ? AND customer_id = ?').run(opts.businessId, id);
      await db.prepare('DELETE FROM customer_addresses WHERE customer_id = ?').run(id);
      await db.prepare('DELETE FROM customers WHERE id = ? AND business_id = ?').run(id, opts.businessId);
    } else if (totalRefs > 0 && mode === 'purge') {
      const [saleRows, orderRows, quoteRows, returnRows] = await Promise.all([
        db.prepare('SELECT id, branch_id, status FROM sales WHERE business_id = ? AND customer_id = ?').all<{ id: string; branch_id: string; status: string }>(opts.businessId, id),
        db.prepare('SELECT id FROM print_orders WHERE business_id = ? AND customer_id = ?').all<{ id: string }>(opts.businessId, id),
        db.prepare('SELECT id FROM quotations WHERE business_id = ? AND customer_id = ?').all<{ id: string }>(opts.businessId, id),
        db.prepare('SELECT id FROM sales_returns WHERE business_id = ? AND customer_id = ?').all<{ id: string }>(opts.businessId, id),
      ]);
      const saleIds = saleRows.map((r) => String(r.id));
      const orderIds = orderRows.map((r) => String(r.id));
      const quoteIds = quoteRows.map((r) => String(r.id));
      const returnIds = returnRows.map((r) => String(r.id));

      for (const s of saleRows) {
        if (s.status !== 'completed') continue;
        const items = await db
          .prepare("SELECT item_id, qty FROM sale_items WHERE sale_id = ? AND item_type = 'product' AND item_id IS NOT NULL")
          .all<{ item_id: string; qty: number }>(String(s.id));
        for (const it of items) {
          await db
            .prepare("UPDATE inventory SET qty_on_hand = qty_on_hand + ? WHERE business_id = ? AND branch_id = ? AND item_type = 'product' AND item_id = ?")
            .run(Number(it.qty || 0), opts.businessId, String(s.branch_id), String(it.item_id));
        }
      }

      await deleteCustomerPayments(db, opts.businessId, id, [...saleIds, ...orderIds]);
      await deleteJournalEntriesByRefs(db, opts.businessId, [...saleIds, ...orderIds, ...returnIds]);

      if (saleIds.length > 0 || returnIds.length > 0) {
        const stockRefIds = [...saleIds, ...returnIds];
        const srPh = placeholders(stockRefIds.length);
        await db.prepare(`DELETE FROM stock_movements WHERE business_id = ? AND reference_id IN (${srPh})`).run(opts.businessId, ...stockRefIds);
      }

      await db.prepare('UPDATE design_files SET customer_id = NULL WHERE business_id = ? AND customer_id = ?').run(opts.businessId, id);
      if (returnIds.length > 0) {
        const rPh = placeholders(returnIds.length);
        await db.prepare(`DELETE FROM return_items WHERE return_id IN (${rPh})`).run(...returnIds);
        await db.prepare(`DELETE FROM sales_returns WHERE business_id = ? AND id IN (${rPh})`).run(opts.businessId, ...returnIds);
      }
      if (quoteIds.length > 0) {
        const qPh = placeholders(quoteIds.length);
        await db.prepare(`DELETE FROM quotation_items WHERE quotation_id IN (${qPh})`).run(...quoteIds);
        await db.prepare(`DELETE FROM quotations WHERE business_id = ? AND id IN (${qPh})`).run(opts.businessId, ...quoteIds);
      }
      if (orderIds.length > 0) {
        const oPh = placeholders(orderIds.length);
        await db.prepare(`UPDATE design_files SET print_order_id = NULL WHERE business_id = ? AND print_order_id IN (${oPh})`).run(opts.businessId, ...orderIds);
        await db.prepare(`UPDATE material_consumption SET print_order_id = NULL WHERE business_id = ? AND print_order_id IN (${oPh})`).run(opts.businessId, ...orderIds);
        await db.prepare(`DELETE FROM job_assignments WHERE job_id IN (SELECT id FROM production_jobs WHERE print_order_id IN (${oPh}))`).run(...orderIds);
        await db.prepare(`DELETE FROM production_jobs WHERE business_id = ? AND print_order_id IN (${oPh})`).run(opts.businessId, ...orderIds);
        await db.prepare(`DELETE FROM print_orders WHERE business_id = ? AND id IN (${oPh})`).run(opts.businessId, ...orderIds);
      }
      if (saleIds.length > 0) {
        const sPh = placeholders(saleIds.length);
        await db.prepare(`UPDATE quotations SET converted_sale_id = NULL WHERE business_id = ? AND converted_sale_id IN (${sPh})`).run(opts.businessId, ...saleIds);
        await db.prepare(`UPDATE print_orders SET sale_id = NULL WHERE business_id = ? AND sale_id IN (${sPh})`).run(opts.businessId, ...saleIds);
        await db.prepare(`DELETE FROM invoices WHERE business_id = ? AND sale_id IN (${sPh})`).run(opts.businessId, ...saleIds);
        await db.prepare(`DELETE FROM sale_items WHERE sale_id IN (${sPh})`).run(...saleIds);
        await db.prepare(`DELETE FROM sales WHERE business_id = ? AND id IN (${sPh})`).run(opts.businessId, ...saleIds);
      }
      await db.prepare('DELETE FROM customer_ledger WHERE business_id = ? AND customer_id = ?').run(opts.businessId, id);
      await db.prepare('DELETE FROM customer_addresses WHERE customer_id = ?').run(id);
      await db.prepare('DELETE FROM customers WHERE id = ? AND business_id = ?').run(id, opts.businessId);
    } else {
      await deleteCustomerPayments(db, opts.businessId, id);
      await db.prepare('UPDATE design_files SET customer_id = NULL WHERE business_id = ? AND customer_id = ?').run(opts.businessId, id);
      await db.prepare('DELETE FROM customer_ledger WHERE business_id = ? AND customer_id = ?').run(opts.businessId, id);
      await db.prepare('DELETE FROM customer_addresses WHERE customer_id = ?').run(id);
      await db.prepare('DELETE FROM customers WHERE id = ? AND business_id = ?').run(id, opts.businessId);
    }

    await logAudit(db, {
      businessId: opts.businessId,
      userId: opts.userId,
      userName: opts.userName,
      action: 'DELETE_CUSTOMER',
      entityType: 'customer',
      entityId: id,
      details: { name: cust.name, mode: totalRefs > 0 ? mode : 'hard_delete', refsCount: totalRefs },
    });
  });

  return { status: 200, body: { ok: true, mode: totalRefs > 0 ? mode : 'hard_delete' } };
}
