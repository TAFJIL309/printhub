import type { AsyncDb } from './db/adapter';
import { formatINR, todayISOIST } from './format';
import { getProfitAndLoss } from './db/accounting';
import { analyzeShopAutopilot } from './autopilot';

export interface AiResponse {
  answer: string;
  languageDetected: 'en' | 'hi' | 'hinglish';
  dataType: 'actual' | 'forecast' | 'mixed';
  cards: Array<{ label: string; value: string; tone?: 'blue' | 'green' | 'amber' | 'red' }>;
  actions?: Array<{ label: string; href: string }>;
  suggestions: string[];
  requiresConfirmation?: boolean;
  confirmationPrompt?: string;
}

function detectLanguage(q: string): 'en' | 'hi' | 'hinglish' {
  if (/[\u0900-\u097F]/.test(q)) return 'hi';
  if (/(aaj|kitna|kitne|kaun|batao|dikhao|kharcha|baki|paisa|bikne|sabse|kal|mera|hua|hai|hain|mahine|kya|karna|chahiye|atka|maal)/i.test(q)) {
    return 'hinglish';
  }
  return 'en';
}

export async function answerBusinessQuery(
  db: AsyncDb,
  businessId: string,
  question: string,
  canViewProfit: boolean
): Promise<AiResponse> {
  const q = question.toLowerCase().trim();
  const lang = detectLanguage(question);
  const today = todayISOIST();
  const thisMonth = today.slice(0, 7);

  const tmr = new Date(`${today}T12:00:00+05:30`);
  tmr.setDate(tmr.getDate() + 1);
  const tomorrow = tmr.toISOString().slice(0, 10);

  // 1. Today's Sales
  if (/today.*sale|aaj.*sale|aaj.*bik|आज.*सेल|आज.*बिक्री|kitna sale/.test(q)) {
    const row = (await db
      .prepare(
        `SELECT COUNT(*) AS bills, COALESCE(SUM(grand_total_paise), 0) AS total, COALESCE(SUM(paid_paise), 0) AS paid, COALESCE(SUM(due_paise), 0) AS due
         FROM sales WHERE business_id = ? AND status = 'completed' AND date(sale_date) = date(?)`
      )
      .get<{ bills: number; total: number; paid: number; due: number }>(businessId, today)) || {
      bills: 0,
      total: 0,
      paid: 0,
      due: 0,
    };

    const msg =
      lang === 'hinglish'
        ? `Actual Data (${today}): Aaj kul ${row.bills} bills bane hain, total sale ${formatINR(row.total)} hui hai. Collection ${formatINR(row.paid)} aur udhaar ${formatINR(row.due)} hai.`
        : lang === 'hi'
        ? `वास्तविक डेटा (${today}): आज कुल ${row.bills} बिल बने हैं और कुल बिक्री ${formatINR(row.total)} हुई है। जमा राशि ${formatINR(row.paid)} तथा बकाया ${formatINR(row.due)} है।`
        : `Actual Data (${today}): You have ${row.bills} completed bills today totalling ${formatINR(row.total)} (Collected: ${formatINR(row.paid)}, Due: ${formatINR(row.due)}).`;

    return {
      answer: msg,
      languageDetected: lang,
      dataType: 'actual',
      cards: [
        { label: "Today's Sales", value: formatINR(row.total), tone: 'blue' },
        { label: 'Bills Created', value: String(row.bills), tone: 'green' },
        { label: 'Collected', value: formatINR(row.paid), tone: 'green' },
        { label: 'Pending Due', value: formatINR(row.due), tone: 'amber' },
      ],
      suggestions: ['Aaj ka profit kitna hai?', 'Kis customer ka paisa baki hai?', 'Kaun sa product khatam hone wala hai?'],
    };
  }

  // 2. Profit
  if (/profit|munafa|faida|लाभ|प्रॉफिट|margin/.test(q)) {
    if (!canViewProfit) {
      return {
        answer: 'Access Restricted: Your role does not have the "view_profit" permission. Please ask the Owner to enable it in User Permissions.',
        languageDetected: lang,
        dataType: 'actual',
        cards: [],
        suggestions: ['Aaj kitna sale hua?', 'Aaj kitne printing orders pending hain?'],
      };
    }
    const pnl = await getProfitAndLoss(db, businessId);
    const msg =
      lang === 'hinglish'
        ? `Actual Ledger Data: Net Sales ${formatINR(pnl.netSalesPaise)}, Gross Profit ${formatINR(pnl.grossProfitPaise)} (${pnl.grossMarginPercent}%), Operating Expenses ${formatINR(pnl.operatingExpensesPaise)}, aur Net Profit ${formatINR(pnl.netProfitPaise)} (${pnl.netMarginPercent}%) hai.`
        : lang === 'hi'
        ? `वास्तविक खाता डेटा: कुल शुद्ध बिक्री ${formatINR(pnl.netSalesPaise)}, सकल लाभ ${formatINR(pnl.grossProfitPaise)}, खर्चे ${formatINR(pnl.operatingExpensesPaise)} और शुद्ध लाभ ${formatINR(pnl.netProfitPaise)} है।`
        : `Actual Accounting Data: Net Sales ${formatINR(pnl.netSalesPaise)}, Gross Profit ${formatINR(pnl.grossProfitPaise)} (${pnl.grossMarginPercent}%), Operating Expenses ${formatINR(pnl.operatingExpensesPaise)}, Net Profit ${formatINR(pnl.netProfitPaise)}.`;

    return {
      answer: msg,
      languageDetected: lang,
      dataType: 'actual',
      cards: [
        { label: 'Net Sales', value: formatINR(pnl.netSalesPaise), tone: 'blue' },
        { label: 'Gross Profit', value: formatINR(pnl.grossProfitPaise), tone: 'green' },
        { label: 'Expenses', value: formatINR(pnl.operatingExpensesPaise), tone: 'amber' },
        { label: 'Net Profit', value: formatINR(pnl.netProfitPaise), tone: pnl.netProfitPaise >= 0 ? 'green' : 'red' },
      ],
      suggestions: ['Is month ka total kharcha batao.', 'Aaj kitna sale hua?'],
    };
  }

  // 3. Supplier Dues
  if (/supplier|party.*payment|सप्लायर/.test(q)) {
    const rows = await db
      .prepare('SELECT name, outstanding_paise FROM suppliers WHERE business_id = ? AND outstanding_paise > 0 ORDER BY outstanding_paise DESC LIMIT 5')
      .all<{ name: string; outstanding_paise: number }>(businessId);
    const total = rows.reduce((s, r) => s + Number(r.outstanding_paise), 0);
    const listText = rows.map((r) => `${r.name}: ${formatINR(r.outstanding_paise)}`).join(', ');
    return {
      answer:
        rows.length === 0
          ? 'Actual Data: No pending supplier dues right now.'
          : lang === 'hinglish'
          ? `Actual Data: Total supplier baki ${formatINR(total)} hai. Top parties: ${listText}.`
          : `Actual Data: Total supplier payable is ${formatINR(total)}. Top pending: ${listText}.`,
      languageDetected: lang,
      dataType: 'actual',
      cards: rows.slice(0, 4).map((r) => ({ label: r.name, value: formatINR(r.outstanding_paise), tone: 'amber' as const })),
      suggestions: ['Kis customer ka paisa baki hai?', 'Is month ka total kharcha batao.'],
    };
  }

  // 4. Customer Dues / Khata
  if (/customer.*due|baki|udhaar|paisa baki|बकाया|उधार/.test(q)) {
    const rows = await db
      .prepare('SELECT name, mobile, outstanding_paise FROM customers WHERE business_id = ? AND outstanding_paise > 0 ORDER BY outstanding_paise DESC LIMIT 6')
      .all<{ name: string; mobile: string; outstanding_paise: number }>(businessId);
    const total = (await db
      .prepare('SELECT COALESCE(SUM(outstanding_paise), 0) AS total FROM customers WHERE business_id = ? AND outstanding_paise > 0')
      .get<{ total: number }>(businessId)) || { total: 0 };
    const topStr = rows.map((r) => `${r.name} (${formatINR(r.outstanding_paise)})`).join(', ');
    return {
      answer:
        rows.length === 0
          ? 'Actual Data: All customer accounts are clear (₹0 dues).'
          : lang === 'hinglish'
          ? `Actual Data: Kul ${formatINR(total.total)} customer udhaar baki hai. Sabse zyada baki: ${topStr}. WhatsApp reminder bhejne ke liye niche confirm karein.`
          : `Actual Data: Total customer receivables equal ${formatINR(total.total)}. Top dues: ${topStr}. Sending external reminders requires your confirmation.`,
      languageDetected: lang,
      dataType: 'actual',
      cards: rows.slice(0, 4).map((r) => ({ label: r.name, value: formatINR(r.outstanding_paise), tone: 'red' as const })),
      suggestions: ['Supplier ka kitna payment baki hai?', 'Aaj kitna sale hua?'],
      requiresConfirmation: rows.length > 0,
      confirmationPrompt: rows.length > 0 ? 'Open Customer Khata to review & manually send WhatsApp reminders?' : undefined,
    };
  }

  // 5. Low Stock / Reorder Suggestions (strict PostgreSQL GROUP BY + HAVING!)
  if (/low stock|khatam|reorder|out of stock|खत्म|स्टॉक/.test(q)) {
    const rows = await db
      .prepare(
        `SELECT p.name, p.min_stock, p.unit, COALESCE(SUM(i.qty_on_hand), 0) AS stock
         FROM products p
         LEFT JOIN inventory i ON i.item_id = p.id AND i.item_type = 'product'
         WHERE p.business_id = ? AND p.deleted_at IS NULL
         GROUP BY p.id, p.name, p.min_stock, p.unit
         HAVING COALESCE(SUM(i.qty_on_hand), 0) <= p.min_stock
         ORDER BY COALESCE(SUM(i.qty_on_hand), 0) ASC LIMIT 6`
      )
      .all<{ name: string; min_stock: number; unit: string; stock: number }>(businessId);
    const summary = rows.map((r) => `${r.name} (${r.stock}/${r.min_stock} ${r.unit})`).join(', ');
    return {
      answer:
        rows.length === 0
          ? 'Actual Data: All retail products are currently above their minimum stock thresholds.'
          : `Actual Data + Reorder Suggestion: ${rows.length} product(s) are low in stock: ${summary}. Suggestion: Create a Purchase Order to restock up to max level.`,
      languageDetected: lang,
      dataType: 'mixed',
      cards: rows.slice(0, 4).map((r) => ({ label: r.name, value: `${r.stock} ${r.unit}`, tone: 'amber' as const })),
      suggestions: ['Sabse zyada bikne wala item kaun sa hai?', 'Supplier ka kitna payment baki hai?'],
    };
  }

  // 6. Monthly Expenses
  if (/expense|kharcha|खर्च/.test(q)) {
    const row = (await db
      .prepare(
        `SELECT COALESCE(SUM(amount_paise), 0) AS total, COUNT(*) AS cnt
         FROM expenses WHERE business_id = ? AND strftime('%Y-%m', expense_date) = ?`
      )
      .get<{ total: number; cnt: number }>(businessId, thisMonth)) || { total: 0, cnt: 0 };
    const topCats = await db
      .prepare(
        `SELECT category_name, SUM(amount_paise) AS amt FROM expenses WHERE business_id = ? AND strftime('%Y-%m', expense_date) = ?
         GROUP BY category_name ORDER BY amt DESC LIMIT 4`
      )
      .all<{ category_name: string; amt: number }>(businessId, thisMonth);
    return {
      answer: `Actual Data (${thisMonth}): Total operating expenses = ${formatINR(row.total)} across ${row.cnt} entries.`,
      languageDetected: lang,
      dataType: 'actual',
      cards: [
        { label: 'Month Total Expenses', value: formatINR(row.total), tone: 'red' },
        ...topCats.slice(0, 3).map((c) => ({ label: c.category_name, value: formatINR(c.amt), tone: 'amber' as const })),
      ],
      suggestions: ['Aaj ka profit kitna hai?', 'Aaj kitna sale hua?'],
    };
  }

  // 7. Pending Print Orders
  if (/pending|order|job|प्रिंट.*ऑर्डर|kitne printing/.test(q)) {
    const rows = await db
      .prepare(
        `SELECT status, COUNT(*) AS cnt FROM print_orders
         WHERE business_id = ? AND status NOT IN ('delivered','cancelled','returned')
         GROUP BY status`
      )
      .all<{ status: string; cnt: number }>(businessId);
    const total = rows.reduce((s, r) => s + Number(r.cnt), 0);
    return {
      answer:
        lang === 'hinglish'
          ? `Actual Data: Abhi kul ${total} printing orders pipeline mein pending/active hain.`
          : `Actual Data: There are ${total} active/pending printing orders in production.`,
      languageDetected: lang,
      dataType: 'actual',
      cards: rows.slice(0, 4).map((r) => ({ label: r.status.replace('_', ' ').toUpperCase(), value: String(r.cnt), tone: 'blue' as const })),
      suggestions: ['Kal ka delivery list dikhao.', 'Aaj kitna sale hua?'],
    };
  }

  // 8. Tomorrow's Delivery List
  if (/tomorrow|kal.*delivery|delivery list|कल.*डिलीवरी/.test(q)) {
    const rows = await db
      .prepare(
        `SELECT po.order_number, c.name AS customer_name, po.service_type, po.status
         FROM print_orders po JOIN customers c ON c.id = po.customer_id
         WHERE po.business_id = ? AND po.delivery_date = ? AND po.status NOT IN ('cancelled')`
      )
      .all<{ order_number: string; customer_name: string; service_type: string; status: string }>(businessId, tomorrow);
    return {
      answer:
        rows.length === 0
          ? `Actual Data (${tomorrow}): No deliveries scheduled for tomorrow yet.`
          : `Actual Data (${tomorrow}): ${rows.length} delivery job(s) scheduled: ${rows.map((r) => `${r.order_number} (${r.customer_name} – ${r.service_type})`).join(', ')}.`,
      languageDetected: lang,
      dataType: 'actual',
      cards: rows.slice(0, 4).map((r) => ({ label: r.order_number, value: r.customer_name, tone: 'blue' as const })),
      suggestions: ['Aaj kitne printing orders pending hain?', 'Kis customer ka paisa baki hai?'],
    };
  }

  // 9. Best Selling Item
  if (/best sell|top.*item|zyada bikne|sabse zyada|सबसे ज्यादा/.test(q)) {
    const rows = await db
      .prepare(
        `SELECT item_name, SUM(qty) AS qty, SUM(line_total_paise) AS revenue
         FROM sale_items si JOIN sales s ON s.id = si.sale_id
         WHERE s.business_id = ? AND s.status = 'completed'
         GROUP BY item_name ORDER BY revenue DESC LIMIT 4`
      )
      .all<{ item_name: string; qty: number; revenue: number }>(businessId);
    return {
      answer:
        rows.length === 0
          ? 'Actual Data: No completed sales recorded yet to determine best sellers.'
          : `Actual Data: Top selling item is "${rows[0].item_name}" generating ${formatINR(rows[0].revenue)}.`,
      languageDetected: lang,
      dataType: 'actual',
      cards: rows.map((r) => ({ label: r.item_name, value: formatINR(r.revenue), tone: 'green' as const })),
      suggestions: ['Forecast next 7 days sales', 'Aaj kitna sale hua?'],
    };
  }

  // 10. Shop Summary (single-branch Barhi)
  if (/branch.*profit|kis branch|ब्रांच/.test(q)) {
    const rows = await db
      .prepare(
        `SELECT b.name, COALESCE(SUM(s.grand_total_paise), 0) AS rev, COALESCE(SUM(s.taxable_paise - s.cogs_paise), 0) AS gp
         FROM branches b LEFT JOIN sales s ON s.branch_id = b.id AND s.status = 'completed'
         WHERE b.business_id = ?
         GROUP BY b.id, b.name ORDER BY gp DESC LIMIT 5`
      )
      .all<{ name: string; rev: number; gp: number }>(businessId);
    return {
      answer: rows.length
        ? `Actual Data: ${rows[0].name} generated ${formatINR(rows[0].gp)} gross profit on ${formatINR(rows[0].rev)} revenue.`
        : 'No shop data available.',
      languageDetected: lang,
      dataType: 'actual',
      cards: rows.slice(0, 4).map((r) => ({ label: r.name, value: formatINR(r.gp), tone: 'green' as const })),
      suggestions: ['Aaj kitna sale hua?', 'Is month ka total kharcha batao.'],
    };
  }

  // 11. Sales Forecast
  if (/forecast|predict|estimate|next 7|agla/.test(q)) {
    const row = (await db
      .prepare(
        `SELECT COALESCE(SUM(grand_total_paise), 0) AS total, COUNT(DISTINCT date(sale_date)) AS days
         FROM sales WHERE business_id = ? AND status = 'completed'`
      )
      .get<{ total: number; days: number }>(businessId)) || { total: 0, days: 0 };
    const dailyAvg = row.days > 0 ? Math.round(row.total / row.days) : 0;
    const projected7 = dailyAvg * 7;
    return {
      answer: `ESTIMATED FORECAST (Not Guaranteed): Based on your historical actual daily average of ${formatINR(dailyAvg)} across ${row.days} active sales day(s), projected next 7-day revenue is approximately ${formatINR(projected7)}.`,
      languageDetected: lang,
      dataType: 'forecast',
      cards: [
        { label: 'Actual Daily Avg', value: formatINR(dailyAvg), tone: 'blue' },
        { label: '7-Day Projection (Est.)', value: formatINR(projected7), tone: 'green' },
      ],
      suggestions: ['Aaj kitna sale hua?', 'Kaun sa product khatam hone wala hai?'],
    };
  }

  // 12. Smart Shop Decision Briefing, Cash Drawer & Dead Stock Advisor
  if (/decision|briefing|smart|autopilot|health|sujhav|advice|recommend|kya kar|kahan.*atka|dead stock|slow|bik nahi|galla|cash drawer/.test(q)) {
    const report = await analyzeShopAutopilot(db, businessId);
    const m = report.metrics;
    const topTitles = report.decisions.slice(0, 4).map((d) => `${d.title} — ${d.recommendation}`).join(' | ');
    const actionLinks: Array<{ label: string; href: string }> = [];
    if (m.revenueAtRiskPaise > 0) actionLinks.push({ label: 'Bill Ready Orders', href: '/orders' });
    if (m.pendingUdhaarPaise > 0) actionLinks.push({ label: 'Collect Udhaar', href: '/khata' });
    if (m.reorderEstPaise > 0) actionLinks.push({ label: 'Auto Reorder PO', href: '/purchases/orders' });
    if (m.deadStockCapitalPaise > 0 || m.marginAlertCount > 0) {
      actionLinks.push({ label: 'Bulk % Rate Editor', href: '/inventory/bulk' });
    }
    actionLinks.push({ label: 'Cash Closing', href: '/cash-closing' });

    const msg =
      report.decisions.length === 0
        ? `Shop Health ${report.score}/100: Sab badhiya chal raha hai! Koi revenue leak, pending unbilled job ya margin loss nahi mila.`
        : lang === 'hinglish'
        ? `Smart Autopilot Briefing (Health ${report.score}/100): ${topTitles}`
        : `Autopilot Briefing (Health ${report.score}/100): ${topTitles}`;

    return {
      answer: msg,
      languageDetected: lang,
      dataType: 'mixed',
      cards: [
        { label: 'Shop Health', value: `${report.score}/100`, tone: report.score >= 80 ? 'green' : 'amber' },
        { label: 'Unbilled Ready', value: formatINR(m.revenueAtRiskPaise), tone: m.revenueAtRiskPaise > 0 ? 'red' : 'green' },
        { label: 'Dead Stock Cash', value: formatINR(m.deadStockCapitalPaise), tone: m.deadStockCapitalPaise > 0 ? 'amber' : 'blue' },
        { label: "Today's Cash Net", value: formatINR(m.todayCashNetPaise), tone: 'blue' },
      ],
      actions: actionLinks.slice(0, 4),
      suggestions: ['Aaj kitna sale hua?', 'Kis customer ka paisa baki hai?', 'Kaun sa product khatam hone wala hai?'],
    };
  }

  // Default summary
  const summary = (await db
    .prepare(`SELECT COALESCE(SUM(grand_total_paise), 0) AS total FROM sales WHERE business_id = ? AND status = 'completed'`)
    .get<{ total: number }>(businessId)) || { total: 0 };
  return {
    answer: `PRINT HUB AI (Live Authorized Data): Lifetime sales recorded = ${formatINR(summary.total)}. Ask me in English, Hindi, or Hinglish about shop decisions, dead stock, sales, profit, dues, low stock, expenses, pending print jobs, deliveries, or best sellers!`,
    languageDetected: lang,
    dataType: 'actual',
    cards: [],
    suggestions: [
      'Aaj kya smart decision lena chahiye?',
      'Aaj kitna sale hua?',
      'Aaj ka profit kitna hai?',
      'Kis customer ka paisa baki hai?',
      'Kaun sa product khatam hone wala hai?',
      'Is month ka total kharcha batao.',
      'Aaj kitne printing orders pending hain?',
      'Sabse zyada bikne wala item kaun sa hai?',
      'Kal ka delivery list dikhao.',
      'Supplier ka kitna payment baki hai?',
    ],
  };
}
