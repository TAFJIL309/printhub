'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { formatDateTimeIST, formatINR } from '@/lib/format';
import { Badge, Button, Card, PageHeader } from '@/components/ui/primitives';

export default function AccountingDashboardPage() {
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  useEffect(() => { fetch('/api/accounting').then((r) => r.json()).then(setData); }, []);

  if (!data) return <div className="py-12 text-center text-sm text-ink-subtle">Loading double-entry ledger...</div>;
  if (data.error) return <Card className="p-6 text-sm text-danger">{String(data.error)}</Card>;

  const pnl = data.profitAndLoss as Record<string, number>;
  const bs = data.balanceSheet as Record<string, unknown>;
  const tb = data.trialBalance as { accounts: Array<Record<string, unknown>>; totalDebitPaise: number; totalCreditPaise: number; isBalanced: boolean };
  const journal = (data.journalEntries as Array<Record<string, unknown>>) || [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Double-Entry Accounting"
        subtitle="Balanced Chart of Accounts, General Ledger, Trial Balance, P&L & Balance Sheet"
        badge={<Badge tone={tb.isBalanced ? 'green' : 'red'}>{tb.isBalanced ? 'Trial Balance Balanced' : 'Imbalance Detected'}</Badge>}
        actions={
          <>
            <Link href="/accounting/cash-book"><Button variant="outline" size="sm">Cash Book</Button></Link>
            <Link href="/accounting/profit-loss"><Button variant="outline" size="sm">Profit & Loss</Button></Link>
            <Link href="/accounting/balance-sheet"><Button variant="outline" size="sm">Balance Sheet</Button></Link>
          </>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <Card className="p-4"><div className="text-xs text-ink-subtle">Net Sales</div><div className="font-display font-extrabold text-2xl text-electric-blue mt-1">{formatINR(pnl.netSalesPaise)}</div></Card>
        <Card className="p-4"><div className="text-xs text-ink-subtle">Gross Profit</div><div className="font-display font-extrabold text-2xl text-emerald-green mt-1">{formatINR(pnl.grossProfitPaise)}</div></Card>
        <Card className="p-4"><div className="text-xs text-ink-subtle">Net Profit</div><div className="font-display font-extrabold text-2xl text-cyan mt-1">{formatINR(pnl.netProfitPaise)}</div></Card>
        <Card className="p-4"><div className="text-xs text-ink-subtle">Total Assets</div><div className="font-display font-extrabold text-2xl text-purple mt-1">{formatINR(Number(bs.totalAssetsPaise))}</div></Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card className="p-5 lg:col-span-6">
          <h3 className="font-display font-bold text-base mb-3">Trial Balance</h3>
          <div className="overflow-x-auto max-h-96">
            <table className="w-full text-xs">
              <thead className="bg-surface-low border-b border-surface-border"><tr><th className="py-2 px-2 text-left">Account</th><th className="py-2 px-2 text-right">Debit</th><th className="py-2 px-2 text-right">Credit</th></tr></thead>
              <tbody className="divide-y divide-surface-border">
                {tb.accounts.filter((a) => Number(a.debit_paise) > 0 || Number(a.credit_paise) > 0).map((a) => (
                  <tr key={String(a.code)}>
                    <td className="py-2 px-2"><span className="font-mono text-ink-subtle mr-1.5">{String(a.code)}</span>{String(a.name)}</td>
                    <td className="py-2 px-2 text-right font-mono">{Number(a.debit_paise) > 0 ? formatINR(Number(a.debit_paise)) : '—'}</td>
                    <td className="py-2 px-2 text-right font-mono">{Number(a.credit_paise) > 0 ? formatINR(Number(a.credit_paise)) : '—'}</td>
                  </tr>
                ))}
                <tr className="font-bold bg-surface-low"><td className="py-2 px-2">TOTAL</td><td className="py-2 px-2 text-right font-mono">{formatINR(tb.totalDebitPaise)}</td><td className="py-2 px-2 text-right font-mono">{formatINR(tb.totalCreditPaise)}</td></tr>
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="p-5 lg:col-span-6">
          <h3 className="font-display font-bold text-base mb-3">Recent Journal Entries</h3>
          <div className="space-y-2.5 max-h-96 overflow-y-auto">
            {journal.map((je) => (
              <div key={String(je.id)} className="p-3 rounded-xl bg-surface-low border border-surface-border text-xs">
                <div className="flex justify-between font-semibold"><span className="font-mono text-electric-blue">{String(je.entry_number)}</span><span className="text-ink-subtle">{formatDateTimeIST(String(je.entry_date))}</span></div>
                <div className="text-ink mt-0.5">{String(je.narration)}</div>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
