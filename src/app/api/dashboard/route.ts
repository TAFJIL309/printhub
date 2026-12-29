import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { getAsyncDb, isPostgresMode } from '@/lib/db/adapter';
import { getPgPool } from '@/lib/db/postgres';
import { todayISOIST } from '@/lib/format';
import { getProfitAndLoss } from '@/lib/db/accounting';

interface DashboardPgPayload {
  today_sales: number;
  yesterday_sales: number;
  weekly_sales: number;
  monthly_sales: number;
  total_revenue: number;
  total_expenses: number;
  total_purchases: number;
  cash_balance: number;
  bank_balance: number;
  upi_collection: number;
  customer_dues: number;
  supplier_dues: number;
  total_customers: number;
  total_products: number;
  stock_qty: number;
  stock_val: number;
  att_present: number;
  emp_total: number;
  orders: {
    pending: number;
    completed: number;
    cancelled: number;
    todays_deliveries: number;
    overdue: number;
    pending_balance_paise: number;
  };
  pnl_accounts: Array<{ code: string; type: string; dr: number; cr: number }>;
  daily_sales: Array<{ d: string; amt: number }>;
  daily_expenses: Array<{ d: string; amt: number }>;
  low_stock: Array<{ id: string; name: string; unit: string; min_stock: number; stock: number }>;
  payment_dist: Array<{ method: string; amt: number }>;
  best_sellers: Array<{ item_name: string; item_type: string; qty: number; rev_paise: number }>;
  recent_bills: Array<Record<string, unknown>>;
  delivery_queue: Array<Record<string, unknown>>;
  due_promises: Array<Record<string, unknown>>;
}

export async function GET(req: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const db = getAsyncDb(auth.user.workspaceMode);
  const bizId = auth.user.businessId;

  const url = new URL(req.url);
  const branchId = url.searchParams.get('branchId') || '';
  const range = url.searchParams.get('range') || 'this_month';
  const customFrom = url.searchParams.get('from') || '';
  const customTo = url.searchParams.get('to') || '';

  const today = todayISOIST();
  const dt = new Date(`${today}T12:00:00+05:30`);
  const iso = (d: Date) => d.toISOString().slice(0, 10);

  let fromDate = today;
  let toDate = today;
  const yestD = new Date(dt); yestD.setDate(yestD.getDate() - 1);
  const yesterday = iso(yestD);

  if (range === 'today') { fromDate = today; toDate = today; }
  else if (range === 'yesterday') { fromDate = yesterday; toDate = yesterday; }
  else if (range === '7d') { const s = new Date(dt); s.setDate(s.getDate() - 6); fromDate = iso(s); }
  else if (range === '30d') { const s = new Date(dt); s.setDate(s.getDate() - 29); fromDate = iso(s); }
  else if (range === 'this_month') { fromDate = `${today.slice(0, 7)}-01`; }
  else if (range === 'last_month') {
    const first = new Date(dt.getFullYear(), dt.getMonth() - 1, 1);
    const last = new Date(dt.getFullYear(), dt.getMonth(), 0);
    fromDate = iso(first); toDate = iso(last);
  } else if (range === 'this_year') { fromDate = `${today.slice(0, 4)}-01-01`; }
  else if (range === 'custom' && customFrom && customTo) { fromDate = customFrom; toDate = customTo; }

  const brCond = branchId ? 'AND branch_id = ?' : '';
  const brArgs = branchId ? [branchId] : [];

  const wStart = new Date(dt);
  wStart.setDate(wStart.getDate() - 6);
  const wStartStr = iso(wStart);
  const mStart = `${today.slice(0, 7)}-01`;

  // Fast single-round-trip PostgreSQL path (~85ms on 1 connection instead of flooding the pool)
  if (isPostgresMode()) {
    const hasBranch = Boolean(branchId);
    const brSql = hasBranch ? 'AND branch_id = $6' : '';
    const brSalesSql = hasBranch ? 'AND s.branch_id = $6' : '';
    const brInvSql = hasBranch ? 'AND i.branch_id = $6' : '';
    const brPoSql = hasBranch ? 'AND po.branch_id = $6' : '';
    const params: unknown[] = [today, yesterday, wStartStr, mStart, bizId];
    if (hasBranch) params.push(branchId);

    const { rows } = await getPgPool().query<{ payload: DashboardPgPayload }>(
      `SELECT json_build_object(
        'today_sales', (SELECT COALESCE(SUM(grand_total_paise), 0) FROM sales WHERE business_id = $5 AND status = 'completed' AND (sale_date)::date = ($1)::date ${brSql}),
        'yesterday_sales', (SELECT COALESCE(SUM(grand_total_paise), 0) FROM sales WHERE business_id = $5 AND status = 'completed' AND (sale_date)::date = ($2)::date ${brSql}),
        'weekly_sales', (SELECT COALESCE(SUM(grand_total_paise), 0) FROM sales WHERE business_id = $5 AND status = 'completed' AND (sale_date)::date BETWEEN ($3)::date AND ($1)::date ${brSql}),
        'monthly_sales', (SELECT COALESCE(SUM(grand_total_paise), 0) FROM sales WHERE business_id = $5 AND status = 'completed' AND (sale_date)::date BETWEEN ($4)::date AND ($1)::date ${brSql}),
        'total_revenue', (SELECT COALESCE(SUM(grand_total_paise), 0) FROM sales WHERE business_id = $5 AND status = 'completed' ${brSql}),
        'total_expenses', (SELECT COALESCE(SUM(amount_paise), 0) FROM expenses WHERE business_id = $5 ${brSql}),
        'total_purchases', (SELECT COALESCE(SUM(total_paise), 0) FROM purchases WHERE business_id = $5 ${brSql}),
        'cash_balance', (SELECT COALESCE(SUM(jl.debit_paise - jl.credit_paise), 0) FROM journal_lines jl JOIN accounts a ON a.id = jl.account_id WHERE a.business_id = $5 AND a.code = '1000'),
        'bank_balance', (SELECT COALESCE(SUM(current_balance_paise), 0) FROM bank_accounts WHERE business_id = $5 AND is_active = TRUE),
        'upi_collection', (SELECT COALESCE(SUM(amount_paise), 0) FROM payments WHERE business_id = $5 AND direction = 'in' AND method IN ('upi','qr') ${brSql}),
        'customer_dues', (SELECT COALESCE(SUM(outstanding_paise), 0) FROM customers WHERE business_id = $5 AND deleted_at IS NULL),
        'supplier_dues', (SELECT COALESCE(SUM(outstanding_paise), 0) FROM suppliers WHERE business_id = $5 AND deleted_at IS NULL),
        'total_customers', (SELECT COUNT(*) FROM customers WHERE business_id = $5 AND is_walkin = FALSE AND deleted_at IS NULL),
        'total_products', (SELECT COUNT(*) FROM products WHERE business_id = $5 AND deleted_at IS NULL),
        'stock_qty', (SELECT COALESCE(SUM(qty_on_hand), 0) FROM inventory WHERE business_id = $5 AND item_type = 'product' ${brSql}),
        'stock_val', (SELECT COALESCE(SUM(qty_on_hand * avg_cost_paise), 0) FROM inventory WHERE business_id = $5 AND item_type = 'product' ${brSql}),
        'att_present', (SELECT COUNT(*) FROM attendance WHERE business_id = $5 AND attendance_date = $1 AND status IN ('present','half_day')),
        'emp_total', (SELECT COUNT(*) FROM employees WHERE business_id = $5 AND is_active = TRUE),
        'orders', (SELECT json_build_object(
          'pending', COALESCE(SUM(CASE WHEN status NOT IN ('delivered','cancelled','returned') THEN 1 ELSE 0 END), 0),
          'completed', COALESCE(SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END), 0),
          'cancelled', COALESCE(SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END), 0),
          'todays_deliveries', COALESCE(SUM(CASE WHEN delivery_date = $1 AND status NOT IN ('cancelled','delivered','returned') THEN 1 ELSE 0 END), 0),
          'overdue', COALESCE(SUM(CASE WHEN delivery_date < $1 AND status NOT IN ('cancelled','delivered','returned') THEN 1 ELSE 0 END), 0),
          'pending_balance_paise', COALESCE(SUM(CASE WHEN status NOT IN ('cancelled','returned') AND remaining_paise > 0 THEN remaining_paise ELSE 0 END), 0)
        ) FROM print_orders WHERE business_id = $5 ${brSql}),
        'pnl_accounts', COALESCE((SELECT json_agg(row_to_json(r)) FROM (
          SELECT a.code, a.type, COALESCE(SUM(jl.debit_paise), 0) AS dr, COALESCE(SUM(jl.credit_paise), 0) AS cr
          FROM accounts a
          LEFT JOIN journal_lines jl ON jl.account_id = a.id
          LEFT JOIN journal_entries je ON je.id = jl.journal_entry_id AND je.business_id = $5
          WHERE a.business_id = $5
          GROUP BY a.id, a.code, a.type
        ) r), '[]'::json),
        'daily_sales', COALESCE((SELECT json_agg(row_to_json(r)) FROM (
          SELECT (sale_date)::date::text AS d, COALESCE(SUM(grand_total_paise), 0) AS amt
          FROM sales WHERE business_id = $5 AND status = 'completed' AND (sale_date)::date BETWEEN ($3)::date AND ($1)::date ${brSql}
          GROUP BY (sale_date)::date
        ) r), '[]'::json),
        'daily_expenses', COALESCE((SELECT json_agg(row_to_json(r)) FROM (
          SELECT (expense_date)::date::text AS d, COALESCE(SUM(amount_paise), 0) AS amt
          FROM expenses WHERE business_id = $5 AND (expense_date)::date BETWEEN ($3)::date AND ($1)::date ${brSql}
          GROUP BY (expense_date)::date
        ) r), '[]'::json),
        'low_stock', COALESCE((SELECT json_agg(row_to_json(r)) FROM (
          SELECT p.id, p.name, p.unit, p.min_stock, COALESCE(SUM(i.qty_on_hand), 0) AS stock
          FROM products p LEFT JOIN inventory i ON i.item_id = p.id AND i.item_type = 'product' ${brInvSql}
          WHERE p.business_id = $5 AND p.deleted_at IS NULL
          GROUP BY p.id, p.name, p.unit, p.min_stock
          HAVING COALESCE(SUM(i.qty_on_hand), 0) < 5 OR COALESCE(SUM(i.qty_on_hand), 0) <= p.min_stock
          ORDER BY COALESCE(SUM(i.qty_on_hand), 0) ASC LIMIT 8
        ) r), '[]'::json),
        'payment_dist', COALESCE((SELECT json_agg(row_to_json(r)) FROM (
          SELECT method, SUM(amount_paise) AS amt FROM payments WHERE business_id = $5 AND direction = 'in' ${brSql} GROUP BY method
        ) r), '[]'::json),
        'best_sellers', COALESCE((SELECT json_agg(row_to_json(r)) FROM (
          SELECT si.item_name, si.item_type, SUM(si.qty) AS qty, SUM(si.line_total_paise) AS rev_paise
          FROM sale_items si JOIN sales s ON s.id = si.sale_id
          WHERE s.business_id = $5 AND s.status = 'completed' ${brSalesSql}
          GROUP BY si.item_name, si.item_type ORDER BY rev_paise DESC LIMIT 6
        ) r), '[]'::json),
        'recent_bills', COALESCE((SELECT json_agg(row_to_json(r)) FROM (
          SELECT s.id, s.invoice_number, c.name AS customer_name, s.grand_total_paise, s.due_paise, s.payment_status, s.sale_date,
                 (SELECT item_name FROM sale_items WHERE sale_id = s.id LIMIT 1) AS first_item
          FROM sales s JOIN customers c ON c.id = s.customer_id
          WHERE s.business_id = $5 AND s.status = 'completed' ${brSalesSql}
          ORDER BY s.sale_date DESC LIMIT 6
        ) r), '[]'::json),
        'delivery_queue', COALESCE((SELECT json_agg(row_to_json(r)) FROM (
          SELECT po.id, po.order_number, c.name AS customer_name, po.service_type, po.status, po.priority, po.delivery_date
          FROM print_orders po JOIN customers c ON c.id = po.customer_id
          WHERE po.business_id = $5 AND po.status NOT IN ('delivered','cancelled','returned') ${brPoSql}
          ORDER BY po.delivery_date ASC LIMIT 6
        ) r), '[]'::json),
        'due_promises', COALESCE((SELECT json_agg(row_to_json(r)) FROM (
          SELECT id, customer_code, name, mobile, outstanding_paise, due_date::text AS due_date
          FROM customers
          WHERE business_id = $5 AND deleted_at IS NULL AND outstanding_paise > 0 AND due_date IS NOT NULL
          ORDER BY due_date ASC, outstanding_paise DESC LIMIT 12
        ) r), '[]'::json)
      ) AS payload`,
      params
    );

    const p = rows[0].payload;
    const byCode = new Map<string, { dr: number; cr: number; bal: number }>();
    for (const a of p.pnl_accounts) {
      const dr = Number(a.dr || 0);
      const cr = Number(a.cr || 0);
      const bal = a.type === 'asset' || a.type === 'expense' ? dr - cr : cr - dr;
      byCode.set(a.code, { dr, cr, bal });
    }
    const grossSales = byCode.get('4000')?.bal ?? 0;
    const srRow = byCode.get('4010');
    const salesReturns = srRow ? srRow.dr - srRow.cr : 0;
    const netSales = grossSales - salesReturns;
    const otherIncome = byCode.get('4020')?.bal ?? 0;
    const cogs = byCode.get('5000')?.bal ?? 0;
    const grossProfitPaise = netSales - cogs;
    const opEx = (byCode.get('5100')?.bal ?? 0) + (byCode.get('5200')?.bal ?? 0);
    const netProfitPaise = grossProfitPaise + otherIncome - opEx;

    const salesByDay = new Map<string, number>();
    for (const r of p.daily_sales) salesByDay.set(String(r.d).slice(0, 10), Number(r.amt || 0));
    const expensesByDay = new Map<string, number>();
    for (const r of p.daily_expenses) expensesByDay.set(String(r.d).slice(0, 10), Number(r.amt || 0));

    const dailyTrend: Array<{ date: string; label: string; sales: number; expenses: number }> = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(dt);
      d.setDate(d.getDate() - i);
      const dStr = iso(d);
      dailyTrend.push({
        date: dStr,
        label: `${dStr.slice(8, 10)}/${dStr.slice(5, 7)}`,
        sales: Math.round((salesByDay.get(dStr) || 0) / 100),
        expenses: Math.round((expensesByDay.get(dStr) || 0) / 100),
      });
    }

    return NextResponse.json(
      {
        range: { key: range, fromDate, toDate },
        kpis: {
          todaySalesPaise: Number(p.today_sales || 0),
          yesterdaySalesPaise: Number(p.yesterday_sales || 0),
          weeklySalesPaise: Number(p.weekly_sales || 0),
          monthlySalesPaise: Number(p.monthly_sales || 0),
          totalRevenuePaise: Number(p.total_revenue || 0),
          grossProfitPaise,
          netProfitPaise,
          totalExpensesPaise: Number(p.total_expenses || 0),
          totalPurchasesPaise: Number(p.total_purchases || 0),
          cashBalancePaise: Number(p.cash_balance || 0),
          bankBalancePaise: Number(p.bank_balance || 0),
          upiCollectionPaise: Number(p.upi_collection || 0),
          customerDuesPaise: Number(p.customer_dues || 0),
          supplierDuesPaise: Number(p.supplier_dues || 0),
          totalCustomers: Number(p.total_customers || 0),
          totalProducts: Number(p.total_products || 0),
          availableStock: Number(p.stock_qty || 0),
          stockValuePaise: Number(p.stock_val || 0),
          pendingOrders: Number(p.orders?.pending || 0),
          completedOrders: Number(p.orders?.completed || 0),
          todaysDeliveries: Number(p.orders?.todays_deliveries || 0),
          overdueOrders: Number(p.orders?.overdue || 0),
          pendingBalancePaise: Number(p.orders?.pending_balance_paise || 0),
          cancelledOrders: Number(p.orders?.cancelled || 0),
          lowStockCount: p.low_stock.length,
          attendancePresent: Number(p.att_present || 0),
          attendanceTotal: Number(p.emp_total || 0),
        },
        charts: {
          dailyTrend,
          paymentDist: p.payment_dist.map((x) => ({ name: x.method.replace('_', ' ').toUpperCase(), value: Math.round(Number(x.amt) / 100) })),
          branchPerf: [],
          bestSellers: p.best_sellers.map((x) => ({ name: x.item_name.slice(0, 22), type: x.item_type, qty: Number(x.qty), revenue: Math.round(Number(x.rev_paise) / 100) })),
        },
        lowStockRows: p.low_stock,
        recentBills: p.recent_bills,
        deliveryQueue: p.delivery_queue,
        duePromises: p.due_promises || [],
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  }

  const dateKey = (val: unknown): string => {
    if (val instanceof Date) {
      const y = val.getFullYear();
      const m = String(val.getMonth() + 1).padStart(2, '0');
      const d = String(val.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
    return String(val || '').slice(0, 10);
  };

  // Single parallel batch — replaces 38+ sequential DB round trips
  const [
    salesAgg,
    totalExpensesRow,
    totalPurchasesRow,
    pnl,
    cashBalanceRow,
    bankBalanceRow,
    upiCollectionRow,
    customerDuesRow,
    supplierDuesRow,
    totalCustomersRow,
    totalProductsRow,
    stockAggRow,
    lowStockRows,
    orderCountsRow,
    attPresentRow,
    empTotalRow,
    dailySalesRows,
    dailyExpenseRows,
    paymentDist,
    bestSellers,
    recentBills,
    deliveryQueue,
    duePromises,
  ] = await Promise.all([
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN date(sale_date) = date(?) THEN grand_total_paise ELSE 0 END), 0) AS today_sales,
           COALESCE(SUM(CASE WHEN date(sale_date) = date(?) THEN grand_total_paise ELSE 0 END), 0) AS yesterday_sales,
           COALESCE(SUM(CASE WHEN date(sale_date) BETWEEN date(?) AND date(?) THEN grand_total_paise ELSE 0 END), 0) AS weekly_sales,
           COALESCE(SUM(CASE WHEN date(sale_date) BETWEEN date(?) AND date(?) THEN grand_total_paise ELSE 0 END), 0) AS monthly_sales,
           COALESCE(SUM(grand_total_paise), 0) AS total_revenue
         FROM sales
         WHERE business_id = ? AND status = 'completed' ${brCond}`
      )
      .get<{
        today_sales: number;
        yesterday_sales: number;
        weekly_sales: number;
        monthly_sales: number;
        total_revenue: number;
      }>(today, yesterday, wStartStr, today, mStart, today, bizId, ...brArgs),
    db
      .prepare(`SELECT COALESCE(SUM(amount_paise), 0) AS t FROM expenses WHERE business_id = ? ${brCond}`)
      .get<{ t: number }>(bizId, ...brArgs),
    db
      .prepare(`SELECT COALESCE(SUM(total_paise), 0) AS t FROM purchases WHERE business_id = ? ${brCond}`)
      .get<{ t: number }>(bizId, ...brArgs),
    getProfitAndLoss(db, bizId),
    db
      .prepare(
        `SELECT COALESCE(SUM(jl.debit_paise - jl.credit_paise), 0) AS t
         FROM journal_lines jl JOIN accounts a ON a.id = jl.account_id
         WHERE a.business_id = ? AND a.code = '1000'`
      )
      .get<{ t: number }>(bizId),
    db
      .prepare(`SELECT COALESCE(SUM(current_balance_paise), 0) AS t FROM bank_accounts WHERE business_id = ? AND is_active = 1`)
      .get<{ t: number }>(bizId),
    db
      .prepare(`SELECT COALESCE(SUM(amount_paise), 0) AS t FROM payments WHERE business_id = ? AND direction = 'in' AND method IN ('upi','qr') ${brCond}`)
      .get<{ t: number }>(bizId, ...brArgs),
    db
      .prepare(`SELECT COALESCE(SUM(outstanding_paise), 0) AS t FROM customers WHERE business_id = ? AND deleted_at IS NULL`)
      .get<{ t: number }>(bizId),
    db
      .prepare(`SELECT COALESCE(SUM(outstanding_paise), 0) AS t FROM suppliers WHERE business_id = ? AND deleted_at IS NULL`)
      .get<{ t: number }>(bizId),
    db
      .prepare(`SELECT COUNT(*) AS c FROM customers WHERE business_id = ? AND is_walkin = 0 AND deleted_at IS NULL`)
      .get<{ c: number }>(bizId),
    db
      .prepare(`SELECT COUNT(*) AS c FROM products WHERE business_id = ? AND deleted_at IS NULL`)
      .get<{ c: number }>(bizId),
    db
      .prepare(
        `SELECT COALESCE(SUM(qty_on_hand), 0) AS qty, COALESCE(SUM(qty_on_hand * avg_cost_paise), 0) AS val
         FROM inventory WHERE business_id = ? AND item_type = 'product' ${brCond}`
      )
      .get<{ qty: number; val: number }>(bizId, ...brArgs),
    db
      .prepare(
        `SELECT p.id, p.name, p.unit, p.min_stock, COALESCE(SUM(i.qty_on_hand), 0) AS stock
         FROM products p LEFT JOIN inventory i ON i.item_id = p.id AND i.item_type = 'product' ${branchId ? 'AND i.branch_id = ?' : ''}
         WHERE p.business_id = ? AND p.deleted_at IS NULL
         GROUP BY p.id, p.name, p.unit, p.min_stock
         HAVING COALESCE(SUM(i.qty_on_hand), 0) <= p.min_stock
         ORDER BY COALESCE(SUM(i.qty_on_hand), 0) ASC LIMIT 8`
      )
      .all<{ id: string; name: string; unit: string; min_stock: number; stock: number }>(
        ...(branchId ? [branchId, bizId] : [bizId])
      ),
    db
      .prepare(
        `SELECT
           SUM(CASE WHEN status NOT IN ('delivered','cancelled','returned') THEN 1 ELSE 0 END) AS pending,
           SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) AS completed,
           SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled,
           SUM(CASE WHEN delivery_date = ? AND status NOT IN ('cancelled','delivered','returned') THEN 1 ELSE 0 END) AS todays_deliveries,
           SUM(CASE WHEN delivery_date < ? AND status NOT IN ('cancelled','delivered','returned') THEN 1 ELSE 0 END) AS overdue,
           SUM(CASE WHEN status NOT IN ('cancelled','returned') AND remaining_paise > 0 THEN remaining_paise ELSE 0 END) AS pending_balance_paise
         FROM print_orders WHERE business_id = ? ${brCond}`
      )
      .get<{
        pending: number;
        completed: number;
        cancelled: number;
        todays_deliveries: number;
        overdue: number;
        pending_balance_paise: number;
      }>(today, today, bizId, ...brArgs),
    db
      .prepare(`SELECT COUNT(*) AS c FROM attendance WHERE business_id = ? AND attendance_date = ? AND status IN ('present','half_day')`)
      .get<{ c: number }>(bizId, today),
    db
      .prepare(`SELECT COUNT(*) AS c FROM employees WHERE business_id = ? AND is_active = 1`)
      .get<{ c: number }>(bizId),
    db
      .prepare(
        `SELECT date(sale_date) AS d, COALESCE(SUM(grand_total_paise), 0) AS t
         FROM sales
         WHERE business_id = ? AND status = 'completed' AND date(sale_date) BETWEEN date(?) AND date(?) ${brCond}
         GROUP BY date(sale_date)`
      )
      .all<{ d: unknown; t: number }>(bizId, wStartStr, today, ...brArgs),
    db
      .prepare(
        `SELECT date(expense_date) AS d, COALESCE(SUM(amount_paise), 0) AS t
         FROM expenses
         WHERE business_id = ? AND date(expense_date) BETWEEN date(?) AND date(?) ${brCond}
         GROUP BY date(expense_date)`
      )
      .all<{ d: unknown; t: number }>(bizId, wStartStr, today, ...brArgs),
    db
      .prepare(`SELECT method, SUM(amount_paise) AS amt FROM payments WHERE business_id = ? AND direction = 'in' ${brCond} GROUP BY method`)
      .all<{ method: string; amt: number }>(bizId, ...brArgs),
    db
      .prepare(
        `SELECT si.item_name, si.item_type, SUM(si.qty) AS qty, SUM(si.line_total_paise) AS rev_paise
         FROM sale_items si JOIN sales s ON s.id = si.sale_id
         WHERE s.business_id = ? AND s.status = 'completed' ${branchId ? 'AND s.branch_id = ?' : ''}
         GROUP BY si.item_name, si.item_type ORDER BY rev_paise DESC LIMIT 6`
      )
      .all<{ item_name: string; item_type: string; qty: number; rev_paise: number }>(
        ...(branchId ? [bizId, branchId] : [bizId])
      ),
    db
      .prepare(
        `SELECT s.id, s.invoice_number, c.name AS customer_name, s.grand_total_paise, s.due_paise, s.payment_status, s.sale_date,
                (SELECT item_name FROM sale_items WHERE sale_id = s.id LIMIT 1) AS first_item
         FROM sales s JOIN customers c ON c.id = s.customer_id
         WHERE s.business_id = ? AND s.status = 'completed' ${branchId ? 'AND s.branch_id = ?' : ''}
         ORDER BY s.sale_date DESC LIMIT 6`
      )
      .all(...(branchId ? [bizId, branchId] : [bizId])),
    db
      .prepare(
        `SELECT po.id, po.order_number, c.name AS customer_name, po.service_type, po.status, po.priority, po.delivery_date
         FROM print_orders po JOIN customers c ON c.id = po.customer_id
         WHERE po.business_id = ? AND po.status NOT IN ('delivered','cancelled','returned') ${branchId ? 'AND po.branch_id = ?' : ''}
         ORDER BY po.delivery_date ASC LIMIT 6`
      )
      .all(...(branchId ? [bizId, branchId] : [bizId])),
    db
      .prepare(
        `SELECT id, customer_code, name, mobile, outstanding_paise, due_date
         FROM customers
         WHERE business_id = ? AND deleted_at IS NULL AND outstanding_paise > 0 AND due_date IS NOT NULL
         ORDER BY due_date ASC, outstanding_paise DESC LIMIT 12`
      )
      .all(bizId),
  ]);

  const salesByDay = new Map<string, number>();
  for (const r of dailySalesRows) salesByDay.set(dateKey(r.d), Number(r.t || 0));
  const expensesByDay = new Map<string, number>();
  for (const r of dailyExpenseRows) expensesByDay.set(dateKey(r.d), Number(r.t || 0));

  const dailyTrend: Array<{ date: string; label: string; sales: number; expenses: number }> = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(dt);
    d.setDate(d.getDate() - i);
    const dStr = iso(d);
    dailyTrend.push({
      date: dStr,
      label: `${dStr.slice(8, 10)}/${dStr.slice(5, 7)}`,
      sales: Math.round((salesByDay.get(dStr) || 0) / 100),
      expenses: Math.round((expensesByDay.get(dStr) || 0) / 100),
    });
  }

  const todaySales = Number(salesAgg?.today_sales || 0);
  const yesterdaySales = Number(salesAgg?.yesterday_sales || 0);
  const weeklySales = Number(salesAgg?.weekly_sales || 0);
  const monthlySales = Number(salesAgg?.monthly_sales || 0);
  const totalRevenue = Number(salesAgg?.total_revenue || 0);
  const totalExpenses = Number(totalExpensesRow?.t || 0);
  const totalPurchases = Number(totalPurchasesRow?.t || 0);
  const cashBalance = Number(cashBalanceRow?.t || 0);
  const bankBalance = Number(bankBalanceRow?.t || 0);
  const upiCollection = Number(upiCollectionRow?.t || 0);
  const customerDues = Number(customerDuesRow?.t || 0);
  const supplierDues = Number(supplierDuesRow?.t || 0);
  const totalCustomers = Number(totalCustomersRow?.c || 0);
  const totalProducts = Number(totalProductsRow?.c || 0);
  const stockAgg = stockAggRow || { qty: 0, val: 0 };
  const orderCounts = orderCountsRow || {
    pending: 0,
    completed: 0,
    cancelled: 0,
    todays_deliveries: 0,
    overdue: 0,
    pending_balance_paise: 0,
  };
  const attPresent = Number(attPresentRow?.c || 0);
  const empTotal = Number(empTotalRow?.c || 0);

  return NextResponse.json({
    range: { key: range, fromDate, toDate },
    kpis: {
      todaySalesPaise: todaySales,
      yesterdaySalesPaise: yesterdaySales,
      weeklySalesPaise: weeklySales,
      monthlySalesPaise: monthlySales,
      totalRevenuePaise: totalRevenue,
      grossProfitPaise: pnl.grossProfitPaise,
      netProfitPaise: pnl.netProfitPaise,
      totalExpensesPaise: totalExpenses,
      totalPurchasesPaise: totalPurchases,
      cashBalancePaise: cashBalance,
      bankBalancePaise: bankBalance,
      upiCollectionPaise: upiCollection,
      customerDuesPaise: customerDues,
      supplierDuesPaise: supplierDues,
      totalCustomers,
      totalProducts,
      availableStock: Number(stockAgg.qty),
      stockValuePaise: Number(stockAgg.val),
      pendingOrders: Number(orderCounts.pending || 0),
      completedOrders: Number(orderCounts.completed || 0),
      todaysDeliveries: Number(orderCounts.todays_deliveries || 0),
      overdueOrders: Number(orderCounts.overdue || 0),
      pendingBalancePaise: Number(orderCounts.pending_balance_paise || 0),
      cancelledOrders: Number(orderCounts.cancelled || 0),
      lowStockCount: lowStockRows.length,
      attendancePresent: attPresent,
      attendanceTotal: empTotal,
    },
    charts: {
      dailyTrend,
      paymentDist: paymentDist.map((p) => ({ name: p.method.replace('_', ' ').toUpperCase(), value: Math.round(Number(p.amt) / 100) })),
      branchPerf: [],
      bestSellers: bestSellers.map((x) => ({ name: x.item_name.slice(0, 22), type: x.item_type, qty: Number(x.qty), revenue: Math.round(Number(x.rev_paise) / 100) })),
    },
    lowStockRows,
    recentBills,
    deliveryQueue,
    duePromises,
  });
}
