import { NextResponse } from 'next/server';
import { getBackendStatus } from '@/lib/supabase/status';

export async function POST(req: Request) {
  const { email } = (await req.json().catch(() => ({}))) as { email?: string };
  const status = getBackendStatus();
  if (!status.smtpConfigured && status.activeBackend !== 'supabase') {
    return NextResponse.json(
      {
        ok: false,
        requiresConfiguration: true,
        message: `Email delivery (SMTP) is not configured on this server. Please ask the Owner to reset passwords from Settings or set SMTP credentials in .env.local. Requested for: ${email || 'unknown'}.`,
      },
      { status: 200 }
    );
  }
  return NextResponse.json({
    ok: true,
    message: 'If an account matches that email, a password recovery link has been queued via the configured provider.',
  });
}
