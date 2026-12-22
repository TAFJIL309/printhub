-- ============================================================================
-- PRINT HUB – SMART ERP PRO
-- Migration 0003: Atomic Database Triggers, Views & Accounting Integrity
-- ============================================================================

-- Generic updated_at trigger
CREATE OR REPLACE FUNCTION private.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  tbl TEXT;
  upd_tables TEXT[] := ARRAY[
    'businesses','branches','users','employees','customers','suppliers',
    'products','raw_materials','services','inventory','stock_transfers',
    'print_orders','business_settings'
  ];
BEGIN
  FOREACH tbl IN ARRAY upd_tables LOOP
    EXECUTE format(
      'CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.set_updated_at()',
      tbl, tbl
    );
  END LOOP;
END $$;

-- Enforce balanced double-entry journal entries at transaction commit
CREATE OR REPLACE FUNCTION private.verify_journal_balance()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  total_dr BIGINT;
  total_cr BIGINT;
BEGIN
  SELECT COALESCE(SUM(debit_paise), 0), COALESCE(SUM(credit_paise), 0)
  INTO total_dr, total_cr
  FROM public.journal_lines
  WHERE journal_entry_id = COALESCE(NEW.journal_entry_id, OLD.journal_entry_id);

  IF total_dr <> total_cr THEN
    RAISE EXCEPTION 'Unbalanced journal entry %: debit=% credit=%',
      COALESCE(NEW.journal_entry_id, OLD.journal_entry_id), total_dr, total_cr;
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER trg_journal_balanced
AFTER INSERT OR UPDATE OR DELETE ON public.journal_lines
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION private.verify_journal_balance();

-- Atomic invoice number generator per branch (row-locked)
CREATE OR REPLACE FUNCTION private.next_invoice_number(p_branch_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_prefix TEXT;
  v_seq INTEGER;
BEGIN
  UPDATE public.branches
  SET invoice_seq = invoice_seq + 1
  WHERE id = p_branch_id
  RETURNING invoice_prefix, invoice_seq - 1 INTO v_prefix, v_seq;

  IF v_prefix IS NULL THEN
    RAISE EXCEPTION 'Branch not found: %', p_branch_id;
  END IF;
  RETURN v_prefix || '-' || LPAD(v_seq::TEXT, 4, '0');
END;
$$;

-- Security-invoker KPI summary view (respects caller's RLS!)
CREATE OR REPLACE VIEW public.v_branch_sales_summary
WITH (security_invoker = true) AS
SELECT
  s.business_id,
  s.branch_id,
  b.name AS branch_name,
  COUNT(*) FILTER (WHERE s.status = 'completed') AS bill_count,
  COALESCE(SUM(s.grand_total_paise) FILTER (WHERE s.status = 'completed'), 0) AS total_sales_paise,
  COALESCE(SUM(s.taxable_paise - s.cogs_paise) FILTER (WHERE s.status = 'completed'), 0) AS gross_profit_paise,
  COALESCE(SUM(s.due_paise) FILTER (WHERE s.status = 'completed'), 0) AS total_due_paise
FROM public.sales s
JOIN public.branches b ON b.id = s.branch_id
GROUP BY s.business_id, s.branch_id, b.name;
