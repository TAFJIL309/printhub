import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireAuth, requirePermission } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { nextTableCode } from '@/lib/db/sequences';
import { toPaise, todayISOIST } from '@/lib/format';

export async function GET() {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const db = getAsyncDb(auth.user.workspaceMode);
  const [machines, logs] = await Promise.all([
    db
      .prepare(
        `SELECT m.*, e.name AS operator_name, b.name AS branch_name,
                (SELECT COALESCE(SUM(mm.cost_paise), 0) FROM machine_maintenance mm WHERE mm.machine_id = m.id) AS total_repair_paise
         FROM machines m
         LEFT JOIN employees e ON e.id = m.operator_id
         LEFT JOIN branches b ON b.id = m.branch_id
         WHERE m.business_id = ? ORDER BY m.machine_code ASC`
      )
      .all(auth.user.businessId),
    db
      .prepare(
        `SELECT mm.*, m.name AS machine_name FROM machine_maintenance mm
         JOIN machines m ON m.id = mm.machine_id WHERE mm.business_id = ? ORDER BY mm.service_date DESC LIMIT 40`
      )
      .all(auth.user.businessId),
  ]);
  return NextResponse.json({ machines, maintenanceLogs: logs });
}

export async function POST(req: Request) {
  const auth = await requirePermission('manage_inventory');
  if (auth.error) return auth.error;
  const body = (await req.json()) as Record<string, unknown>;
  const db = getAsyncDb(auth.user.workspaceMode);

  if (body.kind === 'maintenance') {
    const id = crypto.randomUUID();
    await db
      .prepare(
        `INSERT INTO machine_maintenance (id, business_id, machine_id, service_date, maintenance_type, description, cost_paise, technician, next_due_date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, auth.user.businessId, String(body.machineId), String(body.serviceDate || todayISOIST()), String(body.maintenanceType || 'routine'), String(body.description), toPaise(Number(body.costRupees || 0)), String(body.technician || ''), body.nextDueDate ? String(body.nextDueDate) : null);
    if (body.nextDueDate) {
      await db.prepare('UPDATE machines SET next_maintenance_date = ? WHERE id = ?').run(String(body.nextDueDate), String(body.machineId));
    }
    return NextResponse.json({ ok: true, id }, { status: 201 });
  }

  const machineCode = await nextTableCode(db, {
    table: 'machines',
    column: 'machine_code',
    businessId: auth.user.businessId,
    prefix: 'MCH-',
    startAt: 1,
    pad: 2,
  });
  const id = crypto.randomUUID();
  await db
    .prepare(
      `INSERT INTO machines (id, business_id, branch_id, machine_code, name, category, purchase_date, purchase_cost_paise, warranty_until, next_maintenance_date, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(id, auth.user.businessId, String(body.branchId || auth.user.defaultBranchId), machineCode, String(body.name), String(body.category || 'flex_printer'), body.purchaseDate ? String(body.purchaseDate) : null, toPaise(Number(body.purchaseCostRupees || 0)), body.warrantyUntil ? String(body.warrantyUntil) : null, body.nextMaintenanceDate ? String(body.nextMaintenanceDate) : null, String(body.status || 'active'));
  return NextResponse.json({ ok: true, id }, { status: 201 });
}
