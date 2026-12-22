'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatINR } from '@/lib/format';
import { useApp } from '@/components/providers/AppProvider';
import { Card, PageHeader } from '@/components/ui/primitives';

export default function AnalyticsPage() {
  const { theme } = useApp();
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  useEffect(() => { fetch('/api/dashboard?range=this_year').then((r) => r.json()).then(setData); }, []);
  const charts = (data?.charts as Record<string, Array<Record<string, unknown>>>) || {};
  const kpis = (data?.kpis as Record<string, number>) || {};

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

  return (
    <div className="space-y-5">
      <PageHeader title="Business Analytics" subtitle="Best-selling printing services, products & 7-day sales vs expenses for PRINT HUB Barhi" />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <Card className="p-4 hover:shadow-card-hover hover:-translate-y-0.5"><div className="text-xs text-ink-subtle">Total Revenue</div><div className="font-display font-extrabold text-2xl text-electric-blue mt-1 tabular-nums">{formatINR(kpis.totalRevenuePaise)}</div></Card>
        <Card className="p-4 hover:shadow-card-hover hover:-translate-y-0.5"><div className="text-xs text-ink-subtle">Gross Profit</div><div className="font-display font-extrabold text-2xl text-emerald-green mt-1 tabular-nums">{formatINR(kpis.grossProfitPaise)}</div></Card>
        <Card className="p-4 hover:shadow-card-hover hover:-translate-y-0.5"><div className="text-xs text-ink-subtle">Net Profit</div><div className="font-display font-extrabold text-2xl text-cyan mt-1 tabular-nums">{formatINR(kpis.netProfitPaise)}</div></Card>
        <Card className="p-4 hover:shadow-card-hover hover:-translate-y-0.5"><div className="text-xs text-ink-subtle">Stock Valuation</div><div className="font-display font-extrabold text-2xl text-purple mt-1 tabular-nums">{formatINR(kpis.stockValuePaise)}</div></Card>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card className="p-5">
          <h3 className="font-display font-bold text-base mb-3 text-ink">Best Selling Products & Services (₹)</h3>
          <div className="h-[280px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts.bestSellers || []} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 11, fill: axisTickColor }} axisLine={false} tickLine={false} />
                <YAxis dataKey="name" type="category" width={130} tick={{ fontSize: 10, fill: axisTickColor }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: isDarkChart ? 'rgba(6,182,212,0.12)' : 'rgba(6,182,212,0.06)' }} formatter={(val: unknown) => `₹${Number(val).toLocaleString('en-IN')}`} />
                <Bar dataKey="revenue" fill="#06B6D4" radius={[0, 8, 8, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card className="p-5">
          <h3 className="font-display font-bold text-base mb-3 text-ink">Sales vs Expenses · 7 Days (₹)</h3>
          <div className="h-[280px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts.dailyTrend || []}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: axisTickColor }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: axisTickColor }} axisLine={false} tickLine={false} width={54} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: isDarkChart ? 'rgba(37,99,235,0.12)' : 'rgba(37,99,235,0.06)' }} formatter={(val: unknown) => `₹${Number(val).toLocaleString('en-IN')}`} />
                <Bar dataKey="sales" name="Sales" fill="#2563EB" radius={[8, 8, 0, 0]} maxBarSize={36} />
                <Bar dataKey="expenses" name="Expenses" fill="#EC4899" radius={[8, 8, 0, 0]} maxBarSize={36} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>
    </div>
  );
}
