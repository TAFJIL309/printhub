'use client';

import React, { useEffect, useState } from 'react';
import { formatINR } from '@/lib/format';
import { Badge, Button, Card, PageHeader } from '@/components/ui/primitives';

export default function BalanceSheetPage() {
  const [bs, setBs] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const loadBalanceSheet = () => {
    setLoading(true);
    setLoadError('');
    fetch('/api/accounting', { cache: 'no-store' })
      .then(async (r) => {
        const d = (await r.json().catch(() => ({}))) as Record<string, unknown>;
        if (!r.ok || !d?.balanceSheet) {
          throw new Error(String(d?.error || 'Unable to load Balance Sheet'));
        }
        setBs(d.balanceSheet as Record<string, unknown>);
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : 'Unable to load Balance Sheet');
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadBalanceSheet();
  }, []);

  if (loading && !bs) return <div className="py-12 text-center text-sm text-ink-subtle">Loading Balance Sheet...</div>;
  if (loadError || !bs) {
    return (
      <div className="py-12 text-center space-y-3">
        <p className="text-sm font-medium text-danger">{loadError || 'Unable to load Balance Sheet'}</p>
        <Button variant="secondary" size="sm" onClick={loadBalanceSheet}>Retry</Button>
      </div>
    );
  }
  const assets = (bs.assets as Array<Record<string, unknown>>) || [];
  const liabilities = (bs.liabilities as Array<Record<string, unknown>>) || [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Balance Sheet"
        subtitle="Assets = Liabilities + Owner Equity + Retained Profit"
        badge={<Badge tone={bs.isBalanced ? 'green' : 'red'}>{bs.isBalanced ? 'Balanced ✓' : 'Check Entries'}</Badge>}
      />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <Card className="p-5 space-y-2">
          <h3 className="font-display font-bold text-base border-b border-surface-border pb-2">Assets</h3>
          {assets.map((a) => (
            <div key={String(a.code)} className="flex justify-between text-sm py-1.5"><span>{String(a.name)}</span><span className="font-mono font-semibold">{formatINR(Number(a.balance_paise))}</span></div>
          ))}
          <div className="flex justify-between font-display font-extrabold text-lg pt-3 border-t-2 border-surface-border text-electric-blue">
            <span>Total Assets</span><span>{formatINR(Number(bs.totalAssetsPaise))}</span>
          </div>
        </Card>
        <Card className="p-5 space-y-2">
          <h3 className="font-display font-bold text-base border-b border-surface-border pb-2">Liabilities & Equity</h3>
          {liabilities.map((l) => (
            <div key={String(l.code)} className="flex justify-between text-sm py-1.5"><span>{String(l.name)}</span><span className="font-mono font-semibold">{formatINR(Number(l.balance_paise))}</span></div>
          ))}
          <div className="flex justify-between text-sm py-1.5"><span>Owner Capital</span><span className="font-mono font-semibold">{formatINR(Number(bs.capitalPaise))}</span></div>
          <div className="flex justify-between text-sm py-1.5"><span>Current Retained Profit</span><span className="font-mono font-semibold text-emerald-green">{formatINR(Number(bs.retainedEarningsPaise))}</span></div>
          <div className="flex justify-between font-display font-extrabold text-lg pt-3 border-t-2 border-surface-border text-emerald-green">
            <span>Total Liab. + Equity</span><span>{formatINR(Number(bs.totalLiabilitiesPaise) + Number(bs.totalEquityPaise))}</span>
          </div>
        </Card>
      </div>
    </div>
  );
}
