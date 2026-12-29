import { NextResponse } from 'next/server';
import { hasPermission, requireAuth } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import {
  analyzeShopAutopilot,
  executeAutoCreatePurchaseOrders,
  executeBatchAdvanceOverdue,
  executeFixProductMargin,
  syncAutopilotNotifications,
} from '@/lib/autopilot';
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
      productId?: string;
      branchId?: string;
      targetMarginPct?: number;
    };

    const db = getAsyncDb(auth.user.workspaceMode);

    if (body.actionType === 'advance_order_status') {
      if (!body.orderId || !isUuid(body.orderId)) {
        return NextResponse.json({ error: 'Valid orderId is required.' }, { status: 400 });
      }
      const nextStatus = String(body.nextStatus || '').trim();
      if (!ALLOWED_STATUSES.has(nextStatus)) {
        return NextResponse.json({ error: 'Invalid target status.' }, { status: 400 });
      }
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

    if (body.actionType === 'batch_advance_overdue') {
      const res = await executeBatchAdvanceOverdue(
        db,
        auth.user.businessId,
        auth.user.userId,
        auth.user.name
      );
      return NextResponse.json({ ok: true, ...res });
    }

    if (body.actionType === 'create_auto_po') {
      if (!hasPermission(auth.user, 'manage_inventory')) {
        return NextResponse.json({ error: 'Permission denied: manage_inventory required.' }, { status: 403 });
      }
      const targetBranch =
        String(body.branchId || '').trim() ||
        auth.user.defaultBranchId ||
        (
          await db
            .prepare('SELECT id FROM branches WHERE business_id = ? ORDER BY is_head_office DESC, code ASC LIMIT 1')
            .get<{ id: string }>(auth.user.businessId)
        )?.id ||
        '';
      if (!targetBranch) {
        return NextResponse.json({ error: 'Branch not found for Purchase Order.' }, { status: 400 });
      }
      const onlyProductId = body.productId && isUuid(body.productId) ? body.productId : undefined;
      const res = await executeAutoCreatePurchaseOrders(
        db,
        auth.user.businessId,
        targetBranch,
        auth.user.userId,
        auth.user.name,
        onlyProductId
      );
      return NextResponse.json({ ok: true, ...res });
    }

    if (body.actionType === 'fix_product_margin') {
      if (!hasPermission(auth.user, 'manage_inventory')) {
        return NextResponse.json({ error: 'Permission denied: manage_inventory required.' }, { status: 403 });
      }
      if (!body.productId || !isUuid(body.productId)) {
        return NextResponse.json({ error: 'Valid productId is required.' }, { status: 400 });
      }
      const pct = Math.max(5, Math.min(200, Number(body.targetMarginPct || 20)));
      const res = await executeFixProductMargin(
        db,
        auth.user.businessId,
        body.productId,
        pct,
        auth.user.userId,
        auth.user.name
      );
      return NextResponse.json({ ok: true, ...res });
    }

    if (body.actionType === 'sync_notifications') {
      const biz = await db
        .prepare('SELECT name FROM businesses WHERE id = ? LIMIT 1')
        .get<{ name: string }>(auth.user.businessId);
      const res = await syncAutopilotNotifications(
        db,
        auth.user.businessId,
        auth.user.defaultBranchId,
        biz?.name || 'PRINT HUB'
      );
      return NextResponse.json({ ok: true, ...res });
    }

    return NextResponse.json({ error: 'Unsupported autopilot action.' }, { status: 400 });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}
