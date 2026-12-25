'use client';

import React, { useEffect, useState } from 'react';
import { formatDateTimeIST, formatINR } from '@/lib/format';
import { Button, Card, PageHeader } from '@/components/ui/primitives';

export default function CashBookPage() {
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const loadCashBook = () => {
    setLoading(true);
    setLoadError('');
    fetch('/api/accounting', { cache: 'no-store' })
      .then(async (r) => {
        const d = (await r.json().catch(() => ({}))) as Record<string, unknown>;
        if (!r.ok) {
          throw new Error(String(d?.error || 'Unable to load Cash Book'));
        }
        setRows(Array.isArray(d.cashBook) ? (d.cashBook as Array<Record<string, unknown>>) : []);
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : 'Unable to load Cash Book');
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadCashBook();
  }, []);

  if (loading && rows.length === 0) return <div className="py-12 text-center text-sm text-ink-subtle">Loading Cash Book...</div>;
  if (loadError) {
    return (
      <div className="py-12 text-center space-y-3">
        <p className="text-sm font-medium text-danger">{loadError}</p>
        <Button variant="secondary" size="sm" onClick={loadCashBook}>Retry</Button>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <PageHeader title="Cash Book (Account 1000)" subtitle="Complete inflow & outflow ledger of physical cash in hand" />
      <Card className="overflow-hidden">
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface-low border-b border-surface-border text-[11px] uppercase text-ink-subtle"><tr><th className="py-3 px-4 text-left whitespace-nowrap">Date</th><th className="py-3 px-4 text-left whitespace-nowrap">Entry #</th><th className="py-3 px-4 text-left">Narration</th><th className="py-3 px-4 text-right whitespace-nowrap">Cash In (Dr)</th><th className="py-3 px-4 text-right whitespace-nowrap">Cash Out (Cr)</th></tr></thead>
            <tbody className="divide-y divide-surface-border">
              {rows.map((r, i) => (
                <tr key={i}><td className="py-2.5 px-4 text-xs text-ink-subtle whitespace-nowrap">{formatDateTimeIST(String(r.entry_date))}</td><td className="py-2.5 px-4 font-mono text-xs text-electric-blue whitespace-nowrap">{String(r.entry_number)}</td><td className="py-2.5 px-4 text-xs">{String(r.narration)}</td><td className="py-2.5 px-4 text-right font-mono text-emerald-green whitespace-nowrap">{Number(r.debit_paise) > 0 ? formatINR(Number(r.debit_paise)) : '—'}</td><td className="py-2.5 px-4 text-right font-mono text-danger whitespace-nowrap">{Number(r.credit_paise) > 0 ? formatINR(Number(r.credit_paise)) : '—'}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="md:hidden divide-y divide-surface-border">
          {rows.map((r, i) => (
            <div key={i} className="p-3.5 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-bold text-electric-blue">{String(r.entry_number)}</span>
                <span className={`font-mono text-xs font-bold ${Number(r.debit_paise) > 0 ? 'text-emerald-green' : 'text-danger'}`}>
                  {Number(r.debit_paise) > 0 ? `+${formatINR(Number(r.debit_paise))}` : `-${formatINR(Number(r.credit_paise))}`}
                </span>
              </div>
              <div className="text-xs text-ink">{String(r.narration)}</div>
              <div className="text-[11px] text-ink-subtle">{formatDateTimeIST(String(r.entry_date))}</div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
