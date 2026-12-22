'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowUpRight,
  BadgeIndianRupee,
  BarChart3,
  BookOpen,
  Boxes,
  Calculator,
  CalendarCheck,
  ClipboardList,
  CreditCard,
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

const PIE_COLORS = ['#2563EB', '#06B6D4', '#EC4899', '#10B981', '#FACC15', '#8B5CF6'];

const DEFAULT_VISIBLE = [
  'todaySales', 'customerDues', 'supplierDues', 'pendingOrders',
  'monthlySales', 'grossProfit', 'netProfit', 'totalExpenses',
  'cashBalance', 'bankBalance', 'upiCollection', 'lowStockCount',
];

export default function DashboardPage() {
  const { user, selectedBranchId, language, theme } = useApp();
  const [range, setRange] = useState('this_month');
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [visibleKeys, setVisibleKeys] = useState<string[]>(DEFAULT_VISIBLE);
  const [customizerOpen, setCustomizerOpen] = useState(false);

  const isDarkChart =
    theme === 'dark' ||
    (theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  const tooltipStyle = useMemo(
    () => ({
      backgroundColor: isDarkChart ? '#0F172A' : '#FFFFFF',
      border: isDarkChart ? '1px solid rgba(71,85,105,0.75)' : '1px solid rgba(203,213,225,0.85)',
      borderRadius: '12px',
      boxShadow: isDarkChart ? '0 12px 32px -4px rgba(0,0,0,0.55)' : '0 8px 24px -4px rgba(15,23,42,0.12)',
      color: isDarkChart ? '#F1F5F9' : '#0F172A',
      fontSize: '12px',
    }),
    [isDarkChart]
  );

  const axisTickColor = isDarkChart ? '#94A3B8' : '#64748B';
  const gridStroke = isDarkChart ? 'rgba(148,163,184,0.12)' : 'rgba(148,163,184,0.25)';

  useEffect(() => {
    const saved = window.localStorage.getItem('ph_dash_kpis');
    if (saved) {
      try { setVisibleKeys(JSON.parse(saved)); } catch { /* ignore */ }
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

    if (hasCached) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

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

    return () => {
      controller.abort();
    };
  }, [range, selectedBranchId, reloadTick]);

  const greeting = getGreetingIST();
  const kpis = (data?.kpis as Record<string, number>) || {};
  const charts = (data?.charts as Record<string, Array<Record<string, unknown>>>) || {};

  const allKpiCards = useMemo(
    () => [
      { key: 'todaySales', label: "Today's Sales", value: formatINR(kpis.todaySalesPaise), icon: <ScanBarcode className="h-4 w-4 text-electric-blue" />, accent: 'bg-blue-500/10' },
      { key: 'yesterdaySales', label: "Yesterday's Sales", value: formatINR(kpis.yesterdaySalesPaise), icon: <TrendingUp className="h-4 w-4 text-cyan" />, accent: 'bg-cyan-500/10' },
      { key: 'weeklySales', label: 'Weekly Sales', value: formatINR(kpis.weeklySalesPaise), icon: <BarChart3 className="h-4 w-4 text-electric-blue" />, accent: 'bg-blue-500/10' },
      { key: 'monthlySales', label: 'Monthly Sales', value: formatINR(kpis.monthlySalesPaise), icon: <BadgeIndianRupee className="h-4 w-4 text-purple" />, accent: 'bg-purple-500/10' },
      { key: 'totalRevenue', label: 'Total Revenue', value: formatINR(kpis.totalRevenuePaise), icon: <TrendingUp className="h-4 w-4 text-emerald-green" />, accent: 'bg-emerald-500/10' },
      { key: 'grossProfit', label: 'Gross Profit', value: formatINR(kpis.grossProfitPaise), icon: <TrendingUp className="h-4 w-4 text-emerald-green" />, accent: 'bg-emerald-500/10' },
      { key: 'netProfit', label: 'Net Profit', value: formatINR(kpis.netProfitPaise), icon: <BadgeIndianRupee className="h-4 w-4 text-cyan" />, accent: 'bg-cyan-500/10' },
      { key: 'totalExpenses', label: 'Total Expenses', value: formatINR(kpis.totalExpensesPaise), icon: <TrendingDown className="h-4 w-4 text-danger" />, accent: 'bg-red-500/10' },
      { key: 'totalPurchases', label: 'Total Purchases', value: formatINR(kpis.totalPurchasesPaise), icon: <ShoppingBag className="h-4 w-4 text-amber-600" />, accent: 'bg-amber-500/10' },
      { key: 'cashBalance', label: 'Cash Balance', value: formatINR(kpis.cashBalancePaise), icon: <Wallet className="h-4 w-4 text-emerald-green" />, accent: 'bg-emerald-500/10' },
      { key: 'bankBalance', label: 'Bank Balance', value: formatINR(kpis.bankBalancePaise), icon: <Landmark className="h-4 w-4 text-electric-blue" />, accent: 'bg-blue-500/10' },
      { key: 'upiCollection', label: 'UPI Collection', value: formatINR(kpis.upiCollectionPaise), icon: <QrCode className="h-4 w-4 text-magenta" />, accent: 'bg-pink-500/10' },
      { key: 'customerDues', label: 'Customer Dues', value: formatINR(kpis.customerDuesPaise), icon: <BookOpen className="h-4 w-4 text-danger" />, accent: 'bg-red-500/10' },
      { key: 'supplierDues', label: 'Supplier Dues', value: formatINR(kpis.supplierDuesPaise), icon: <Truck className="h-4 w-4 text-amber-600" />, accent: 'bg-amber-500/10' },
      { key: 'totalCustomers', label: 'Total Customers', value: String(kpis.totalCustomers || 0), icon: <Users className="h-4 w-4 text-electric-blue" />, accent: 'bg-blue-500/10' },
      { key: 'totalProducts', label: 'Total Products', value: String(kpis.totalProducts || 0), icon: <Package className="h-4 w-4 text-cyan" />, accent: 'bg-cyan-500/10' },
      { key: 'availableStock', label: 'Available Stock', value: `${kpis.availableStock || 0} units`, icon: <Boxes className="h-4 w-4 text-emerald-green" />, accent: 'bg-emerald-500/10' },
      { key: 'stockValue', label: 'Stock Value', value: formatINR(kpis.stockValuePaise), icon: <Boxes className="h-4 w-4 text-purple" />, accent: 'bg-purple-500/10' },
      { key: 'pendingOrders', label: 'Pending Orders', value: String(kpis.pendingOrders || 0), icon: <ClipboardList className="h-4 w-4 text-magenta" />, accent: 'bg-pink-500/10' },
      { key: 'completedOrders', label: 'Completed Orders', value: String(kpis.completedOrders || 0), icon: <ClipboardList className="h-4 w-4 text-emerald-green" />, accent: 'bg-emerald-500/10' },
      { key: 'todaysDeliveries', label: "Today's Deliveries", value: String(kpis.todaysDeliveries || 0), icon: <Truck className="h-4 w-4 text-cyan" />, accent: 'bg-cyan-500/10' },
      { key: 'cancelledOrders', label: 'Cancelled Orders', value: String(kpis.cancelledOrders || 0), icon: <AlertTriangle className="h-4 w-4 text-danger" />, accent: 'bg-red-500/10' },
      { key: 'lowStockCount', label: 'Low Stock Products', value: String(kpis.lowStockCount || 0), icon: <AlertTriangle className="h-4 w-4 text-amber-600" />, accent: 'bg-amber-500/10' },
      { key: 'attendance', label: 'Employee Attendance', value: `${kpis.attendancePresent || 0}/${kpis.attendanceTotal || 0}`, icon: <CalendarCheck className="h-4 w-4 text-emerald-green" />, accent: 'bg-emerald-500/10' },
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

  const quickActions = [
    { label: 'New POS Bill', href: '/pos', icon: <ScanBarcode className="h-4 w-4" />, tone: 'primary' },
    { label: 'New Print Order', href: '/orders?new=1', icon: <Printer className="h-4 w-4" />, tone: 'green' },
    { label: 'Add Product', href: '/products/new', icon: <PackagePlus className="h-4 w-4" /> },
    { label: 'Import / Stock', href: '/inventory/import', icon: <Boxes className="h-4 w-4" /> },
    { label: 'Add Customer', href: '/customers', icon: <UserPlus className="h-4 w-4" /> },
    { label: 'Add Purchase', href: '/purchases/new', icon: <ShoppingBag className="h-4 w-4" /> },
    { label: 'Add Expense', href: '/expenses', icon: <TrendingDown className="h-4 w-4" /> },
    { label: 'New Quotation', href: '/quotations/new', icon: <FileText className="h-4 w-4" /> },
    { label: 'Receive Payment', href: '/payments/receive', icon: <Wallet className="h-4 w-4" /> },
    { label: 'Pay Supplier', href: '/suppliers', icon: <CreditCard className="h-4 w-4" /> },
    { label: 'Generate Report', href: '/reports', icon: <BarChart3 className="h-4 w-4" /> },
    { label: 'Daily Cash Closing', href: '/cash-closing', icon: <Calculator className="h-4 w-4" /> },
  ];

  const recentBills = (data?.recentBills as Array<Record<string, unknown>>) || [];
  const deliveryQueue = (data?.deliveryQueue as Array<Record<string, unknown>>) || [];
  const lowStockRows = (data?.lowStockRows as Array<Record<string, unknown>>) || [];
  const paymentTotal = (charts.paymentDist || []).reduce((sum, p) => sum + Number(p.value || 0), 0);

  return (
    <div className="space-y-6 animate-fade-up">
      {/* Hero Panoramic Brand Banner — Full Uncropped PRINT HUB Artwork */}
      <div className="relative overflow-hidden rounded-[22px] bg-[#020B24] text-white border border-blue-900/50 dark:border-slate-700/70 shadow-glass">
        <div className="relative w-full overflow-hidden bg-[#020B24]">
          <img
            src="/images/print-hub-hero-banner.jpg"
            alt="PRINT HUB — All Types of Printing Solutions | 7250016902 • Barhi, Jharkhand"
            className="w-full h-auto block object-cover aspect-[3/1]"
            fetchPriority="high"
          />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-[#020B24] via-[#020B24]/45 to-transparent" />
        </div>

        <div className="relative z-10 px-5 sm:px-7 py-4 bg-gradient-to-r from-[#020B24] via-[#041438] to-[#020B24] border-t border-white/10 flex flex-col md:flex-row md:items-center justify-between gap-3.5">
          <div className="min-w-0">
            <h1 className="font-display font-extrabold text-xl sm:text-2xl tracking-tight text-white">
              {greeting[language]}, {user?.name || 'Tafjil'}!
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 mt-0.5">{t('dash.welcomeSub', language)}</p>
          </div>

          <div className="flex flex-wrap gap-2 shrink-0">
            <Link href="/pos">
              <Button size="sm" className="h-9 px-4 bg-gradient-to-r from-electric-blue to-cyan hover:opacity-95 shadow-glow whitespace-nowrap font-semibold">
                <ScanBarcode className="h-4 w-4" /> New POS Bill
              </Button>
            </Link>
            <Link href="/orders?new=1">
              <Button size="sm" variant="emerald" className="h-9 px-3.5 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-white shadow-sm shadow-emerald-500/35 whitespace-nowrap font-semibold">
                <Plus className="h-4 w-4" /> Print Order
              </Button>
            </Link>
            <Link href="/ai">
              <Button size="sm" variant="outline" className="h-9 px-3.5 bg-purple-500/20 border-purple-400/35 text-purple-100 hover:bg-purple-500/30 whitespace-nowrap">
                <Sparkles className="h-4 w-4" /> Ask PRINT HUB AI
              </Button>
            </Link>
          </div>
        </div>
        <div className="cmyk-bar" />
      </div>

      {/* #8 — Owner Morning Summary Strip (Live Actionable Shop Digest) */}
      <Card className="p-4 bg-gradient-to-r from-emerald-500/[0.08] via-cyan-500/[0.07] to-blue-500/[0.08] border-emerald-500/25">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-500 text-white flex items-center justify-center shrink-0">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <div className="font-display font-bold text-sm text-ink">
                Today&apos;s Owner Summary ({user?.name || 'Owner'})
              </div>
              <p className="text-xs text-ink-muted mt-0.5 leading-relaxed">
                Aaj <strong>{kpis.todaysDeliveries || 0}</strong> delivery due hai
                {Number(kpis.overdueOrders || 0) > 0 ? (
                  <> · <strong className="text-danger">{kpis.overdueOrders} overdue</strong></>
                ) : null}
                {' '}· Orders balance baki <strong className="font-mono text-emerald-700 dark:text-emerald-300">{formatINR(kpis.pendingBalancePaise || 0)}</strong>
                {' '}· Low stock items <strong>{kpis.lowStockCount || 0}</strong>
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <Link href="/orders?filter=today">
              <Badge tone="cyan" className="cursor-pointer px-3 py-1.5 hover:opacity-85">
                Today: {kpis.todaysDeliveries || 0}
              </Badge>
            </Link>
            <Link href="/orders?filter=overdue">
              <Badge tone={Number(kpis.overdueOrders || 0) > 0 ? 'red' : 'slate'} className="cursor-pointer px-3 py-1.5 hover:opacity-85">
                Overdue: {kpis.overdueOrders || 0}
              </Badge>
            </Link>
            <Link href="/orders?filter=balance">
              <Badge tone="green" className="cursor-pointer px-3 py-1.5 hover:opacity-85 font-mono">
                Baki: {formatINR(kpis.pendingBalancePaise || 0)}
              </Badge>
            </Link>
            <Link href="/inventory">
              <Badge tone={Number(kpis.lowStockCount || 0) > 0 ? 'yellow' : 'slate'} className="cursor-pointer px-3 py-1.5 hover:opacity-85">
                Low Stock: {kpis.lowStockCount || 0}
              </Badge>
            </Link>
          </div>
        </div>
      </Card>

      {/* Filters & Customize Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {RANGES.map((r) => (
            <button
              key={r.key}
              onClick={() => setRange(r.key)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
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
          {refreshing && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-electric-blue/10 text-electric-blue dark:text-cyan text-[11px] font-semibold">
              <span className="h-1.5 w-1.5 rounded-full bg-electric-blue dark:bg-cyan animate-pulse" />
              Syncing
            </span>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setReloadTick((n) => n + 1)}
            title="Refresh live dashboard data"
            aria-label="Refresh dashboard"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          </Button>
          <Button variant="outline" size="sm" onClick={() => setCustomizerOpen(true)}>
            <SlidersHorizontal className="h-3.5 w-3.5" /> {t('dash.customize', language)} ({visibleKeys.length}/24)
          </Button>
        </div>
      </div>

      {/* KPI Cards Grid */}
      {loading && !data ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          {Array.from({ length: 12 }).map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-card" />
          ))}
        </div>
      ) : (
        <div className={`grid grid-cols-2 lg:grid-cols-4 gap-3.5 transition-opacity duration-200 ${refreshing ? 'opacity-80' : 'opacity-100'}`}>
          {allKpiCards
            .filter((c) => visibleKeys.includes(c.key))
            .map((kpi) => (
              <Card
                key={kpi.key}
                className="p-4 hover:shadow-card-hover hover:-translate-y-0.5 hover:border-electric-blue/35 group relative overflow-hidden"
              >
                <div className="flex items-center justify-between mb-2.5 gap-2">
                  <span className="text-xs font-medium text-ink-subtle truncate">{kpi.label}</span>
                  <div className={`h-8 w-8 rounded-[10px] ${kpi.accent} ring-1 ring-inset ring-black/5 dark:ring-white/10 flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-110`}>
                    {kpi.icon}
                  </div>
                </div>
                <div className="font-display font-extrabold text-xl sm:text-2xl text-ink tabular-nums tracking-tight">
                  {kpi.value}
                </div>
              </Card>
            ))}
        </div>
      )}

      {/* Charts + Quick Actions */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Sales vs Expenses 7-Day Trend */}
        <Card className="p-5 xl:col-span-8">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-display font-bold text-base text-ink">Sales vs Expenses · 7 Days</h3>
              <p className="text-xs text-ink-subtle">Live figures in ₹ INR from completed invoices & expenses</p>
            </div>
            <Link href="/reports" className="text-xs font-semibold text-electric-blue hover:underline inline-flex items-center gap-1">
              Reports <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={charts.dailyTrend || []}>
                <defs>
                  <linearGradient id="salesFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563EB" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#2563EB" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="expFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#EC4899" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#EC4899" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 12, fill: axisTickColor }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 12, fill: axisTickColor }} axisLine={false} tickLine={false} width={54} />
                <Tooltip contentStyle={tooltipStyle} formatter={(val: unknown) => `₹${Number(val).toLocaleString('en-IN')}`} />
                <Area type="monotone" dataKey="sales" name="Sales (₹)" stroke="#2563EB" strokeWidth={2.5} fill="url(#salesFill)" />
                <Area type="monotone" dataKey="expenses" name="Expenses (₹)" stroke="#EC4899" strokeWidth={2} fill="url(#expFill)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        {/* Quick Actions Grid */}
        <Card className="p-5 xl:col-span-4">
          <h3 className="font-display font-bold text-base text-ink mb-3.5">{t('dash.quickActions', language)}</h3>
          <div className="grid grid-cols-2 gap-2">
            {quickActions.map((qa) => (
              <Link
                key={qa.label}
                href={qa.href}
                className={`flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold border transition-all duration-150 hover:-translate-y-0.5 ${
                  qa.tone === 'primary'
                    ? 'bg-gradient-to-r from-electric-blue to-blue-600 text-white border-transparent shadow-glow hover:opacity-95'
                    : qa.tone === 'green'
                    ? 'bg-gradient-to-r from-emerald-500 to-teal-500 text-white border-transparent shadow-sm shadow-emerald-500/35 hover:opacity-95'
                    : 'bg-surface-low border-surface-border text-ink hover:border-electric-blue/50 hover:bg-surface-high'
                }`}
              >
                {qa.icon}
                <span className="truncate">{qa.label}</span>
              </Link>
            ))}
          </div>
        </Card>
      </div>

      {/* Payment Mix & Branch Performance */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card className="p-5 lg:col-span-4">
          <h3 className="font-display font-bold text-base text-ink mb-1">Payment Method Mix</h3>
          <p className="text-xs text-ink-subtle mb-3">Cash, UPI, Bank & card collections</p>
          <div className="h-[220px]">
            {(charts.paymentDist || []).length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-ink-subtle">No collections yet.</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={charts.paymentDist} dataKey="value" nameKey="name" innerRadius={52} outerRadius={80} paddingAngle={4}>
                    {(charts.paymentDist || []).map((_, idx) => (
                      <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={tooltipStyle} formatter={(val: unknown) => `₹${Number(val).toLocaleString('en-IN')}`} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
          <div className="space-y-1.5 mt-3">
            {(charts.paymentDist || []).map((p, idx) => {
              const val = Number(p.value || 0);
              const pct = paymentTotal > 0 ? Math.round((val / paymentTotal) * 100) : 0;
              return (
                <div key={String(p.name)} className="flex items-center justify-between text-[11px]">
                  <span className="inline-flex items-center gap-1.5 font-medium text-ink-muted">
                    <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: PIE_COLORS[idx % PIE_COLORS.length] }} />
                    {String(p.name)}
                  </span>
                  <span className="font-mono font-semibold text-ink tabular-nums">
                    ₹{val.toLocaleString('en-IN')} <span className="text-ink-subtle font-normal">({pct}%)</span>
                  </span>
                </div>
              );
            })}
          </div>
        </Card>

        <Card className="p-5 lg:col-span-8">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="font-display font-bold text-base text-ink">Best Selling Products & Services</h3>
              <p className="text-xs text-ink-subtle">Top revenue generators at PRINT HUB Barhi</p>
            </div>
            <Link href="/analytics" className="text-xs font-semibold text-electric-blue hover:underline">
              Analytics
            </Link>
          </div>
          <div className="h-[240px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts.bestSellers || []}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 10, fill: axisTickColor }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: axisTickColor }} axisLine={false} tickLine={false} width={54} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: isDarkChart ? 'rgba(37,99,235,0.12)' : 'rgba(37,99,235,0.06)' }} formatter={(val: unknown) => `₹${Number(val).toLocaleString('en-IN')}`} />
                <Bar dataKey="revenue" name="Revenue (₹)" fill="#2563EB" radius={[8, 8, 0, 0]} maxBarSize={48} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Recent Bills + Delivery Queue + Low Stock */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <Card className="p-5 xl:col-span-6">
          <div className="flex items-center justify-between mb-3.5">
            <h3 className="font-display font-bold text-base text-ink">Recent Bills</h3>
            <Link href="/invoices" className="text-xs font-semibold text-electric-blue hover:underline">View all</Link>
          </div>
          <div className="space-y-2.5">
            {recentBills.length === 0 ? (
              <p className="text-xs text-ink-subtle py-6 text-center">No invoices recorded yet. Create your first bill in POS!</p>
            ) : (
              recentBills.map((b) => (
                <Link
                  key={String(b.id)}
                  href={`/invoices/${b.id}`}
                  className="flex items-center justify-between p-3 rounded-2xl border border-surface-border bg-surface-low hover:border-electric-blue/50 transition-all"
                >
                  <div>
                    <div className="text-sm font-semibold text-ink">
                      <span className="font-mono text-electric-blue">{String(b.invoice_number)}</span> · {String(b.customer_name)}
                    </div>
                    <div className="text-xs text-ink-subtle">{String(b.first_item || 'Sale')} · {formatDateIST(String(b.sale_date))}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-display font-bold text-sm text-ink tabular-nums">{formatINR(Number(b.grand_total_paise))}</div>
                    <Badge tone={Number(b.due_paise) > 0 ? 'red' : 'green'}>
                      {Number(b.due_paise) > 0 ? `${formatINR(Number(b.due_paise))} due` : 'Paid'}
                    </Badge>
                  </div>
                </Link>
              ))
            )}
          </div>
        </Card>

        <div className="xl:col-span-6 grid grid-cols-1 md:grid-cols-2 gap-5">
          <Card className="p-5">
            <div className="flex items-center justify-between mb-3.5">
              <h3 className="font-display font-bold text-base text-ink">Delivery Queue</h3>
              <Link href="/orders" className="text-xs font-semibold text-electric-blue hover:underline">All Orders</Link>
            </div>
            <div className="space-y-2.5">
              {deliveryQueue.length === 0 ? (
                <p className="text-xs text-ink-subtle py-4">No pending jobs.</p>
              ) : (
                deliveryQueue.map((o) => (
                  <Link key={String(o.id)} href={`/jobs/${o.id}`} className="flex items-center justify-between py-2 border-b border-surface-border last:border-0">
                    <div className="min-w-0 pr-2">
                      <div className="text-xs font-semibold text-ink truncate">{String(o.customer_name)}</div>
                      <div className="text-[11px] text-ink-subtle truncate">{String(o.service_type)} · {formatDateIST(String(o.delivery_date))}</div>
                    </div>
                    <Badge tone={o.priority === 'urgent' ? 'red' : o.status === 'ready' ? 'green' : 'blue'}>
                      {String(o.status).replace('_', ' ')}
                    </Badge>
                  </Link>
                ))
              )}
            </div>
          </Card>

          <Card className="p-5">
            <div className="flex items-center justify-between mb-3.5">
              <h3 className="font-display font-bold text-base text-ink">Low Stock · {lowStockRows.length}</h3>
              <Link href="/inventory" className="text-xs font-semibold text-electric-blue hover:underline">Inventory</Link>
            </div>
            <div className="space-y-2.5">
              {lowStockRows.length === 0 ? (
                <p className="text-xs text-emerald-green py-4">All items healthy in stock!</p>
              ) : (
                lowStockRows.map((item) => (
                  <div key={String(item.id)} className="flex items-center justify-between py-2 border-b border-surface-border last:border-0">
                    <div className="text-xs font-medium text-ink truncate pr-2">{String(item.name)}</div>
                    <span className="text-xs font-bold text-amber-600 tabular-nums whitespace-nowrap">
                      {Number(item.stock)} {String(item.unit)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      </div>

      {/* Customize KPI Modal */}
      <Modal open={customizerOpen} onClose={() => setCustomizerOpen(false)} title="Customize Dashboard KPI Cards" subtitle="Choose which of the 24 live metrics appear on your dashboard">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {allKpiCards.map((c) => (
            <label key={c.key} className="flex items-center justify-between p-2.5 rounded-xl border border-surface-border bg-surface-low cursor-pointer">
              <span className="text-xs font-semibold text-ink">{c.label}</span>
              <input
                type="checkbox"
                checked={visibleKeys.includes(c.key)}
                onChange={() => toggleKey(c.key)}
                className="rounded accent-electric-blue"
              />
            </label>
          ))}
        </div>
      </Modal>
    </div>
  );
}
