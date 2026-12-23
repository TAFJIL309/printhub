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
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  CreditCard,
  Eye,
  FileText,
  Landmark,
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
  Sparkles,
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
import { formatDateIST, formatINR, getGreetingIST } from '@/lib/format';
import { t } from '@/lib/i18n';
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

const PIE_COLORS = ['#06B6D4', '#2563EB', '#EC4899', '#10B981', '#EAB308', '#8B5CF6'];

const DEFAULT_VISIBLE = [
  'monthlySales', 'grossProfit', 'netProfit', 'totalExpenses',
  'cashBalance', 'bankBalance', 'upiCollection', 'lowStockCount',
  'supplierDues', 'totalCustomers', 'totalProducts', 'todaysDeliveries',
];

const WORKFLOW_GROUPS = [
  {
    title: 'Billing & Print Jobs',
    dot: '#06B6D4',
    items: [
      { label: 'POS Billing', hint: 'Fast counter bill', href: '/pos', icon: ScanBarcode, tint: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300' },
      { label: 'Print Order', hint: 'Design to delivery', href: '/orders?new=1', icon: Printer, tint: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
      { label: 'Flex Calc', hint: 'Sq.ft banner rate', href: '/flex-calculator', icon: Ruler, tint: 'bg-blue-500/15 text-electric-blue dark:text-blue-300' },
      { label: 'Quotation', hint: 'Estimate PDF/Print', href: '/quotations/new', icon: FileText, tint: 'bg-purple-500/15 text-purple-700 dark:text-purple-300' },
    ],
  },
  {
    title: 'Money & Stock',
    dot: '#EC4899',
    items: [
      { label: 'Receive Pay', hint: 'Clear customer due', href: '/payments/receive', icon: Wallet, tint: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
      { label: 'Add Expense', hint: 'Daily shop spends', href: '/expenses', icon: TrendingDown, tint: 'bg-rose-500/15 text-rose-700 dark:text-rose-300' },
      { label: 'Purchase Bill', hint: 'Scan PDF / Photo', href: '/purchases/new', icon: ShoppingBag, tint: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
      { label: 'Add Product', hint: 'Retail item + photo', href: '/products/new', icon: PackagePlus, tint: 'bg-pink-500/15 text-pink-700 dark:text-pink-300' },
    ],
  },
  {
    title: 'Shop & Reports',
    dot: '#EAB308',
    items: [
      { label: 'Cash Closing', hint: 'End-of-day tally', href: '/cash-closing', icon: Calculator, tint: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300' },
      { label: 'Customers', hint: 'Directory & khata', href: '/customers', icon: UserPlus, tint: 'bg-blue-500/15 text-electric-blue dark:text-blue-300' },
      { label: 'Import Stock', hint: 'Bulk CSV / Excel', href: '/inventory/import', icon: Boxes, tint: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300' },
      { label: 'Reports', hint: 'P&L, GST & sales', href: '/reports', icon: BarChart3, tint: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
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

  const isDarkChart =
    theme === 'dark' ||
    (theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  const tooltipStyle = useMemo(
    () => ({
      backgroundColor: isDarkChart ? '#0F172A' : '#FFFEFA',
      border: isDarkChart ? '1px solid rgba(71,85,105,0.75)' : '1px solid #E5DEC9',
      borderRadius: '12px',
      boxShadow: isDarkChart ? '0 12px 32px -4px rgba(0,0,0,0.55)' : '0 8px 24px -4px rgba(15,23,42,0.12)',
      color: isDarkChart ? '#F1F5F9' : '#0F172A',
      fontSize: '12px',
    }),
    [isDarkChart]
  );

  const axisTickColor = isDarkChart ? '#94A3B8' : '#64748B';
  const gridStroke = isDarkChart ? 'rgba(148,163,184,0.12)' : 'rgba(148,163,184,0.22)';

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
      { key: 'todaySales', label: "Today's Sales", value: formatINR(kpis.todaySalesPaise), href: '/invoices', icon: <ScanBarcode className="h-4 w-4 text-electric-blue" />, accent: 'bg-blue-500/15' },
      { key: 'yesterdaySales', label: "Yesterday's Sales", value: formatINR(kpis.yesterdaySalesPaise), href: '/invoices', icon: <TrendingUp className="h-4 w-4 text-cyan-600 dark:text-cyan" />, accent: 'bg-cyan-500/15' },
      { key: 'weeklySales', label: 'Weekly Sales', value: formatINR(kpis.weeklySalesPaise), href: '/reports', icon: <BarChart3 className="h-4 w-4 text-electric-blue" />, accent: 'bg-blue-500/15' },
      { key: 'monthlySales', label: 'Monthly Sales', value: formatINR(kpis.monthlySalesPaise), href: '/reports', icon: <BadgeIndianRupee className="h-4 w-4 text-purple-600 dark:text-purple" />, accent: 'bg-purple-500/15' },
      { key: 'totalRevenue', label: 'Total Revenue', value: formatINR(kpis.totalRevenuePaise), href: '/reports', icon: <TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />, accent: 'bg-emerald-500/15' },
      { key: 'grossProfit', label: 'Gross Profit', value: formatINR(kpis.grossProfitPaise), href: '/accounting', icon: <TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />, accent: 'bg-emerald-500/15' },
      { key: 'netProfit', label: 'Net Profit', value: formatINR(kpis.netProfitPaise), href: '/accounting', icon: <BadgeIndianRupee className="h-4 w-4 text-cyan-600 dark:text-cyan" />, accent: 'bg-cyan-500/15' },
      { key: 'totalExpenses', label: 'Total Expenses', value: formatINR(kpis.totalExpensesPaise), href: '/expenses', icon: <TrendingDown className="h-4 w-4 text-danger" />, accent: 'bg-red-500/15' },
      { key: 'totalPurchases', label: 'Total Purchases', value: formatINR(kpis.totalPurchasesPaise), href: '/purchases', icon: <ShoppingBag className="h-4 w-4 text-amber-600 dark:text-amber-400" />, accent: 'bg-amber-500/15' },
      { key: 'cashBalance', label: 'Cash Balance', value: formatINR(kpis.cashBalancePaise), href: '/cash-closing', icon: <Wallet className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />, accent: 'bg-emerald-500/15' },
      { key: 'bankBalance', label: 'Bank Balance', value: formatINR(kpis.bankBalancePaise), href: '/bank-accounts', icon: <Landmark className="h-4 w-4 text-electric-blue" />, accent: 'bg-blue-500/15' },
      { key: 'upiCollection', label: 'UPI Collection', value: formatINR(kpis.upiCollectionPaise), href: '/upi-settings', icon: <QrCode className="h-4 w-4 text-magenta" />, accent: 'bg-pink-500/15' },
      { key: 'customerDues', label: 'Customer Dues', value: formatINR(kpis.customerDuesPaise), href: '/khata', icon: <BookOpen className="h-4 w-4 text-danger" />, accent: 'bg-red-500/15' },
      { key: 'supplierDues', label: 'Supplier Dues', value: formatINR(kpis.supplierDuesPaise), href: '/suppliers', icon: <CreditCard className="h-4 w-4 text-amber-600 dark:text-amber-400" />, accent: 'bg-amber-500/15' },
      { key: 'totalCustomers', label: 'Total Customers', value: String(kpis.totalCustomers || 0), href: '/customers', icon: <Users className="h-4 w-4 text-electric-blue" />, accent: 'bg-blue-500/15' },
      { key: 'totalProducts', label: 'Total Products', value: String(kpis.totalProducts || 0), href: '/products', icon: <Package className="h-4 w-4 text-cyan-600 dark:text-cyan" />, accent: 'bg-cyan-500/15' },
      { key: 'availableStock', label: 'Available Stock', value: `${kpis.availableStock || 0} units`, href: '/inventory', icon: <Boxes className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />, accent: 'bg-emerald-500/15' },
      { key: 'stockValue', label: 'Stock Value', value: formatINR(kpis.stockValuePaise), href: '/inventory', icon: <Boxes className="h-4 w-4 text-purple-600 dark:text-purple" />, accent: 'bg-purple-500/15' },
      { key: 'pendingOrders', label: 'Pending Orders', value: String(kpis.pendingOrders || 0), href: '/orders', icon: <ClipboardList className="h-4 w-4 text-magenta" />, accent: 'bg-pink-500/15' },
      { key: 'completedOrders', label: 'Completed Orders', value: String(kpis.completedOrders || 0), href: '/orders', icon: <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />, accent: 'bg-emerald-500/15' },
      { key: 'todaysDeliveries', label: "Today's Deliveries", value: String(kpis.todaysDeliveries || 0), href: '/orders?filter=today', icon: <Truck className="h-4 w-4 text-cyan-600 dark:text-cyan" />, accent: 'bg-cyan-500/15' },
      { key: 'cancelledOrders', label: 'Cancelled Orders', value: String(kpis.cancelledOrders || 0), href: '/orders', icon: <AlertTriangle className="h-4 w-4 text-danger" />, accent: 'bg-red-500/15' },
      { key: 'lowStockCount', label: 'Low Stock Items', value: String(kpis.lowStockCount || 0), href: '/inventory', icon: <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />, accent: 'bg-amber-500/15' },
      { key: 'attendance', label: 'Staff Attendance', value: `${kpis.attendancePresent || 0}/${kpis.attendanceTotal || 0}`, href: '/attendance', icon: <CalendarCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />, accent: 'bg-emerald-500/15' },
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
      {/* 1. Compact Split Hero Command Banner — Uncropped Banner + Above-the-Fold Actions */}
      <div className="relative overflow-hidden rounded-[22px] bg-[#020B24] text-white border border-blue-900/50 dark:border-slate-700/70 shadow-glass">
        {/* Ambient CMYK Glows */}
        <div className="pointer-events-none absolute -top-24 -left-24 h-64 w-64 rounded-full bg-cyan/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 right-1/3 h-56 w-56 rounded-full bg-magenta/15 blur-3xl" />

        <div className="relative z-10 p-4 sm:p-5 lg:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="min-w-0 flex-1 space-y-3">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-semibold text-cyan">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span>{istTodayLabel}</span>
              {refreshing && <span className="text-white/80">· Syncing…</span>}
            </div>

            <div>
              <h1 className="font-display font-extrabold text-2xl sm:text-[28px] leading-tight tracking-tight text-white">
                {greeting[language]}, {user?.name || 'Owner'}!
              </h1>
              <p className="text-xs sm:text-sm text-slate-300 mt-1 max-w-xl">
                {t('dash.welcomeSub', language)}
              </p>
            </div>

            <div className="flex flex-wrap gap-2 pt-0.5">
              <Link href="/pos">
                <Button size="sm" className="h-9 px-4 bg-gradient-to-r from-cyan to-electric-blue hover:opacity-95 text-white shadow-glow font-bold">
                  <ScanBarcode className="h-4 w-4" /> New POS Bill
                </Button>
              </Link>
              <Link href="/orders?new=1">
                <Button size="sm" variant="emerald" className="h-9 px-3.5 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-white font-semibold">
                  <Plus className="h-4 w-4" /> Print Order
                </Button>
              </Link>
              <Link href="/quotations/new">
                <Button size="sm" variant="outline" className="h-9 px-3.5 bg-white/10 border-white/20 text-white hover:bg-white/20">
                  <FileText className="h-4 w-4" /> Quotation
                </Button>
              </Link>
              <Link href="/ai">
                <Button size="sm" variant="outline" className="h-9 px-3.5 bg-purple-500/20 border-purple-400/35 text-purple-100 hover:bg-purple-500/30">
                  <Sparkles className="h-4 w-4" /> Ask AI
                </Button>
              </Link>
            </div>
          </div>

          {/* Crisp Framed Brand Artwork */}
          <div className="w-full lg:w-[390px] xl:w-[440px] shrink-0 rounded-2xl overflow-hidden border border-white/15 shadow-2xl bg-[#020B24]">
            <img
              src="/images/print-hub-hero-banner.jpg"
              alt="PRINT HUB — All Types of Printing Solutions | Barhi, Jharkhand"
              className="w-full h-auto block object-cover aspect-[3/1]"
              fetchPriority="high"
            />
          </div>
        </div>
        <div className="cmyk-bar" />
      </div>

      {/* 2. Today's Action Alerts Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <Link
          href="/orders?filter=today"
          className="group flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl border border-cyan-500/25 bg-cyan-500/[0.06] dark:bg-cyan-500/10 hover:border-cyan-500/50 transition-all"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="h-8 w-8 rounded-xl bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 flex items-center justify-center shrink-0">
              <Truck className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-ink-subtle truncate">Due Today</div>
              <div className="font-display font-extrabold text-base text-ink tabular-nums leading-tight">{kpis.todaysDeliveries || 0} Jobs</div>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-ink-subtle group-hover:translate-x-0.5 transition-transform shrink-0" />
        </Link>

        <Link
          href="/orders?filter=overdue"
          className={`group flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl border transition-all ${
            Number(kpis.overdueOrders || 0) > 0
              ? 'border-red-500/35 bg-red-500/[0.08] hover:border-red-500/60'
              : 'border-surface-border bg-surface-card hover:border-electric-blue/35'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className={`h-8 w-8 rounded-xl flex items-center justify-center shrink-0 ${Number(kpis.overdueOrders || 0) > 0 ? 'bg-red-500/15 text-danger' : 'bg-surface-high text-ink-subtle'}`}>
              <AlertTriangle className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-ink-subtle truncate">Overdue Orders</div>
              <div className={`font-display font-extrabold text-base tabular-nums leading-tight ${Number(kpis.overdueOrders || 0) > 0 ? 'text-danger' : 'text-ink'}`}>
                {kpis.overdueOrders || 0} Jobs
              </div>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-ink-subtle group-hover:translate-x-0.5 transition-transform shrink-0" />
        </Link>

        <Link
          href="/orders?filter=balance"
          className="group flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.06] dark:bg-emerald-500/10 hover:border-emerald-500/50 transition-all"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="h-8 w-8 rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
              <Wallet className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-ink-subtle truncate">Order Balance</div>
              <div className="font-display font-extrabold text-base text-emerald-700 dark:text-emerald-300 tabular-nums leading-tight truncate">
                {formatINR(kpis.pendingBalancePaise || 0)}
              </div>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-ink-subtle group-hover:translate-x-0.5 transition-transform shrink-0" />
        </Link>

        <Link
          href="/inventory"
          className={`group flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl border transition-all ${
            Number(kpis.lowStockCount || 0) > 0
              ? 'border-amber-500/35 bg-amber-500/[0.08] hover:border-amber-500/60'
              : 'border-surface-border bg-surface-card hover:border-electric-blue/35'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className={`h-8 w-8 rounded-xl flex items-center justify-center shrink-0 ${Number(kpis.lowStockCount || 0) > 0 ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300' : 'bg-surface-high text-ink-subtle'}`}>
              <Boxes className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-ink-subtle truncate">Low Stock</div>
              <div className="font-display font-extrabold text-base text-ink tabular-nums leading-tight">{kpis.lowStockCount || 0} Items</div>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-ink-subtle group-hover:translate-x-0.5 transition-transform shrink-0" />
        </Link>
      </div>

      {/* 3. Tier 1 — 4 CMYK-Accented Hero KPI Cards (Clickable!) */}
      {loading && !data ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-28 rounded-card" />
          ))}
        </div>
      ) : (
        <div className={`grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5 transition-opacity duration-200 ${refreshing ? 'opacity-80' : 'opacity-100'}`}>
          <Link href="/invoices" className="group block">
            <Card className="h-full overflow-hidden hover:shadow-card-hover hover:-translate-y-0.5 hover:border-cyan-500/45">
              <div className="h-1 w-full bg-gradient-to-r from-cyan to-electric-blue" />
              <div className="p-4 flex flex-col justify-between gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-cyan-700 dark:text-cyan-300">Today&apos;s Sales</span>
                  <span className="h-9 w-9 rounded-xl bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 flex items-center justify-center group-hover:scale-110 transition-transform">
                    <ScanBarcode className="h-4 w-4" />
                  </span>
                </div>
                <div className="font-display font-extrabold text-2xl sm:text-[26px] text-ink tabular-nums tracking-tight">
                  {formatINR(kpis.todaySalesPaise)}
                </div>
                <div className="flex items-center justify-between text-[11px] text-ink-subtle pt-1 border-t border-surface-border">
                  <span>Yesterday: <strong className="font-mono text-ink-muted">{formatINR(kpis.yesterdaySalesPaise)}</strong></span>
                  <span className="text-cyan-700 dark:text-cyan-300 font-semibold inline-flex items-center gap-0.5">Bills <ArrowUpRight className="h-3 w-3" /></span>
                </div>
              </div>
            </Card>
          </Link>

          <Link href="/khata" className="group block">
            <Card className="h-full overflow-hidden hover:shadow-card-hover hover:-translate-y-0.5 hover:border-pink-500/45">
              <div className="h-1 w-full bg-gradient-to-r from-magenta to-rose-500" />
              <div className="p-4 flex flex-col justify-between gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-pink-700 dark:text-pink-300">Customer Dues</span>
                  <span className="h-9 w-9 rounded-xl bg-pink-500/15 text-magenta flex items-center justify-center group-hover:scale-110 transition-transform">
                    <BookOpen className="h-4 w-4" />
                  </span>
                </div>
                <div className="font-display font-extrabold text-2xl sm:text-[26px] text-ink tabular-nums tracking-tight">
                  {formatINR(kpis.customerDuesPaise)}
                </div>
                <div className="flex items-center justify-between text-[11px] text-ink-subtle pt-1 border-t border-surface-border">
                  <span>Pending Khata</span>
                  <span className="text-pink-700 dark:text-pink-300 font-semibold inline-flex items-center gap-0.5">Collect <ArrowUpRight className="h-3 w-3" /></span>
                </div>
              </div>
            </Card>
          </Link>

          <Link href="/orders" className="group block">
            <Card className="h-full overflow-hidden hover:shadow-card-hover hover:-translate-y-0.5 hover:border-electric-blue/45">
              <div className="h-1 w-full bg-gradient-to-r from-electric-blue to-purple" />
              <div className="p-4 flex flex-col justify-between gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-electric-blue dark:text-blue-300">Pending Orders</span>
                  <span className="h-9 w-9 rounded-xl bg-blue-500/15 text-electric-blue dark:text-blue-300 flex items-center justify-center group-hover:scale-110 transition-transform">
                    <ClipboardList className="h-4 w-4" />
                  </span>
                </div>
                <div className="font-display font-extrabold text-2xl sm:text-[26px] text-ink tabular-nums tracking-tight">
                  {kpis.pendingOrders || 0} <span className="text-sm font-semibold text-ink-subtle">jobs</span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-ink-subtle pt-1 border-t border-surface-border">
                  <span>Completed: <strong className="font-mono text-ink-muted">{kpis.completedOrders || 0}</strong></span>
                  <span className="text-electric-blue dark:text-blue-300 font-semibold inline-flex items-center gap-0.5">Open <ArrowUpRight className="h-3 w-3" /></span>
                </div>
              </div>
            </Card>
          </Link>

          <Link href="/accounting" className="group block">
            <Card className="h-full overflow-hidden hover:shadow-card-hover hover:-translate-y-0.5 hover:border-emerald-500/45">
              <div className="h-1 w-full bg-gradient-to-r from-golden-yellow via-emerald-400 to-teal-500" />
              <div className="p-4 flex flex-col justify-between gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">Cash + Bank</span>
                  <span className="h-9 w-9 rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 flex items-center justify-center group-hover:scale-110 transition-transform">
                    <Landmark className="h-4 w-4" />
                  </span>
                </div>
                <div className="font-display font-extrabold text-2xl sm:text-[26px] text-ink tabular-nums tracking-tight">
                  {formatINR(liquidBalancePaise)}
                </div>
                <div className="flex items-center justify-between text-[11px] text-ink-subtle pt-1 border-t border-surface-border">
                  <span>UPI Total: <strong className="font-mono text-ink-muted">{formatINR(kpis.upiCollectionPaise)}</strong></span>
                  <span className="text-emerald-700 dark:text-emerald-300 font-semibold inline-flex items-center gap-0.5">Ledger <ArrowUpRight className="h-3 w-3" /></span>
                </div>
              </div>
            </Card>
          </Link>
        </div>
      )}

      {/* 4. User-Friendly Daily Workflow Launcher (3 Clear Groups) */}
      <Card className="p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="font-display font-bold text-base text-ink flex items-center gap-2">
              {t('dash.quickActions', language)}
              <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                <span className="h-2 w-2 rounded-full bg-cyan" />
                <span className="h-2 w-2 rounded-full bg-magenta" />
                <span className="h-2 w-2 rounded-full bg-golden-yellow" />
                <span className="h-2 w-2 rounded-full bg-deep-navy dark:bg-slate-200" />
              </span>
            </h2>
            <p className="text-xs text-ink-subtle">Har daily kaam ke liye one-click shortcuts</p>
          </div>
          <Link href="/help" className="text-xs font-semibold text-electric-blue hover:underline inline-flex items-center gap-1">
            Shortcuts Guide <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {WORKFLOW_GROUPS.map((group) => (
            <div key={group.title} className="rounded-2xl bg-surface-low/80 border border-surface-border p-3 space-y-2.5">
              <div className="flex items-center gap-2 px-1">
                <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: group.dot }} />
                <span className="text-[11px] font-bold uppercase tracking-wider text-ink-subtle">{group.title}</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className="group flex flex-col gap-1.5 p-2.5 rounded-xl bg-surface-card border border-surface-border hover:border-electric-blue/45 hover:shadow-sm hover:-translate-y-0.5 transition-all"
                    >
                      <span className={`h-8 w-8 rounded-lg ${item.tint} flex items-center justify-center group-hover:scale-105 transition-transform`}>
                        <Icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-ink truncate">{item.label}</div>
                        <div className="text-[10px] text-ink-subtle truncate">{item.hint}</div>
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
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-500/10 text-electric-blue dark:text-blue-300 font-semibold font-mono">
                <span className="h-2 w-2 rounded-full bg-electric-blue" /> Sales ₹{trendTotalSales.toLocaleString('en-IN')}
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-pink-500/10 text-pink-700 dark:text-pink-300 font-semibold font-mono">
                <span className="h-2 w-2 rounded-full bg-magenta" /> Exp ₹{trendTotalExpenses.toLocaleString('en-IN')}
              </span>
              <Link href="/reports" className="text-xs font-semibold text-electric-blue hover:underline inline-flex items-center gap-0.5 ml-1">
                Reports <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>

          <div className="relative h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={dailyTrend}>
                <defs>
                  <linearGradient id="salesFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563EB" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#2563EB" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="expFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#EC4899" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#EC4899" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11.5, fill: axisTickColor }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11.5, fill: axisTickColor }} axisLine={false} tickLine={false} width={54} />
                <Tooltip contentStyle={tooltipStyle} formatter={(val: unknown) => `₹${Number(val).toLocaleString('en-IN')}`} />
                <Area type="monotone" dataKey="sales" name="Sales (₹)" stroke="#2563EB" strokeWidth={2.5} fill="url(#salesFill)" />
                <Area type="monotone" dataKey="expenses" name="Expenses (₹)" stroke="#EC4899" strokeWidth={2} fill="url(#expFill)" />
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
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap transition-all ${
                  range === r.key
                    ? 'bg-electric-blue text-white shadow-sm'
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
                <Card className="p-3.5 h-full hover:shadow-card-hover hover:-translate-y-0.5 hover:border-electric-blue/40">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-[11px] font-semibold text-ink-subtle truncate">{kpi.label}</span>
                    <div className={`h-7 w-7 rounded-lg ${kpi.accent} flex items-center justify-center shrink-0 group-hover:scale-110 transition-transform`}>
                      {kpi.icon}
                    </div>
                  </div>
                  <div className="flex items-baseline justify-between gap-1">
                    <span className="font-display font-extrabold text-lg sm:text-xl text-ink tabular-nums tracking-tight truncate">
                      {kpi.value}
                    </span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-ink-subtle opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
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
                  <Bar dataKey="revenue" name="Revenue (₹)" radius={[8, 8, 0, 0]} maxBarSize={42}>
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
                  className="group flex items-center justify-between gap-3 p-3 rounded-2xl border border-surface-border bg-surface-low hover:bg-surface-card hover:border-electric-blue/50 transition-all"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="h-9 w-9 rounded-xl bg-electric-blue/10 text-electric-blue flex items-center justify-center shrink-0">
                      <FileText className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-ink truncate">
                        <span className="font-mono text-electric-blue dark:text-cyan">{String(b.invoice_number)}</span> · {String(b.customer_name)}
                      </div>
                      <div className="text-[11px] text-ink-subtle truncate">
                        {String(b.first_item || 'Sale')} · {formatDateIST(String(b.sale_date))}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <div className="text-right">
                      <div className="font-display font-bold text-sm text-ink tabular-nums">{formatINR(Number(b.grand_total_paise))}</div>
                      <Badge tone={Number(b.due_paise) > 0 ? 'red' : 'green'}>
                        {Number(b.due_paise) > 0 ? `${formatINR(Number(b.due_paise))} due` : 'Paid'}
                      </Badge>
                    </div>
                    <ChevronRight className="h-4 w-4 text-ink-subtle group-hover:translate-x-0.5 transition-transform" />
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
