import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { analyzeShopAutopilot } from '@/lib/autopilot';
import { logAudit } from '@/lib/db/transactions';
import { getErrorMessage, isUuid } from '@/lib/http';

const ALLOWED_STATUSES = new Set([
  'new_order',
  'design_pending',
  'designing',
  'waiting_approval',
  'approved',
  'printing',
  'finishing',
  'quality_check',
  'ready',
  'out_for_delivery',
  'delivered',
]);

export async function GET() {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  try {
    const db = getAsyncDb(auth.user.workspaceMode);
    const biz = await db
      .prepare('SELECT name FROM businesses WHERE id = ? LIMIT 1')
      .get<{ name: string }>(auth.user.businessId);
    const report = await analyzeShopAutopilot(db, auth.user.businessId, biz?.name || 'PRINT HUB');
    return NextResponse.json({ ok: true, ...report });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  try {
    const body = (await req.json().catch(() => ({}))) as {
      actionType?: string;
      orderId?: string;
      nextStatus?: string;
    };

    if (body.actionType === 'advance_order_status') {
      if (!body.orderId || !isUuid(body.orderId)) {
        return NextResponse.json({ error: 'Valid orderId is required.' }, { status: 400 });
      }
      const nextStatus = String(body.nextStatus || '').trim();
      if (!ALLOWED_STATUSES.has(nextStatus)) {
        return NextResponse.json({ error: 'Invalid target status.' }, { status: 400 });
      }
      const db = getAsyncDb(auth.user.workspaceMode);
      await db.transaction(async () => {
        await db
          .prepare("UPDATE print_orders SET status = ?, updated_at = datetime('now') WHERE id = ? AND business_id = ?")
          .run(nextStatus, body.orderId, auth.user.businessId);
        await db
          .prepare('UPDATE production_jobs SET stage = ? WHERE print_order_id = ?')
          .run(nextStatus, body.orderId);
        await logAudit(db, {
          businessId: auth.user.businessId,
          userId: auth.user.userId,
          userName: auth.user.name,
          action: 'AUTOPILOT_ORDER_ADVANCE',
          entityType: 'print_order',
          entityId: body.orderId,
          details: { nextStatus },
        });
      });
      return NextResponse.json({ ok: true, orderId: body.orderId, nextStatus });
    }

    return NextResponse.json({ error: 'Unsupported autopilot action.' }, { status: 400 });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}
