'use client';

import React, { useEffect, useState } from 'react';
import { formatINR } from '@/lib/format';
import { Card, PageHeader } from '@/components/ui/primitives';

export default function ProfitLossPage() {
  const [pnl, setPnl] = useState<Record<string, number> | null>(null);
  useEffect(() => { fetch('/api/accounting').then((r) => r.json()).then((d) => setPnl(d.profitAndLoss || null)); }, []);
  if (!pnl) return <div className="py-12 text-center text-sm text-ink-subtle">Loading P&L...</div>;

  const lines = [
    ['Gross Sales (excl. Output GST)', pnl.grossSalesPaise, 'normal'],
    ['Less: Sales Returns & Allowances', -pnl.salesReturnsPaise, 'neg'],
    ['Net Sales', pnl.netSalesPaise, 'bold'],
    ['Less: Cost of Goods Sold (COGS)', -pnl.cogsPaise, 'neg'],
    ['Gross Profit', pnl.grossProfitPaise, 'bold-green'],
    ['Add: Other Income', pnl.otherIncomePaise, 'normal'],
    ['Less: Operating Expenses', -pnl.generalExpensesPaise, 'neg'],
    ['Less: Salaries & Wages', -pnl.salariesPaise, 'neg'],
    ['Net Profit', pnl.netProfitPaise, 'total'],
  ] as const;

  return (
    <div className="space-y-4 max-w-3xl">
      <PageHeader title="Profit & Loss Statement" subtitle="Inventory purchases are capitalized to Inventory Asset and NEVER double-counted as expenses" />
      <Card className="p-6 divide-y divide-surface-border">
        {lines.map(([label, val, style]) => (
          <div key={label} className={`flex justify-between py-3 text-sm tabular-nums ${style === 'total' ? 'font-display font-extrabold text-xl text-electric-blue pt-4' : style.startsWith('bold') ? 'font-bold text-ink' : 'text-ink-muted'}`}>
            <span>{label}</span>
            <span className={`font-mono ${style === 'bold-green' ? 'text-emerald-green' : style === 'neg' && val < 0 ? 'text-danger' : ''}`}>{formatINR(val, true)}</span>
          </div>
        ))}
        <div className="pt-4 flex gap-6 text-xs text-ink-subtle">
          <span>Gross Margin: <strong className="text-emerald-green">{pnl.grossMarginPercent}%</strong></span>
          <span>Net Margin: <strong className="text-electric-blue">{pnl.netMarginPercent}%</strong></span>
        </div>
      </Card>
    </div>
  );
}
