-- ============================================================================
-- PRINT HUB – SMART ERP PRO
-- Migration 0004: Supabase Storage Buckets & Policies
-- Note: Upsert requires INSERT + SELECT + UPDATE policies.
-- ============================================================================

INSERT INTO storage.buckets (id, name, public)
VALUES
  ('design-files', 'design-files', false),
  ('invoices', 'invoices', false),
  ('purchase-bills', 'purchase-bills', false),
  ('receipts', 'receipts', false),
  ('product-images', 'product-images', false)
ON CONFLICT (id) DO NOTHING;

-- Authenticated business-scoped access (objects stored under <business_id>/...)
CREATE POLICY "printhub_storage_select"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id IN ('design-files','invoices','purchase-bills','receipts','product-images')
  AND (storage.foldername(name))[1] = private.current_business_id()::text
);

CREATE POLICY "printhub_storage_insert"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id IN ('design-files','invoices','purchase-bills','receipts','product-images')
  AND (storage.foldername(name))[1] = private.current_business_id()::text
);

CREATE POLICY "printhub_storage_update"
ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id IN ('design-files','invoices','purchase-bills','receipts','product-images')
  AND (storage.foldername(name))[1] = private.current_business_id()::text
)
WITH CHECK (
  bucket_id IN ('design-files','invoices','purchase-bills','receipts','product-images')
  AND (storage.foldername(name))[1] = private.current_business_id()::text
);
