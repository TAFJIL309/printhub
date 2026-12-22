import { NextResponse } from 'next/server';
import { hasPermission, requireAuth } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { answerBusinessQuery } from '@/lib/ai-engine';

export async function POST(req: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const { question } = (await req.json().catch(() => ({}))) as { question?: string };
  if (!question?.trim()) {
    return NextResponse.json({ error: 'Enter a question for PRINT HUB AI.' }, { status: 400 });
  }
  const db = getAsyncDb(auth.user.workspaceMode);
  const reply = await answerBusinessQuery(
    db,
    auth.user.businessId,
    question,
    hasPermission(auth.user, 'view_profit')
  );
  return NextResponse.json({ ok: true, ...reply });
}
