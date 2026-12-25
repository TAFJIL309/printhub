import fs from 'node:fs';
import path from 'node:path';
import type { AsyncDb } from './adapter';
import { logAudit } from './transactions';
import { purgeBucketPrefixFromSupabase } from '../supabase/storage';

const STORAGE_BUCKETS = [
  'purchase-bills',
  'product-images',
  'design-files',
  'invoices',
  'receipts',
] as const;

export interface FullResetOptions {
  businessId: string;
  userId: string;
  userName: string;
  isOwner: boolean;
  reason: string;
  confirmFirstStep: boolean;
  confirmSecondStep: boolean;
  confirmPhrase: string;
  includeServices?: boolean;
  includeUpiAndBank?: boolean;
  skipStorageCleanup?: boolean;
}

export interface FullResetResult {
  status: number;
  body: Record<string, unknown>;
}

function removeLocalBusinessDir(dirPath: string): number {
  if (!fs.existsSync(dirPath)) return 0;
  let count = 0;
  const walk = (p: string) => {
    for (const entry of fs.readdirSync(p, { withFileTypes: true })) {
      const full = path.join(p, entry.name);
      if (entry.isDirectory()) walk(full);
      else count += 1;
    }
  };
  walk(dirPath);
  fs.rmSync(dirPath, { recursive: true, force: true });
  return count;
}

/**
 * Full factory reset of all ERP business data back to zero while preserving
 * system setup (business profile, branch, accounts, roles, and active owner logins).
 * Enforces Owner access, a mandatory reason, and two explicit confirmations.
 */
export async function resetErpDatabase(
  db: AsyncDb,
  opts: FullResetOptions
): Promise<FullResetResult> {
  if (!opts.isOwner) {
    return {
      status: 403,
      body: { error: 'Sirf Owner hi Full ERP Database Reset kar sakta hai.' },
    };
  }

  const reason = (opts.reason || '').trim();
  if (reason.length < 5) {
    return {
      status: 400,
      body: { error: 'Reset karne se pehle kam se kam 5 characters ka reason likhna zaroori hai.' },
    };
  }

  if (!opts.confirmFirstStep || !opts.confirmSecondStep) {
    return {
      status: 400,
      body: { error: 'Dono confirmation steps (1/2 aur 2/2) complete karna zaroori hai.' },
    };
  }

  if ((opts.confirmPhrase || '').trim().toUpperCase() !== 'RESET TO ZERO') {
    return {
      status: 400,
      body: { error: 'Confirmation ke liye exact "RESET TO ZERO" type karein.' },
    };
  }

  const includeServices = Boolean(opts.includeServices);
  const includeUpiAndBank = opts.includeUpiAndBank !== false;
  let storageFilesRemoved = 0;

  if (!opts.skipStorageCleanup) {
    for (const bucket of STORAGE_BUCKETS) {
      storageFilesRemoved += await purgeBucketPrefixFromSupabase(bucket, opts.businessId);
      const localRoot = path.resolve(process.env.UPLOAD_STORAGE_DIR || path.join(process.cwd(), 'uploads'), bucket, opts.businessId);
      storageFilesRemoved += removeLocalBusinessDir(localRoot);
    }
  }

  await db.transaction(async () => {
    const biz = opts.businessId;

    await db.prepare('UPDATE products SET supplier_id = NULL WHERE business_id = ?').run(biz);
    await db.prepare('UPDATE services SET category_id = NULL WHERE business_id = ?').run(biz);
    await db.prepare('UPDATE product_categories SET parent_id = NULL WHERE business_id = ?').run(biz);
    await db.prepare('UPDATE journal_entries SET reversed_entry_id = NULL WHERE business_id = ?').run(biz);

    await db.prepare('DELETE FROM idempotency_keys WHERE business_id = ?').run(biz);
    await db.prepare('DELETE FROM notifications WHERE business_id = ?').run(biz);
    await db.prepare('DELETE FROM audit_logs WHERE business_id = ?').run(biz);
    await db.prepare('DELETE FROM backup_history WHERE business_id = ?').run(biz);
    await db.prepare('DELETE FROM login_history WHERE business_id = ?').run(biz);
    await db.prepare('DELETE FROM held_bills WHERE business_id = ?').run(biz);
    await db.prepare('DELETE FROM tax_records WHERE business_id = ?').run(biz);
    await db.prepare('DELETE FROM cash_closings WHERE business_id = ?').run(biz);

    await db
      .prepare('DELETE FROM payment_allocations WHERE payment_id IN (SELECT id FROM payments WHERE business_id = ?)')
      .run(biz);
    await db.prepare('DELETE FROM payments WHERE business_id = ?').run(biz);

    await db
      .prepare('DELETE FROM journal_lines WHERE journal_entry_id IN (SELECT id FROM journal_entries WHERE business_id = ?)')
      .run(biz);
    await db.prepare('DELETE FROM journal_entries WHERE business_id = ?').run(biz);

    await db.prepare('DELETE FROM customer_ledger WHERE business_id = ?').run(biz);
    await db.prepare('DELETE FROM supplier_ledger WHERE business_id = ?').run(biz);

    await db
      .prepare('DELETE FROM return_items WHERE return_id IN (SELECT id FROM sales_returns WHERE business_id = ?)')
      .run(biz);
    await db.prepare('DELETE FROM sales_returns WHERE business_id = ?').run(biz);

    await db
      .prepare('DELETE FROM quotation_items WHERE quotation_id IN (SELECT id FROM quotations WHERE business_id = ?)')
      .run(biz);
    await db.prepare('DELETE FROM quotations WHERE business_id = ?').run(biz);

    await db
      .prepare('DELETE FROM design_versions WHERE design_file_id IN (SELECT id FROM design_files WHERE business_id = ?)')
      .run(biz);
    await db.prepare('DELETE FROM design_files WHERE business_id = ?').run(biz);

    await db.prepare('DELETE FROM material_consumption WHERE business_id = ?').run(biz);
    await db
      .prepare('DELETE FROM job_assignments WHERE job_id IN (SELECT id FROM production_jobs WHERE business_id = ?)')
      .run(biz);
    await db.prepare('DELETE FROM production_jobs WHERE business_id = ?').run(biz);
    await db.prepare('DELETE FROM print_orders WHERE business_id = ?').run(biz);

    await db.prepare('DELETE FROM invoices WHERE business_id = ?').run(biz);
    await db
      .prepare('DELETE FROM sale_items WHERE sale_id IN (SELECT id FROM sales WHERE business_id = ?)')
      .run(biz);
    await db.prepare('DELETE FROM sales WHERE business_id = ?').run(biz);

    await db
      .prepare('DELETE FROM purchase_items WHERE purchase_id IN (SELECT id FROM purchases WHERE business_id = ?)')
      .run(biz);
    await db.prepare('DELETE FROM purchase_returns WHERE business_id = ?').run(biz);
    await db.prepare('DELETE FROM purchases WHERE business_id = ?').run(biz);
    await db.prepare('DELETE FROM purchase_orders WHERE business_id = ?').run(biz);

    await db
      .prepare('DELETE FROM stock_transfer_items WHERE transfer_id IN (SELECT id FROM stock_transfers WHERE business_id = ?)')
      .run(biz);
    await db.prepare('DELETE FROM stock_transfers WHERE business_id = ?').run(biz);
    await db.prepare('DELETE FROM stock_adjustments WHERE business_id = ?').run(biz);
    await db.prepare('DELETE FROM stock_movements WHERE business_id = ?').run(biz);
    await db.prepare('DELETE FROM inventory WHERE business_id = ?').run(biz);

    await db.prepare('DELETE FROM expenses WHERE business_id = ?').run(biz);
    await db.prepare('DELETE FROM machine_maintenance WHERE business_id = ?').run(biz);
    await db.prepare('DELETE FROM machines WHERE business_id = ?').run(biz);

    await db.prepare('DELETE FROM attendance WHERE business_id = ?').run(biz);
    await db.prepare('DELETE FROM leave_requests WHERE business_id = ?').run(biz);
    await db.prepare('DELETE FROM salary_payments WHERE business_id = ?').run(biz);
    await db.prepare('DELETE FROM employees WHERE business_id = ?').run(biz);

    await db.prepare('DELETE FROM raw_materials WHERE business_id = ?').run(biz);

    await db
      .prepare('DELETE FROM product_barcodes WHERE product_id IN (SELECT id FROM products WHERE business_id = ?)')
      .run(biz);
    await db
      .prepare('DELETE FROM product_prices WHERE product_id IN (SELECT id FROM products WHERE business_id = ?)')
      .run(biz);
    await db
      .prepare('DELETE FROM product_variants WHERE product_id IN (SELECT id FROM products WHERE business_id = ?)')
      .run(biz);
    await db.prepare('DELETE FROM products WHERE business_id = ?').run(biz);
    await db.prepare('DELETE FROM product_categories WHERE business_id = ?').run(biz);

    if (includeServices) {
      await db
        .prepare('DELETE FROM service_rates WHERE service_id IN (SELECT id FROM services WHERE business_id = ?)')
        .run(biz);
      await db.prepare('DELETE FROM services WHERE business_id = ?').run(biz);
    }

    if (includeUpiAndBank) {
      await db.prepare('DELETE FROM upi_accounts WHERE business_id = ?').run(biz);
      await db.prepare('DELETE FROM bank_accounts WHERE business_id = ?').run(biz);
    }

    await db
      .prepare('DELETE FROM customer_addresses WHERE customer_id IN (SELECT id FROM customers WHERE business_id = ?)')
      .run(biz);
    await db.prepare('DELETE FROM customers WHERE business_id = ? AND is_walkin = 0').run(biz);
    await db
      .prepare(
        `UPDATE customers
         SET opening_balance_paise = 0,
             outstanding_paise = 0,
             loyalty_points = 0,
             due_date = NULL,
             notes = NULL,
             deleted_at = NULL,
             updated_at = datetime('now')
         WHERE business_id = ? AND is_walkin = 1`
      )
      .run(biz);

    await db.prepare('DELETE FROM suppliers WHERE business_id = ?').run(biz);
    await db
      .prepare("UPDATE branches SET invoice_seq = 1, updated_at = datetime('now') WHERE business_id = ?")
      .run(biz);

    await db
      .prepare('DELETE FROM user_sessions WHERE user_id IN (SELECT id FROM users WHERE business_id = ? AND deleted_at IS NOT NULL)')
      .run(biz);
    await db.prepare('DELETE FROM users WHERE business_id = ? AND deleted_at IS NOT NULL').run(biz);

    await logAudit(db, {
      businessId: biz,
      userId: opts.userId,
      userName: opts.userName,
      action: 'FULL_ERP_RESET',
      entityType: 'business',
      entityId: biz,
      details: {
        reason,
        includeServices,
        includeUpiAndBank,
        storageFilesRemoved,
      },
    });
  });

  return {
    status: 200,
    body: {
      ok: true,
      reason,
      includeServices,
      includeUpiAndBank,
      storageFilesRemoved,
    },
  };
}
