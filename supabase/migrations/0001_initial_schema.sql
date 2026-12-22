-- ============================================================================
-- PRINT HUB – SMART ERP PRO
-- Migration 0001: Complete Normalized PostgreSQL Schema (65 Core + 6 Support Tables)
-- Currency Strategy: Integer paise (BIGINT) for ZERO floating-point errors.
--   ₹1.00 = 100 paise. Quantities & dimensions use NUMERIC(14,4).
-- Timezone: Asia/Kolkata (stored in TIMESTAMPTZ UTC).
-- Powered by OrinaTech
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE SCHEMA IF NOT EXISTS private;

-- ----------------------------------------------------------------------------
-- 1. CORE ORGANIZATION & MULTI-BRANCH
-- ----------------------------------------------------------------------------

CREATE TABLE public.businesses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  tagline TEXT DEFAULT 'All Types of Printing Solutions',
  category TEXT DEFAULT 'Printing, Digital Services & Retail',
  mobile TEXT,
  email TEXT,
  address TEXT,
  city TEXT DEFAULT 'Barhi',
  state TEXT DEFAULT 'Jharkhand',
  pincode TEXT DEFAULT '825405',
  country TEXT NOT NULL DEFAULT 'India',
  currency TEXT NOT NULL DEFAULT 'INR',
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  date_format TEXT NOT NULL DEFAULT 'DD-MM-YYYY',
  default_language TEXT NOT NULL DEFAULT 'en' CHECK (default_language IN ('en','hi','hinglish')),
  gstin TEXT,
  gst_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  logo_url TEXT,
  signature_url TEXT,
  financial_year_start TEXT DEFAULT '04-01',
  workspace_mode TEXT NOT NULL DEFAULT 'production' CHECK (workspace_mode IN ('demo','production')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.branches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  address TEXT,
  city TEXT,
  state TEXT DEFAULT 'Jharkhand',
  pincode TEXT,
  mobile TEXT,
  email TEXT,
  invoice_prefix TEXT NOT NULL DEFAULT 'PH',
  invoice_seq INTEGER NOT NULL DEFAULT 1,
  manager_name TEXT,
  is_head_office BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, code)
);
CREATE INDEX idx_branches_business ON public.branches(business_id);

CREATE TABLE public.warehouses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  is_central BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, code)
);
CREATE INDEX idx_warehouses_business_branch ON public.warehouses(business_id, branch_id);

-- ----------------------------------------------------------------------------
-- 2. AUTHENTICATION, ROLES & PERMISSIONS (RBAC)
-- ----------------------------------------------------------------------------

CREATE TABLE public.users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  auth_user_id UUID UNIQUE, -- Links to auth.users(id) when using Supabase Auth
  default_branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  mobile TEXT,
  password_hash TEXT, -- Used only in local-auth mode; NULL when Supabase Auth manages passwords
  avatar_url TEXT,
  is_owner BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  totp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  totp_secret_encrypted TEXT,
  failed_login_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  last_login_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, email)
);
CREATE INDEX idx_users_business ON public.users(business_id);
CREATE INDEX idx_users_auth ON public.users(auth_user_id);

CREATE TABLE public.roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  slug TEXT NOT NULL, -- owner, admin, manager, accountant, cashier, designer, operator, sales_staff
  name TEXT NOT NULL,
  description TEXT,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, slug)
);

CREATE TABLE public.permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key TEXT NOT NULL UNIQUE, -- create_bills, edit_bills, cancel_bills, give_discounts, view_purchase_prices, view_profit, manage_inventory, add_expenses, access_customer_data, manage_employees, export_reports, transfer_stock, manage_branches, change_settings
  label TEXT NOT NULL,
  category TEXT NOT NULL
);

CREATE TABLE public.role_permissions (
  role_id UUID NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
  permission_id UUID NOT NULL REFERENCES public.permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE public.user_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  role_id UUID NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES public.branches(id) ON DELETE CASCADE, -- NULL = all branches
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, role_id, branch_id)
);
CREATE INDEX idx_user_roles_user ON public.user_roles(user_id);

CREATE TABLE public.user_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  device_name TEXT,
  ip_address TEXT,
  user_agent TEXT,
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_user_sessions_user ON public.user_sessions(user_id);

CREATE TABLE public.login_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  email TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('success','failed','locked','logout')),
  reason TEXT,
  ip_address TEXT,
  device_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_login_history_business ON public.login_history(business_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 3. STAFF, ATTENDANCE & PAYROLL
-- ----------------------------------------------------------------------------

CREATE TABLE public.employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
  user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  employee_code TEXT NOT NULL,
  name TEXT NOT NULL,
  mobile TEXT,
  address TEXT,
  photo_url TEXT,
  joining_date DATE NOT NULL DEFAULT CURRENT_DATE,
  designation TEXT NOT NULL,
  department TEXT,
  salary_type TEXT NOT NULL DEFAULT 'monthly' CHECK (salary_type IN ('monthly','daily')),
  monthly_salary_paise BIGINT NOT NULL DEFAULT 0 CHECK (monthly_salary_paise >= 0),
  daily_salary_paise BIGINT NOT NULL DEFAULT 0 CHECK (daily_salary_paise >= 0),
  commission_rate NUMERIC(5,2) NOT NULL DEFAULT 0,
  advance_balance_paise BIGINT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, employee_code)
);
CREATE INDEX idx_employees_business_branch ON public.employees(business_id, branch_id);

CREATE TABLE public.attendance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
  attendance_date DATE NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('present','absent','half_day','paid_leave','unpaid_leave')),
  check_in TIMESTAMPTZ,
  check_out TIMESTAMPTZ,
  overtime_hours NUMERIC(5,2) NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (employee_id, attendance_date)
);
CREATE INDEX idx_attendance_date ON public.attendance(business_id, attendance_date);

CREATE TABLE public.leave_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  leave_type TEXT NOT NULL CHECK (leave_type IN ('paid','unpaid','sick','casual')),
  from_date DATE NOT NULL,
  to_date DATE NOT NULL,
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  approved_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (to_date >= from_date)
);

CREATE TABLE public.salary_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
  pay_month TEXT NOT NULL, -- YYYY-MM
  base_salary_paise BIGINT NOT NULL DEFAULT 0,
  overtime_paise BIGINT NOT NULL DEFAULT 0,
  incentive_paise BIGINT NOT NULL DEFAULT 0,
  commission_paise BIGINT NOT NULL DEFAULT 0,
  advance_deduction_paise BIGINT NOT NULL DEFAULT 0,
  other_deduction_paise BIGINT NOT NULL DEFAULT 0,
  net_paid_paise BIGINT NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL DEFAULT 'cash',
  payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_salary_payments_emp ON public.salary_payments(employee_id, pay_month);

-- ----------------------------------------------------------------------------
-- 4. TAX, PAYMENT METHODS, BANK & UPI
-- ----------------------------------------------------------------------------

CREATE TABLE public.tax_rates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  rate_percent NUMERIC(5,2) NOT NULL CHECK (rate_percent >= 0 AND rate_percent <= 100),
  cgst_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
  sgst_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
  igst_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (business_id, name)
);

CREATE TABLE public.payment_methods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  code TEXT NOT NULL, -- cash, upi, qr, bank_transfer, debit_card, credit_card, cheque, credit, advance
  label TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (business_id, code)
);

CREATE TABLE public.bank_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
  account_nickname TEXT NOT NULL,
  holder_name TEXT NOT NULL,
  bank_name TEXT NOT NULL,
  account_number TEXT NOT NULL,
  ifsc_code TEXT NOT NULL,
  bank_branch TEXT,
  account_type TEXT NOT NULL DEFAULT 'current' CHECK (account_type IN ('current','savings','od')),
  opening_balance_paise BIGINT NOT NULL DEFAULT 0,
  current_balance_paise BIGINT NOT NULL DEFAULT 0,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_bank_accounts_business ON public.bank_accounts(business_id);

CREATE TABLE public.upi_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
  bank_account_id UUID REFERENCES public.bank_accounts(id) ON DELETE SET NULL,
  upi_id TEXT NOT NULL,
  payee_name TEXT NOT NULL,
  qr_image_url TEXT,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_upi_accounts_business ON public.upi_accounts(business_id);

-- ----------------------------------------------------------------------------
-- 5. CUSTOMERS, KHATA & SUPPLIERS
-- ----------------------------------------------------------------------------

CREATE TABLE public.customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  customer_code TEXT NOT NULL,
  name TEXT NOT NULL,
  mobile TEXT,
  whatsapp TEXT,
  email TEXT,
  address TEXT,
  business_name TEXT,
  gstin TEXT,
  category TEXT NOT NULL DEFAULT 'retail' CHECK (category IN ('walkin','retail','corporate','school','agency','wholesale')),
  credit_limit_paise BIGINT NOT NULL DEFAULT 0,
  opening_balance_paise BIGINT NOT NULL DEFAULT 0,
  outstanding_paise BIGINT NOT NULL DEFAULT 0,
  due_date DATE,
  loyalty_points INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  is_walkin BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, customer_code)
);
CREATE INDEX idx_customers_business_mobile ON public.customers(business_id, mobile);

CREATE TABLE public.customer_addresses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  label TEXT DEFAULT 'Primary',
  address TEXT NOT NULL,
  city TEXT,
  state TEXT,
  pincode TEXT,
  is_default BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE public.customer_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  entry_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  entry_type TEXT NOT NULL CHECK (entry_type IN ('opening','sale','payment','return','advance','adjustment','credit_note','debit_note')),
  reference_type TEXT,
  reference_id UUID,
  description TEXT NOT NULL,
  debit_paise BIGINT NOT NULL DEFAULT 0,
  credit_paise BIGINT NOT NULL DEFAULT 0,
  balance_after_paise BIGINT NOT NULL DEFAULT 0,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_customer_ledger_cust ON public.customer_ledger(customer_id, entry_date DESC);

CREATE TABLE public.suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  supplier_code TEXT NOT NULL,
  name TEXT NOT NULL,
  company_name TEXT,
  mobile TEXT,
  whatsapp TEXT,
  email TEXT,
  address TEXT,
  gstin TEXT,
  bank_details TEXT,
  payment_terms TEXT,
  opening_balance_paise BIGINT NOT NULL DEFAULT 0,
  outstanding_paise BIGINT NOT NULL DEFAULT 0,
  notes TEXT,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, supplier_code)
);
CREATE INDEX idx_suppliers_business ON public.suppliers(business_id);

CREATE TABLE public.supplier_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  supplier_id UUID NOT NULL REFERENCES public.suppliers(id) ON DELETE CASCADE,
  entry_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  entry_type TEXT NOT NULL CHECK (entry_type IN ('opening','purchase','payment','return','debit_note','credit_note','adjustment')),
  reference_type TEXT,
  reference_id UUID,
  description TEXT NOT NULL,
  debit_paise BIGINT NOT NULL DEFAULT 0,
  credit_paise BIGINT NOT NULL DEFAULT 0,
  balance_after_paise BIGINT NOT NULL DEFAULT 0,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_supplier_ledger_sup ON public.supplier_ledger(supplier_id, entry_date DESC);

-- ----------------------------------------------------------------------------
-- 6. PRODUCTS, SERVICES, RAW MATERIALS & INVENTORY
-- ----------------------------------------------------------------------------

CREATE TABLE public.product_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'product' CHECK (kind IN ('product','service','raw_material')),
  name TEXT NOT NULL,
  parent_id UUID REFERENCES public.product_categories(id) ON DELETE SET NULL,
  color TEXT DEFAULT '#2563EB',
  UNIQUE (business_id, kind, name)
);

CREATE TABLE public.products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  category_id UUID REFERENCES public.product_categories(id) ON DELETE SET NULL,
  supplier_id UUID REFERENCES public.suppliers(id) ON DELETE SET NULL,
  sku TEXT NOT NULL,
  barcode TEXT,
  name TEXT NOT NULL,
  subcategory TEXT,
  brand TEXT,
  hsn_code TEXT,
  description TEXT,
  image_url TEXT,
  purchase_price_paise BIGINT NOT NULL DEFAULT 0,
  cost_price_paise BIGINT NOT NULL DEFAULT 0,
  mrp_paise BIGINT NOT NULL DEFAULT 0,
  selling_price_paise BIGINT NOT NULL DEFAULT 0,
  wholesale_price_paise BIGINT NOT NULL DEFAULT 0,
  opening_stock NUMERIC(14,4) NOT NULL DEFAULT 0,
  min_stock NUMERIC(14,4) NOT NULL DEFAULT 5,
  max_stock NUMERIC(14,4) NOT NULL DEFAULT 500,
  unit TEXT NOT NULL DEFAULT 'pcs',
  gst_rate NUMERIC(5,2) NOT NULL DEFAULT 0,
  rack_number TEXT,
  location TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, sku)
);
CREATE INDEX idx_products_business_barcode ON public.products(business_id, barcode);

CREATE TABLE public.product_variants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sku TEXT NOT NULL,
  barcode TEXT,
  price_delta_paise BIGINT NOT NULL DEFAULT 0,
  stock_qty NUMERIC(14,4) NOT NULL DEFAULT 0,
  UNIQUE (product_id, sku)
);

CREATE TABLE public.product_prices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  price_type TEXT NOT NULL CHECK (price_type IN ('purchase','cost','mrp','retail','wholesale')),
  price_paise BIGINT NOT NULL,
  effective_from TIMESTAMPTZ NOT NULL DEFAULT now(),
  changed_by UUID REFERENCES public.users(id) ON DELETE SET NULL
);
CREATE INDEX idx_product_prices_prod ON public.product_prices(product_id, effective_from DESC);

CREATE TABLE public.product_barcodes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  barcode TEXT NOT NULL,
  format TEXT NOT NULL DEFAULT 'CODE128',
  is_primary BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (product_id, barcode)
);

CREATE TABLE public.raw_materials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  category_id UUID REFERENCES public.product_categories(id) ON DELETE SET NULL,
  supplier_id UUID REFERENCES public.suppliers(id) ON DELETE SET NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  material_type TEXT NOT NULL, -- flex_roll, vinyl_roll, ink, paper, lamination, sunboard, acrylic, eyelets, adhesive, binding, packaging
  unit TEXT NOT NULL, -- sq_ft, ft, liter, sheet, pcs, roll, kg
  roll_width_ft NUMERIC(10,4),
  roll_length_ft NUMERIC(10,4),
  usable_area_sqft NUMERIC(12,4),
  remaining_area_sqft NUMERIC(12,4),
  cost_per_unit_paise BIGINT NOT NULL DEFAULT 0,
  current_qty NUMERIC(14,4) NOT NULL DEFAULT 0,
  min_qty NUMERIC(14,4) NOT NULL DEFAULT 10,
  wastage_qty NUMERIC(14,4) NOT NULL DEFAULT 0,
  offcut_qty NUMERIC(14,4) NOT NULL DEFAULT 0,
  batch_number TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, code)
);
CREATE INDEX idx_raw_materials_business ON public.raw_materials(business_id);

CREATE TABLE public.services (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  category_id UUID REFERENCES public.product_categories(id) ON DELETE SET NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  material_type TEXT,
  print_quality TEXT,
  image_url TEXT,
  sac_code TEXT,
  pricing_unit TEXT NOT NULL DEFAULT 'sq_ft' CHECK (pricing_unit IN ('sq_ft','sq_in','running_ft','sq_m','piece','page','copy','sheet','set','bundle','thousand','fixed')),
  cost_price_paise BIGINT NOT NULL DEFAULT 0,
  selling_price_paise BIGINT NOT NULL DEFAULT 0,
  min_charge_paise BIGINT NOT NULL DEFAULT 0,
  gst_rate NUMERIC(5,2) NOT NULL DEFAULT 0,
  est_production_mins INTEGER NOT NULL DEFAULT 60,
  design_charge_paise BIGINT NOT NULL DEFAULT 0,
  labour_charge_paise BIGINT NOT NULL DEFAULT 0,
  wastage_percent NUMERIC(5,2) NOT NULL DEFAULT 5,
  raw_material_id UUID REFERENCES public.raw_materials(id) ON DELETE SET NULL,
  raw_material_per_unit NUMERIC(12,4) NOT NULL DEFAULT 0,
  is_area_based BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, code)
);
CREATE INDEX idx_services_business ON public.services(business_id);

CREATE TABLE public.service_rates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id UUID NOT NULL REFERENCES public.services(id) ON DELETE CASCADE,
  label TEXT NOT NULL, -- e.g. Normal, Star, Backlit, Urgent
  rate_paise BIGINT NOT NULL,
  min_qty NUMERIC(12,4) NOT NULL DEFAULT 1,
  is_default BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE public.inventory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  warehouse_id UUID REFERENCES public.warehouses(id) ON DELETE SET NULL,
  item_type TEXT NOT NULL CHECK (item_type IN ('product','raw_material')),
  item_id UUID NOT NULL,
  qty_on_hand NUMERIC(14,4) NOT NULL DEFAULT 0,
  qty_damaged NUMERIC(14,4) NOT NULL DEFAULT 0,
  avg_cost_paise BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (branch_id, item_type, item_id)
);
CREATE INDEX idx_inventory_business_item ON public.inventory(business_id, item_type, item_id);

CREATE TABLE public.stock_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL CHECK (item_type IN ('product','raw_material')),
  item_id UUID NOT NULL,
  movement_type TEXT NOT NULL CHECK (movement_type IN ('opening','purchase','sale','sale_return','purchase_return','production_consume','wastage','adjustment_in','adjustment_out','transfer_in','transfer_out','damaged')),
  qty_delta NUMERIC(14,4) NOT NULL,
  unit_cost_paise BIGINT NOT NULL DEFAULT 0,
  reference_type TEXT,
  reference_id UUID,
  notes TEXT,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_stock_movements_item ON public.stock_movements(business_id, item_type, item_id, created_at DESC);

CREATE TABLE public.stock_adjustments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL CHECK (item_type IN ('product','raw_material')),
  item_id UUID NOT NULL,
  system_qty NUMERIC(14,4) NOT NULL,
  physical_qty NUMERIC(14,4) NOT NULL,
  delta_qty NUMERIC(14,4) NOT NULL,
  reason TEXT NOT NULL,
  is_damaged BOOLEAN NOT NULL DEFAULT FALSE,
  adjusted_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.stock_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  transfer_number TEXT NOT NULL,
  from_branch_id UUID NOT NULL REFERENCES public.branches(id),
  to_branch_id UUID NOT NULL REFERENCES public.branches(id),
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','approved','dispatched','received','cancelled')),
  notes TEXT,
  requested_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  approved_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  received_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, transfer_number),
  CHECK (from_branch_id <> to_branch_id)
);

CREATE TABLE public.stock_transfer_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transfer_id UUID NOT NULL REFERENCES public.stock_transfers(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL CHECK (item_type IN ('product','raw_material')),
  item_id UUID NOT NULL,
  item_name TEXT NOT NULL,
  qty NUMERIC(14,4) NOT NULL CHECK (qty > 0),
  unit_cost_paise BIGINT NOT NULL DEFAULT 0
);

-- ----------------------------------------------------------------------------
-- 7. PURCHASES
-- ----------------------------------------------------------------------------

CREATE TABLE public.purchase_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id),
  supplier_id UUID NOT NULL REFERENCES public.suppliers(id),
  po_number TEXT NOT NULL,
  order_date DATE NOT NULL DEFAULT CURRENT_DATE,
  expected_date DATE,
  total_paise BIGINT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','partially_received','received','cancelled')),
  notes TEXT,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, po_number)
);

CREATE TABLE public.purchases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id),
  supplier_id UUID NOT NULL REFERENCES public.suppliers(id),
  po_id UUID REFERENCES public.purchase_orders(id) ON DELETE SET NULL,
  invoice_number TEXT NOT NULL,
  purchase_date DATE NOT NULL DEFAULT CURRENT_DATE,
  subtotal_paise BIGINT NOT NULL DEFAULT 0,
  discount_paise BIGINT NOT NULL DEFAULT 0,
  tax_paise BIGINT NOT NULL DEFAULT 0,
  transport_paise BIGINT NOT NULL DEFAULT 0,
  other_charges_paise BIGINT NOT NULL DEFAULT 0,
  total_paise BIGINT NOT NULL DEFAULT 0,
  paid_paise BIGINT NOT NULL DEFAULT 0,
  due_paise BIGINT NOT NULL DEFAULT 0,
  payment_mode TEXT NOT NULL DEFAULT 'credit',
  status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('pending_receipt','partial','received','returned','cancelled')),
  bill_file_url TEXT,
  notes TEXT,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_purchases_business_date ON public.purchases(business_id, purchase_date DESC);

CREATE TABLE public.purchase_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_id UUID NOT NULL REFERENCES public.purchases(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL CHECK (item_type IN ('product','raw_material')),
  item_id UUID NOT NULL,
  item_name TEXT NOT NULL,
  qty NUMERIC(14,4) NOT NULL CHECK (qty > 0),
  received_qty NUMERIC(14,4) NOT NULL DEFAULT 0,
  unit_price_paise BIGINT NOT NULL,
  discount_paise BIGINT NOT NULL DEFAULT 0,
  tax_rate NUMERIC(5,2) NOT NULL DEFAULT 0,
  tax_paise BIGINT NOT NULL DEFAULT 0,
  total_paise BIGINT NOT NULL
);

CREATE TABLE public.purchase_returns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  purchase_id UUID NOT NULL REFERENCES public.purchases(id),
  supplier_id UUID NOT NULL REFERENCES public.suppliers(id),
  return_number TEXT NOT NULL,
  return_date DATE NOT NULL DEFAULT CURRENT_DATE,
  total_paise BIGINT NOT NULL,
  reason TEXT NOT NULL,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 8. SALES, INVOICES, QUOTATIONS & RETURNS
-- ----------------------------------------------------------------------------

CREATE TABLE public.sales (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id),
  customer_id UUID NOT NULL REFERENCES public.customers(id),
  invoice_number TEXT NOT NULL,
  sale_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  billed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  salesperson_name TEXT,
  is_gst_invoice BOOLEAN NOT NULL DEFAULT FALSE,
  tax_inclusive BOOLEAN NOT NULL DEFAULT FALSE,
  subtotal_paise BIGINT NOT NULL DEFAULT 0,
  item_discount_paise BIGINT NOT NULL DEFAULT 0,
  overall_discount_paise BIGINT NOT NULL DEFAULT 0,
  additional_charges_paise BIGINT NOT NULL DEFAULT 0,
  delivery_charge_paise BIGINT NOT NULL DEFAULT 0,
  design_charge_paise BIGINT NOT NULL DEFAULT 0,
  installation_charge_paise BIGINT NOT NULL DEFAULT 0,
  taxable_paise BIGINT NOT NULL DEFAULT 0,
  cgst_paise BIGINT NOT NULL DEFAULT 0,
  sgst_paise BIGINT NOT NULL DEFAULT 0,
  igst_paise BIGINT NOT NULL DEFAULT 0,
  tax_paise BIGINT NOT NULL DEFAULT 0,
  round_off_paise BIGINT NOT NULL DEFAULT 0,
  grand_total_paise BIGINT NOT NULL DEFAULT 0,
  cogs_paise BIGINT NOT NULL DEFAULT 0,
  paid_paise BIGINT NOT NULL DEFAULT 0,
  due_paise BIGINT NOT NULL DEFAULT 0,
  payment_status TEXT NOT NULL DEFAULT 'paid' CHECK (payment_status IN ('paid','partial','unpaid','refunded')),
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('draft','completed','cancelled','returned','partial_return')),
  cancel_reason TEXT,
  idempotency_key TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, invoice_number),
  UNIQUE (business_id, idempotency_key)
);
CREATE INDEX idx_sales_business_date ON public.sales(business_id, sale_date DESC);
CREATE INDEX idx_sales_customer ON public.sales(customer_id);

CREATE TABLE public.sale_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id UUID NOT NULL REFERENCES public.sales(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL CHECK (item_type IN ('product','service')),
  item_id UUID,
  item_name TEXT NOT NULL,
  hsn_sac TEXT,
  pricing_unit TEXT,
  width_ft NUMERIC(10,4),
  height_ft NUMERIC(10,4),
  area_sqft NUMERIC(12,4),
  qty NUMERIC(14,4) NOT NULL CHECK (qty > 0),
  returned_qty NUMERIC(14,4) NOT NULL DEFAULT 0,
  unit_price_paise BIGINT NOT NULL,
  unit_cost_paise BIGINT NOT NULL DEFAULT 0,
  discount_paise BIGINT NOT NULL DEFAULT 0,
  tax_rate NUMERIC(5,2) NOT NULL DEFAULT 0,
  tax_paise BIGINT NOT NULL DEFAULT 0,
  extra_charges_paise BIGINT NOT NULL DEFAULT 0,
  line_total_paise BIGINT NOT NULL,
  metadata JSONB DEFAULT '{}'::jsonb
);
CREATE INDEX idx_sale_items_sale ON public.sale_items(sale_id);

CREATE TABLE public.invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id),
  sale_id UUID NOT NULL UNIQUE REFERENCES public.sales(id) ON DELETE CASCADE,
  invoice_number TEXT NOT NULL,
  invoice_type TEXT NOT NULL DEFAULT 'non_gst' CHECK (invoice_type IN ('gst','non_gst','challan','credit_note')),
  template_format TEXT NOT NULL DEFAULT 'a4' CHECK (template_format IN ('a4','a5','thermal_58','thermal_80')),
  bank_account_id UUID REFERENCES public.bank_accounts(id) ON DELETE SET NULL,
  upi_account_id UUID REFERENCES public.upi_accounts(id) ON DELETE SET NULL,
  pdf_url TEXT,
  snapshot_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.sales_returns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  sale_id UUID NOT NULL REFERENCES public.sales(id),
  customer_id UUID NOT NULL REFERENCES public.customers(id),
  return_number TEXT NOT NULL,
  return_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  reason TEXT NOT NULL,
  refund_method TEXT NOT NULL,
  total_refund_paise BIGINT NOT NULL,
  credit_note_number TEXT,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('pending','completed','rejected')),
  approved_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, return_number)
);

CREATE TABLE public.return_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  return_id UUID NOT NULL REFERENCES public.sales_returns(id) ON DELETE CASCADE,
  sale_item_id UUID NOT NULL REFERENCES public.sale_items(id),
  item_name TEXT NOT NULL,
  qty NUMERIC(14,4) NOT NULL CHECK (qty > 0),
  refund_paise BIGINT NOT NULL,
  is_damaged BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE public.held_bills (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id),
  label TEXT NOT NULL,
  payload_json JSONB NOT NULL,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.quotations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id),
  customer_id UUID NOT NULL REFERENCES public.customers(id),
  quote_number TEXT NOT NULL,
  quote_date DATE NOT NULL DEFAULT CURRENT_DATE,
  valid_until DATE,
  subtotal_paise BIGINT NOT NULL DEFAULT 0,
  discount_paise BIGINT NOT NULL DEFAULT 0,
  tax_paise BIGINT NOT NULL DEFAULT 0,
  grand_total_paise BIGINT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','approved','rejected','converted_order','converted_invoice','expired')),
  terms TEXT,
  notes TEXT,
  converted_sale_id UUID REFERENCES public.sales(id) ON DELETE SET NULL,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, quote_number)
);

CREATE TABLE public.quotation_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  quotation_id UUID NOT NULL REFERENCES public.quotations(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL CHECK (item_type IN ('product','service')),
  item_id UUID,
  item_name TEXT NOT NULL,
  width_ft NUMERIC(10,4),
  height_ft NUMERIC(10,4),
  qty NUMERIC(14,4) NOT NULL,
  unit_price_paise BIGINT NOT NULL,
  discount_paise BIGINT NOT NULL DEFAULT 0,
  tax_rate NUMERIC(5,2) NOT NULL DEFAULT 0,
  line_total_paise BIGINT NOT NULL
);

-- ----------------------------------------------------------------------------
-- 9. PRINT ORDERS, PRODUCTION JOBS, DESIGN FILES & MACHINES
-- ----------------------------------------------------------------------------

CREATE TABLE public.machines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
  machine_code TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL, -- flex_printer, digital_printer, photocopier, cutter, laminator
  purchase_date DATE,
  purchase_cost_paise BIGINT NOT NULL DEFAULT 0,
  operator_id UUID REFERENCES public.employees(id) ON DELETE SET NULL,
  daily_production_sqft NUMERIC(12,2) NOT NULL DEFAULT 0,
  ink_consumption_ml NUMERIC(12,2) NOT NULL DEFAULT 0,
  electricity_kwh NUMERIC(10,2) NOT NULL DEFAULT 0,
  warranty_until DATE,
  next_maintenance_date DATE,
  downtime_hours NUMERIC(8,2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','maintenance','offline')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, machine_code)
);

CREATE TABLE public.machine_maintenance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  machine_id UUID NOT NULL REFERENCES public.machines(id) ON DELETE CASCADE,
  service_date DATE NOT NULL DEFAULT CURRENT_DATE,
  maintenance_type TEXT NOT NULL CHECK (maintenance_type IN ('routine','repair','part_replacement','calibration')),
  description TEXT NOT NULL,
  cost_paise BIGINT NOT NULL DEFAULT 0,
  technician TEXT,
  next_due_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.print_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id),
  customer_id UUID NOT NULL REFERENCES public.customers(id),
  sale_id UUID REFERENCES public.sales(id) ON DELETE SET NULL,
  service_id UUID REFERENCES public.services(id) ON DELETE SET NULL,
  order_number TEXT NOT NULL,
  service_type TEXT NOT NULL,
  dimensions TEXT,
  width_ft NUMERIC(10,4),
  height_ft NUMERIC(10,4),
  qty NUMERIC(14,4) NOT NULL DEFAULT 1,
  order_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  delivery_date DATE,
  delivery_time TEXT,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  status TEXT NOT NULL DEFAULT 'new_order' CHECK (status IN ('new_order','design_pending','designing','waiting_approval','approved','printing','finishing','quality_check','ready','out_for_delivery','delivered','cancelled','returned')),
  material TEXT,
  instructions TEXT,
  order_amount_paise BIGINT NOT NULL DEFAULT 0,
  advance_paise BIGINT NOT NULL DEFAULT 0,
  remaining_paise BIGINT NOT NULL DEFAULT 0,
  assigned_designer_id UUID REFERENCES public.employees(id) ON DELETE SET NULL,
  assigned_operator_id UUID REFERENCES public.employees(id) ON DELETE SET NULL,
  machine_id UUID REFERENCES public.machines(id) ON DELETE SET NULL,
  customer_approved BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, order_number)
);
CREATE INDEX idx_print_orders_status ON public.print_orders(business_id, status, delivery_date);

CREATE TABLE public.production_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  print_order_id UUID NOT NULL REFERENCES public.print_orders(id) ON DELETE CASCADE,
  job_card_number TEXT NOT NULL,
  stage TEXT NOT NULL DEFAULT 'new_order',
  machine_id UUID REFERENCES public.machines(id) ON DELETE SET NULL,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  qr_payload TEXT NOT NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, job_card_number)
);

CREATE TABLE public.job_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID NOT NULL REFERENCES public.production_jobs(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  role_in_job TEXT NOT NULL CHECK (role_in_job IN ('designer','operator','finisher','delivery')),
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.material_consumption (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  print_order_id UUID REFERENCES public.print_orders(id) ON DELETE SET NULL,
  raw_material_id UUID NOT NULL REFERENCES public.raw_materials(id),
  qty_used NUMERIC(14,4) NOT NULL CHECK (qty_used > 0),
  wastage_qty NUMERIC(14,4) NOT NULL DEFAULT 0,
  offcut_qty NUMERIC(14,4) NOT NULL DEFAULT 0,
  cost_paise BIGINT NOT NULL DEFAULT 0,
  consumed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  consumed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.design_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
  print_order_id UUID REFERENCES public.print_orders(id) ON DELETE SET NULL,
  file_name TEXT NOT NULL,
  file_ext TEXT NOT NULL,
  mime_type TEXT,
  file_size_bytes BIGINT NOT NULL DEFAULT 0,
  storage_path TEXT NOT NULL,
  approval_status TEXT NOT NULL DEFAULT 'pending' CHECK (approval_status IN ('pending','approved','changes_requested')),
  version_number INTEGER NOT NULL DEFAULT 1,
  uploaded_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_design_files_cust ON public.design_files(business_id, customer_id);

CREATE TABLE public.design_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  design_file_id UUID NOT NULL REFERENCES public.design_files(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  storage_path TEXT NOT NULL,
  notes TEXT,
  uploaded_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (design_file_id, version_number)
);

-- ----------------------------------------------------------------------------
-- 10. PAYMENTS, EXPENSES & DOUBLE-ENTRY ACCOUNTING
-- ----------------------------------------------------------------------------

CREATE TABLE public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id),
  payment_number TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('in','out')),
  party_type TEXT NOT NULL CHECK (party_type IN ('customer','supplier','expense','salary','owner','other')),
  party_id UUID,
  method TEXT NOT NULL, -- cash, upi, qr, bank_transfer, debit_card, credit_card, cheque, advance
  bank_account_id UUID REFERENCES public.bank_accounts(id) ON DELETE SET NULL,
  upi_account_id UUID REFERENCES public.upi_accounts(id) ON DELETE SET NULL,
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
  reference_number TEXT,
  provider_status TEXT NOT NULL DEFAULT 'verified_manual' CHECK (provider_status IN ('verified_manual','verified_webhook','pending_verification','failed')),
  payment_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  notes TEXT,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, payment_number)
);
CREATE INDEX idx_payments_business_date ON public.payments(business_id, payment_date DESC);

CREATE TABLE public.payment_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL REFERENCES public.payments(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('sale','purchase','print_order')),
  target_id UUID NOT NULL,
  allocated_paise BIGINT NOT NULL CHECK (allocated_paise > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.expense_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  budget_monthly_paise BIGINT NOT NULL DEFAULT 0,
  UNIQUE (business_id, name)
);

CREATE TABLE public.expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id),
  category_id UUID REFERENCES public.expense_categories(id) ON DELETE SET NULL,
  category_name TEXT NOT NULL,
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
  payment_mode TEXT NOT NULL DEFAULT 'cash',
  bank_account_id UUID REFERENCES public.bank_accounts(id) ON DELETE SET NULL,
  paid_by TEXT,
  description TEXT,
  receipt_url TEXT,
  is_recurring BOOLEAN NOT NULL DEFAULT FALSE,
  approval_status TEXT NOT NULL DEFAULT 'approved' CHECK (approval_status IN ('pending','approved','rejected')),
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_expenses_business_date ON public.expenses(business_id, expense_date DESC);

CREATE TABLE public.accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('asset','liability','equity','income','expense')),
  parent_code TEXT,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (business_id, code)
);

CREATE TABLE public.journal_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
  entry_number TEXT NOT NULL,
  entry_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  reference_type TEXT,
  reference_id UUID,
  narration TEXT NOT NULL,
  is_reversal BOOLEAN NOT NULL DEFAULT FALSE,
  reversed_entry_id UUID REFERENCES public.journal_entries(id) ON DELETE SET NULL,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, entry_number)
);
CREATE INDEX idx_journal_entries_date ON public.journal_entries(business_id, entry_date DESC);

CREATE TABLE public.journal_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_entry_id UUID NOT NULL REFERENCES public.journal_entries(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES public.accounts(id),
  debit_paise BIGINT NOT NULL DEFAULT 0 CHECK (debit_paise >= 0),
  credit_paise BIGINT NOT NULL DEFAULT 0 CHECK (credit_paise >= 0),
  description TEXT,
  CHECK ((debit_paise > 0 AND credit_paise = 0) OR (credit_paise > 0 AND debit_paise = 0))
);
CREATE INDEX idx_journal_lines_account ON public.journal_lines(account_id);

CREATE TABLE public.cash_closings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id),
  closing_date DATE NOT NULL,
  opening_cash_paise BIGINT NOT NULL DEFAULT 0,
  cash_sales_paise BIGINT NOT NULL DEFAULT 0,
  due_collected_paise BIGINT NOT NULL DEFAULT 0,
  cash_purchases_paise BIGINT NOT NULL DEFAULT 0,
  supplier_payments_paise BIGINT NOT NULL DEFAULT 0,
  cash_expenses_paise BIGINT NOT NULL DEFAULT 0,
  cash_refunds_paise BIGINT NOT NULL DEFAULT 0,
  withdrawals_paise BIGINT NOT NULL DEFAULT 0,
  deposits_paise BIGINT NOT NULL DEFAULT 0,
  expected_closing_paise BIGINT NOT NULL DEFAULT 0,
  actual_counted_paise BIGINT NOT NULL DEFAULT 0,
  variance_paise BIGINT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'closed' CHECK (status IN ('closed','reopened')),
  notes TEXT,
  closed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  approved_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (branch_id, closing_date)
);

CREATE TABLE public.tax_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id),
  record_type TEXT NOT NULL CHECK (record_type IN ('output_sale','input_purchase','credit_note','debit_note')),
  reference_id UUID NOT NULL,
  invoice_number TEXT NOT NULL,
  party_gstin TEXT,
  hsn_sac TEXT,
  taxable_paise BIGINT NOT NULL,
  cgst_paise BIGINT NOT NULL DEFAULT 0,
  sgst_paise BIGINT NOT NULL DEFAULT 0,
  igst_paise BIGINT NOT NULL DEFAULT 0,
  record_date DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_tax_records_date ON public.tax_records(business_id, record_date);

-- ----------------------------------------------------------------------------
-- 11. NOTIFICATIONS, TEMPLATES, SETTINGS, AUDIT & BACKUPS
-- ----------------------------------------------------------------------------

CREATE TABLE public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
  category TEXT NOT NULL, -- low_stock, overdue_order, payment_due, system, daily_summary
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info','success','warning','danger')),
  link_url TEXT,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_notifications_business ON public.notifications(business_id, is_read, created_at DESC);

CREATE TABLE public.message_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'whatsapp' CHECK (channel IN ('whatsapp','email','sms')),
  language TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en','hi','hinglish')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (business_id, code, channel, language)
);

CREATE TABLE public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  user_name TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  details_json JSONB DEFAULT '{}'::jsonb,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_logs_business ON public.audit_logs(business_id, created_at DESC);

CREATE TABLE public.business_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  value_json JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, key)
);

CREATE TABLE public.backup_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  backup_type TEXT NOT NULL CHECK (backup_type IN ('manual','scheduled','pre_restore')),
  file_name TEXT NOT NULL,
  size_bytes BIGINT NOT NULL DEFAULT 0,
  checksum TEXT,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed','failed','restored')),
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.idempotency_keys (
  key TEXT PRIMARY KEY,
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  response_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
