import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  ALL_PERMISSIONS,
  BRAND,
  DEFAULT_PRINTING_SERVICES,
  DEFAULT_ROLES,
  EXPENSE_CATEGORIES,
  PAYMENT_METHODS,
} from '../constants';
import { toPaise, todayISOIST } from '../format';
import { postJournalEntrySync } from './accounting';

export function hashPasswordLocal(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function seedSharedDefaults(db: DatabaseSync, businessId: string, branchId: string) {
  // 14 Permissions
  const permIds: Record<string, string> = {};
  for (const perm of ALL_PERMISSIONS) {
    const id = crypto.randomUUID();
    db.prepare(
      'INSERT OR IGNORE INTO permissions (id, key, label, category) VALUES (?, ?, ?, ?)'
    ).run(id, perm.key, perm.label, perm.category);
    const row = db.prepare('SELECT id FROM permissions WHERE key = ?').get(perm.key) as { id: string };
    permIds[perm.key] = row.id;
  }

  // 8 Roles
  const roleIds: Record<string, string> = {};
  for (const role of DEFAULT_ROLES) {
    const id = crypto.randomUUID();
    db.prepare(
      'INSERT OR IGNORE INTO roles (id, business_id, slug, name, description, is_system) VALUES (?, ?, ?, ?, ?, 1)'
    ).run(id, businessId, role.slug, role.name, role.description);
    roleIds[role.slug] = id;
    for (const permKey of role.permissions) {
      db.prepare(
        'INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)'
      ).run(id, permIds[permKey]);
    }
  }

  // Chart of Accounts (Standard Double-Entry)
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
    db.prepare(
      'INSERT OR IGNORE INTO accounts (id, business_id, code, name, type, is_system) VALUES (?, ?, ?, ?, ?, 1)'
    ).run(crypto.randomUUID(), businessId, code, name, type);
  }

  // Payment methods
  for (const pm of PAYMENT_METHODS) {
    db.prepare(
      'INSERT OR IGNORE INTO payment_methods (id, business_id, code, label) VALUES (?, ?, ?, ?)'
    ).run(crypto.randomUUID(), businessId, pm.code, pm.label);
  }

  // Expense categories
  for (const cat of EXPENSE_CATEGORIES) {
    db.prepare(
      'INSERT OR IGNORE INTO expense_categories (id, business_id, name, budget_monthly_paise) VALUES (?, ?, ?, ?)'
    ).run(crypto.randomUUID(), businessId, cat, toPaise(cat === 'Shop Rent' ? 15000 : cat === 'Employee Salary' ? 60000 : 8000));
  }

  // Tax rates (configurable; GST disabled by default until owner enters real GSTIN)
  const taxRates = [
    ['No GST (0%)', 0, 0, 0, 0, 1],
    ['GST 5%', 5, 2.5, 2.5, 5, 0],
    ['GST 12%', 12, 6, 6, 12, 0],
    ['GST 18%', 18, 9, 9, 18, 0],
    ['GST 28%', 28, 14, 14, 28, 0],
  ];
  for (const [name, rate, cgst, sgst, igst, isDef] of taxRates) {
    db.prepare(
      'INSERT OR IGNORE INTO tax_rates (id, business_id, name, rate_percent, cgst_percent, sgst_percent, igst_percent, is_default) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(crypto.randomUUID(), businessId, name, rate, cgst, sgst, igst, isDef);
  }

  // Walk-in customer
  db.prepare(
    `INSERT OR IGNORE INTO customers (
      id, business_id, customer_code, name, mobile, category, is_walkin
    ) VALUES (?, ?, 'CUST-000', 'Walk-in Customer', '', 'walkin', 1)`
  ).run(crypto.randomUUID(), businessId);

  // Default Warehouse
  db.prepare(
    `INSERT OR IGNORE INTO warehouses (id, business_id, branch_id, code, name, is_central)
     VALUES (?, ?, ?, 'WH-MAIN', 'Main Shop Store', 1)`
  ).run(crypto.randomUUID(), businessId, branchId);

  // Message templates (EN & HI)
  const templates = [
    ['invoice_share', 'whatsapp', 'en', 'Invoice Share (EN)', 'Namaste {{name}}, thank you for choosing PRINT HUB Barhi! Invoice {{invoice}} of {{total}} (Paid: {{paid}}, Due: {{due}}). Contact: +91 7250016902.'],
    ['invoice_share', 'whatsapp', 'hi', 'इनवॉइस शेयर (हिंदी)', 'नमस्ते {{name}}, PRINT HUB बरही में आपका स्वागत है! आपका बिल {{invoice}} राशि {{total}} (जमा: {{paid}}, बाकी: {{due}})। संपर्क: +91 7250016902।'],
    ['payment_reminder', 'whatsapp', 'en', 'Payment Reminder (EN)', 'Namaste {{name}}, friendly reminder from PRINT HUB: Your pending balance is {{due}}. Please pay at your convenience via cash/UPI. Thank you!'],
    ['payment_reminder', 'whatsapp', 'hi', 'बकाया भुगतान रिमाइंडर', 'नमस्ते {{name}}, PRINT HUB बरही से निवेदन है कि आपका बकाया {{due}} कृपया शीघ्र जमा करने की कृपा करें। धन्यवाद!'],
    ['order_ready', 'whatsapp', 'en', 'Order Ready (EN)', 'Good news {{name}}! Your print order {{order}} is READY for pickup at PRINT HUB, Dhanbad Road, Barhi.'],
    ['order_ready', 'whatsapp', 'hi', 'ऑर्डर तैयार है', 'नमस्ते {{name}}, आपका प्रिंट ऑर्डर {{order}} तैयार हो चुका है। कृपया PRINT HUB बरही से प्राप्त कर लें।'],
  ];
  for (const [code, channel, lang, title, body] of templates) {
    db.prepare(
      'INSERT OR IGNORE INTO message_templates (id, business_id, code, channel, language, title, body) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(crypto.randomUUID(), businessId, code, channel, lang, title, body);
  }

  // Default invoice settings
  db.prepare(
    'INSERT OR IGNORE INTO business_settings (id, business_id, key, value_json) VALUES (?, ?, ?, ?)'
  ).run(
    crypto.randomUUID(),
    businessId,
    'invoice_preferences',
    JSON.stringify({
      defaultFormat: 'a4',
      showLogo: true,
      showUpiQr: true,
      showBankDetails: true,
      showSignature: true,
      terms: '1. Goods/prints once prepared as per approved design cannot be returned.\n2. Subject to Barhi/Hazaribagh jurisdiction.\n3. Please verify spelling and dimensions before final printing.',
      thankYouMessage: 'Thank you for printing with PRINT HUB! Visit again.',
    })
  );

  return { roleIds };
}

export function seedEmptyProductionDatabase(db: DatabaseSync) {
  const businessId = 'prod-biz-0001';
  const branchId = 'prod-br-0001';

  db.prepare(
    `INSERT INTO businesses (
      id, name, tagline, category, mobile, email, address, city, state, pincode,
      gst_enabled, workspace_mode
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'production')`
  ).run(
    businessId,
    BRAND.name,
    BRAND.tagline,
    BRAND.category,
    BRAND.mobile,
    BRAND.email,
    BRAND.address,
    BRAND.city,
    BRAND.state,
    BRAND.pincode
  );

  db.prepare(
    `INSERT INTO branches (
      id, business_id, code, name, address, city, state, pincode, mobile, email, invoice_prefix, is_head_office
    ) VALUES (?, ?, 'BR-01', 'Main Branch – Barhi', ?, 'Barhi', 'Jharkhand', '825405', ?, ?, 'PH', 1)`
  ).run(branchId, businessId, BRAND.address, BRAND.mobile, BRAND.email);

  const { roleIds } = seedSharedDefaults(db, businessId, branchId);

  // Create default empty-workspace owner account (user should complete /setup or change password)
  const ownerId = 'prod-owner-0001';
  db.prepare(
    `INSERT INTO users (id, business_id, default_branch_id, name, email, mobile, password_hash, is_owner)
     VALUES (?, ?, ?, 'Tafjil (Owner)', ?, ?, ?, 1)`
  ).run(
    ownerId,
    businessId,
    branchId,
    BRAND.email,
    BRAND.mobile,
    hashPasswordLocal('PrintHub@2026')
  );
  db.prepare(
    'INSERT INTO user_roles (id, user_id, role_id, branch_id) VALUES (?, ?, ?, NULL)'
  ).run(crypto.randomUUID(), ownerId, roleIds['owner']);

  db.prepare(
    'INSERT OR IGNORE INTO business_settings (id, business_id, key, value_json) VALUES (?, ?, ?, ?)'
  ).run(crypto.randomUUID(), businessId, 'setup_completed', JSON.stringify(false));
}

export function seedDemoDatabase(db: DatabaseSync) {
  const businessId = 'demo-biz-0001';
  const br1 = 'demo-br-barhi';
  const br2 = br1;
  const br3 = br1;
  const br4 = br1;
  const br5 = br1;

  db.prepare(
    `INSERT INTO businesses (
      id, name, tagline, category, mobile, email, address, city, state, pincode,
      gst_enabled, workspace_mode
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'demo')`
  ).run(
    businessId,
    BRAND.name,
    BRAND.tagline,
    BRAND.category,
    BRAND.mobile,
    BRAND.email,
    BRAND.address,
    BRAND.city,
    BRAND.state,
    BRAND.pincode
  );

  // Single Shop: PRINT HUB – Barhi
  const branches = [
    [br1, 'BR-01', 'PRINT HUB – Barhi', 'Dhanbad Road, Opp. N.H. Office, Barhi', 'Barhi', '825405', 'PH', 'Tafjil', 1],
  ] as const;
  for (const [id, code, name, addr, city, pin, prefix, mgr, isHo] of branches) {
    db.prepare(
      `INSERT INTO branches (id, business_id, code, name, address, city, state, pincode, mobile, email, invoice_prefix, manager_name, is_head_office)
       VALUES (?, ?, ?, ?, ?, ?, 'Jharkhand', ?, '+91 7250016902', 'printhub725@gmail.com', ?, ?, ?)`
    ).run(id, businessId, code, name, addr, city, pin, prefix, mgr, isHo);
  }

  const { roleIds } = seedSharedDefaults(db, businessId, br1);

  // Demo Users (Owner + Cashier + Designer + Operator + Accountant)
  const users = [
    ['demo-u-owner', 'Tafjil', 'owner@printhub.in', 'PrintHub@123', '+91 7250016902', 'owner', 1, br1],
    ['demo-u-cashier', 'Aman Kumar', 'cashier@printhub.in', 'Cashier@123', '+91 9876543201', 'cashier', 0, br1],
    ['demo-u-designer', 'Priya Sharma', 'designer@printhub.in', 'Design@123', '+91 9876543202', 'designer', 0, br1],
    ['demo-u-operator', 'Raju Prasad', 'operator@printhub.in', 'Print@123', '+91 9876543203', 'operator', 0, br1],
    ['demo-u-accountant', 'Neha Sinha', 'accountant@printhub.in', 'Accounts@123', '+91 9876543204', 'accountant', 0, br1],
  ] as const;

  for (const [id, name, email, pwd, mobile, roleSlug, isOwner, bId] of users) {
    db.prepare(
      `INSERT INTO users (id, business_id, default_branch_id, name, email, mobile, password_hash, is_owner)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, businessId, bId, name, email, mobile, hashPasswordLocal(pwd), isOwner);
    db.prepare(
      'INSERT INTO user_roles (id, user_id, role_id, branch_id) VALUES (?, ?, ?, ?)'
    ).run(crypto.randomUUID(), id, roleIds[roleSlug], isOwner ? null : bId);
  }

  // Employees
  const empData = [
    ['demo-emp-1', 'EMP-001', 'Tafjil', '+91 7250016902', 'Owner & Managing Director', 'Management', br1, 0, 'demo-u-owner'],
    ['demo-emp-2', 'EMP-002', 'Aman Kumar', '+91 9876543201', 'POS Cashier & Counter Lead', 'Sales', br1, 14000, 'demo-u-cashier'],
    ['demo-emp-3', 'EMP-003', 'Priya Sharma', '+91 9876543202', 'Senior Graphic Designer', 'Design', br1, 18000, 'demo-u-designer'],
    ['demo-emp-4', 'EMP-004', 'Raju Prasad', '+91 9876543203', 'Flex Machine Operator', 'Production', br1, 15500, 'demo-u-operator'],
    ['demo-emp-5', 'EMP-005', 'Neha Sinha', '+91 9876543204', 'Accountant', 'Finance', br1, 16000, 'demo-u-accountant'],
    ['demo-emp-6', 'EMP-006', 'Sonu Yadav', '+91 9876543205', 'Finishing & Binding Helper', 'Production', br1, 11000, null],
  ] as const;
  for (const [id, code, name, mobile, desig, dept, bId, sal, uid] of empData) {
    db.prepare(
      `INSERT INTO employees (id, business_id, branch_id, user_id, employee_code, name, mobile, designation, department, monthly_salary_paise, daily_salary_paise)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, businessId, bId, uid, code, name, mobile, desig, dept, toPaise(sal), toPaise(Math.round(sal / 26)));
  }

  // Bank & UPI Accounts (Demo placeholders — clearly marked as demo!)
  const bank1 = 'demo-bank-1';
  const bank2 = 'demo-bank-2';
  db.prepare(
    `INSERT INTO bank_accounts (id, business_id, branch_id, account_nickname, holder_name, bank_name, account_number, ifsc_code, bank_branch, account_type, opening_balance_paise, current_balance_paise, is_default)
     VALUES (?, ?, ?, 'SBI Main Current (Demo)', 'PRINT HUB', 'State Bank of India', 'XXXX-XXXX-4821', 'SBIN0001234', 'Barhi Branch', 'current', ?, ?, 1)`
  ).run(bank1, businessId, br1, toPaise(185000), toPaise(185000));
  db.prepare(
    `INSERT INTO bank_accounts (id, business_id, branch_id, account_nickname, holder_name, bank_name, account_number, ifsc_code, bank_branch, account_type, opening_balance_paise, current_balance_paise, is_default)
     VALUES (?, ?, ?, 'HDFC Collection (Demo)', 'PRINT HUB', 'HDFC Bank', 'XXXX-XXXX-9012', 'HDFC0005678', 'Hazaribagh', 'current', ?, ?, 0)`
  ).run(bank2, businessId, br2, toPaise(62000), toPaise(62000));

  const upi1 = 'demo-upi-1';
  db.prepare(
    `INSERT INTO upi_accounts (id, business_id, branch_id, bank_account_id, upi_id, payee_name, is_default)
     VALUES (?, ?, ?, ?, 'printhub.barhi@oksbi', 'PRINT HUB Barhi', 1)`
  ).run(upi1, businessId, br1, bank1);

  // Opening capital journal entry so Balance Sheet balances cleanly from day 1!
  postJournalEntrySync(db, {
    businessId,
    branchId: br1,
    entryDate: '2026-12-01T09:00:00.000Z',
    referenceType: 'opening_balance',
    narration: 'Demo Opening Capital & Initial Cash/Bank/Inventory Balances',
    lines: [
      { accountCode: '1000', debitPaise: toPaise(45000), description: 'Opening Cash in Hand' },
      { accountCode: '1010', debitPaise: toPaise(247000), description: 'Opening Bank Balances (SBI + HDFC)' },
      { accountCode: '1200', debitPaise: toPaise(142500), description: 'Opening Inventory Valuation' },
      { accountCode: '3000', creditPaise: toPaise(434500), description: 'Owner Capital' },
    ],
  });

  // Categories
  const prodCats = ['Paper & Sheets', 'Inks & Toners', 'Stationery', 'Lamination & Binding', 'Photo & Frames', 'Accessories'];
  const catIds: Record<string, string> = {};
  for (const name of prodCats) {
    const id = crypto.randomUUID();
    db.prepare(
      "INSERT INTO product_categories (id, business_id, kind, name) VALUES (?, ?, 'product', ?)"
    ).run(id, businessId, name);
    catIds[name] = id;
  }

  // Suppliers
  const suppliers = [
    ['demo-sup-1', 'SUP-001', 'Ranchi Flex & Vinyl Mart', 'Ranchi Signage Wholesale Pvt', '+91 9431100011', 'Upper Bazar, Ranchi', 12400],
    ['demo-sup-2', 'SUP-002', 'Jharkhand Paper House', 'JP Paper Distributors', '+91 9431100022', 'Main Road, Hazaribagh', 6800],
    ['demo-sup-3', 'SUP-003', 'Dhanbad Ink & Toner Co.', 'DIC Supplies', '+91 9431100033', 'Bank More, Dhanbad', 2400],
    ['demo-sup-4', 'SUP-004', 'Kolkata Card Emporium', 'KCE Wedding Cards', '+91 9830000044', 'Burrabazar, Kolkata', 0],
    ['demo-sup-5', 'SUP-005', 'SteelFrame & LED Traders', 'SL Signage Hardware', '+91 9431100055', 'Ratu Road, Ranchi', 4500],
  ] as const;
  for (const [id, code, name, company, mobile, addr, out] of suppliers) {
    db.prepare(
      `INSERT INTO suppliers (id, business_id, supplier_code, name, company_name, mobile, whatsapp, address, opening_balance_paise, outstanding_paise)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, businessId, code, name, company, mobile, mobile, addr, toPaise(out), toPaise(out));
    if (out > 0) {
      db.prepare(
        `INSERT INTO supplier_ledger (id, business_id, supplier_id, entry_type, description, credit_paise, balance_after_paise)
         VALUES (?, ?, ?, 'opening', 'Opening payable balance', ?, ?)`
      ).run(crypto.randomUUID(), businessId, id, toPaise(out), toPaise(out));
    }
  }

  // Raw Materials (separate from retail products!)
  const rawMats = [
    ['demo-rm-1', 'RM-FLEX-6', 'Frontlit Flex Roll 6ft × 100ft (240 GSM)', 'flex_roll', 'sq_ft', 6, 100, 600, 412, 4.8, 412, 120, 18, 24, 'demo-sup-1', 'BATCH-FX26'],
    ['demo-rm-2', 'RM-FLEX-4', 'Backlit Star Flex Roll 4ft × 100ft', 'flex_roll', 'sq_ft', 4, 100, 400, 260, 11.5, 260, 100, 12, 16, 'demo-sup-1', 'BATCH-BL12'],
    ['demo-rm-3', 'RM-VINYL-4', 'Self-Adhesive Vinyl Roll 4ft × 150ft', 'vinyl_roll', 'sq_ft', 4, 150, 600, 445, 12.0, 445, 120, 15, 20, 'demo-sup-1', 'BATCH-VN09'],
    ['demo-rm-4', 'RM-INK-C', 'Eco-Solvent Cyan Ink (1 Ltr)', 'ink', 'liter', null, null, null, null, 820, 3.2, 2, 0.2, 0, 'demo-sup-3', 'INK-C26'],
    ['demo-rm-5', 'RM-INK-M', 'Eco-Solvent Magenta Ink (1 Ltr)', 'ink', 'liter', null, null, null, null, 820, 1.4, 2, 0.15, 0, 'demo-sup-3', 'INK-M26'],
    ['demo-rm-6', 'RM-INK-Y', 'Eco-Solvent Yellow Ink (1 Ltr)', 'ink', 'liter', null, null, null, null, 820, 2.8, 2, 0.1, 0, 'demo-sup-3', 'INK-Y26'],
    ['demo-rm-7', 'RM-INK-K', 'Eco-Solvent Black Ink (1 Ltr)', 'ink', 'liter', null, null, null, null, 820, 1.1, 2, 0.25, 0, 'demo-sup-3', 'INK-K26'],
    ['demo-rm-8', 'RM-SUN-3', 'Sunboard Sheet 3mm (8ft × 4ft)', 'sunboard', 'sheet', 4, 8, 32, 32, 420, 14, 5, 1, 2, 'demo-sup-5', 'SB-3MM'],
    ['demo-rm-9', 'RM-EYE-10', 'Metal Banner Eyelets (Pack 1000)', 'eyelets', 'pcs', null, null, null, null, 0.45, 2400, 500, 40, 0, 'demo-sup-5', 'EY-10'],
    ['demo-rm-10', 'RM-LAM-R', 'Thermal Gloss Lamination Roll', 'lamination', 'roll', 1.5, 200, 300, 180, 680, 3, 2, 0, 0, 'demo-sup-2', 'LM-04'],
  ] as const;
  for (const [id, code, name, mtype, unit, rw, rl, area, rem, cost, qty, minQ, waste, offcut, supId, batch] of rawMats) {
    db.prepare(
      `INSERT INTO raw_materials (id, business_id, supplier_id, code, name, material_type, unit, roll_width_ft, roll_length_ft, usable_area_sqft, remaining_area_sqft, cost_per_unit_paise, current_qty, min_qty, wastage_qty, offcut_qty, batch_number)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, businessId, supId, code, name, mtype, unit, rw, rl, area, rem, toPaise(cost), mtype === 'flex_roll' || mtype === 'vinyl_roll' ? rem ?? qty : qty, minQ, waste, offcut, batch);
    db.prepare(
      `INSERT INTO inventory (id, business_id, branch_id, item_type, item_id, qty_on_hand, avg_cost_paise)
       VALUES (?, ?, ?, 'raw_material', ?, ?, ?)`
    ).run(crypto.randomUUID(), businessId, br1, id, mtype === 'flex_roll' || mtype === 'vinyl_roll' ? rem ?? qty : qty, toPaise(cost));
  }

  // All 36 Default Printing Services
  for (const svc of DEFAULT_PRINTING_SERVICES) {
    const rmId = svc.code === 'SRV-001' || svc.code === 'SRV-003' ? 'demo-rm-1' : svc.code === 'SRV-002' ? 'demo-rm-2' : svc.code === 'SRV-004' ? 'demo-rm-3' : null;
    db.prepare(
      `INSERT INTO services (id, business_id, code, name, category, material_type, print_quality, image_url, pricing_unit, cost_price_paise, selling_price_paise, min_charge_paise, gst_rate, raw_material_id, raw_material_per_unit, is_area_based)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 18, ?, ?, ?)`
    ).run(
      `demo-${svc.code.toLowerCase()}`,
      businessId,
      svc.code,
      svc.name,
      svc.category,
      svc.material ?? null,
      svc.quality ?? null,
      svc.image ?? null,
      svc.unit,
      toPaise(svc.cost),
      toPaise(svc.price),
      toPaise(svc.minCharge),
      rmId,
      rmId ? 1.05 : 0,
      svc.isArea ? 1 : 0
    );
  }

  // Retail Products
  const products = [
    ['demo-p-1', 'SKU-A4-75', '890123400001', 'A4 Copier Paper (500 Sheets)', 'Paper & Sheets', 'JK Copier', '4802', 210, 290, 265, 245, 4, 15, 'ream', 12, 'R-01', '/images/a4-paper.jpg'],
    ['demo-p-2', 'SKU-A3-100', '890123400002', 'A3 Copier Paper 100 GSM', 'Paper & Sheets', 'TNPL', '4802', 420, 560, 510, 480, 12, 5, 'ream', 12, 'R-01', '/images/a4-paper.jpg'],
    ['demo-p-3', 'SKU-PHOTO-46', '890123400003', 'Glossy Photo Paper 4×6 (100 Sheets)', 'Photo & Frames', 'Kodak', '4810', 145, 260, 210, 185, 24, 6, 'pack', 18, 'R-02', '/images/photo-printer.png'],
    ['demo-p-4', 'SKU-INK-SET', '890123400004', 'CMYK Refill Ink Set (4×100ml)', 'Inks & Toners', 'Epson Comp', '3215', 380, 680, 580, 520, 14, 5, 'set', 18, 'R-03', '/images/cmyk-ink.jpg'],
    ['demo-p-5', 'SKU-LAM-A4', '890123400005', 'Lamination Pouches A4 125mic (100)', 'Lamination & Binding', 'Royal', '3920', 220, 390, 330, 295, 18, 6, 'pack', 18, 'R-04', null],
    ['demo-p-6', 'SKU-FRM-A4', '890123400006', 'Photo Frame A4 Matte Black', 'Photo & Frames', 'CraftPro', '4414', 85, 220, 175, 140, 22, 8, 'pcs', 12, 'R-05', '/images/photo-printer.png'],
    ['demo-p-7', 'SKU-TAPE-PK', '890123400007', 'Heavy Packing Tape 2 inch', 'Stationery', 'Wonder', '3919', 28, 55, 45, 38, 3, 10, 'pcs', 18, 'R-06', null],
    ['demo-p-8', 'SKU-PEN-BL', '890123400008', 'Gel Pen Blue (Box of 10)', 'Stationery', 'Cello', '9608', 70, 100, 95, 85, 35, 10, 'box', 12, 'R-06', null],
    ['demo-p-9', 'SKU-USB-32', '890123400009', 'USB Flash Drive 32GB Metal', 'Accessories', 'SanDisk', '8523', 280, 499, 399, 350, 9, 4, 'pcs', 18, 'R-07', null],
    ['demo-p-10', 'SKU-NOTE-A5', '890123400010', 'Spiral Notebook A5 (200 Pages)', 'Stationery', 'Classmate', '4820', 48, 85, 75, 65, 42, 12, 'pcs', 0, 'R-06', null],
    ['demo-p-11', 'SKU-FILE-OF', '890123400011', 'Office Lever Arch File', 'Stationery', 'Solo', '4820', 65, 120, 105, 90, 28, 8, 'pcs', 12, 'R-06', null],
    ['demo-p-12', 'SKU-ENV-DL', '890123400012', 'White Envelopes DL (Pack 50)', 'Stationery', 'ArtLine', '4817', 35, 70, 60, 50, 30, 8, 'pack', 12, 'R-06', null],
    ['demo-p-13', 'SKU-TONER-12', '890123400013', 'LaserJet 12A Toner Cartridge', 'Inks & Toners', 'ProPrint', '8443', 310, 650, 520, 460, 7, 3, 'pcs', 18, 'R-03', '/images/cmyk-ink.jpg'],
    ['demo-p-14', 'SKU-MUG-BL', '890123400014', 'Blank Sublimation Mug 11oz', 'Photo & Frames', 'SubliMax', '6912', 52, 120, 95, 78, 38, 12, 'pcs', 12, 'R-05', null],
  ] as const;
  for (const [id, sku, bc, name, cat, brand, hsn, cost, mrp, retail, wholesale, stock, minS, unit, gst, rack, img] of products) {
    db.prepare(
      `INSERT INTO products (id, business_id, category_id, supplier_id, sku, barcode, name, brand, hsn_code, image_url, purchase_price_paise, cost_price_paise, mrp_paise, selling_price_paise, wholesale_price_paise, opening_stock, min_stock, unit, gst_rate, rack_number)
       VALUES (?, ?, ?, 'demo-sup-2', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, businessId, catIds[cat] ?? null, sku, bc, name, brand, hsn, img, toPaise(cost), toPaise(cost), toPaise(mrp), toPaise(retail), toPaise(wholesale), stock, minS, unit, gst, rack);
    db.prepare(
      `INSERT INTO inventory (id, business_id, branch_id, item_type, item_id, qty_on_hand, avg_cost_paise)
       VALUES (?, ?, ?, 'product', ?, ?, ?)`
    ).run(crypto.randomUUID(), businessId, br1, id, stock, toPaise(cost));
    db.prepare(
      `INSERT INTO product_barcodes (id, product_id, barcode, format, is_primary) VALUES (?, ?, ?, 'CODE128', 1)`
    ).run(crypto.randomUUID(), id, bc);
  }

  // Customers (with realistic Indian print shop profiles & khata dues)
  const customers = [
    ['demo-c-1', 'CUST-001', 'City Studio', '+91 9835101001', 'Barhi Chowk', 'corporate', 15000, 3200],
    ['demo-c-2', 'CUST-002', 'Lotus Public School', '+91 9835101002', 'Padma Road, Barhi', 'school', 50000, 8400],
    ['demo-c-3', 'CUST-003', 'Market Cafe & Bakery', '+91 9835101003', 'NH-33 Bypass, Barhi', 'retail', 10000, 0],
    ['demo-c-4', 'CUST-004', 'Shree Ganesh Jewellers', '+91 9835101004', 'Main Bazar, Barhi', 'corporate', 25000, 4500],
    ['demo-c-5', 'CUST-005', 'Aarav Coaching Centre', '+91 9835101005', 'College Road, Barhi', 'school', 20000, 1850],
    ['demo-c-6', 'CUST-006', 'Kisan Seva Kendra', '+91 9835101006', 'Dhanbad Road, Barhi', 'retail', 15000, 1200],
    ['demo-c-7', 'CUST-007', 'Vikram Events & Tent', '+91 9835101007', 'Tilaiya Road', 'agency', 40000, 6200],
    ['demo-c-8', 'CUST-008', 'Priya Medical Store', '+91 9835101008', 'Hospital Chowk, Barhi', 'retail', 8000, 0],
  ] as const;
  for (const [id, code, name, mobile, addr, cat, limit, out] of customers) {
    db.prepare(
      `INSERT INTO customers (id, business_id, customer_code, name, mobile, whatsapp, address, category, credit_limit_paise, opening_balance_paise, outstanding_paise, loyalty_points)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, businessId, code, name, mobile, mobile, addr, cat, toPaise(limit), toPaise(out), toPaise(out), Math.floor(Math.random() * 150));
    if (out > 0) {
      db.prepare(
        `INSERT INTO customer_ledger (id, business_id, customer_id, entry_type, description, debit_paise, balance_after_paise)
         VALUES (?, ?, ?, 'opening', 'Opening udhaar balance', ?, ?)`
      ).run(crypto.randomUUID(), businessId, id, toPaise(out), toPaise(out));
    }
  }

  // Machines
  const machines = [
    ['demo-m-1', 'MCH-01', 'StarFlex Eco-Solvent 10ft Printer', 'flex_printer', '2024-03-15', 420000, 'demo-emp-4', 850, 320, 14.5, '2027-03-15', '2026-12-28', 'active'],
    ['demo-m-2', 'MCH-02', 'Konica Minolta Digital Press C3070', 'digital_printer', '2025-01-10', 680000, 'demo-emp-3', 420, 180, 18.0, '2028-01-10', '2027-01-05', 'active'],
    ['demo-m-3', 'MCH-03', 'Canon Heavy Photocopier iR-ADV', 'photocopier', '2023-08-20', 145000, 'demo-emp-2', 1200, 95, 6.2, '2026-08-20', '2026-12-22', 'maintenance'],
    ['demo-m-4', 'MCH-04', 'Vinyl Plotter Cutter 48"', 'cutter', '2024-11-01', 62000, 'demo-emp-4', 280, 0, 2.1, '2026-11-01', '2027-02-01', 'active'],
    ['demo-m-5', 'MCH-05', 'Heavy Roll Lamination Machine 25"', 'laminator', '2024-06-12', 38000, 'demo-emp-6', 310, 0, 4.8, '2027-06-12', '2027-01-15', 'active'],
  ] as const;
  for (const [id, code, name, cat, pdate, cost, opId, prod, ink, kwh, war, nextM, status] of machines) {
    db.prepare(
      `INSERT INTO machines (id, business_id, branch_id, machine_code, name, category, purchase_date, purchase_cost_paise, operator_id, daily_production_sqft, ink_consumption_ml, electricity_kwh, warranty_until, next_maintenance_date, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, businessId, br1, code, name, cat, pdate, toPaise(cost), opId, prod, ink, kwh, war, nextM, status);
  }

  db.prepare(
    `INSERT INTO machine_maintenance (id, business_id, machine_id, service_date, maintenance_type, description, cost_paise, technician, next_due_date)
     VALUES (?, ?, 'demo-m-3', ?, 'routine', 'Fuser roller cleaning & drum inspection', ?, 'Canon Care Hazaribagh', '2027-01-22')`
  ).run(crypto.randomUUID(), businessId, todayISOIST(), toPaise(1800));

  // Sales spanning last 14 days (multi-branch realistic charts & KPIs!)
  const today = todayISOIST();
  const offsetDay = (daysAgo: number) => {
    const d = new Date(`${today}T12:00:00+05:30`);
    d.setDate(d.getDate() - daysAgo);
    return d.toISOString();
  };

  const demoSales = [
    { id: 'demo-s-1', inv: 'PH-0001', br: br1, cust: 'demo-c-1', days: 6, item: 'Flex Banner 10×4 ft', type: 'service', qty: 2, area: 80, rate: 15, cost: 7, paid: 1200, method: 'cash' },
    { id: 'demo-s-2', inv: 'PH-0002', br: br1, cust: 'demo-c-2', days: 5, item: 'Visiting Cards (1000)', type: 'service', qty: 4, area: 0, rate: 450, cost: 220, paid: 1800, method: 'upi' },
    { id: 'demo-s-3', inv: 'PH-0003', br: br2, cust: 'demo-c-4', days: 4, item: 'LED Sign Board 6×2 ft', type: 'service', qty: 1, area: 12, rate: 520, cost: 320, paid: 4500, method: 'bank_transfer' },
    { id: 'demo-s-4', inv: 'PH-0004', br: br1, cust: 'demo-c-3', days: 3, item: 'Pamphlet Printing (1000)', type: 'service', qty: 3, area: 0, rate: 950, cost: 480, paid: 2850, method: 'upi' },
    { id: 'demo-s-5', inv: 'PH-0005', br: br3, cust: 'demo-c-7', days: 2, item: 'Backlit Flex Banner 8×4 ft', type: 'service', qty: 3, area: 96, rate: 32, cost: 16, paid: 3072, method: 'bank_transfer' },
    { id: 'demo-s-6', inv: 'PH-0006', br: br1, cust: 'demo-c-5', days: 1, item: 'A4 Copier Paper (500 Sheets)', type: 'product', qty: 10, area: 0, rate: 265, cost: 210, paid: 2650, method: 'cash' },
    { id: 'demo-s-7', inv: 'PH-0007', br: br1, cust: 'demo-c-3', days: 0, item: 'Digital Printing 12×18', type: 'service', qty: 32, area: 0, rate: 25, cost: 10, paid: 800, method: 'upi' },
    { id: 'demo-s-8', inv: 'PH-0008', br: br1, cust: 'demo-c-2', days: 0, item: 'Visiting Cards Premium', type: 'service', qty: 3, area: 0, rate: 500, cost: 220, paid: 1200, method: 'cash' },
    { id: 'demo-s-9', inv: 'PH-0009', br: br1, cust: 'demo-c-1', days: 0, item: 'Flex Banner 6×4 ft', type: 'service', qty: 2, area: 48, rate: 15, cost: 7, paid: 420, method: 'upi' },
    { id: 'demo-s-10', inv: 'PH-0010', br: br4, cust: 'demo-c-6', days: 0, item: 'Wedding Cards Foil', type: 'service', qty: 100, area: 0, rate: 25, cost: 12, paid: 2500, method: 'bank_transfer' },
    { id: 'demo-s-11', inv: 'PH-0011', br: br5, cust: 'demo-c-8', days: 1, item: 'Sunboard Shop Sign', type: 'service', qty: 2, area: 16, rate: 85, cost: 45, paid: 1360, method: 'cash' },
    { id: 'demo-s-12', inv: 'PH-0012', br: br1, cust: 'demo-c-4', days: 2, item: 'CMYK Refill Ink Set', type: 'product', qty: 4, area: 0, rate: 580, cost: 380, paid: 2320, method: 'upi' },
  ];

  for (const s of demoSales) {
    const qtyEff = s.area > 0 ? s.area : s.qty;
    const totalPaise = toPaise(qtyEff * s.rate);
    const cogsPaise = toPaise(qtyEff * s.cost);
    const paidPaise = toPaise(s.paid);
    const duePaise = Math.max(0, totalPaise - paidPaise);
    const dt = offsetDay(s.days);
    const pStatus = duePaise === 0 ? 'paid' : paidPaise > 0 ? 'partial' : 'unpaid';

    db.prepare(
      `INSERT INTO sales (id, business_id, branch_id, customer_id, invoice_number, sale_date, billed_by, salesperson_name, subtotal_paise, taxable_paise, grand_total_paise, cogs_paise, paid_paise, due_paise, payment_status, status, idempotency_key)
       VALUES (?, ?, ?, ?, ?, ?, 'demo-u-owner', 'Tafjil', ?, ?, ?, ?, ?, ?, ?, 'completed', ?)`
    ).run(s.id, businessId, s.br, s.cust, s.inv, dt, totalPaise, totalPaise, totalPaise, cogsPaise, paidPaise, duePaise, pStatus, `seed-${s.id}`);

    db.prepare(
      `INSERT INTO sale_items (id, sale_id, item_type, item_name, pricing_unit, area_sqft, qty, unit_price_paise, unit_cost_paise, line_total_paise)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(crypto.randomUUID(), s.id, s.type, s.item, s.area > 0 ? 'sq_ft' : 'piece', s.area || null, qtyEff, toPaise(s.rate), toPaise(s.cost), totalPaise);

    db.prepare(
      `INSERT INTO invoices (id, business_id, branch_id, sale_id, invoice_number, invoice_type, template_format, bank_account_id, upi_account_id, issued_at)
       VALUES (?, ?, ?, ?, ?, 'non_gst', 'a4', ?, ?, ?)`
    ).run(crypto.randomUUID(), businessId, s.br, s.id, s.inv, bank1, upi1, dt);

    if (paidPaise > 0) {
      db.prepare(
        `INSERT INTO payments (id, business_id, branch_id, payment_number, direction, party_type, party_id, method, bank_account_id, upi_account_id, amount_paise, payment_date, created_by)
         VALUES (?, ?, ?, ?, 'in', 'customer', ?, ?, ?, ?, ?, ?, 'demo-u-owner')`
      ).run(crypto.randomUUID(), businessId, s.br, `PAY-${s.inv}`, s.cust, s.method, s.method === 'bank_transfer' ? bank1 : null, s.method === 'upi' ? upi1 : null, paidPaise, dt);
    }

    const debitLines = [];
    if (paidPaise > 0) {
      debitLines.push({
        accountCode: s.method === 'cash' ? '1000' : s.method === 'upi' ? '1020' : '1010',
        debitPaise: paidPaise,
      });
    }
    if (duePaise > 0) debitLines.push({ accountCode: '1100', debitPaise: duePaise });
    postJournalEntrySync(db, {
      businessId,
      branchId: s.br,
      entryDate: dt,
      referenceType: 'sale',
      referenceId: s.id,
      narration: `Sale ${s.inv} - ${s.item}`,
      lines: [
        ...debitLines,
        { accountCode: '4000', creditPaise: totalPaise },
        { accountCode: '5000', debitPaise: cogsPaise },
        { accountCode: '1200', creditPaise: cogsPaise },
      ],
    });
  }

  db.prepare('UPDATE branches SET invoice_seq = 13 WHERE id = ?').run(br1);

  // Print Orders across Kanban workflow stages
  const orders = [
    ['demo-o-1', 'PO-101', 'demo-c-1', 'Flex Banner Printing', '6 × 4 ft (Qty 2)', 6, 4, 2, 'high', 'design_pending', 870, 420, 0, 'demo-emp-3', 'demo-emp-4', 'demo-m-1'],
    ['demo-o-2', 'PO-102', 'demo-c-2', 'Visiting Cards', '3×1000 Matte', null, null, 3, 'urgent', 'printing', 1500, 1200, 0, 'demo-emp-3', 'demo-emp-4', 'demo-m-2'],
    ['demo-o-3', 'PO-103', 'demo-c-3', 'Digital Printing', '12×18 Poster', 1, 1.5, 32, 'normal', 'ready', 800, 800, 1, 'demo-emp-3', 'demo-emp-4', 'demo-m-2'],
    ['demo-o-4', 'PO-104', 'demo-c-4', 'Glow Sign Board', '8 × 3 ft LED', 8, 3, 1, 'high', 'waiting_approval', 7440, 3500, 0, 'demo-emp-3', 'demo-emp-4', 'demo-m-1'],
    ['demo-o-5', 'PO-105', 'demo-c-7', 'Wedding Cards', 'Gold Foil (250 pcs)', null, null, 250, 'normal', 'designing', 6250, 2000, 1, 'demo-emp-3', null, 'demo-m-2'],
    ['demo-o-6', 'PO-106', 'demo-c-5', 'Pamphlet Printing', 'A5 Art Paper (2000)', null, null, 2, 'normal', 'finishing', 1900, 1000, 0, 'demo-emp-3', 'demo-emp-6', 'demo-m-2'],
    ['demo-o-7', 'PO-107', 'demo-c-6', 'Vinyl Printing', '5 × 3 ft Shop Glass', 5, 3, 1, 'normal', 'new_order', 525, 200, 2, 'demo-emp-3', 'demo-emp-4', 'demo-m-1'],
  ] as const;
  for (const [id, num, cust, svc, dim, w, h, qty, prio, status, amt, adv, dueDays, des, op, mach] of orders) {
    const dDate = new Date(`${today}T12:00:00+05:30`);
    dDate.setDate(dDate.getDate() + dueDays);
    const dueStr = dDate.toISOString().slice(0, 10);
    db.prepare(
      `INSERT INTO print_orders (id, business_id, branch_id, customer_id, order_number, service_type, dimensions, width_ft, height_ft, qty, delivery_date, delivery_time, priority, status, material, order_amount_paise, advance_paise, remaining_paise, assigned_designer_id, assigned_operator_id, machine_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '05:00 PM', ?, ?, 'Standard Print Media', ?, ?, ?, ?, ?, ?)`
    ).run(id, businessId, br1, cust, num, svc, dim, w, h, qty, dueStr, prio, status, toPaise(amt), toPaise(adv), toPaise(Math.max(0, amt - adv)), des, op, mach);

    db.prepare(
      `INSERT INTO production_jobs (id, business_id, print_order_id, job_card_number, stage, machine_id, qr_payload)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(crypto.randomUUID(), businessId, id, `JC-${num}`, status, mach, `PRINTHUB:JOB:${num}`);
  }

  // Quotations
  db.prepare(
    `INSERT INTO quotations (id, business_id, branch_id, customer_id, quote_number, quote_date, valid_until, subtotal_paise, grand_total_paise, status, terms, created_by)
     VALUES ('demo-q-1', ?, ?, 'demo-c-2', 'QT-0001', ?, ?, ?, ?, 'sent', 'Valid for 15 days. 50% advance required.', 'demo-u-owner')`
  ).run(businessId, br1, today, today, toPaise(18500), toPaise(18500));
  db.prepare(
    `INSERT INTO quotation_items (id, quotation_id, item_type, item_name, width_ft, height_ft, qty, unit_price_paise, line_total_paise)
     VALUES (?, 'demo-q-1', 'service', 'Annual Day Stage Flex 20×10 ft', 20, 10, 200, ?, ?),
            (?, 'demo-q-1', 'service', 'ID Card Printing (300 students)', NULL, NULL, 300, ?, ?)`
  ).run(crypto.randomUUID(), toPaise(15), toPaise(3000), crypto.randomUUID(), toPaise(50), toPaise(15000));

  // Expenses (with matching double-entry journal postings)
  const expRows = [
    ['Shop Rent', 12000, 'bank_transfer', 'Monthly shop rent - Barhi HO', 5],
    ['Electricity', 4200, 'upi', 'JBVNL electricity bill', 3],
    ['Internet', 899, 'upi', 'High-speed fiber broadband', 2],
    ['Tea and Food', 650, 'cash', 'Staff tea & snacks', 1],
    ['Printing Maintenance', 1800, 'cash', 'Photocopier roller service', 0],
    ['Fuel', 950, 'cash', 'Delivery bike petrol', 0],
  ] as const;
  for (const [cat, amt, mode, desc, daysAgo] of expRows) {
    const eDate = offsetDay(daysAgo).slice(0, 10);
    const eid = crypto.randomUUID();
    db.prepare(
      `INSERT INTO expenses (id, business_id, branch_id, category_name, expense_date, amount_paise, payment_mode, paid_by, description, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'Tafjil', ?, 'demo-u-owner')`
    ).run(eid, businessId, br1, cat, eDate, toPaise(amt), mode, desc);
    postJournalEntrySync(db, {
      businessId,
      branchId: br1,
      entryDate: `${eDate}T14:00:00.000Z`,
      referenceType: 'expense',
      referenceId: eid,
      narration: `Expense: ${cat} - ${desc}`,
      lines: [
        { accountCode: '5100', debitPaise: toPaise(amt) },
        { accountCode: mode === 'cash' ? '1000' : mode === 'upi' ? '1020' : '1010', creditPaise: toPaise(amt) },
      ],
    });
  }

  // Purchases (with Inventory Asset debit so purchases are NOT double-counted as expenses!)
  const purId = 'demo-pur-1';
  db.prepare(
    `INSERT INTO purchases (id, business_id, branch_id, supplier_id, invoice_number, purchase_date, subtotal_paise, total_paise, paid_paise, due_paise, payment_mode, status, notes, created_by)
     VALUES (?, ?, ?, 'demo-sup-1', 'RFVM-441', ?, ?, ?, ?, ?, 'credit', 'received', 'Flex rolls & vinyl stock refill', 'demo-u-owner')`
  ).run(purId, businessId, br1, offsetDay(3).slice(0, 10), toPaise(9600), toPaise(9600), toPaise(4000), toPaise(5600));
  db.prepare(
    `INSERT INTO purchase_items (id, purchase_id, item_type, item_id, item_name, qty, received_qty, unit_price_paise, total_paise)
     VALUES (?, ?, 'raw_material', 'demo-rm-1', 'Frontlit Flex Roll 6ft', 600, 600, ?, ?)`
  ).run(crypto.randomUUID(), purId, toPaise(16), toPaise(9600));

  // Attendance for today
  const attStatuses = ['present', 'present', 'present', 'present', 'present', 'half_day'];
  empData.forEach(([empId], idx) => {
    db.prepare(
      `INSERT INTO attendance (id, business_id, employee_id, branch_id, attendance_date, status, overtime_hours)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(crypto.randomUUID(), businessId, empId, br1, today, attStatuses[idx], idx === 3 ? 2 : 0);
  });

  // Notifications
  const notifs = [
    ['low_stock', 'Low Stock: A4 Copier Paper', 'Only 4 reams remaining at Branch 01 – Barhi (min: 15).', 'warning', '/inventory'],
    ['low_stock', 'Low Stock: Heavy Packing Tape', 'Only 3 pcs remaining (min: 10).', 'warning', '/inventory'],
    ['overdue_order', 'Urgent Job: Visiting Cards', 'PO-102 for Lotus Public School is due today.', 'danger', '/jobs'],
    ['payment_due', 'Customer Dues Pending', '₹25,350 total pending across 6 customer khata accounts.', 'info', '/khata'],
    ['system', 'Demo Mode Active', 'You are viewing isolated demo records. Switch to Production Workspace for live shop data.', 'info', '/settings'],
  ] as const;
  for (const [cat, title, msg, sev, url] of notifs) {
    db.prepare(
      `INSERT INTO notifications (id, business_id, branch_id, category, title, message, severity, link_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(crypto.randomUUID(), businessId, br1, cat, title, msg, sev, url);
  }

  // Initial Audit Log
  db.prepare(
    `INSERT INTO audit_logs (id, business_id, user_id, user_name, action, entity_type, entity_id, details_json)
     VALUES (?, ?, 'demo-u-owner', 'Tafjil', 'DEMO_SEED', 'workspace', ?, ?)`
  ).run(crypto.randomUUID(), businessId, businessId, JSON.stringify({ note: 'Isolated demo database initialized' }));

  db.prepare(
    'INSERT OR IGNORE INTO business_settings (id, business_id, key, value_json) VALUES (?, ?, ?, ?)'
  ).run(crypto.randomUUID(), businessId, 'setup_completed', JSON.stringify(true));
}
