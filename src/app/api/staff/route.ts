import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireAuth, requirePermission } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { postJournalEntry } from '@/lib/db/accounting';
import { nextTableCode } from '@/lib/db/sequences';
import { toPaise, todayISOIST } from '@/lib/format';

export async function GET(req: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const db = getAsyncDb(auth.user.workspaceMode);
  const date = new URL(req.url).searchParams.get('date') || todayISOIST();
  const month = date.slice(0, 7);

  const [employees, attendance, monthAttendance, payroll] = await Promise.all([
    db
      .prepare(
        `SELECT e.*, b.name AS branch_name FROM employees e LEFT JOIN branches b ON b.id = e.branch_id
         WHERE e.business_id = ? ORDER BY e.employee_code ASC`
      )
      .all(auth.user.businessId),
    db.prepare('SELECT * FROM attendance WHERE business_id = ? AND attendance_date = ?').all(auth.user.businessId, date),
    db
      .prepare(
        `SELECT employee_id, status, COUNT(*) AS cnt, SUM(overtime_hours) AS ot
         FROM attendance WHERE business_id = ? AND strftime('%Y-%m', attendance_date) = ?
         GROUP BY employee_id, status`
      )
      .all(auth.user.businessId, month),
    db
      .prepare(
        `SELECT sp.*, e.name AS employee_name, e.designation FROM salary_payments sp
         JOIN employees e ON e.id = sp.employee_id WHERE sp.business_id = ? ORDER BY sp.payment_date DESC LIMIT 50`
      )
      .all(auth.user.businessId),
  ]);

  return NextResponse.json({ employees, attendance, monthAttendance, payroll, date, month });
}

export async function POST(req: Request) {
  const auth = await requirePermission('manage_employees');
  if (auth.error) return auth.error;
  const body = (await req.json()) as Record<string, unknown>;
  const db = getAsyncDb(auth.user.workspaceMode);

  if (body.kind === 'attendance') {
    const id = crypto.randomUUID();
    await db
      .prepare(
        `INSERT INTO attendance (id, business_id, employee_id, branch_id, attendance_date, status, overtime_hours, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(employee_id, attendance_date) DO UPDATE SET status = excluded.status, overtime_hours = excluded.overtime_hours, notes = excluded.notes`
      )
      .run(id, auth.user.businessId, String(body.employeeId), String(body.branchId || auth.user.defaultBranchId), String(body.attendanceDate || todayISOIST()), String(body.status || 'present'), Number(body.overtimeHours || 0), String(body.notes || ''));
    return NextResponse.json({ ok: true });
  }

  if (body.kind === 'salary') {
    const id = crypto.randomUUID();
    const base = toPaise(Number(body.baseSalaryRupees || 0));
    const ot = toPaise(Number(body.overtimeRupees || 0));
    const inc = toPaise(Number(body.incentiveRupees || 0));
    const comm = toPaise(Number(body.commissionRupees || 0));
    const advDed = toPaise(Number(body.advanceDeductionRupees || 0));
    const otherDed = toPaise(Number(body.otherDeductionRupees || 0));
    const net = Math.max(0, base + ot + inc + comm - advDed - otherDed);
    const mode = String(body.paymentMethod || 'bank_transfer');
    const branchId = String(body.branchId || auth.user.defaultBranchId);

    await db.transaction(async () => {
      await db
        .prepare(
          `INSERT INTO salary_payments (id, business_id, employee_id, branch_id, pay_month, base_salary_paise, overtime_paise, incentive_paise, commission_paise, advance_deduction_paise, other_deduction_paise, net_paid_paise, payment_method, payment_date, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(id, auth.user.businessId, String(body.employeeId), branchId, String(body.payMonth || todayISOIST().slice(0, 7)), base, ot, inc, comm, advDed, otherDed, net, mode, todayISOIST(), String(body.notes || ''));

      if (net > 0) {
        await postJournalEntry(db, {
          businessId: auth.user.businessId,
          branchId,
          referenceType: 'salary',
          referenceId: id,
          narration: `Salary Payment (${body.payMonth})`,
          createdBy: auth.user.userId,
          lines: [
            { accountCode: '5200', debitPaise: net },
            { accountCode: mode === 'cash' ? '1000' : mode === 'upi' ? '1020' : '1010', creditPaise: net },
          ],
        });
      }
    });
    return NextResponse.json({ ok: true, id, netPaidPaise: net }, { status: 201 });
  }

  const empCode = await nextTableCode(db, {
    table: 'employees',
    column: 'employee_code',
    businessId: auth.user.businessId,
    prefix: 'EMP-',
    startAt: 1,
    pad: 3,
  });
  const id = crypto.randomUUID();
  const monthly = toPaise(Number(body.monthlySalaryRupees || 0));
  await db
    .prepare(
      `INSERT INTO employees (id, business_id, branch_id, employee_code, name, mobile, address, designation, department, salary_type, monthly_salary_paise, daily_salary_paise, commission_rate)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(id, auth.user.businessId, String(body.branchId || auth.user.defaultBranchId), empCode, String(body.name), String(body.mobile || ''), String(body.address || ''), String(body.designation || 'Staff'), String(body.department || 'Operations'), String(body.salaryType || 'monthly'), monthly, toPaise(Number(body.dailySalaryRupees || Math.round(Number(body.monthlySalaryRupees || 0) / 26))), Number(body.commissionRate || 0));
  return NextResponse.json({ ok: true, id }, { status: 201 });
}

export async function PATCH(req: Request) {
  const auth = await requirePermission('manage_employees');
  if (auth.error) return auth.error;
  const body = (await req.json()) as Record<string, unknown>;
  const id = String(body.id || '');
  if (!id) return NextResponse.json({ error: 'Employee ID required' }, { status: 400 });
  const db = getAsyncDb(auth.user.workspaceMode);
  const old = await db
    .prepare('SELECT * FROM employees WHERE id = ? AND business_id = ? LIMIT 1')
    .get<Record<string, unknown>>(id, auth.user.businessId);
  if (!old) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });

  const monthlyRupees = body.monthlySalaryRupees !== undefined ? Number(body.monthlySalaryRupees) : Number(old.monthly_salary_paise) / 100;
  await db
    .prepare(
      `UPDATE employees
       SET name = ?, mobile = ?, address = ?, designation = ?, department = ?, salary_type = ?, monthly_salary_paise = ?, daily_salary_paise = ?, commission_rate = ?
       WHERE id = ? AND business_id = ?`
    )
    .run(
      String(body.name ?? old.name),
      String(body.mobile ?? old.mobile ?? ''),
      String(body.address ?? old.address ?? ''),
      String(body.designation ?? old.designation ?? 'Staff'),
      String(body.department ?? old.department ?? 'Operations'),
      String(body.salaryType ?? old.salary_type ?? 'monthly'),
      toPaise(monthlyRupees),
      toPaise(Number(body.dailySalaryRupees ?? Math.round(monthlyRupees / 26))),
      Number(body.commissionRate ?? old.commission_rate ?? 0),
      id,
      auth.user.businessId
    );
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  const auth = await requirePermission('manage_employees');
  if (auth.error) return auth.error;
  const id = new URL(req.url).searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'Employee ID required' }, { status: 400 });
  const db = getAsyncDb(auth.user.workspaceMode);
  await db.prepare('DELETE FROM employees WHERE id = ? AND business_id = ?').run(id, auth.user.businessId);
  return NextResponse.json({ ok: true });
}
