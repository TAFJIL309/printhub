import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { getAsyncDb, parseJsonValue } from '@/lib/db/adapter';

/**
 * Returns the salted PBKDF2-SHA256 verifier (NEVER a plaintext password!)
 * to authenticated devices so offline counter login stays synced across shop PCs.
 */
export async function GET() {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const db = getAsyncDb(auth.user.workspaceMode);
  const row = await db
    .prepare("SELECT value_json FROM business_settings WHERE business_id = ? AND key = 'offline_counter_login' LIMIT 1")
    .get<{ value_json: unknown }>(auth.user.businessId);
  if (!row) {
    return NextResponse.json({ verifier: null }, { headers: { 'Cache-Control': 'no-store' } });
  }
  const parsed = parseJsonValue<Record<string, unknown> | null>(row.value_json, null);
  if (!parsed || !parsed.loginId || !parsed.saltHex || !parsed.hashHex) {
    return NextResponse.json({ verifier: null }, { headers: { 'Cache-Control': 'no-store' } });
  }
  return NextResponse.json(
    {
      verifier: {
        loginId: String(parsed.loginId),
        displayId: String(parsed.displayId || parsed.loginId),
        saltHex: String(parsed.saltHex),
        hashHex: String(parsed.hashHex),
        iterations: Number(parsed.iterations) || 100000,
        updatedAt: String(parsed.updatedAt || ''),
      },
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
