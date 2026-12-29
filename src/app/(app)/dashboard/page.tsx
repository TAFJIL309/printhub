'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BadgeIndianRupee,
  BarChart3,
  BookOpen,
  Boxes,
  Calculator,
  CalendarCheck,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  CreditCard,
  Eye,
  FileText,
  Landmark,
  MessageCircle,
  MessageSquareText,
  Package,
  PackagePlus,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Ruler,
  ScanBarcode,
  ShoppingBag,
  SlidersHorizontal,
  TrendingDown,
  TrendingUp,
  Truck,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useApp } from '@/components/providers/AppProvider';
import { formatDateIST, formatINR, getGreetingIST, todayISOIST } from '@/lib/format';
import { t } from '@/lib/i18n';
import { SmartAutopilotPanel } from '@/components/common/SmartAutopilotPanel';
import { Badge, Button, Card, Modal, Skeleton } from '@/components/ui/primitives';

const RANGES = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: '7d', label: '7 Days' },
  { key: '30d', label: '30 Days' },
  { key: 'this_month', label: 'This Month' },
  { key: 'last_month', label: 'Last Month' },
  { key: 'this_year', label: 'This Year' },
];

const PIE_COLORS = ['#1D4ED8', '#0F766E', '#BE185D', '#B45309', '#475569', '#0369A1'];

const DEFAULT_VISIBLE = [
  'monthlySales', 'grossProfit', 'netProfit', 'totalExpenses',
  'cashBalance', 'bankBalance', 'upiCollection', 'lowStockCount',
  'supplierDues', 'totalCustomers', 'totalProducts', 'todaysDeliveries',
];

const WORKFLOW_GROUPS = [
  {
    title: 'Billing & Print Jobs',
    items: [
      { label: 'POS Billing', hint: 'Counter bill', href: '/pos', icon: ScanBarcode },
      { label: 'Print Order', hint: 'Job card & rate', href: '/orders?new=1', icon: Printer },
      { label: 'Flex Calc', hint: 'Sq.ft banner', href: '/flex-calculator', icon: Ruler },
      { label: 'Quotation', hint: 'Estimate PDF', href: '/quotations/new', icon: FileText },
    ],
  },
  {
    title: 'Money & Stock',
    items: [
      { label: 'Receive Pay', hint: 'Clear dues', href: '/payments/receive', icon: Wallet },
      { label: 'Add Expense', hint: 'Shop spends', href: '/expenses', icon: TrendingDown },
      { label: 'Purchase Bill', hint: 'Scan PDF / Photo', href: '/purchases/new', icon: ShoppingBag },
      { label: 'Add Product', hint: 'Retail item', href: '/products/new', icon: PackagePlus },
    ],
  },
  {
    title: 'Shop & Reports',
    items: [
      { label: 'Cash Closing', hint: 'End-of-day tally', href: '/cash-closing', icon: Calculator },
      { label: 'Customers', hint: 'CRM & khata', href: '/customers', icon: UserPlus },
      { label: 'Import Stock', hint: 'CSV / Bill scan', href: '/inventory/import', icon: Boxes },
      { label: 'Reports', hint: 'P&L, GST & sales', href: '/reports', icon: BarChart3 },
    ],
  },
] as const;

export default function DashboardPage() {
  const { user, selectedBranchId, language, theme } = useApp();
  const [range, setRange] = useState('this_month');
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [visibleKeys, setVisibleKeys] = useState<string[]>(DEFAULT_VISIBLE);
  const [customizerOpen, setCustomizerOpen] = useState(false);
  const [showAllKpis, setShowAllKpis] = useState(false);

  const isDarkChart = theme === 'dark';

  const tooltipStyle = useMemo(
    () => ({
      backgroundColor: isDarkChart ? '#171A1F' : '#FFFFFF',
      border: isDarkChart ? '1px solid #2C313A' : '1px solid #DDDAD2',
      borderRadius: '6px',
      boxShadow: '0 4px 14px rgba(0,0,0,0.08)',
      color: isDarkChart ? '#F4F4F5' : '#18181B',
      fontSize: '12px',
    }),
    [isDarkChart]
  );

  const axisTickColor = isDarkChart ? '#A1A1AA' : '#52525B';
  const gridStroke = isDarkChart ? 'rgba(161,161,170,0.14)' : 'rgba(82,82,91,0.12)';

  useEffect(() => {
    const saved = window.localStorage.getItem('ph_dash_kpis');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) setVisibleKeys(parsed);
      } catch {
        /* ignore */
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const cacheKey = `ph_dash_cache:${range}:${selectedBranchId || 'all'}`;
    let hasCached = false;

    try {
      const raw = window.sessionStorage.getItem(cacheKey);
      if (raw) {
        const cached = JSON.parse(raw) as Record<string, unknown>;
        if (cached && typeof cached === 'object' && cached.kpis) {
          setData(cached);
          setLoading(false);
          hasCached = true;
        }
      }
    } catch {
      /* ignore corrupt cache */
    }

    if (hasCached) setRefreshing(true);
    else setLoading(true);

    const qs = new URLSearchParams({ range });
    if (selectedBranchId) qs.set('branchId', selectedBranchId);
    fetch(`/api/dashboard?${qs.toString()}`, { signal: controller.signal, cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('failed'))))
      .then((d) => {
        setData(d);
        setLoading(false);
        setRefreshing(false);
        try {
          window.sessionStorage.setItem(cacheKey, JSON.stringify(d));
        } catch {
          /* ignore storage quota */
        }
      })
      .catch((err) => {
        if (err?.name === 'AbortError') return;
        setLoading(false);
        setRefreshing(false);
      });

    return () => controller.abort();
  }, [range, selectedBranchId, reloadTick]);

  const greeting = getGreetingIST();
  const kpis = (data?.kpis as Record<string, number>) || {};
  const charts = (data?.charts as Record<string, Array<Record<string, unknown>>>) || {};

  const allKpiCards = useMemo(
    () => [
      { key: 'todaySales', label: "Today's Sales", value: formatINR(kpis.todaySalesPaise), href: '/invoices', icon: <ScanBarcode className="h-3.5 w-3.5 text-ink-subtle" /> },
      { key: 'yesterdaySales', label: "Yesterday's Sales", value: formatINR(kpis.yesterdaySalesPaise), href: '/invoices', icon: <TrendingUp className="h-3.5 w-3.5 text-ink-subtle" /> },
      { key: 'weeklySales', label: 'Weekly Sales', value: formatINR(kpis.weeklySalesPaise), href: '/reports', icon: <BarChart3 className="h-3.5 w-3.5 text-ink-subtle" /> },
      { key: 'monthlySales', label: 'Monthly Sales', value: formatINR(kpis.monthlySalesPaise), href: '/reports', icon: <BadgeIndianRupee className="h-3.5 w-3.5 text-ink-subtle" /> },
      { key: 'totalRevenue', label: 'Total Revenue', value: formatINR(kpis.totalRevenuePaise), href: '/reports', icon: <TrendingUp className="h-3.5 w-3.5 text-ink-subtle" /> },
      { key: 'grossProfit', label: 'Gross Profit', value: formatINR(kpis.grossProfitPaise), href: '/accounting', icon: <TrendingUp className="h-3.5 w-3.5 text-ink-subtle" /> },
      { key: 'netProfit', label: 'Net Profit', value: formatINR(kpis.netProfitPaise), href: '/accounting', icon: <BadgeIndianRupee className="h-3.5 w-3.5 text-ink-subtle" /> },
      { key: 'totalExpenses', label: 'Total Expenses', value: formatINR(kpis.totalExpensesPaise), href: '/expenses', icon: <TrendingDown className="h-3.5 w-3.5 text-ink-subtle" /> },
      { key: 'totalPurchases', label: 'Total Purchases', value: formatINR(kpis.totalPurchasesPaise), href: '/purchases', icon: <ShoppingBag className="h-3.5 w-3.5 text-ink-subtle" /> },
      { key: 'cashBalance', label: 'Cash Balance', value: formatINR(kpis.cashBalancePaise), href: '/cash-closing', icon: <Wallet className="h-3.5 w-3.5 text-ink-subtle" /> },
      { key: 'bankBalance', label: 'Bank Balance', value: formatINR(kpis.bankBalancePaise), href: '/bank-accounts', icon: <Landmark className="h-3.5 w-3.5 text-ink-subtle" /> },
      { key: 'upiCollection', label: 'UPI Collection', value: formatINR(kpis.upiCollectionPaise), href: '/upi-settings', icon: <QrCode className="h-3.5 w-3.5 text-ink-subtle" /> },
      { key: 'customerDues', label: 'Customer Dues', value: formatINR(kpis.customerDuesPaise), href: '/khata', icon: <BookOpen className="h-3.5 w-3.5 text-ink-subtle" /> },
      { key: 'supplierDues', label: 'Supplier Dues', value: formatINR(kpis.supplierDuesPaise), href: '/suppliers', icon: <CreditCard className="h-3.5 w-3.5 text-ink-subtle" /> },
      { key: 'totalCustomers', label: 'Total Customers', value: String(kpis.totalCustomers || 0), href: '/customers', icon: <Users className="h-3.5 w-3.5 text-ink-subtle" /> },
      { key: 'totalProducts', label: 'Total Products', value: String(kpis.totalProducts || 0), href: '/products', icon: <Package className="h-3.5 w-3.5 text-ink-subtle" /> },
      { key: 'availableStock', label: 'Available Stock', value: `${kpis.availableStock || 0} units`, href: '/inventory', icon: <Boxes className="h-3.5 w-3.5 text-ink-subtle" /> },
      { key: 'stockValue', label: 'Stock Value', value: formatINR(kpis.stockValuePaise), href: '/inventory', icon: <Boxes className="h-3.5 w-3.5 text-ink-subtle" /> },
      { key: 'pendingOrders', label: 'Pending Orders', value: String(kpis.pendingOrders || 0), href: '/orders', icon: <ClipboardList className="h-3.5 w-3.5 text-ink-subtle" /> },
      { key: 'completedOrders', label: 'Completed Orders', value: String(kpis.completedOrders || 0), href: '/orders', icon: <CheckCircle2 className="h-3.5 w-3.5 text-ink-subtle" /> },
      { key: 'todaysDeliveries', label: "Today's Deliveries", value: String(kpis.todaysDeliveries || 0), href: '/orders?filter=today', icon: <Truck className="h-3.5 w-3.5 text-ink-subtle" /> },
      { key: 'cancelledOrders', label: 'Cancelled Orders', value: String(kpis.cancelledOrders || 0), href: '/orders', icon: <AlertTriangle className="h-3.5 w-3.5 text-ink-subtle" /> },
      { key: 'lowStockCount', label: 'Low Stock Items', value: String(kpis.lowStockCount || 0), href: '/inventory', icon: <AlertTriangle className="h-3.5 w-3.5 text-ink-subtle" /> },
      { key: 'attendance', label: 'Staff Attendance', value: `${kpis.attendancePresent || 0}/${kpis.attendanceTotal || 0}`, href: '/attendance', icon: <CalendarCheck className="h-3.5 w-3.5 text-ink-subtle" /> },
    ],
    [kpis]
  );

  const toggleKey = (key: string) => {
    const next = visibleKeys.includes(key)
      ? visibleKeys.filter((k) => k !== key)
      : [...visibleKeys, key];
    setVisibleKeys(next);
    window.localStorage.setItem('ph_dash_kpis', JSON.stringify(next));
  };

  const resetDefaultKpis = () => {
    setVisibleKeys(DEFAULT_VISIBLE);
    window.localStorage.setItem('ph_dash_kpis', JSON.stringify(DEFAULT_VISIBLE));
  };

  const selectAllKpis = () => {
    const all = allKpiCards.map((c) => c.key);
    setVisibleKeys(all);
    window.localStorage.setItem('ph_dash_kpis', JSON.stringify(all));
  };

  const recentBills = (data?.recentBills as Array<Record<string, unknown>>) || [];
  const deliveryQueue = (data?.deliveryQueue as Array<Record<string, unknown>>) || [];
  const lowStockRows = (data?.lowStockRows as Array<Record<string, unknown>>) || [];
  const duePromises = (data?.duePromises as Array<Record<string, unknown>>) || [];
  const todayIso = todayISOIST();
  const dueTodayOrOverdue = duePromises.filter((dp) => {
    const dtStr = dp.due_date ? String(dp.due_date).slice(0, 10) : '';
    return Boolean(dtStr) && dtStr <= todayIso;
  });
  const dueTodayTotalPaise = dueTodayOrOverdue.reduce((s, dp) => s + Number(dp.outstanding_paise || 0), 0);
  const dailyTrend = charts.dailyTrend || [];
  const bestSellers = charts.bestSellers || [];
  const paymentDist = charts.paymentDist || [];
  const paymentTotal = paymentDist.reduce((sum, p) => sum + Number(p.value || 0), 0);
  const trendTotalSales = dailyTrend.reduce((sum, d) => sum + Number(d.sales || 0), 0);
  const trendTotalExpenses = dailyTrend.reduce((sum, d) => sum + Number(d.expenses || 0), 0);
  const hasTrendData = trendTotalSales > 0 || trendTotalExpenses > 0;

  const liquidBalancePaise = Number(kpis.cashBalancePaise || 0) + Number(kpis.bankBalancePaise || 0);
  const selectedKpis = allKpiCards.filter((c) => visibleKeys.includes(c.key));
  const displayedKpis = showAllKpis ? selectedKpis : selectedKpis.slice(0, 8);

  const istTodayLabel = useMemo(
    () =>
      new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        weekday: 'short',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }).format(new Date()),
    []
  );

  return (
    <div className="space-y-5 animate-fade-up">
      {/* 1. Clean Shop Overview Header */}
      <Card className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex items-center gap-2 text-[11.5px] font-mono text-ink-subtle">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
            <span>{istTodayLabel}</span>
            {refreshing && <span>· Syncing</span>}
          </div>

          <div>
            <h1 className="font-display font-semibold text-xl sm:text-[24px] tracking-[-0.02em] text-ink leading-tight">
              {greeting[language]}, {user?.name || 'Owner'}
            </h1>
            <p className="text-[13px] text-ink-subtle mt-1 max-w-xl">
              {t('dash.welcomeSub', language)}
            </p>
          </div>

          <div className="flex flex-wrap gap-2 pt-0.5">
            <Link href="/pos">
              <Button size="sm">
                <ScanBarcode className="h-3.5 w-3.5" /> New POS Bill
              </Button>
            </Link>
            <Link href="/orders?new=1">
              <Button size="sm" variant="secondary">
                <Plus className="h-3.5 w-3.5" /> Print Order
              </Button>
            </Link>
            <Link href="/quotations/new">
              <Button size="sm" variant="outline">
                <FileText className="h-3.5 w-3.5" /> Quotation
              </Button>
            </Link>
            <Link href="/ai">
              <Button size="sm" variant="outline">
                <MessageSquareText className="h-3.5 w-3.5" /> Assistant
              </Button>
            </Link>
          </div>
        </div>

        <div className="w-full lg:w-[340px] xl:w-[380px] shrink-0 rounded-[7px] overflow-hidden border border-surface-border bg-[#0E131B]">
          <img
            src="/images/print-hub-hero-banner.jpg"
            alt="PRINT HUB — All Types of Printing Solutions | Barhi, Jharkhand"
            className="w-full h-auto block object-cover aspect-[3/1]"
            fetchPriority="high"
          />
        </div>
      </Card>

      {/* 2. Today's Action Alerts Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <Link
          href="/orders?filter=today"
          className="group flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-[8px] border border-surface-border bg-surface-card hover:border-ink-subtle/50 transition-colors"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Truck className="h-4 w-4 text-ink-subtle shrink-0" />
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-ink-subtle truncate">Due Today</div>
              <div className="font-mono font-semibold text-sm text-ink tabular-nums leading-tight">{kpis.todaysDeliveries || 0} jobs</div>
            </div>
          </div>
          <ChevronRight className="h-3.5 w-3.5 text-ink-subtle shrink-0" />
        </Link>

        <Link
          href="/orders?filter=overdue"
          className={`group flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-[8px] border bg-surface-card transition-colors ${
            Number(kpis.overdueOrders || 0) > 0
              ? 'border-red-300 dark:border-red-500/40 hover:border-red-400'
              : 'border-surface-border hover:border-ink-subtle/50'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertTriangle className={`h-4 w-4 shrink-0 ${Number(kpis.overdueOrders || 0) > 0 ? 'text-danger' : 'text-ink-subtle'}`} />
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-ink-subtle truncate">Overdue Orders</div>
              <div className={`font-mono font-semibold text-sm tabular-nums leading-tight ${Number(kpis.overdueOrders || 0) > 0 ? 'text-danger' : 'text-ink'}`}>
                {kpis.overdueOrders || 0} jobs
              </div>
            </div>
          </div>
          <ChevronRight className="h-3.5 w-3.5 text-ink-subtle shrink-0" />
        </Link>

        <Link
          href="/orders?filter=balance"
          className="group flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-[8px] border border-surface-border bg-surface-card hover:border-ink-subtle/50 transition-colors"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Wallet className="h-4 w-4 text-ink-subtle shrink-0" />
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-ink-subtle truncate">Order Balance</div>
              <div className="font-mono font-semibold text-sm text-ink tabular-nums leading-tight truncate">
                {formatINR(kpis.pendingBalancePaise || 0)}
              </div>
            </div>
          </div>
          <ChevronRight className="h-3.5 w-3.5 text-ink-subtle shrink-0" />
        </Link>

        <Link
          href="/inventory"
          className={`group flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-[8px] border bg-surface-card transition-colors ${
            Number(kpis.lowStockCount || 0) > 0
              ? 'border-amber-300 dark:border-amber-500/40 hover:border-amber-400'
              : 'border-surface-border hover:border-ink-subtle/50'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Boxes className={`h-4 w-4 shrink-0 ${Number(kpis.lowStockCount || 0) > 0 ? 'text-warning' : 'text-ink-subtle'}`} />
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-ink-subtle truncate">Low Stock</div>
              <div className="font-mono font-semibold text-sm text-ink tabular-nums leading-tight">{kpis.lowStockCount || 0} items</div>
            </div>
          </div>
          <ChevronRight className="h-3.5 w-3.5 text-ink-subtle shrink-0" />
        </Link>
      </div>

      {/* 2B. Smart Autopilot Decisions (1-Click Recommended Business Actions) */}
      <SmartAutopilotPanel
        compact
        onOrderUpdated={() => setReloadTick((n) => n + 1)}
      />

      {/* 2C. Customer Payment Promise Alerts (Aaj Kis-Kis Se Paisa Lena Hai) */}
      <Card
        className={`p-4 space-y-3 border ${
          dueTodayOrOverdue.length > 0
            ? 'border-amber-500/45 bg-amber-500/[0.06]'
            : 'border-surface-border bg-surface-card'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 ${
                dueTodayOrOverdue.length > 0
                  ? 'bg-red-500/15 text-danger'
                  : 'bg-electric-blue/15 text-electric-blue'
              }`}
            >
              <CalendarClock className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-display font-bold text-sm text-ink">
                  Aaj Kis-Kis Se Paisa Lena Hai (Payment Promises)
                </h3>
                {dueTodayOrOverdue.length > 0 ? (
                  <Badge tone="red">
                    {dueTodayOrOverdue.length} Due Today · {formatINR(dueTodayTotalPaise)}
                  </Badge>
                ) : (
                  <Badge tone="slate">{duePromises.length} Scheduled</Badge>
                )}
              </div>
              <p className="text-[11.5px] text-ink-subtle truncate">
                {dueTodayOrOverdue.length > 0
                  ? 'In customers ne aaj ya isse pehle paisa dene ki date di thi — turant follow-up karein.'
                  : duePromises.length > 0
                  ? 'Aage ki promise dates scheduled hain; Khata se date update kar sakte hain.'
                  : 'Khata me har customer ID par Promise Date set karein — aaj lene wale dues yahan aur Bell me dikhenge.'}
              </p>
            </div>
          </div>
          <Link href="/khata">
            <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs shrink-0">
              Khata Dates <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </Link>
        </div>

        {duePromises.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
            {duePromises.slice(0, 6).map((dp) => {
              const pDate = String(dp.due_date || '').slice(0, 10);
              const isToday = pDate === todayIso;
              const isOverdue = Boolean(pDate) && pDate < todayIso;
              const digits = String(dp.mobile || '').replace(/\D/g, '').slice(-10);
              const waHref =
                digits.length === 10
                  ? `https://wa.me/91${digits}?text=${encodeURIComponent(
                      `Namaste ${String(dp.name)} ji, PRINT HUB se reminder hai: aapka ${formatINR(
                        Number(dp.outstanding_paise || 0)
                      )} payment (${formatDateIST(pDate)}) due hai. Kripya jama karne ki kripa karein. Dhanyavaad!`
                    )}`
                  : '';

              return (
                <div
                  key={String(dp.id)}
                  className={`rounded-xl bg-surface-card border px-3 py-2.5 flex items-center justify-between gap-2 text-xs ${
                    isToday || isOverdue ? 'border-amber-500/40' : 'border-surface-border'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Badge tone="blue" className="font-mono text-[10px]">
                        {String(dp.customer_code || 'CUST')}
                      </Badge>
                      <Badge tone={isOverdue || isToday ? 'red' : 'cyan'}>
                        {isToday ? 'Aaj Lena Hai' : isOverdue ? `Overdue ${formatDateIST(pDate)}` : formatDateIST(pDate)}
                      </Badge>
                    </div>
                    <Link
                      href={`/customers/${dp.id}`}
                      className="font-bold text-ink hover:text-electric-blue truncate block mt-1"
                    >
                      {String(dp.name)}
                    </Link>
                    <div className="font-mono font-bold text-danger text-[12px]">
                      {formatINR(Number(dp.outstanding_paise || 0))}
                    </div>
                  </div>
                  <div className="flex flex-col gap-1 shrink-0">
                    <Link href={`/payments/receive?customerId=${dp.id}`}>
                      <Button size="sm" variant="emerald" className="h-6 px-2 text-[10.5px] w-full">
                        Collect
                      </Button>
                    </Link>
                    {waHref && (
                      <a href={waHref} target="_blank" rel="noopener noreferrer">
                        <Button size="sm" variant="outline" className="h-6 px-2 text-[10.5px] w-full">
                          <MessageCircle className="h-3 w-3 text-emerald-600" /> Remind
                        </Button>
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* 3. Key Ledger Totals */}
      {loading && !data ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-card" />
          ))}
        </div>
      ) : (
        <div className={`grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 transition-opacity duration-150 ${refreshing ? 'opacity-80' : 'opacity-100'}`}>
          <Link href="/invoices" className="group block">
            <Card className="h-full p-4 flex flex-col justify-between gap-2.5 hover:border-ink-subtle/50 transition-colors">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-medium text-ink-subtle">Today&apos;s Sales</span>
                <ScanBarcode className="h-4 w-4 text-ink-subtle" />
              </div>
              <div className="font-mono font-semibold text-[22px] text-ink tabular-nums tracking-tight">
                {formatINR(kpis.todaySalesPaise)}
              </div>
              <div className="flex items-center justify-between text-[11px] text-ink-subtle pt-2 border-t border-surface-border">
                <span>Yesterday: <span className="font-mono text-ink-muted">{formatINR(kpis.yesterdaySalesPaise)}</span></span>
                <span className="text-ink-muted group-hover:text-ink font-medium inline-flex items-center gap-0.5">Bills <ArrowUpRight className="h-3 w-3" /></span>
              </div>
            </Card>
          </Link>

          <Link href="/khata" className="group block">
            <Card className="h-full p-4 flex flex-col justify-between gap-2.5 hover:border-ink-subtle/50 transition-colors">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-medium text-ink-subtle">Customer Dues</span>
                <BookOpen className="h-4 w-4 text-ink-subtle" />
              </div>
              <div className={`font-mono font-semibold text-[22px] tabular-nums tracking-tight ${Number(kpis.customerDuesPaise || 0) > 0 ? 'text-danger' : 'text-ink'}`}>
                {formatINR(kpis.customerDuesPaise)}
              </div>
              <div className="flex items-center justify-between text-[11px] text-ink-subtle pt-2 border-t border-surface-border">
                <span>Pending Khata</span>
                <span className="text-ink-muted group-hover:text-ink font-medium inline-flex items-center gap-0.5">Collect <ArrowUpRight className="h-3 w-3" /></span>
              </div>
            </Card>
          </Link>

          <Link href="/orders" className="group block">
            <Card className="h-full p-4 flex flex-col justify-between gap-2.5 hover:border-ink-subtle/50 transition-colors">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-medium text-ink-subtle">Pending Orders</span>
                <ClipboardList className="h-4 w-4 text-ink-subtle" />
              </div>
              <div className="font-mono font-semibold text-[22px] text-ink tabular-nums tracking-tight">
                {kpis.pendingOrders || 0} <span className="font-sans text-xs font-medium text-ink-subtle">jobs</span>
              </div>
              <div className="flex items-center justify-between text-[11px] text-ink-subtle pt-2 border-t border-surface-border">
                <span>Completed: <span className="font-mono text-ink-muted">{kpis.completedOrders || 0}</span></span>
                <span className="text-ink-muted group-hover:text-ink font-medium inline-flex items-center gap-0.5">Open <ArrowUpRight className="h-3 w-3" /></span>
              </div>
            </Card>
          </Link>

          <Link href="/accounting" className="group block">
            <Card className="h-full p-4 flex flex-col justify-between gap-2.5 hover:border-ink-subtle/50 transition-colors">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-medium text-ink-subtle">Cash + Bank</span>
                <Landmark className="h-4 w-4 text-ink-subtle" />
              </div>
              <div className="font-mono font-semibold text-[22px] text-ink tabular-nums tracking-tight">
                {formatINR(liquidBalancePaise)}
              </div>
              <div className="flex items-center justify-between text-[11px] text-ink-subtle pt-2 border-t border-surface-border">
                <span>UPI: <span className="font-mono text-ink-muted">{formatINR(kpis.upiCollectionPaise)}</span></span>
                <span className="text-ink-muted group-hover:text-ink font-medium inline-flex items-center gap-0.5">Ledger <ArrowUpRight className="h-3 w-3" /></span>
              </div>
            </Card>
          </Link>
        </div>
      )}

      {/* 4. Quick Workflows */}
      <Card className="p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 mb-3.5 border-b border-surface-border">
          <div>
            <h2 className="font-display font-semibold text-sm text-ink">
              {t('dash.quickActions', language)}
            </h2>
            <p className="text-xs text-ink-subtle">Daily counter, purchase, and report shortcuts</p>
          </div>
          <Link href="/help" className="text-xs font-medium text-ink-muted hover:text-ink inline-flex items-center gap-1">
            Shortcuts Guide <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {WORKFLOW_GROUPS.map((group) => (
            <div key={group.title} className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-subtle px-0.5">
                {group.title}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className="group flex items-start gap-2.5 p-2.5 rounded-[7px] bg-surface-low border border-surface-border hover:bg-surface-high/65 hover:border-ink-subtle/40 transition-colors"
                    >
                      <Icon className="h-4 w-4 text-ink-subtle group-hover:text-ink mt-0.5 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-ink truncate">{item.label}</div>
                        <div className="text-[10.5px] text-ink-subtle truncate">{item.hint}</div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* 5. Charts Row — Sales vs Expenses + Payment Mix */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <Card className="p-5 xl:col-span-8 flex flex-col">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
            <div>
              <h3 className="font-display font-bold text-base text-ink">Sales vs Expenses · Last 7 Days</h3>
              <p className="text-xs text-ink-subtle">Daily ₹ INR trend from completed bills &amp; expenses</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[5px] bg-surface-low border border-surface-border text-ink font-medium font-mono">
                <span className="h-2 w-2 rounded-[2px] bg-[#1D4ED8]" /> Sales ₹{trendTotalSales.toLocaleString('en-IN')}
              </span>
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[5px] bg-surface-low border border-surface-border text-ink font-medium font-mono">
                <span className="h-2 w-2 rounded-[2px] bg-[#BE185D]" /> Exp ₹{trendTotalExpenses.toLocaleString('en-IN')}
              </span>
              <Link href="/reports" className="text-xs font-medium text-ink-muted hover:text-ink inline-flex items-center gap-0.5 ml-1">
                Reports <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>

          <div className="relative h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={dailyTrend}>
                <defs>
                  <linearGradient id="salesFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#1D4ED8" stopOpacity={0.12} />
                    <stop offset="95%" stopColor="#1D4ED8" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="expFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#BE185D" stopOpacity={0.08} />
                    <stop offset="95%" stopColor="#BE185D" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: axisTickColor }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: axisTickColor }} axisLine={false} tickLine={false} width={54} />
                <Tooltip contentStyle={tooltipStyle} formatter={(val: unknown) => `₹${Number(val).toLocaleString('en-IN')}`} />
                <Area type="monotone" dataKey="sales" name="Sales (₹)" stroke="#1D4ED8" strokeWidth={2} fill="url(#salesFill)" />
                <Area type="monotone" dataKey="expenses" name="Expenses (₹)" stroke="#BE185D" strokeWidth={1.75} fill="url(#expFill)" />
              </AreaChart>
            </ResponsiveContainer>

            {!hasTrendData && !loading && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="pointer-events-auto text-center px-5 py-4 rounded-2xl bg-surface-card/95 border border-surface-border shadow-card space-y-2">
                  <div className="text-sm font-bold text-ink">Last 7 din me koi bill entry nahi hai</div>
                  <p className="text-[11px] text-ink-subtle">Pehla bill banate hi live graph yahan dikhne lagega.</p>
                  <Link href="/pos" className="inline-block">
                    <Button size="sm" className="mt-1">
                      <ScanBarcode className="h-3.5 w-3.5" /> Create First Bill
                    </Button>
                  </Link>
                </div>
              </div>
            )}
          </div>
        </Card>

        <Card className="p-5 xl:col-span-4 flex flex-col">
          <div className="flex items-start justify-between gap-2 mb-1">
            <div>
              <h3 className="font-display font-bold text-base text-ink">Payment Method Mix</h3>
              <p className="text-xs text-ink-subtle">Cash, UPI, Bank &amp; card collections</p>
            </div>
            <Link href="/payments" className="text-xs font-semibold text-electric-blue hover:underline shrink-0">View</Link>
          </div>

          {paymentDist.length === 0 ? (
            <div className="flex-1 min-h-[240px] flex flex-col items-center justify-center text-center gap-2 rounded-2xl bg-surface-low/60 border border-dashed border-surface-border mt-3 p-4">
              <QrCode className="h-8 w-8 text-ink-subtle opacity-45" />
              <div className="text-xs font-semibold text-ink">No collections yet</div>
              <p className="text-[11px] text-ink-subtle max-w-[200px]">POS billing ya Receive Payment se collection start karein.</p>
              <Link href="/payments/receive">
                <Button size="sm" variant="outline" className="mt-1">Receive Payment</Button>
              </Link>
            </div>
          ) : (
            <>
              <div className="relative h-[200px] mt-1">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={paymentDist} dataKey="value" nameKey="name" innerRadius={56} outerRadius={82} paddingAngle={3}>
                      {paymentDist.map((_, idx) => (
                        <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={tooltipStyle} formatter={(val: unknown) => `₹${Number(val).toLocaleString('en-IN')}`} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-[10px] font-bold uppercase text-ink-subtle">Total</span>
                  <span className="font-display font-extrabold text-base text-ink tabular-nums">
                    ₹{paymentTotal.toLocaleString('en-IN')}
                  </span>
                </div>
              </div>
              <div className="space-y-2 mt-2">
                {paymentDist.map((p, idx) => {
                  const val = Number(p.value || 0);
                  const pct = paymentTotal > 0 ? Math.round((val / paymentTotal) * 100) : 0;
                  const color = PIE_COLORS[idx % PIE_COLORS.length];
                  return (
                    <div key={String(p.name)} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-ink-muted">
                          <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: color }} />
                          {String(p.name)}
                        </span>
                        <span className="font-mono font-bold text-ink tabular-nums">
                          ₹{val.toLocaleString('en-IN')} <span className="text-ink-subtle font-normal">({pct}%)</span>
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-surface-high overflow-hidden">
                        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: color }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </Card>
      </div>

      {/* 6. Tier 2 — Customizable Detailed Metrics Grid */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <span className="text-xs font-bold text-ink mr-1 shrink-0">More Metrics</span>
            {RANGES.map((r) => (
              <button
                key={r.key}
                onClick={() => setRange(r.key)}
                className={`px-2.5 py-1 rounded-[5px] text-[11px] font-medium whitespace-nowrap transition-colors ${
                  range === r.key
                    ? 'bg-ink text-surface-card'
                    : 'bg-surface-card border border-surface-border text-ink-muted hover:text-ink'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {selectedKpis.length > 8 && (
              <Button variant="ghost" size="sm" onClick={() => setShowAllKpis((v) => !v)}>
                <Eye className="h-3.5 w-3.5" /> {showAllKpis ? 'Compact (8)' : `Show All (${selectedKpis.length})`}
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => setReloadTick((n) => n + 1)}
              title="Refresh dashboard data"
              aria-label="Refresh dashboard"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            </Button>
            <Button variant="outline" size="sm" onClick={() => setCustomizerOpen(true)}>
              <SlidersHorizontal className="h-3.5 w-3.5" /> {t('dash.customize', language)} ({visibleKeys.length}/24)
            </Button>
          </div>
        </div>

        {loading && !data ? (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {Array.from({ length: 8 }).map((_, i) => (
              <Skeleton key={i} className="h-20 rounded-card" />
            ))}
          </div>
        ) : (
          <div className={`grid grid-cols-2 md:grid-cols-4 gap-3 transition-opacity duration-200 ${refreshing ? 'opacity-80' : 'opacity-100'}`}>
            {displayedKpis.map((kpi) => (
              <Link key={kpi.key} href={kpi.href} className="group block">
                <Card className="p-3.5 h-full hover:border-ink-subtle/50 transition-colors">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-[11px] font-medium text-ink-subtle truncate">{kpi.label}</span>
                    {kpi.icon}
                  </div>
                  <div className="flex items-baseline justify-between gap-1">
                    <span className="font-mono font-semibold text-base sm:text-lg text-ink tabular-nums tracking-tight truncate">
                      {kpi.value}
                    </span>
                    <ArrowUpRight className="h-3 w-3 text-ink-subtle opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                  </div>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </div>

      {/* 7. Best Sellers + Live Activity Lists */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <Card className="p-5 xl:col-span-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="font-display font-bold text-base text-ink">Top Selling Items</h3>
              <p className="text-xs text-ink-subtle">Best revenue generators</p>
            </div>
            <Link href="/analytics" className="text-xs font-semibold text-electric-blue hover:underline inline-flex items-center gap-0.5">
              Analytics <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {bestSellers.length === 0 ? (
            <div className="flex-1 min-h-[210px] flex flex-col items-center justify-center text-center gap-2 rounded-2xl bg-surface-low/60 border border-dashed border-surface-border p-4">
              <BarChart3 className="h-8 w-8 text-ink-subtle opacity-45" />
              <div className="text-xs font-semibold text-ink">No sales ranking yet</div>
              <p className="text-[11px] text-ink-subtle">Services &amp; products bikne par top sellers yahan show honge.</p>
              <div className="flex gap-2 mt-1">
                <Link href="/services"><Button size="sm" variant="outline">Services</Button></Link>
                <Link href="/products"><Button size="sm" variant="outline">Products</Button></Link>
              </div>
            </div>
          ) : (
            <div className="h-[230px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={bestSellers}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 10, fill: axisTickColor }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: axisTickColor }} axisLine={false} tickLine={false} width={50} />
                  <Tooltip contentStyle={tooltipStyle} cursor={{ fill: isDarkChart ? 'rgba(37,99,235,0.12)' : 'rgba(6,182,212,0.08)' }} formatter={(val: unknown) => `₹${Number(val).toLocaleString('en-IN')}`} />
                  <Bar dataKey="revenue" name="Revenue (₹)" radius={[3, 3, 0, 0]} maxBarSize={38}>
                    {bestSellers.map((_, idx) => (
                      <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card className="p-5 xl:col-span-7 flex flex-col">
          <div className="flex items-center justify-between mb-3.5">
            <div>
              <h3 className="font-display font-bold text-base text-ink">Recent Bills</h3>
              <p className="text-xs text-ink-subtle">Click any invoice to view, print or send on WhatsApp</p>
            </div>
            <Link href="/invoices" className="text-xs font-semibold text-electric-blue hover:underline inline-flex items-center gap-0.5">
              View all <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="space-y-2 flex-1">
            {recentBills.length === 0 ? (
              <div className="min-h-[210px] flex flex-col items-center justify-center text-center gap-2 rounded-2xl bg-surface-low/60 border border-dashed border-surface-border p-5">
                <FileText className="h-8 w-8 text-ink-subtle opacity-45" />
                <div className="text-xs font-bold text-ink">No invoices recorded yet</div>
                <p className="text-[11px] text-ink-subtle max-w-xs">POS counter se apna pehla bill banayein — invoice PDF, WhatsApp &amp; ledger automatic update honge.</p>
                <Link href="/pos">
                  <Button size="sm" className="mt-1"><ScanBarcode className="h-3.5 w-3.5" /> Open POS Billing</Button>
                </Link>
              </div>
            ) : (
              recentBills.map((b) => (
                <Link
                  key={String(b.id)}
                  href={`/invoices/${b.id}`}
                  className="group flex items-center justify-between gap-3 px-3 py-2.5 rounded-[7px] border border-surface-border bg-surface-low hover:bg-surface-high/60 hover:border-ink-subtle/40 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileText className="h-4 w-4 text-ink-subtle shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-ink truncate">
                        <span className="font-mono font-semibold accent-text">{String(b.invoice_number)}</span> · {String(b.customer_name)}
                      </div>
                      <div className="text-[11px] text-ink-subtle truncate">
                        {String(b.first_item || 'Sale')} · {formatDateIST(String(b.sale_date))}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <div className="text-right">
                      <div className="font-mono font-semibold text-[13px] text-ink tabular-nums">{formatINR(Number(b.grand_total_paise))}</div>
                      <Badge tone={Number(b.due_paise) > 0 ? 'red' : 'green'}>
                        {Number(b.due_paise) > 0 ? `${formatINR(Number(b.due_paise))} due` : 'Paid'}
                      </Badge>
                    </div>
                    <ChevronRight className="h-3.5 w-3.5 text-ink-subtle shrink-0" />
                  </div>
                </Link>
              ))
            )}
          </div>
        </Card>
      </div>

      {/* 8. Delivery Queue & Low Stock Alerts */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <Card className="p-5">
          <div className="flex items-center justify-between mb-3.5">
            <h3 className="font-display font-bold text-base text-ink flex items-center gap-2">
              <Truck className="h-4 w-4 text-cyan-600 dark:text-cyan" /> Delivery Queue
              <Badge tone="cyan">{deliveryQueue.length}</Badge>
            </h3>
            <Link href="/orders" className="text-xs font-semibold text-electric-blue hover:underline inline-flex items-center gap-0.5">
              All Orders <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {deliveryQueue.length === 0 ? (
            <div className="py-6 text-center rounded-xl bg-surface-low/60 border border-dashed border-surface-border space-y-1.5">
              <CheckCircle2 className="h-6 w-6 text-emerald-500 mx-auto" />
              <div className="text-xs font-semibold text-ink">No pending print jobs</div>
              <Link href="/orders?new=1" className="text-[11px] font-semibold text-electric-blue hover:underline inline-block">
                + Create Print Order
              </Link>
            </div>
          ) : (
            <div className="space-y-2">
              {deliveryQueue.map((o) => (
                <Link
                  key={String(o.id)}
                  href={`/jobs/${o.id}`}
                  className="group flex items-center justify-between gap-2 p-2.5 rounded-xl bg-surface-low border border-surface-border hover:border-cyan-500/45 transition-all"
                >
                  <div className="min-w-0 pr-2">
                    <div className="text-xs font-bold text-ink truncate">{String(o.customer_name)}</div>
                    <div className="text-[11px] text-ink-subtle truncate">
                      {String(o.service_type)} · Due {formatDateIST(String(o.delivery_date))}
                    </div>
                  </div>
                  <Badge tone={o.priority === 'urgent' ? 'red' : o.status === 'ready' ? 'green' : 'blue'}>
                    {String(o.status).replace('_', ' ')}
                  </Badge>
                </Link>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between mb-3.5">
            <h3 className="font-display font-bold text-base text-ink flex items-center gap-2">
              <Boxes className="h-4 w-4 text-amber-600 dark:text-amber-400" /> Low Stock Alerts
              <Badge tone={lowStockRows.length > 0 ? 'yellow' : 'green'}>{lowStockRows.length}</Badge>
            </h3>
            <Link href="/inventory" className="text-xs font-semibold text-electric-blue hover:underline inline-flex items-center gap-0.5">
              Inventory <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {lowStockRows.length === 0 ? (
            <div className="py-6 text-center rounded-xl bg-emerald-500/[0.06] border border-dashed border-emerald-500/30 space-y-1">
              <CheckCircle2 className="h-6 w-6 text-emerald-500 mx-auto" />
              <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">All items healthy in stock!</div>
              <div className="text-[11px] text-ink-subtle">Koi item minimum stock se neeche nahi hai.</div>
            </div>
          ) : (
            <div className="space-y-2">
              {lowStockRows.map((item) => (
                <Link
                  key={String(item.id)}
                  href="/inventory"
                  className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-surface-low border border-surface-border hover:border-amber-500/45 transition-all"
                >
                  <div className="text-xs font-semibold text-ink truncate pr-2">{String(item.name)}</div>
                  <Badge tone="yellow" className="font-mono">
                    {Number(item.stock)} {String(item.unit)}
                  </Badge>
                </Link>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Customize KPI Modal */}
      <Modal
        open={customizerOpen}
        onClose={() => setCustomizerOpen(false)}
        title="Customize Dashboard Metrics"
        subtitle="Select which of the 24 live shop metrics appear in your More Metrics grid"
      >
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={selectAllKpis}>Select All (24)</Button>
            <Button size="sm" variant="outline" onClick={resetDefaultKpis}>Reset Default (12)</Button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {allKpiCards.map((c) => (
              <label key={c.key} className="flex items-center justify-between p-2.5 rounded-xl border border-surface-border bg-surface-low hover:bg-surface-high cursor-pointer transition-colors">
                <span className="text-xs font-semibold text-ink">{c.label}</span>
                <input
                  type="checkbox"
                  checked={visibleKeys.includes(c.key)}
                  onChange={() => toggleKey(c.key)}
                  className="rounded accent-electric-blue h-4 w-4"
                />
              </label>
            ))}
          </div>
        </div>
      </Modal>
    </div>
  );
}
