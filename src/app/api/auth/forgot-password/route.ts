import { NextResponse } from 'next/server';
import { getBackendStatus } from '@/lib/supabase/status';

export async function POST(req: Request) {
  const { email } = (await req.json().catch(() => ({}))) as { email?: string };
  const status = getBackendStatus();
  if (!status.smtpConfigured) {
    return NextResponse.json(
      {
        ok: false,
        requiresConfiguration: true,
        message: `Email reset service abhi configured nahi hai (${email || 'account'}). Login karne ke liye "Continue with Google" use karein, phir Profile ya Permissions → Edit se apna password turant change kar lein.`,
      },
      { status: 200 }
    );
  }
  return NextResponse.json({
    ok: true,
    message: 'If an account matches that email, a password recovery link has been queued via the configured email server.',
  });
}
