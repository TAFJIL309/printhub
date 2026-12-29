import type { AsyncDb } from './db/adapter';
import { formatINR, todayISOIST } from './format';
import { parseOrderItemsFromRecord } from './print-order-items';

export type AutopilotSeverity = 'red' | 'amber' | 'blue' | 'green';

export interface AutopilotActionItem {
  id: string;
  label: string;
  detail: string;
  amountLabel?: string;
  actionType: 'convert_to_bill' | 'advance_order_status' | 'whatsapp_reminder' | 'open_link';
  actionLabel: string;
  orderId?: string;
  nextStatus?: string;
  customerId?: string;
  href?: string;
  whatsappUrl?: string;
}

export interface AutopilotDecision {
  id: string;
  category: 'unbilled_ready' | 'overdue_order' | 'udhaar_collection' | 'margin_guard' | 'low_stock';
  severity: AutopilotSeverity;
  title: string;
  summary: string;
  recommendation: string;
  count: number;
  impactPaise?: number;
  items: AutopilotActionItem[];
}

export interface AutopilotReport {
  generatedAt: string;
  score: number;
  headline: string;
  decisions: AutopilotDecision[];
}

function buildWhatsappUrl(mobile: string | null | undefined, message: string): string | undefined {
  const digits = String(mobile || '').replace(/\D/g, '').slice(-10);
  if (digits.length !== 10) return undefined;
  return `https://wa.me/91${digits}?text=${encodeURIComponent(message)}`;
}

export async function analyzeShopAutopilot(
  db: AsyncDb,
  businessId: string,
  shopName = 'PRINT HUB'
): Promise<AutopilotReport> {
  const today = todayISOIST();

  const [ordersRows, dueCustomers, servicesRows, lowStockRows] = await Promise.all([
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
        `SELECT id, name, mobile, outstanding_paise
         FROM customers
         WHERE business_id = ? AND deleted_at IS NULL AND is_walkin = 0 AND outstanding_paise > 0
         ORDER BY outstanding_paise DESC
         LIMIT 6`
      )
      .all<{ id: string; name: string; mobile: string | null; outstanding_paise: number }>(businessId),
    db
      .prepare(
        `SELECT id, name, selling_price_paise, cost_price_paise
         FROM services
         WHERE business_id = ? AND is_active = 1`
      )
      .all<{ id: string; name: string; selling_price_paise: number; cost_price_paise: number }>(businessId),
    db
      .prepare(
        `SELECT p.id, p.name, p.unit, p.min_stock, p.max_stock, COALESCE(SUM(i.qty_on_hand), 0) AS stock
         FROM products p
         LEFT JOIN inventory i ON i.item_id = p.id AND i.item_type = 'product'
         WHERE p.business_id = ? AND p.deleted_at IS NULL AND p.is_active = 1
         GROUP BY p.id, p.name, p.unit, p.min_stock, p.max_stock
         HAVING COALESCE(SUM(i.qty_on_hand), 0) <= p.min_stock
         ORDER BY COALESCE(SUM(i.qty_on_hand), 0) ASC
         LIMIT 6`
      )
      .all<{ id: string; name: string; unit: string; min_stock: number; max_stock: number; stock: number }>(
        businessId
      ),
  ]);

  const decisions: AutopilotDecision[] = [];

  // 1. Unbilled Ready / Delivered Print Orders (Revenue Leakage Prevention)
  const unbilledReady = ordersRows.filter(
    (o) =>
      !o.sale_id &&
      ['quality_check', 'ready', 'out_for_delivery', 'delivered'].includes(String(o.status || ''))
  );
  if (unbilledReady.length > 0) {
    const totalUnbilledPaise = unbilledReady.reduce(
      (sum, o) => sum + Number(o.order_amount_paise || 0),
      0
    );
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

  // 2. Overdue Delivery Orders with Smart Next-Stage Recommendation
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
      summary: 'In orders ki delivery date nikal chuki hai; stage aage badhayein ya customer ko ready/bill karein.',
      recommendation: 'Auto-Decision: 1 click me production stage aage move karein.',
      count: overdueOrders.length,
      items,
    });
  }

  // 3. Pending Customer Udhaar / Khata Collection
  if (dueCustomers.length > 0) {
    const totalDuePaise = dueCustomers.reduce((sum, c) => sum + Number(c.outstanding_paise || 0), 0);
    decisions.push({
      id: 'udhaar-collection',
      category: 'udhaar_collection',
      severity: 'blue',
      title: `Udhaar Follow-Up: ${formatINR(totalDuePaise)} Pending (${dueCustomers.length} Customers)`,
      summary: 'Sabse zyada baki rakhne wale customers ke liye WhatsApp payment reminder ready hai.',
      recommendation: 'Auto-Decision: Top baki customers ko payment reminder bhejein ya receipt entry karein.',
      count: dueCustomers.length,
      impactPaise: totalDuePaise,
      items: dueCustomers.slice(0, 4).map((c) => {
        const dueStr = formatINR(Number(c.outstanding_paise || 0));
        const waMsg = `Namaste ${c.name} ji, ${shopName} se polite reminder hai: aapka ${dueStr} balance baki hai. Kripya suvidha anusar payment clear karne ki kripa karein. Dhanyavaad!`;
        const waUrl = buildWhatsappUrl(c.mobile, waMsg);
        return {
          id: c.id,
          label: c.name,
          detail: c.mobile ? `Mob: ${c.mobile}` : 'No mobile number',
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

  // 4. Print Margin & Low-Rate Guard
  const svcById = new Map(servicesRows.map((s) => [s.id, s]));
  const svcByName = new Map(servicesRows.map((s) => [s.name.toLowerCase().trim(), s]));
  const marginAlerts: AutopilotActionItem[] = [];

  for (const o of ordersRows.slice(0, 25)) {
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
      if (marginAlerts.length >= 3) break;
    }
    if (marginAlerts.length >= 3) break;
  }

  if (marginAlerts.length > 0) {
    decisions.push({
      id: 'margin-guard',
      category: 'margin_guard',
      severity: 'amber',
      title: `Margin Guard: ${marginAlerts.length} Low-Rate Job Alert`,
      summary: 'Kuch print orders me DB standard rate ya cost price se kam rate lagaya gaya hai.',
      recommendation: 'Auto-Decision: Rate revise karein ya bulk discount verify karein.',
      count: marginAlerts.length,
      items: marginAlerts,
    });
  }

  // 5. Low Stock Reorder Suggestions
  if (lowStockRows.length > 0) {
    decisions.push({
      id: 'low-stock',
      category: 'low_stock',
      severity: 'amber',
      title: `Stock Reorder: ${lowStockRows.length} Product Low`,
      summary: 'Minimum stock threshold se kam items hain — order delay se bachne ke liye Purchase Order banayein.',
      recommendation: 'Auto-Decision: Suggested quantity ke saath stock restock karein.',
      count: lowStockRows.length,
      items: lowStockRows.slice(0, 4).map((p) => {
        const suggestedQty = Math.max(1, Number(p.max_stock || 20) - Number(p.stock || 0));
        return {
          id: p.id,
          label: p.name,
          detail: `Stock: ${p.stock} ${p.unit} (Min: ${p.min_stock})`,
          amountLabel: `Order +${suggestedQty}`,
          actionType: 'open_link',
          actionLabel: 'Purchase Order',
          href: `/purchases/orders`,
        };
      }),
    });
  }

  const penalty = decisions.reduce(
    (sum, d) => sum + (d.severity === 'red' ? 18 : d.severity === 'amber' ? 12 : 6),
    0
  );
  const score = Math.max(25, Math.min(100, 100 - penalty));
  const headline =
    decisions.length === 0
      ? 'Shop Healthy — Koi pending action ya revenue leak nahi mila!'
      : `${decisions.length} Smart Decision${decisions.length === 1 ? '' : 's'} Ready — 1-click me execute karein`;

  return {
    generatedAt: new Date().toISOString(),
    score,
    headline,
    decisions,
  };
}
