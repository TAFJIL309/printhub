import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let adminClient: SupabaseClient | null = null;

export function isSupabaseStorageConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

export function getSupabaseAdmin(): SupabaseClient | null {
  if (!isSupabaseStorageConfigured()) return null;
  if (adminClient) return adminClient;
  adminClient = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );
  return adminClient;
}

export async function uploadToSupabaseBucket(
  bucket: 'design-files' | 'invoices' | 'purchase-bills' | 'receipts' | 'product-images',
  objectPath: string,
  buffer: Buffer,
  contentType: string
): Promise<{ path: string; bucket: string } | null> {
  const client = getSupabaseAdmin();
  if (!client) return null;
  const { error } = await client.storage.from(bucket).upload(objectPath, buffer, {
    contentType,
    upsert: true,
  });
  if (error) {
    throw new Error(`Supabase Storage upload failed: ${error.message}`);
  }
  return { bucket, path: objectPath };
}

export async function downloadFromSupabaseBucket(
  bucket: 'design-files' | 'invoices' | 'purchase-bills' | 'receipts' | 'product-images',
  objectPath: string
): Promise<Buffer | null> {
  const client = getSupabaseAdmin();
  if (!client) return null;
  const { data, error } = await client.storage.from(bucket).download(objectPath);
  if (error || !data) return null;
  const ab = await data.arrayBuffer();
  return Buffer.from(ab);
}
