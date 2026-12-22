-- ============================================================================
-- PRINT HUB – SMART ERP PRO
-- Migration 0005: Isolated Demo Workspace Seed (Optional — Demo Mode ONLY!)
-- WARNING: Do NOT run this in a real production workspace.
-- ============================================================================

INSERT INTO public.businesses (
  id, name, tagline, category, mobile, email, address, city, state, pincode,
  gstin, gst_enabled, workspace_mode
) VALUES (
  '00000000-0000-4000-8000-000000000001',
  'PRINT HUB',
  'All Types of Printing Solutions',
  'Printing, Digital Services & Retail',
  '+91 7250016902',
  'printhub725@gmail.com',
  'Dhanbad Road, Opposite N.H. Office, Barhi – 825405, Jharkhand, India.',
  'Barhi',
  'Jharkhand',
  '825405',
  NULL, -- Configure your real GSTIN in Business Settings before enabling GST
  FALSE,
  'demo'
) ON CONFLICT (id) DO NOTHING;

-- Single Shop Branch (PRINT HUB – Barhi)
INSERT INTO public.branches (id, business_id, code, name, city, state, invoice_prefix, is_head_office) VALUES
  ('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001','BR-01','PRINT HUB – Barhi','Barhi','Jharkhand','PH',TRUE)
ON CONFLICT DO NOTHING;

-- Core 14 Permissions
INSERT INTO public.permissions (key, label, category) VALUES
  ('create_bills', 'Create Bills', 'Billing'),
  ('edit_bills', 'Edit Bills', 'Billing'),
  ('cancel_bills', 'Cancel Bills', 'Billing'),
  ('give_discounts', 'Give Discounts', 'Billing'),
  ('view_purchase_prices', 'View Purchase Prices', 'Inventory'),
  ('view_profit', 'View Profit & Margins', 'Finance'),
  ('manage_inventory', 'Manage Inventory', 'Inventory'),
  ('add_expenses', 'Add Expenses', 'Finance'),
  ('access_customer_data', 'Access Customer Data', 'CRM'),
  ('manage_employees', 'Manage Employees', 'HR'),
  ('export_reports', 'Export Reports', 'Reports'),
  ('transfer_stock', 'Transfer Stock', 'Inventory'),
  ('manage_branches', 'Manage Branches', 'Admin'),
  ('change_settings', 'Change Business Settings', 'Admin')
ON CONFLICT (key) DO NOTHING;

-- Chart of Accounts (Standard Double-Entry Structure)
INSERT INTO public.accounts (business_id, code, name, type, is_system) VALUES
  ('00000000-0000-4000-8000-000000000001','1000','Cash in Hand','asset',TRUE),
  ('00000000-0000-4000-8000-000000000001','1010','Bank Accounts','asset',TRUE),
  ('00000000-0000-4000-8000-000000000001','1020','UPI Clearing Account','asset',TRUE),
  ('00000000-0000-4000-8000-000000000001','1100','Accounts Receivable (Customer Dues)','asset',TRUE),
  ('00000000-0000-4000-8000-000000000001','1200','Inventory Asset (Products & Raw Materials)','asset',TRUE),
  ('00000000-0000-4000-8000-000000000001','1300','Input GST Credit','asset',TRUE),
  ('00000000-0000-4000-8000-000000000001','2000','Accounts Payable (Supplier Dues)','liability',TRUE),
  ('00000000-0000-4000-8000-000000000001','2100','Output GST Payable','liability',TRUE),
  ('00000000-0000-4000-8000-000000000001','2200','Customer Advances','liability',TRUE),
  ('00000000-0000-4000-8000-000000000001','3000','Owner Capital','equity',TRUE),
  ('00000000-0000-4000-8000-000000000001','3100','Owner Drawings','equity',TRUE),
  ('00000000-0000-4000-8000-000000000001','4000','Sales Revenue','income',TRUE),
  ('00000000-0000-4000-8000-000000000001','4010','Sales Returns & Allowances','income',TRUE),
  ('00000000-0000-4000-8000-000000000001','4020','Other Income','income',TRUE),
  ('00000000-0000-4000-8000-000000000001','5000','Cost of Goods Sold (COGS)','expense',TRUE),
  ('00000000-0000-4000-8000-000000000001','5100','Operating Expenses','expense',TRUE),
  ('00000000-0000-4000-8000-000000000001','5200','Salaries & Wages','expense',TRUE)
ON CONFLICT DO NOTHING;
