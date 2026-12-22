import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';

export async function GET() {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const db = getAsyncDb(auth.user.workspaceMode);
  const branches = await db
    .prepare(
      `SELECT b.*,
              (SELECT COUNT(*) FROM sales s WHERE s.branch_id = b.id AND s.status = 'completed') AS bill_count,
              (SELECT COALESCE(SUM(s.grand_total_paise), 0) FROM sales s WHERE s.branch_id = b.id AND s.status = 'completed') AS revenue_paise,
              (SELECT COALESCE(SUM(s.taxable_paise - s.cogs_paise), 0) FROM sales s WHERE s.branch_id = b.id AND s.status = 'completed') AS gross_profit_paise,
              (SELECT COALESCE(SUM(e.amount_paise), 0) FROM expenses e WHERE e.branch_id = b.id) AS expenses_paise,
              (SELECT COUNT(*) FROM employees em WHERE em.branch_id = b.id AND em.is_active = 1) AS employee_count
       FROM branches b WHERE b.business_id = ? ORDER BY b.is_head_office DESC, b.code ASC`
    )
    .all(auth.user.businessId);
  return NextResponse.json({ branches });
}

export async function POST() {
  return NextResponse.json(
    { error: 'Single-branch mode is enabled. Additional branches are disabled.' },
    { status: 403 }
  );
}
