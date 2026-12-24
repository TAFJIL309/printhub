import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireAuth, requirePermission } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { logAudit } from '@/lib/db/transactions';
import { getErrorMessage } from '@/lib/http';

export async function GET(req: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const db = getAsyncDb(auth.user.workspaceMode);
  const branchId = new URL(req.url).searchParams.get('branchId') || '';

  const productStock = await db
    .prepare(
      `SELECT i.id, i.branch_id, b.name AS branch_name, p.id AS item_id, p.name, p.sku, p.unit,
              p.min_stock, p.max_stock, p.selling_price_paise, i.qty_on_hand, i.qty_damaged, i.avg_cost_paise
       FROM inventory i
       JOIN products p ON p.id = i.item_id
       JOIN branches b ON b.id = i.branch_id
       WHERE i.business_id = ? AND i.item_type = 'product' AND p.deleted_at IS NULL ${branchId ? 'AND i.branch_id = ?' : ''}
       ORDER BY i.qty_on_hand ASC`
    )
    .all(...(branchId ? [auth.user.businessId, branchId] : [auth.user.businessId]));

  const movements = await db
    .prepare(
      `SELECT sm.*, b.name AS branch_name
       FROM stock_movements sm JOIN branches b ON b.id = sm.branch_id
       WHERE sm.business_id = ? ${branchId ? 'AND sm.branch_id = ?' : ''}
       ORDER BY sm.created_at DESC LIMIT 60`
    )
    .all(...(branchId ? [auth.user.businessId, branchId] : [auth.user.businessId]));

  const transfers = await db
    .prepare(
      `SELECT st.*, fb.name AS from_branch_name, tb.name AS to_branch_name
       FROM stock_transfers st
       JOIN branches fb ON fb.id = st.from_branch_id
       JOIN branches tb ON tb.id = st.to_branch_id
       WHERE st.business_id = ? ORDER BY st.created_at DESC LIMIT 30`
    )
    .all(auth.user.businessId);

  return NextResponse.json({ productStock, movements, transfers });
}

export async function POST(req: Request) {
  const auth = await requirePermission('manage_inventory');
  if (auth.error) return auth.error;
  try {
    const body = (await req.json()) as {
      action: 'adjust' | 'transfer';
      branchId?: string;
      itemType?: 'product' | 'raw_material';
      itemId?: string;
      physicalQty?: number;
      reason?: string;
      isDamaged?: boolean;
      fromBranchId?: string;
      toBranchId?: string;
      qty?: number;
      itemName?: string;
      notes?: string;
    };
    const db = getAsyncDb(auth.user.workspaceMode);

    if (body.action === 'adjust') {
      if (!body.branchId || !body.itemId || body.physicalQty === undefined || !body.reason) {
        return NextResponse.json({ error: 'Branch, item, physicalQty, and reason are required.' }, { status: 400 });
      }
      if (body.physicalQty < 0) {
        return NextResponse.json({ error: 'Negative inventory is not allowed.' }, { status: 400 });
      }
      const itemType = body.itemType || 'product';
      const result = await db.transaction(async () => {
        const inv = await db
          .prepare('SELECT id, qty_on_hand, avg_cost_paise FROM inventory WHERE branch_id = ? AND item_type = ? AND item_id = ?')
          .get<{ id: string; qty_on_hand: number; avg_cost_paise: number }>(body.branchId!, itemType, body.itemId!);
        const sysQty = inv ? Number(inv.qty_on_hand) : 0;
        const delta = body.physicalQty! - sysQty;
        if (inv) {
          await db
            .prepare(`UPDATE inventory SET qty_on_hand = ?, qty_damaged = qty_damaged + ?, updated_at = datetime('now') WHERE id = ?`)
            .run(body.physicalQty!, body.isDamaged && delta < 0 ? Math.abs(delta) : 0, inv.id);
        } else {
          await db
            .prepare('INSERT INTO inventory (id, business_id, branch_id, item_type, item_id, qty_on_hand) VALUES (?, ?, ?, ?, ?, ?)')
            .run(crypto.randomUUID(), auth.user.businessId, body.branchId!, itemType, body.itemId!, body.physicalQty!);
        }
        await db
          .prepare(
            `INSERT INTO stock_adjustments (id, business_id, branch_id, item_type, item_id, system_qty, physical_qty, delta_qty, reason, is_damaged, adjusted_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(crypto.randomUUID(), auth.user.businessId, body.branchId!, itemType, body.itemId!, sysQty, body.physicalQty!, delta, body.reason!, body.isDamaged ? 1 : 0, auth.user.userId);
        await db
          .prepare(
            `INSERT INTO stock_movements (id, business_id, branch_id, item_type, item_id, movement_type, qty_delta, unit_cost_paise, notes, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(crypto.randomUUID(), auth.user.businessId, body.branchId!, itemType, body.itemId!, delta >= 0 ? 'adjustment_in' : body.isDamaged ? 'damaged' : 'adjustment_out', delta, inv?.avg_cost_paise ?? 0, body.reason!, auth.user.userId);
        await logAudit(db, { businessId: auth.user.businessId, userId: auth.user.userId, userName: auth.user.name, action: 'STOCK_ADJUST', entityType: itemType, entityId: body.itemId, details: { sysQty, physicalQty: body.physicalQty, delta, reason: body.reason } });
        return { sysQty, physicalQty: body.physicalQty, delta };
      });
      return NextResponse.json({ ok: true, ...result });
    }

    return NextResponse.json({ error: 'Invalid inventory action (single-branch mode).' }, { status: 400 });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}
