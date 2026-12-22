import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

function getSupabasePublicKey(): string | undefined {
  return (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

export function getBackendStatus() {
  const supabaseConfigured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && getSupabasePublicKey()
  );
  const serviceRoleConfigured = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const databaseUrlConfigured = Boolean(process.env.DATABASE_URL);
  const mode =
    process.env.DATABASE_BACKEND === 'supabase' && supabaseConfigured && databaseUrlConfigured
      ? 'supabase'
      : 'local';

  return {
    activeBackend: mode,
    supabaseConfigured,
    databaseUrlConfigured,
    serviceRoleConfigured,
    storageCloudConfigured: supabaseConfigured && serviceRoleConfigured,
    razorpayConfigured: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
    cashfreeConfigured: Boolean(process.env.CASHFREE_APP_ID && process.env.CASHFREE_SECRET_KEY),
    whatsappApiConfigured: Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_ACCESS_TOKEN),
    smsOtpConfigured: Boolean(process.env.OTP_PROVIDER && process.env.SMS_API_KEY),
    smtpConfigured: Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS),
  };
}

export async function createSupabaseServerClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publicKey = getSupabasePublicKey();
  if (!url || !publicKey) return null;

  const cookieStore = await cookies();
  return createServerClient(url, publicKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        } catch {
          // Called from a Server Component where cookie mutation is ignored
        }
      },
    },
  });
}
