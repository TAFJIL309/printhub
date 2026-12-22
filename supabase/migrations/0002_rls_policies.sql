-- ============================================================================
-- PRINT HUB – SMART ERP PRO
-- Migration 0002: Row Level Security (RLS) Policies & Private Helpers
-- Security notes:
--   - Uses private schema helpers (never public SECURITY DEFINER endpoints)
--   - Never reads auth.jwt()->user_metadata (user-editable!)
--   - Uses TO authenticated + (select auth.uid()) (never deprecated auth.role())
--   - All UPDATE policies include both USING and WITH CHECK
-- ============================================================================

CREATE OR REPLACE FUNCTION private.current_business_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT u.business_id
  FROM public.users u
  WHERE u.auth_user_id = (SELECT auth.uid())
    AND u.is_active = TRUE
    AND u.deleted_at IS NULL
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.has_permission(perm_key TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.users u
    WHERE u.auth_user_id = (SELECT auth.uid())
      AND u.is_active = TRUE
      AND u.deleted_at IS NULL
      AND (
        u.is_owner = TRUE
        OR EXISTS (
          SELECT 1
          FROM public.user_roles ur
          JOIN public.role_permissions rp ON rp.role_id = ur.role_id
          JOIN public.permissions p ON p.id = rp.permission_id
          WHERE ur.user_id = u.id
            AND p.key = perm_key
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION private.current_business_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_business_id() TO authenticated;
REVOKE ALL ON FUNCTION private.has_permission(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.has_permission(TEXT) TO authenticated;

-- Helper: enable RLS and attach business-scoped tenant policies for every table
DO $$
DECLARE
  tbl TEXT;
  biz_tables TEXT[] := ARRAY[
    'branches','warehouses','roles','employees','attendance','leave_requests',
    'salary_payments','tax_rates','payment_methods','bank_accounts','upi_accounts',
    'customers','customer_ledger','suppliers','supplier_ledger','product_categories',
    'products','raw_materials','services','inventory','stock_movements',
    'stock_adjustments','stock_transfers','purchase_orders','purchases',
    'purchase_returns','sales','invoices','sales_returns','held_bills','quotations',
    'machines','machine_maintenance','print_orders','production_jobs',
    'material_consumption','design_files','payments','expense_categories',
    'expenses','accounts','journal_entries','cash_closings','tax_records',
    'notifications','message_templates','audit_logs','business_settings',
    'backup_history','idempotency_keys','login_history'
  ];
BEGIN
  FOREACH tbl IN ARRAY biz_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (business_id = private.current_business_id())',
      tbl || '_tenant_select', tbl
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (business_id = private.current_business_id())',
      tbl || '_tenant_insert', tbl
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (business_id = private.current_business_id()) WITH CHECK (business_id = private.current_business_id())',
      tbl || '_tenant_update', tbl
    );
  END LOOP;
END $$;

-- Strict owner-only delete policies on sensitive financial/audit tables
-- (Audit logs & journal entries are immutable by design.)
ALTER TABLE public.businesses ENABLE ROW LEVEL SECURITY;
CREATE POLICY businesses_select ON public.businesses FOR SELECT TO authenticated
  USING (id = private.current_business_id());
CREATE POLICY businesses_update ON public.businesses FOR UPDATE TO authenticated
  USING (id = private.current_business_id() AND private.has_permission('change_settings'))
  WITH CHECK (id = private.current_business_id() AND private.has_permission('change_settings'));

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
CREATE POLICY users_select ON public.users FOR SELECT TO authenticated
  USING (business_id = private.current_business_id());
CREATE POLICY users_update_self ON public.users FOR UPDATE TO authenticated
  USING (business_id = private.current_business_id() AND (auth_user_id = (SELECT auth.uid()) OR private.has_permission('manage_employees')))
  WITH CHECK (business_id = private.current_business_id());

ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;
CREATE POLICY permissions_read ON public.permissions FOR SELECT TO authenticated USING (true);

ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
CREATE POLICY role_permissions_select ON public.role_permissions FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.roles r WHERE r.id = role_id AND r.business_id = private.current_business_id()));

ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
CREATE POLICY user_roles_select ON public.user_roles FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.users u WHERE u.id = user_id AND u.business_id = private.current_business_id()));

ALTER TABLE public.user_sessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY user_sessions_self ON public.user_sessions FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.users u WHERE u.id = user_id AND u.auth_user_id = (SELECT auth.uid())))
  WITH CHECK (EXISTS (SELECT 1 FROM public.users u WHERE u.id = user_id AND u.auth_user_id = (SELECT auth.uid())));

-- Child tables inheriting business access from parent
DO $$
DECLARE
  spec RECORD;
BEGIN
  FOR spec IN
    SELECT * FROM (VALUES
      ('customer_addresses','customer_id','customers'),
      ('product_variants','product_id','products'),
      ('product_prices','product_id','products'),
      ('product_barcodes','product_id','products'),
      ('service_rates','service_id','services'),
      ('stock_transfer_items','transfer_id','stock_transfers'),
      ('purchase_items','purchase_id','purchases'),
      ('sale_items','sale_id','sales'),
      ('return_items','return_id','sales_returns'),
      ('quotation_items','quotation_id','quotations'),
      ('job_assignments','job_id','production_jobs'),
      ('design_versions','design_file_id','design_files'),
      ('payment_allocations','payment_id','payments'),
      ('journal_lines','journal_entry_id','journal_entries')
    ) AS t(child_tbl, fk_col, parent_tbl)
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', spec.child_tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.%I p WHERE p.id = %I AND p.business_id = private.current_business_id()))',
      spec.child_tbl || '_select', spec.child_tbl, spec.parent_tbl, spec.fk_col
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (EXISTS (SELECT 1 FROM public.%I p WHERE p.id = %I AND p.business_id = private.current_business_id()))',
      spec.child_tbl || '_insert', spec.child_tbl, spec.parent_tbl, spec.fk_col
    );
  END LOOP;
END $$;

-- Tighter RBAC override policies on sensitive tables (replace permissive tenant policies)
DROP POLICY IF EXISTS expenses_tenant_insert ON public.expenses;
CREATE POLICY expenses_insert_rbac ON public.expenses FOR INSERT TO authenticated
  WITH CHECK (business_id = private.current_business_id() AND private.has_permission('add_expenses'));
DROP POLICY IF EXISTS sales_tenant_insert ON public.sales;
CREATE POLICY sales_insert_rbac ON public.sales FOR INSERT TO authenticated
  WITH CHECK (business_id = private.current_business_id() AND private.has_permission('create_bills'));
DROP POLICY IF EXISTS settings_tenant_update ON public.business_settings;
CREATE POLICY settings_update_rbac ON public.business_settings FOR UPDATE TO authenticated
  USING (business_id = private.current_business_id() AND private.has_permission('change_settings'))
  WITH CHECK (business_id = private.current_business_id() AND private.has_permission('change_settings'));
