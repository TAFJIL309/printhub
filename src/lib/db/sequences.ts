import type { DatabaseSync } from 'node:sqlite';
import type { AsyncDb } from './adapter';

/** Compute the next unused `<prefix><padded-number>` from existing sequence values (safe after deletions). */
export function computeNextPrefixedNumber(
  existingValues: Array<string | null | undefined>,
  options: { prefix: string; startAt?: number; pad?: number; matchRegex?: RegExp }
): string {
  const { prefix, startAt = 1, pad = 0, matchRegex } = options;
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = matchRegex ?? new RegExp(`^${escaped}(\\d+)$`, 'i');
  const used = new Set<string>();
  let maxSeq = startAt - 1;

  for (const raw of existingValues) {
    const val = String(raw || '').trim();
    if (!val) continue;
    used.add(val.toUpperCase());
    const m = re.exec(val);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }

  let next = maxSeq + 1;
  const fmt = (n: number) => `${prefix}${pad > 0 ? String(n).padStart(pad, '0') : String(n)}`;
  let candidate = fmt(next);
  while (used.has(candidate.toUpperCase())) {
    next += 1;
    candidate = fmt(next);
  }
  return candidate;
}

type SequenceTarget =
  | { table: 'customers'; column: 'customer_code' }
  | { table: 'suppliers'; column: 'supplier_code' }
  | { table: 'purchase_orders'; column: 'po_number' }
  | { table: 'purchase_returns'; column: 'return_number' }
  | { table: 'quotations'; column: 'quote_number' }
  | { table: 'machines'; column: 'machine_code' }
  | { table: 'services'; column: 'code' }
  | { table: 'employees'; column: 'employee_code' }
  | { table: 'journal_entries'; column: 'entry_number' };

/** Pick the next strictly unused prefixed code from a tenant-scoped table. */
export async function nextTableCode(
  db: AsyncDb,
  params: SequenceTarget & { businessId: string; prefix: string; startAt?: number; pad?: number }
): Promise<string> {
  const rows = await db
    .prepare(`SELECT ${params.column} AS code FROM ${params.table} WHERE business_id = ?`)
    .all<{ code: string | null }>(params.businessId);
  return computeNextPrefixedNumber(
    rows.map((r) => r.code),
    { prefix: params.prefix, startAt: params.startAt, pad: params.pad }
  );
}

/** Sync variant for local SQLite journal entry numbering inside DatabaseSync helpers. */
export function nextJournalEntryNumberSync(db: DatabaseSync, businessId: string): string {
  const rows = db
    .prepare('SELECT entry_number FROM journal_entries WHERE business_id = ?')
    .all(businessId) as Array<{ entry_number: string | null }>;
  return computeNextPrefixedNumber(
    rows.map((r) => r.entry_number),
    { prefix: 'JE-', startAt: 1, pad: 5 }
  );
}

/** Pick an unused PO-### print order number across print_orders, production_jobs, and ADV-PO-* payments. */
export async function nextPrintOrderNumber(db: AsyncDb, businessId: string): Promise<string> {
  const [existingOrders, existingJobs, existingAdvPayments] = await Promise.all([
    db.prepare('SELECT order_number FROM print_orders WHERE business_id = ?').all<{ order_number: string }>(businessId),
    db.prepare('SELECT job_card_number FROM production_jobs WHERE business_id = ?').all<{ job_card_number: string }>(businessId),
    db
      .prepare("SELECT payment_number FROM payments WHERE business_id = ? AND payment_number LIKE 'ADV-PO-%'")
      .all<{ payment_number: string }>(businessId),
  ]);

  const usedOrders = new Set<string>();
  const usedJobs = new Set<string>();
  const usedPays = new Set<string>();
  let maxSeq = 100;

  for (const r of existingOrders) {
    const val = String(r.order_number || '').trim();
    usedOrders.add(val.toUpperCase());
    const m = /^PO-(\d+)$/i.exec(val);
    if (m) maxSeq = Math.max(maxSeq, Number(m[1]));
  }
  for (const r of existingJobs) {
    const val = String(r.job_card_number || '').trim();
    usedJobs.add(val.toUpperCase());
    const m = /^JC-PO-(\d+)$/i.exec(val);
    if (m) maxSeq = Math.max(maxSeq, Number(m[1]));
  }
  for (const r of existingAdvPayments) {
    const val = String(r.payment_number || '').trim();
    usedPays.add(val.toUpperCase());
    const m = /^ADV-PO-(\d+)(?:-\d+)?$/i.exec(val);
    if (m) maxSeq = Math.max(maxSeq, Number(m[1]));
  }

  let next = maxSeq + 1;
  while (
    usedOrders.has(`PO-${next}`) ||
    usedJobs.has(`JC-PO-${next}`) ||
    usedPays.has(`ADV-PO-${next}`) ||
    usedPays.has(`ADV-PO-${next}-1`)
  ) {
    next += 1;
  }
  return `PO-${next}`;
}

/** Pick strictly unused RET-XXXX / CN-XXXX numbers across sales_returns even after deletions. */
export async function nextSalesReturnPair(
  db: AsyncDb,
  businessId: string
): Promise<{ returnNumber: string; creditNoteNumber: string }> {
  const rows = await db
    .prepare('SELECT return_number, credit_note_number FROM sales_returns WHERE business_id = ?')
    .all<{ return_number: string | null; credit_note_number: string | null }>(businessId);

  const usedRet = new Set<string>();
  const usedCn = new Set<string>();
  let maxSeq = 0;

  for (const r of rows) {
    const ret = String(r.return_number || '').trim().toUpperCase();
    const cn = String(r.credit_note_number || '').trim().toUpperCase();
    if (ret) usedRet.add(ret);
    if (cn) usedCn.add(cn);
    const m1 = /^RET-(\d+)$/i.exec(ret);
    const m2 = /^CN-(\d+)$/i.exec(cn);
    if (m1) maxSeq = Math.max(maxSeq, Number(m1[1]));
    if (m2) maxSeq = Math.max(maxSeq, Number(m2[1]));
  }

  let next = maxSeq + 1;
  while (
    usedRet.has(`RET-${String(next).padStart(4, '0')}`) ||
    usedCn.has(`CN-${String(next).padStart(4, '0')}`)
  ) {
    next += 1;
  }
  const suffix = String(next).padStart(4, '0');
  return { returnNumber: `RET-${suffix}`, creditNoteNumber: `CN-${suffix}` };
}
