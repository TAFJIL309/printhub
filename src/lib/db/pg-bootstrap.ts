import crypto from 'node:crypto';
import type { AsyncDb } from './adapter';
import {
  ALL_PERMISSIONS,
  BRAND,
  DEFAULT_PRINTING_SERVICES,
  DEFAULT_ROLES,
  EXPENSE_CATEGORIES,
  PAYMENT_METHODS,
} from '../constants';
import { toPaise } from '../format';

export async function ensureProductionBootstrap(
  db: AsyncDb,
  owner?: {
    businessName: string;
    tagline?: string;
    mobile: string;
    email: string;
    address: string;
    gstin?: string | null;
    gstEnabled: boolean;
    ownerName: string;
    ownerEmail: string;
    passwordHash: string;
  }
): Promise<{ businessId: string; branchId: string; ownerId: string }> {
  const existing = await db.prepare('SELECT id FROM businesses LIMIT 1').get<{ id: string }>();
  let existingBranch: { id: string } | undefined;
  if (existing) {
    existingBranch = await db.prepare('SELECT id FROM branches WHERE business_id = ? LIMIT 1').get<{ id: string }>(existing.id);
    const ow = await db.prepare('SELECT id FROM users WHERE business_id = ? AND is_owner = 1 LIMIT 1').get<{ id: string }>(existing.id);
    if (existingBranch && ow) {
      return { businessId: existing.id, branchId: existingBranch.id, ownerId: ow.id };
    }
  }

  return db.transaction(async () => {
    const businessId = existing?.id || crypto.randomUUID();
    const branchId = existingBranch?.id || crypto.randomUUID();
    const ownerId = crypto.randomUUID();

    if (!existing) {
      await db
        .prepare(
          `INSERT INTO businesses (
            id, name, tagline, category, mobile, email, address, city, state, pincode,
            gstin, gst_enabled, workspace_mode
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'production')`
        )
        .run(
          businessId,
          owner?.businessName || BRAND.name,
          owner?.tagline || BRAND.tagline,
          BRAND.category,
          owner?.mobile || BRAND.mobile,
          owner?.email || BRAND.email,
          owner?.address || BRAND.address,
          BRAND.city,
          BRAND.state,
          BRAND.pincode,
          owner?.gstin || null,
          owner?.gstEnabled ? 1 : 0
        );
    }

    if (!existingBranch) {
      await db
        .prepare(
          `INSERT INTO branches (
            id, business_id, code, name, address, city, state, pincode, mobile, email, invoice_prefix, is_head_office
          ) VALUES (?, ?, 'BR-01', 'PRINT HUB – Barhi', ?, 'Barhi', 'Jharkhand', '825405', ?, ?, 'PH', 1)`
        )
        .run(
          branchId,
          businessId,
          owner?.address || BRAND.address,
          owner?.mobile || BRAND.mobile,
          owner?.email || BRAND.email
        );
    }

    // Permissions
    const permIds: Record<string, string> = {};
    for (const perm of ALL_PERMISSIONS) {
      await db
        .prepare('INSERT OR IGNORE INTO permissions (id, key, label, category) VALUES (?, ?, ?, ?)')
        .run(crypto.randomUUID(), perm.key, perm.label, perm.category);
      const row = await db.prepare('SELECT id FROM permissions WHERE key = ?').get<{ id: string }>(perm.key);
      if (row) permIds[perm.key] = row.id;
    }

    // Roles & Role Permissions
    const roleIds: Record<string, string> = {};
    for (const role of DEFAULT_ROLES) {
      const rId = crypto.randomUUID();
      await db
        .prepare('INSERT OR IGNORE INTO roles (id, business_id, slug, name, description, is_system) VALUES (?, ?, ?, ?, ?, 1)')
        .run(rId, businessId, role.slug, role.name, role.description);
      const rRow = await db.prepare('SELECT id FROM roles WHERE business_id = ? AND slug = ?').get<{ id: string }>(businessId, role.slug);
      const resolvedId = rRow?.id || rId;
      roleIds[role.slug] = resolvedId;
      for (const permKey of role.permissions) {
        if (permIds[permKey]) {
          await db
            .prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)')
            .run(resolvedId, permIds[permKey]);
        }
      }
    }

    // Chart of Accounts
    const accounts = [
      ['1000', 'Cash in Hand', 'asset'],
      ['1010', 'Bank Accounts', 'asset'],
      ['1020', 'UPI Clearing Account', 'asset'],
      ['1100', 'Accounts Receivable (Customer Dues)', 'asset'],
      ['1200', 'Inventory Asset', 'asset'],
      ['1300', 'Input GST Credit', 'asset'],
      ['2000', 'Accounts Payable (Supplier Dues)', 'liability'],
      ['2100', 'Output GST Payable', 'liability'],
      ['2200', 'Customer Advances', 'liability'],
      ['3000', 'Owner Capital', 'equity'],
      ['3100', 'Owner Drawings', 'equity'],
      ['4000', 'Sales Revenue', 'income'],
      ['4010', 'Sales Returns & Allowances', 'income'],
      ['4020', 'Other Income', 'income'],
      ['5000', 'Cost of Goods Sold (COGS)', 'expense'],
      ['5100', 'Operating Expenses', 'expense'],
      ['5200', 'Salaries & Wages', 'expense'],
    ];
    for (const [code, name, type] of accounts) {
      await db
        .prepare('INSERT OR IGNORE INTO accounts (id, business_id, code, name, type, is_system) VALUES (?, ?, ?, ?, ?, 1)')
        .run(crypto.randomUUID(), businessId, code, name, type);
    }

    for (const pm of PAYMENT_METHODS) {
      await db
        .prepare('INSERT OR IGNORE INTO payment_methods (id, business_id, code, label) VALUES (?, ?, ?, ?)')
        .run(crypto.randomUUID(), businessId, pm.code, pm.label);
    }

    for (const cat of EXPENSE_CATEGORIES) {
      await db
        .prepare('INSERT OR IGNORE INTO expense_categories (id, business_id, name, budget_monthly_paise) VALUES (?, ?, ?, ?)')
        .run(crypto.randomUUID(), businessId, cat, toPaise(cat === 'Shop Rent' ? 15000 : cat === 'Employee Salary' ? 60000 : 8000));
    }

    const taxRates = [
      ['No GST (0%)', 0, 0, 0, 0, 1],
      ['GST 5%', 5, 2.5, 2.5, 5, 0],
      ['GST 12%', 12, 6, 6, 12, 0],
      ['GST 18%', 18, 9, 9, 18, 0],
      ['GST 28%', 28, 14, 14, 28, 0],
    ];
    for (const [name, rate, cgst, sgst, igst, isDef] of taxRates) {
      await db
        .prepare('INSERT OR IGNORE INTO tax_rates (id, business_id, name, rate_percent, cgst_percent, sgst_percent, igst_percent, is_default) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(crypto.randomUUID(), businessId, name, rate, cgst, sgst, igst, isDef);
    }

    await db
      .prepare(
        `INSERT OR IGNORE INTO customers (id, business_id, customer_code, name, mobile, category, is_walkin)
         VALUES (?, ?, 'CUST-000', 'Walk-in Customer', '', 'walkin', 1)`
      )
      .run(crypto.randomUUID(), businessId);

    await db
      .prepare(
        `INSERT OR IGNORE INTO warehouses (id, business_id, branch_id, code, name, is_central)
         VALUES (?, ?, ?, 'WH-MAIN', 'Main Shop Store', 1)`
      )
      .run(crypto.randomUUID(), businessId, branchId);

    await db
      .prepare(
        `INSERT INTO users (id, business_id, default_branch_id, name, email, mobile, password_hash, is_owner)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
      )
      .run(
        ownerId,
        businessId,
        branchId,
        owner?.ownerName || 'Owner',
        (owner?.ownerEmail || BRAND.email).trim().toLowerCase(),
        owner?.mobile || BRAND.mobile,
        owner?.passwordHash || ''
      );

    await db
      .prepare('INSERT OR IGNORE INTO user_roles (id, user_id, role_id, branch_id) VALUES (?, ?, ?, NULL)')
      .run(crypto.randomUUID(), ownerId, roleIds['owner']);

    await db
      .prepare(
        `INSERT OR IGNORE INTO business_settings (id, business_id, key, value_json) VALUES (?, ?, 'invoice_preferences', ?)`
      )
      .run(
        crypto.randomUUID(),
        businessId,
        JSON.stringify({
          defaultFormat: 'a4',
          defaultDesign: 'classic',
          showLogo: true,
          showUpiQr: true,
          showBankDetails: true,
          showSignature: true,
          terms: '1. Goods/prints once prepared as per approved design cannot be returned.\n2. Subject to Barhi/Hazaribagh jurisdiction.',
          thankYouMessage: 'Thank you for printing with PRINT HUB! Visit again.',
        })
      );

    // Seed all default printing services & live rates for every fresh shop workspace
    for (const s of DEFAULT_PRINTING_SERVICES) {
      const existingSvc = await db
        .prepare('SELECT id FROM services WHERE business_id = ? AND (code = ? OR lower(name) = lower(?)) LIMIT 1')
        .get<{ id: string }>(businessId, s.code, s.name);
      if (existingSvc) continue;
      const sid = crypto.randomUUID();
      await db
        .prepare(
          `INSERT INTO services (
            id, business_id, code, name, category, material_type, print_quality, image_url,
            pricing_unit, cost_price_paise, selling_price_paise, min_charge_paise,
            gst_rate, wastage_percent, is_area_based, is_active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 5, ?, 1)`
        )
        .run(
          sid,
          businessId,
          s.code,
          s.name,
          s.category,
          s.material ?? null,
          s.quality ?? null,
          s.image ?? null,
          s.unit,
          toPaise(s.cost),
          toPaise(s.price),
          toPaise(s.minCharge),
          s.isArea ? 1 : 0
        );
      await db
        .prepare(
          `INSERT INTO service_rates (id, service_id, label, rate_paise, min_qty, is_default)
           VALUES (?, ?, 'Standard Rate', ?, 1, 1)`
        )
        .run(crypto.randomUUID(), sid, toPaise(s.price));
    }

    return { businessId, branchId, ownerId };
  });
}
