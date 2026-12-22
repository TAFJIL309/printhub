import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireAuth, requirePermission } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { toPaise } from '@/lib/format';

export async function GET() {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const db = getAsyncDb(auth.user.workspaceMode);
  const rows = await db
    .prepare(
      `SELECT rm.*, s.name AS supplier_name
       FROM raw_materials rm LEFT JOIN suppliers s ON s.id = rm.supplier_id
       WHERE rm.business_id = ? ORDER BY rm.material_type ASC, rm.name ASC`
    )
    .all(auth.user.businessId);
  return NextResponse.json({ rawMaterials: rows });
}

export async function POST(req: Request) {
  const auth = await requirePermission('manage_inventory');
  if (auth.error) return auth.error;
  const body = (await req.json()) as Record<string, unknown>;
  const db = getAsyncDb(auth.user.workspaceMode);
  const id = crypto.randomUUID();
  const rw = body.rollWidthFt ? Number(body.rollWidthFt) : null;
  const rl = body.rollLengthFt ? Number(body.rollLengthFt) : null;
  const area = rw && rl ? Number((rw * rl).toFixed(2)) : null;
  const qty = area ?? Number(body.currentQty || 0);
  const code = String(body.code || `RM-${Date.now().toString().slice(-5)}`);

  await db
    .prepare(
      `INSERT INTO raw_materials (id, business_id, code, name, material_type, unit, roll_width_ft, roll_length_ft, usable_area_sqft, remaining_area_sqft, cost_per_unit_paise, current_qty, min_qty, batch_number)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      id, auth.user.businessId, code, String(body.name || 'Raw Material'), String(body.materialType || 'flex_roll'),
      String(body.unit || 'sq_ft'), rw, rl, area, area, toPaise(Number(body.costPerUnitRupees || 0)), qty,
      Number(body.minQty || 10), String(body.batchNumber || '')
    );
  return NextResponse.json({ ok: true, id, code }, { status: 201 });
}
