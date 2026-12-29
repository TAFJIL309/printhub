import crypto from 'node:crypto';
import type { AsyncDb } from './db/adapter';
import { formatINR, todayISOIST } from './format';
import { nextTableCode } from './db/sequences';
import { logAudit } from './db/transactions';
import { parseOrderItemsFromRecord } from './print-order-items';

export type AutopilotSeverity = 'red' | 'amber' | 'blue' | 'green';

export type AutopilotCategory =
  | 'unbilled_ready'
  | 'overdue_order'
  | 'udhaar_collection'
  | 'margin_guard'
  | 'low_stock'
  | 'dead_stock'
  | 'cash_guard';

export type AutopilotActionType =
  | 'convert_to_bill'
  | 'advance_order_status'
  | 'whatsapp_reminder'
  | 'create_auto_po'
  | 'fix_product_margin'
  | 'open_link';

export interface AutopilotActionItem {
  id: string;
  label: string;
  detail: string;
  amountLabel?: string;
  actionType: AutopilotActionType;
  actionLabel: string;
  orderId?: string;
  nextStatus?: string;
  customerId?: string;
  productId?: string;
  targetMarginPct?: number;
  href?: string;
  whatsappUrl?: string;
}

export interface AutopilotBatchAction {
  actionType: 'batch_advance_overdue' | 'create_auto_po';
  label: string;
}

export interface AutopilotDecision {
  id: string;
  category: AutopilotCategory;
  severity: AutopilotSeverity;
  title: string;
  summary: string;
  recommendation: string;
  count: number;
  impactPaise?: number;
  batchAction?: AutopilotBatchAction;
  items: AutopilotActionItem[];
}

export interface AutopilotMetrics {
  revenueAtRiskPaise: number;
  pendingUdhaarPaise: number;
  deadStockCapitalPaise: number;
  reorderEstPaise: number;
  marginAlertCount: number;
  todayCashNetPaise: number;
}

export interface AutopilotReport {
  generatedAt: string;
  score: number;
  headline: string;
  metrics: AutopilotMetrics;
  decisions: AutopilotDecision[];
}

function buildWhatsappUrl(mobile: string | null | undefined, message: string): string | undefined {
  const digits = String(mobile || '').replace(/\D/g, '').slice(-10);
  if (digits.length !== 10) return undefined;
  return `https://wa.me/91${digits}?text=${encodeURIComponent(message)}`;
}

function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const dt = new Date(`${isoDate}T12:00:00+05:30`);
  dt.setDate(dt.getDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

export async function analyzeShopAutopilot(
  db: AsyncDb,
  businessId: string,
  shopName = 'PRINT HUB'
): Promise<AutopilotReport> {
  const today = todayISOIST();
  const cutoff30 = shiftIsoDate(today, -30);

  const [
    ordersRows,
    dueCustomers,
    servicesRows,
    productsWithStock,
    rawMaterialsLow,
    recentSoldRows,
    todayCashIn,
    todayCashExp,
    todayCashPur,
    todayClosing,
  ] = await Promise.all([
    db
      .prepare(
        `SELECT po.*, c.name AS customer_name, c.mobile AS customer_mobile
         FROM print_orders po
         JOIN customers c ON c.id = po.customer_id
         WHERE po.business_id = ? AND po.status NOT IN ('cancelled', 'returned')
         ORDER BY po.created_at DESC
         LIMIT 80`
      )
      .all<Record<string, unknown>>(businessId),
    db
      .prepare(
        `SELECT id, customer_code, name, mobile, outstanding_paise, credit_limit_paise, due_date
         FROM customers
         WHERE business_id = ? AND deleted_at IS NULL AND outstanding_paise > 0
         ORDER BY
           CASE WHEN due_date IS NOT NULL AND date(due_date) <= date(?) THEN 0 ELSE 1 END ASC,
           CASE WHEN due_date IS NOT NULL THEN 0 ELSE 1 END ASC,
           due_date ASC,
           outstanding_paise DESC
         LIMIT 10`
      )
      .all<{
        id: string;
        customer_code: string;
        name: string;
        mobile: string | null;
        outstanding_paise: number;
        credit_limit_paise: number;
        due_date: string | null;
      }>(businessId, today),
    db
      .prepare(
        `SELECT id, name, selling_price_paise, cost_price_paise
         FROM services
         WHERE business_id = ? AND is_active = 1`
      )
      .all<{ id: string; name: string; selling_price_paise: number; cost_price_paise: number }>(businessId),
    db
      .prepare(
        `SELECT p.id, p.name, p.unit, p.min_stock, p.max_stock,
                p.cost_price_paise, p.purchase_price_paise, p.selling_price_paise, p.supplier_id,
                COALESCE(SUM(i.qty_on_hand), 0) AS stock
         FROM products p
         LEFT JOIN inventory i ON i.item_id = p.id AND i.item_type = 'product'
         WHERE p.business_id = ? AND p.deleted_at IS NULL AND p.is_active = 1
         GROUP BY p.id, p.name, p.unit, p.min_stock, p.max_stock,
                  p.cost_price_paise, p.purchase_price_paise, p.selling_price_paise, p.supplier_id`
      )
      .all<{
        id: string;
        name: string;
        unit: string;
        min_stock: number;
        max_stock: number;
        cost_price_paise: number;
        purchase_price_paise: number;
        selling_price_paise: number;
        supplier_id: string | null;
        stock: number;
      }>(businessId),
    db
      .prepare(
        `SELECT id, name, unit, current_qty, min_qty, cost_per_unit_paise, supplier_id
         FROM raw_materials
         WHERE business_id = ? AND is_active = 1 AND current_qty <= min_qty
         ORDER BY current_qty ASC
         LIMIT 5`
      )
      .all<{
        id: string;
        name: string;
        unit: string;
        current_qty: number;
        min_qty: number;
        cost_per_unit_paise: number;
        supplier_id: string | null;
      }>(businessId),
    db
      .prepare(
        `SELECT DISTINCT si.item_id
         FROM sale_items si
         JOIN sales s ON s.id = si.sale_id
         WHERE s.business_id = ? AND s.status = 'completed'
           AND si.item_type = 'product' AND si.item_id IS NOT NULL
           AND date(s.sale_date) >= date(?)`
      )
      .all<{ item_id: string }>(businessId, cutoff30),
    db
      .prepare(
        `SELECT COALESCE(SUM(amount_paise), 0) AS t FROM payments
         WHERE business_id = ? AND direction = 'in' AND method = 'cash' AND date(payment_date) = date(?)`
      )
      .get<{ t: number }>(businessId, today),
    db
      .prepare(
        `SELECT COALESCE(SUM(amount_paise), 0) AS t FROM expenses
         WHERE business_id = ? AND payment_mode = 'cash' AND date(expense_date) = date(?)`
      )
      .get<{ t: number }>(businessId, today),
    db
      .prepare(
        `SELECT COALESCE(SUM(paid_paise), 0) AS t FROM purchases
         WHERE business_id = ? AND payment_mode = 'cash' AND date(purchase_date) = date(?)`
      )
      .get<{ t: number }>(businessId, today),
    db
      .prepare(
        `SELECT id, status, variance_paise FROM cash_closings
         WHERE business_id = ? AND date(closing_date) = date(?) LIMIT 1`
      )
      .get<{ id: string; status: string; variance_paise: number }>(businessId, today),
  ]);

  const decisions: AutopilotDecision[] = [];

  // 1. Unbilled Ready / Delivered Print Orders (Revenue Leakage Prevention)
  const unbilledReady = ordersRows.filter(
    (o) =>
      !o.sale_id &&
      ['quality_check', 'ready', 'out_for_delivery', 'delivered'].includes(String(o.status || ''))
  );
  const totalUnbilledPaise = unbilledReady.reduce(
    (sum, o) => sum + Number(o.order_amount_paise || 0),
    0
  );
  if (unbilledReady.length > 0) {
    decisions.push({
      id: 'unbilled-ready',
      category: 'unbilled_ready',
      severity: 'red',
      title: `${unbilledReady.length} Ready/Delivered Order${unbilledReady.length === 1 ? '' : 's'} Unbilled`,
      summary: `${formatINR(totalUnbilledPaise)} ka kaam complete/ready ho chuka hai par abhi Invoice generate nahi hua.`,
      recommendation: 'Auto-Decision: Turant Invoice banayein taaki revenue aur Udhaar Khata me entry miss na ho.',
      count: unbilledReady.length,
      impactPaise: totalUnbilledPaise,
      items: unbilledReady.slice(0, 4).map((o) => ({
        id: String(o.id),
        label: `${String(o.order_number)} · ${String(o.customer_name || '')}`,
        detail: `${String(o.service_type || '')} (${String(o.status || '').replace(/_/g, ' ')})`,
        amountLabel: formatINR(Number(o.order_amount_paise || 0)),
        actionType: 'convert_to_bill',
        actionLabel: 'Convert → Bill',
        orderId: String(o.id),
        href: `/orders?convert=${encodeURIComponent(String(o.id))}`,
      })),
    });
  }

  // 2. Overdue Delivery Orders with 1-Click Stage Advance & Batch Advance
  const overdueOrders = ordersRows.filter((o) => {
    const st = String(o.status || '');
    const dDate = o.delivery_date ? String(o.delivery_date).slice(0, 10) : '';
    return !['delivered', 'cancelled', 'returned'].includes(st) && Boolean(dDate) && dDate < today;
  });
  if (overdueOrders.length > 0) {
    const items: AutopilotActionItem[] = overdueOrders.slice(0, 4).map((o) => {
      const st = String(o.status || '');
      const earlyStage = ['new_order', 'design_pending', 'designing', 'waiting_approval'].includes(st);
      const midStage = ['printing', 'finishing', 'quality_check'].includes(st);
      const nextStatus = earlyStage ? 'printing' : midStage ? 'ready' : 'delivered';
      const actionLabel = earlyStage
        ? 'Move to Printing'
        : midStage
        ? 'Mark Ready'
        : !o.sale_id
        ? 'Convert → Bill'
        : 'Mark Delivered';
      return {
        id: String(o.id),
        label: `${String(o.order_number)} · ${String(o.customer_name || '')}`,
        detail: `Due ${String(o.delivery_date || '').slice(0, 10)} · Abhi ${st.replace(/_/g, ' ')}`,
        amountLabel:
          Number(o.remaining_paise || 0) > 0
            ? `Bal ${formatINR(Number(o.remaining_paise))}`
            : formatINR(Number(o.order_amount_paise || 0)),
        actionType: nextStatus === 'delivered' && !o.sale_id ? 'convert_to_bill' : 'advance_order_status',
        actionLabel,
        orderId: String(o.id),
        nextStatus,
        href: `/orders?convert=${encodeURIComponent(String(o.id))}`,
      };
    });

    decisions.push({
      id: 'overdue-orders',
      category: 'overdue_order',
      severity: 'amber',
      title: `${overdueOrders.length} Overdue Order${overdueOrders.length === 1 ? '' : 's'} — Fast Action Needed`,
      summary: 'In orders ki delivery date nikal chuki hai; stage aage badhayein ya ready mark karein.',
      recommendation: 'Auto-Decision: Ek saath sabhi stuck jobs ko agle stage par move karein.',
      count: overdueOrders.length,
      batchAction: {
        actionType: 'batch_advance_overdue',
        label: `Advance All (${overdueOrders.length})`,
      },
      items,
    });
  }

  // 3. Pending Customer Udhaar & Credit Limit Guard
  const totalDuePaise = dueCustomers.reduce((sum, c) => sum + Number(c.outstanding_paise || 0), 0);
  if (dueCustomers.length > 0) {
    const overLimitCount = dueCustomers.filter(
      (c) => Number(c.credit_limit_paise || 0) > 0 && Number(c.outstanding_paise) >= Number(c.credit_limit_paise)
    ).length;
    decisions.push({
      id: 'udhaar-collection',
      category: 'udhaar_collection',
      severity: overLimitCount > 0 ? 'red' : 'blue',
      title: `Udhaar Follow-Up: ${formatINR(totalDuePaise)} Pending (${dueCustomers.length} Accounts${overLimitCount > 0 ? ` · ${overLimitCount} Over Limit` : ''})`,
      summary:
        overLimitCount > 0
          ? `${overLimitCount} customer credit limit cross kar chuke hain — agla bill Cash/UPI par rakhein aur reminder bhejein.`
          : 'Sabse zyada baki rakhne wale customers ke liye WhatsApp payment reminder ready hai.',
      recommendation: 'Auto-Decision: Top baki customers ko payment reminder bhejein.',
      count: dueCustomers.length,
      impactPaise: totalDuePaise,
      items: dueCustomers.slice(0, 4).map((c) => {
        const dueNum = Number(c.outstanding_paise || 0);
        const limitNum = Number(c.credit_limit_paise || 0);
        const dueStr = formatINR(dueNum);
        const pDate = c.due_date ? String(c.due_date).slice(0, 10) : '';
        const promiseTag = pDate
          ? pDate === today
            ? ' · 📅 Aaj Lena Hai!'
            : pDate < today
            ? ` · 📅 Overdue (${pDate})`
            : ` · Due ${pDate}`
          : '';
        const overLimit = limitNum > 0 && dueNum >= limitNum;
        const nearLimit = !overLimit && limitNum > 0 && dueNum >= limitNum * 0.85;
        const limitTag = overLimit
          ? ` ⚠️ Limit ${formatINR(limitNum)} Crossed`
          : nearLimit
          ? ` (85%+ of ${formatINR(limitNum)} limit)`
          : '';
        const waMsg = `Namaste ${c.name} ji, ${shopName} se polite reminder hai: aapka ${dueStr} balance baki hai${pDate ? ` (due date: ${pDate})` : ''}. Kripya suvidha anusar payment clear karne ki kripa karein. Dhanyavaad!`;
        const waUrl = buildWhatsappUrl(c.mobile, waMsg);
        return {
          id: c.id,
          label: `${c.customer_code} · ${c.name}${limitTag}`,
          detail: `${c.mobile ? `Mob: ${c.mobile}` : 'No mobile'}${promiseTag}`,
          amountLabel: `${dueStr} Due`,
          actionType: waUrl ? 'whatsapp_reminder' : 'open_link',
          actionLabel: waUrl ? 'WhatsApp Reminder' : 'Receive Payment',
          customerId: c.id,
          whatsappUrl: waUrl,
          href: `/payments/receive?customerId=${encodeURIComponent(c.id)}`,
        };
      }),
    });
  }

  // 4. Print Margin Guard + Underpriced Retail Products (1-Click +20% Fix!)
  const svcById = new Map(servicesRows.map((s) => [s.id, s]));
  const svcByName = new Map(servicesRows.map((s) => [s.name.toLowerCase().trim(), s]));
  const marginAlerts: AutopilotActionItem[] = [];

  for (const p of productsWithStock) {
    const costP = Number(p.cost_price_paise || p.purchase_price_paise || 0);
    const sellP = Number(p.selling_price_paise || 0);
    if (costP > 0 && sellP < Math.round(costP * 1.08)) {
      const targetSell = Math.round(costP * 1.2);
      marginAlerts.push({
        id: `prod-margin-${p.id}`,
        label: `Product: ${p.name}`,
        detail:
          sellP <= costP
            ? `Selling ${formatINR(sellP)} cost (${formatINR(costP)}) se kam/barabar hai — +20% (${formatINR(targetSell)}) karein`
            : `Margin 8% se kam (${formatINR(sellP)} vs cost ${formatINR(costP)})`,
        amountLabel: `${formatINR(sellP)} → ${formatINR(targetSell)}`,
        actionType: 'fix_product_margin',
        actionLabel: 'Fix +20%',
        productId: p.id,
        targetMarginPct: 20,
      });
    }
    if (marginAlerts.length >= 3) break;
  }

  for (const o of ordersRows.slice(0, 25)) {
    if (marginAlerts.length >= 4) break;
    const parsedItems = parseOrderItemsFromRecord(o);
    for (let idx = 0; idx < parsedItems.length; idx++) {
      const it = parsedItems[idx];
      if (!it.ratePerUnit || it.ratePerUnit <= 0) continue;
      const matched =
        (it.serviceId ? svcById.get(String(it.serviceId)) : undefined) ||
        svcByName.get(it.serviceType.toLowerCase().trim());
      if (!matched) continue;
      const dbSellRupees = Number(matched.selling_price_paise || 0) / 100;
      const dbCostRupees = Number(matched.cost_price_paise || 0) / 100;
      if (dbCostRupees > 0 && it.ratePerUnit < dbCostRupees) {
        marginAlerts.push({
          id: `${String(o.id)}-${idx}`,
          label: `${String(o.order_number)} · ${it.serviceType}`,
          detail: `Rate ₹${it.ratePerUnit} cost (₹${dbCostRupees}) se kam hai — nuksan ho sakta hai`,
          amountLabel: `Rate ₹${it.ratePerUnit}`,
          actionType: 'open_link',
          actionLabel: 'Review Rate',
          href: `/orders`,
        });
      } else if (dbSellRupees > 0 && it.ratePerUnit < dbSellRupees * 0.8) {
        marginAlerts.push({
          id: `${String(o.id)}-${idx}`,
          label: `${String(o.order_number)} · ${it.serviceType}`,
          detail: `Rate ₹${it.ratePerUnit} DB standard rate ₹${dbSellRupees} se >20% kam hai`,
          amountLabel: `DB ₹${dbSellRupees}`,
          actionType: 'open_link',
          actionLabel: 'Check Order',
          href: `/orders`,
        });
      }
      if (marginAlerts.length >= 4) break;
    }
  }

  if (marginAlerts.length > 0) {
    decisions.push({
      id: 'margin-guard',
      category: 'margin_guard',
      severity: 'amber',
      title: `Margin & Loss Guard: ${marginAlerts.length} Pricing Alert`,
      summary: 'Cost se kam ya 8% se kam margin wale items detect hue — 1 click me +20% standard margin apply karein.',
      recommendation: 'Auto-Decision: Underpriced products ko 1 click me profitable rate par set karein.',
      count: marginAlerts.length,
      items: marginAlerts,
    });
  }

  // 5. Low Stock Products & Raw Materials -> 1-Click Auto-Create PO
  const lowProducts = productsWithStock
    .filter((p) => Number(p.stock) <= Number(p.min_stock))
    .sort((a, b) => Number(a.stock) - Number(b.stock));

  let reorderEstPaise = 0;
  const reorderItems: AutopilotActionItem[] = [];

  for (const p of lowProducts.slice(0, 4)) {
    const suggestedQty = Math.max(1, Number(p.max_stock || 20) - Math.max(0, Number(p.stock || 0)));
    const unitCost = Number(p.cost_price_paise || p.purchase_price_paise || 0);
    reorderEstPaise += Math.round(suggestedQty * unitCost);
    reorderItems.push({
      id: p.id,
      label: p.name,
      detail: `Stock: ${p.stock} ${p.unit} (Min: ${p.min_stock})`,
      amountLabel: `Order +${suggestedQty}`,
      actionType: 'create_auto_po',
      actionLabel: 'Auto PO',
      productId: p.id,
      href: `/purchases/orders`,
    });
  }

  for (const rm of rawMaterialsLow) {
    if (reorderItems.length >= 5) break;
    const qtyNeed = Math.max(5, Math.ceil(Number(rm.min_qty || 10) * 2 - Number(rm.current_qty || 0)));
    reorderEstPaise += Math.round(qtyNeed * Number(rm.cost_per_unit_paise || 0));
    reorderItems.push({
      id: `rm-${rm.id}`,
      label: `Material: ${rm.name}`,
      detail: `Left: ${rm.current_qty} ${rm.unit} (Min: ${rm.min_qty})`,
      amountLabel: `Order +${qtyNeed}`,
      actionType: 'open_link',
      actionLabel: 'Purchase Orders',
      href: `/purchases/orders`,
    });
  }

  const totalLowCount = lowProducts.length + rawMaterialsLow.length;
  if (totalLowCount > 0) {
    decisions.push({
      id: 'low-stock',
      category: 'low_stock',
      severity: 'amber',
      title: `Auto-Reorder: ${totalLowCount} Low Stock Item${totalLowCount === 1 ? '' : 's'}`,
      summary: `${lowProducts.length} product + ${rawMaterialsLow.length} raw material low hain (${formatINR(reorderEstPaise)} est. restock).`,
      recommendation: 'Auto-Decision: 1 click me supplier ke naam Draft Purchase Order (PO) generate karein.',
      count: totalLowCount,
      impactPaise: reorderEstPaise,
      batchAction:
        lowProducts.length > 0
          ? { actionType: 'create_auto_po', label: `Auto-Create PO (${lowProducts.length})` }
          : undefined,
      items: reorderItems,
    });
  }

  // 6. Slow-Moving / Dead Stock Capital Optimization (0 sales in 30 days)
  const soldSet = new Set(recentSoldRows.map((r) => String(r.item_id)));
  const deadProducts = productsWithStock
    .filter((p) => Number(p.stock) >= 5 && Number(p.cost_price_paise || p.purchase_price_paise || 0) > 0 && !soldSet.has(p.id))
    .map((p) => ({
      ...p,
      blockedPaise: Math.round(Number(p.stock) * Number(p.cost_price_paise || p.purchase_price_paise || 0)),
    }))
    .sort((a, b) => b.blockedPaise - a.blockedPaise);

  const deadStockCapitalPaise = deadProducts.reduce((s, d) => s + d.blockedPaise, 0);
  if (deadProducts.length > 0 && deadStockCapitalPaise >= 50000) {
    decisions.push({
      id: 'dead-stock',
      category: 'dead_stock',
      severity: 'blue',
      title: `Blocked Capital: ${deadProducts.length} Slow-Moving Items (${formatINR(deadStockCapitalPaise)})`,
      summary: 'Ye items pichhle 30 din me nahi bike hain — Bulk % Editor se -10% clearance discount chalayein.',
      recommendation: 'Auto-Decision: Selling +/- % se discount dekar blocked cash free karein.',
      count: deadProducts.length,
      impactPaise: deadStockCapitalPaise,
      items: deadProducts.slice(0, 3).map((d) => ({
        id: `dead-${d.id}`,
        label: d.name,
        detail: `${d.stock} ${d.unit} idle (30 days zero sales)`,
        amountLabel: formatINR(d.blockedPaise),
        actionType: 'open_link',
        actionLabel: 'Bulk Discount',
        href: `/inventory/bulk`,
      })),
    });
  }

  // 7. Daily Cash / Gala Guard
  const todayCashNetPaise =
    Number(todayCashIn?.t || 0) - Number(todayCashExp?.t || 0) - Number(todayCashPur?.t || 0);
  const cashClosingVariance = Number(todayClosing?.variance_paise || 0);
  if ((!todayClosing && Number(todayCashIn?.t || 0) > 0) || Math.abs(cashClosingVariance) > 10000) {
    decisions.push({
      id: 'cash-guard',
      category: 'cash_guard',
      severity: Math.abs(cashClosingVariance) > 10000 ? 'red' : 'blue',
      title: todayClosing
        ? `Cash Variance Alert: ${formatINR(Math.abs(cashClosingVariance))} Difference`
        : `Today's Cash Closing Pending (Net Drawer: ${formatINR(todayCashNetPaise)})`,
      summary: todayClosing
        ? 'Aaj ke Cash Closing me drawer balance mismatch mila — entries verify karein.'
        : `Aaj cash in ${formatINR(Number(todayCashIn?.t || 0))} aur cash out ${formatINR(Number(todayCashExp?.t || 0) + Number(todayCashPur?.t || 0))} record hai.`,
      recommendation: 'Auto-Decision: Gala / Daily Cash Closing verify aur close karein.',
      count: 1,
      impactPaise: todayClosing ? Math.abs(cashClosingVariance) : todayCashNetPaise,
      items: [
        {
          id: 'cash-closing-link',
          label: todayClosing ? 'Review Today Cash Closing' : 'Close Today Cash Register',
          detail: `Expected drawer net change: ${formatINR(todayCashNetPaise)}`,
          amountLabel: formatINR(todayCashNetPaise),
          actionType: 'open_link',
          actionLabel: 'Open Cash Closing',
          href: `/cash-closing`,
        },
      ],
    });
  }

  const penalty = decisions.reduce(
    (sum, d) => sum + (d.severity === 'red' ? 16 : d.severity === 'amber' ? 10 : 5),
    0
  );
  const score = Math.max(25, Math.min(100, 100 - penalty));
  const headline =
    decisions.length === 0
      ? 'Shop Healthy — Koi pending action ya revenue leak nahi mila!'
      : `${decisions.length} Autonomous Decision${decisions.length === 1 ? '' : 's'} Ready — 1-click me execute karein`;

  return {
    generatedAt: new Date().toISOString(),
    score,
    headline,
    metrics: {
      revenueAtRiskPaise: totalUnbilledPaise,
      pendingUdhaarPaise: totalDuePaise,
      deadStockCapitalPaise,
      reorderEstPaise,
      marginAlertCount: marginAlerts.length,
      todayCashNetPaise,
    },
    decisions,
  };
}

/** Advance all stuck overdue orders by 1 smart production stage. */
export async function executeBatchAdvanceOverdue(
  db: AsyncDb,
  businessId: string,
  userId: string,
  userName: string
): Promise<{ advancedCount: number }> {
  const today = todayISOIST();
  const rows = await db
    .prepare(
      `SELECT id, status, delivery_date, sale_id
       FROM print_orders
       WHERE business_id = ? AND status NOT IN ('delivered', 'cancelled', 'returned')`
    )
    .all<{ id: string; status: string; delivery_date: string | null; sale_id: string | null }>(businessId);

  const targets = rows.filter((o) => {
    const dDate = o.delivery_date ? String(o.delivery_date).slice(0, 10) : '';
    return Boolean(dDate) && dDate < today;
  });

  if (targets.length === 0) return { advancedCount: 0 };

  let advancedCount = 0;
  await db.transaction(async () => {
    for (const o of targets) {
      const earlyStage = ['new_order', 'design_pending', 'designing', 'waiting_approval'].includes(o.status);
      const midStage = ['printing', 'finishing', 'quality_check'].includes(o.status);
      const nextStatus = earlyStage ? 'printing' : midStage ? 'ready' : o.sale_id ? 'delivered' : null;
      if (!nextStatus) continue;
      await db
        .prepare("UPDATE print_orders SET status = ?, updated_at = datetime('now') WHERE id = ? AND business_id = ?")
        .run(nextStatus, o.id, businessId);
      await db
        .prepare('UPDATE production_jobs SET stage = ? WHERE print_order_id = ?')
        .run(nextStatus, o.id);
      advancedCount += 1;
    }

    if (advancedCount > 0) {
      await logAudit(db, {
        businessId,
        userId,
        userName,
        action: 'AUTOPILOT_BATCH_ADVANCE',
        entityType: 'print_order',
        details: { advancedCount },
      });
    }
  });

  return { advancedCount };
}

/** Auto-generate Draft Purchase Orders grouped by supplier for low-stock products. */
export async function executeAutoCreatePurchaseOrders(
  db: AsyncDb,
  businessId: string,
  branchId: string,
  userId: string,
  userName: string,
  onlyProductId?: string
): Promise<{ createdCount: number; poNumbers: string[] }> {
  const [lowRows, suppliers] = await Promise.all([
    db
      .prepare(
        `SELECT p.id, p.name, p.unit, p.min_stock, p.max_stock,
                p.cost_price_paise, p.purchase_price_paise, p.supplier_id,
                COALESCE(SUM(i.qty_on_hand), 0) AS stock
         FROM products p
         LEFT JOIN inventory i ON i.item_id = p.id AND i.item_type = 'product'
         WHERE p.business_id = ? AND p.deleted_at IS NULL AND p.is_active = 1
         GROUP BY p.id, p.name, p.unit, p.min_stock, p.max_stock,
                  p.cost_price_paise, p.purchase_price_paise, p.supplier_id
         HAVING COALESCE(SUM(i.qty_on_hand), 0) <= p.min_stock
         ORDER BY COALESCE(SUM(i.qty_on_hand), 0) ASC`
      )
      .all<{
        id: string;
        name: string;
        unit: string;
        min_stock: number;
        max_stock: number;
        cost_price_paise: number;
        purchase_price_paise: number;
        supplier_id: string | null;
        stock: number;
      }>(businessId),
    db
      .prepare('SELECT id, name FROM suppliers WHERE business_id = ? AND deleted_at IS NULL ORDER BY created_at ASC')
      .all<{ id: string; name: string }>(businessId),
  ]);

  const filtered = onlyProductId ? lowRows.filter((r) => r.id === onlyProductId) : lowRows;
  if (filtered.length === 0) return { createdCount: 0, poNumbers: [] };

  let fallbackSupplierId = suppliers[0]?.id || '';
  if (!fallbackSupplierId) {
    fallbackSupplierId = crypto.randomUUID();
    const supCode = await nextTableCode(db, {
      table: 'suppliers',
      column: 'supplier_code',
      businessId,
      prefix: 'SUP-',
      startAt: 1,
      pad: 3,
    });
    await db
      .prepare(
        `INSERT INTO suppliers (id, business_id, supplier_code, name, opening_balance_paise, outstanding_paise)
         VALUES (?, ?, ?, 'General Reorder Supplier', 0, 0)`
      )
      .run(fallbackSupplierId, businessId, supCode);
  }

  const bySupplier = new Map<string, typeof filtered>();
  for (const row of filtered) {
    const supKey = row.supplier_id || fallbackSupplierId;
    const list = bySupplier.get(supKey) || [];
    list.push(row);
    bySupplier.set(supKey, list);
  }

  const today = todayISOIST();
  const expectedDate = shiftIsoDate(today, 2);
  const poNumbers: string[] = [];

  await db.transaction(async () => {
    for (const [supId, group] of bySupplier.entries()) {
      const poNumber = await nextTableCode(db, {
        table: 'purchase_orders',
        column: 'po_number',
        businessId,
        prefix: 'PO-',
        startAt: 1,
        pad: 4,
      });
      const totalPaise = group.reduce((sum, item) => {
        const qtyNeed = Math.max(1, Number(item.max_stock || 20) - Math.max(0, Number(item.stock || 0)));
        const unitCost = Number(item.cost_price_paise || item.purchase_price_paise || 0);
        return sum + Math.round(qtyNeed * unitCost);
      }, 0);
      const summaryNotes = `Autopilot Reorder: ${group
        .map((it) => {
          const q = Math.max(1, Number(it.max_stock || 20) - Math.max(0, Number(it.stock || 0)));
          return `${it.name} (+${q} ${it.unit})`;
        })
        .join(', ')}`.slice(0, 480);

      await db
        .prepare(
          `INSERT INTO purchase_orders (id, business_id, branch_id, supplier_id, po_number, order_date, expected_date, total_paise, status, notes, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)`
        )
        .run(
          crypto.randomUUID(),
          businessId,
          branchId,
          supId,
          poNumber,
          today,
          expectedDate,
          totalPaise,
          summaryNotes,
          userId
        );
      poNumbers.push(poNumber);
    }

    await logAudit(db, {
      businessId,
      userId,
      userName,
      action: 'AUTOPILOT_AUTO_PO',
      entityType: 'purchase_order',
      details: { createdCount: poNumbers.length, poNumbers, itemCount: filtered.length },
    });
  });

  return { createdCount: poNumbers.length, poNumbers };
}

/** Auto-fix an underpriced product's selling rate & MRP to Cost + targetMarginPct (default 20%). */
export async function executeFixProductMargin(
  db: AsyncDb,
  businessId: string,
  productId: string,
  targetMarginPct = 20,
  userId: string,
  userName: string
): Promise<{ name: string; newSellPaise: number }> {
  const prod = await db
    .prepare('SELECT id, name, cost_price_paise, purchase_price_paise, mrp_paise FROM products WHERE id = ? AND business_id = ? AND deleted_at IS NULL')
    .get<{
      id: string;
      name: string;
      cost_price_paise: number;
      purchase_price_paise: number;
      mrp_paise: number;
    }>(productId, businessId);
  if (!prod) throw new Error('Product not found');

  const costP = Number(prod.cost_price_paise || prod.purchase_price_paise || 0);
  if (costP <= 0) throw new Error('Product cost price is ₹0');

  const newSellPaise = Math.round(costP * (1 + targetMarginPct / 100));
  const newMrpPaise = Math.max(Number(prod.mrp_paise || 0), newSellPaise);

  await db.transaction(async () => {
    await db
      .prepare("UPDATE products SET selling_price_paise = ?, mrp_paise = ?, updated_at = datetime('now') WHERE id = ? AND business_id = ?")
      .run(newSellPaise, newMrpPaise, productId, businessId);
    await db
      .prepare("INSERT INTO product_prices (id, product_id, price_type, price_paise, changed_by) VALUES (?, ?, 'retail', ?, ?)")
      .run(crypto.randomUUID(), productId, newSellPaise, userId);
    await logAudit(db, {
      businessId,
      userId,
      userName,
      action: 'AUTOPILOT_FIX_MARGIN',
      entityType: 'product',
      entityId: productId,
      details: { targetMarginPct, newSellPaise, newMrpPaise },
    });
  });

  return { name: prod.name, newSellPaise };
}

/** Sync customer payment promise dates due today or overdue into Notifications (smart summary, auto-refreshed on edit). */
export async function syncDueDateNotifications(
  db: AsyncDb,
  businessId: string,
  opts?: { branchId?: string | null; forceRefreshToday?: boolean }
): Promise<{ dueCount: number; totalDuePaise: number; insertedOrUpdated: boolean }> {
  const today = todayISOIST();
  const dueRows = await db
    .prepare(
      `SELECT id, customer_code, name, mobile, outstanding_paise, due_date
       FROM customers
       WHERE business_id = ? AND deleted_at IS NULL AND outstanding_paise > 0
         AND due_date IS NOT NULL AND date(due_date) <= date(?)
       ORDER BY due_date ASC, outstanding_paise DESC`
    )
    .all<{
      id: string;
      customer_code: string;
      name: string;
      mobile: string | null;
      outstanding_paise: number;
      due_date: string;
    }>(businessId, today);

  if (dueRows.length === 0) {
    return { dueCount: 0, totalDuePaise: 0, insertedOrUpdated: false };
  }

  const totalDuePaise = dueRows.reduce((s, r) => s + Number(r.outstanding_paise || 0), 0);
  const title = `Aaj Paisa Lena Hai (${dueRows.length} Customer${dueRows.length === 1 ? '' : 's'} · ${formatINR(totalDuePaise)})`;
  const listSummary = dueRows
    .slice(0, 6)
    .map((r) => {
      const pDate = String(r.due_date || '').slice(0, 10);
      const tag = pDate < today ? `Overdue ${pDate}` : 'Today';
      return `${r.customer_code} ${r.name}: ${formatINR(Number(r.outstanding_paise))} (${tag})`;
    })
    .join(' · ');
  const message =
    dueRows.length > 6
      ? `${listSummary} · +${dueRows.length - 6} more`
      : listSummary;

  const existing = await db
    .prepare(
      "SELECT id, title, message FROM notifications WHERE business_id = ? AND category = 'payment_due' AND date(created_at) = date(?) ORDER BY created_at DESC LIMIT 1"
    )
    .get<{ id: string; title: string; message: string }>(businessId, today);

  if (existing) {
    if (!opts?.forceRefreshToday && existing.title === title && existing.message === message) {
      return { dueCount: dueRows.length, totalDuePaise, insertedOrUpdated: false };
    }
    if (existing.title !== title || existing.message !== message) {
      await db
        .prepare('UPDATE notifications SET title = ?, message = ?, is_read = 0 WHERE id = ?')
        .run(title, message, existing.id);
      return { dueCount: dueRows.length, totalDuePaise, insertedOrUpdated: true };
    }
    return { dueCount: dueRows.length, totalDuePaise, insertedOrUpdated: false };
  }

  await db
    .prepare(
      `INSERT INTO notifications (id, business_id, branch_id, category, title, message, severity, link_url, is_read)
       VALUES (?, ?, ?, 'payment_due', ?, ?, 'warning', '/khata', 0)`
    )
    .run(crypto.randomUUID(), businessId, opts?.branchId ?? null, title, message);

  return { dueCount: dueRows.length, totalDuePaise, insertedOrUpdated: true };
}

/** Sync live Autopilot decisions into unread Notifications (deduplicated per title per day). */
export async function syncAutopilotNotifications(
  db: AsyncDb,
  businessId: string,
  branchId: string | null,
  shopName = 'PRINT HUB'
): Promise<{ inserted: number; totalDecisions: number }> {
  const [report, dueSync] = await Promise.all([
    analyzeShopAutopilot(db, businessId, shopName),
    syncDueDateNotifications(db, businessId, { branchId }),
  ]);
  const today = todayISOIST();
  const existingToday = await db
    .prepare('SELECT title FROM notifications WHERE business_id = ? AND date(created_at) = date(?)')
    .all<{ title: string }>(businessId, today);
  const seenTitles = new Set(existingToday.map((r) => String(r.title)));

  let inserted = dueSync.insertedOrUpdated ? 1 : 0;
  const linkByCat: Record<AutopilotCategory, string> = {
    unbilled_ready: '/orders',
    overdue_order: '/orders',
    udhaar_collection: '/khata',
    margin_guard: '/inventory/bulk',
    low_stock: '/purchases/orders',
    dead_stock: '/inventory/bulk',
    cash_guard: '/cash-closing',
  };

  for (const dec of report.decisions) {
    if (seenTitles.has(dec.title)) continue;
    const sev = dec.severity === 'red' ? 'danger' : dec.severity === 'amber' ? 'warning' : 'info';
    await db
      .prepare(
        `INSERT INTO notifications (id, business_id, branch_id, category, title, message, severity, link_url, is_read)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`
      )
      .run(
        crypto.randomUUID(),
        businessId,
        branchId,
        dec.category,
        dec.title,
        `${dec.summary} (${dec.recommendation})`,
        sev,
        linkByCat[dec.category] || '/dashboard'
      );
    seenTitles.add(dec.title);
    inserted += 1;
  }

  return { inserted, totalDecisions: report.decisions.length };
}
