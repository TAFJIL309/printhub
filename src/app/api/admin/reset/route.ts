import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { resetErpDatabase } from '@/lib/db/full-reset';
import { getErrorMessage } from '@/lib/http';

export async function POST(req: Request) {
  const auth = await requirePermission('change_settings');
  if (auth.error) return auth.error;

  try {
    const body = (await req.json().catch(() => ({}))) as {
      reason?: string;
      confirmFirstStep?: boolean;
      confirmSecondStep?: boolean;
      confirmPhrase?: string;
      includeServices?: boolean;
      includeUpiAndBank?: boolean;
    };

    const db = getAsyncDb(auth.user.workspaceMode);
    const result = await resetErpDatabase(db, {
      businessId: auth.user.businessId,
      userId: auth.user.userId,
      userName: auth.user.name,
      isOwner: auth.user.isOwner,
      reason: String(body.reason || ''),
      confirmFirstStep: Boolean(body.confirmFirstStep),
      confirmSecondStep: Boolean(body.confirmSecondStep),
      confirmPhrase: String(body.confirmPhrase || ''),
      includeServices: Boolean(body.includeServices),
      includeUpiAndBank: body.includeUpiAndBank !== false,
    });

    return NextResponse.json(result.body, { status: result.status });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}
