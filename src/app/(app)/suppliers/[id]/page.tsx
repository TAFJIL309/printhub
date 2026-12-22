'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { formatDateTimeIST, formatINR } from '@/lib/format';
import { Badge, Button, Card, PageHeader } from '@/components/ui/primitives';

export default function SupplierLedgerPage() {
  const params = useParams<{ id: string }>();
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  useEffect(() => { fetch(`/api/suppliers?id=${params.id}`).then((r) => r.json()).then(setData); }, [params.id]);
  if (!data?.supplier) return <div className="py-12 text-center text-sm text-ink-subtle">Loading supplier ledger...</div>;
  const s = data.supplier as Record<string, unknown>;
  const ledger = (data.ledger as Array<Record<string, unknown>>) || [];

  return (
    <div className="space-y-4">
      <PageHeader
        title={`${s.name} — Supplier Ledger`}
        subtitle={`Payable Balance: ${formatINR(Number(s.outstanding_paise))} · ${s.company_name || ''}`}
        actions={<Link href="/suppliers"><Button variant="outline" size="sm"><ArrowLeft className="h-3.5 w-3.5" /> Back</Button></Link>}
      />
      <Card className="overflow-hidden">
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface-low border-b border-surface-border text-[11px] uppercase text-ink-subtle">
              <tr><th className="py-2.5 px-3 text-left whitespace-nowrap">Date</th><th className="py-2.5 px-3 text-left">Type</th><th className="py-2.5 px-3 text-left">Description</th><th className="py-2.5 px-3 text-right whitespace-nowrap">Debit (Paid)</th><th className="py-2.5 px-3 text-right whitespace-nowrap">Credit (Bill)</th><th className="py-2.5 px-3 text-right whitespace-nowrap">Balance</th></tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {ledger.map((l) => (
                <tr key={String(l.id)}>
                  <td className="py-2.5 px-3 text-xs text-ink-subtle whitespace-nowrap">{formatDateTimeIST(String(l.entry_date))}</td>
                  <td className="py-2.5 px-3"><Badge tone={l.entry_type === 'payment' ? 'green' : 'yellow'}>{String(l.entry_type)}</Badge></td>
                  <td className="py-2.5 px-3 text-xs">{String(l.description)}</td>
                  <td className="py-2.5 px-3 text-right font-mono text-xs text-emerald-green whitespace-nowrap">{Number(l.debit_paise) > 0 ? formatINR(Number(l.debit_paise)) : '—'}</td>
                  <td className="py-2.5 px-3 text-right font-mono text-xs text-amber-600 whitespace-nowrap">{Number(l.credit_paise) > 0 ? formatINR(Number(l.credit_paise)) : '—'}</td>
                  <td className="py-2.5 px-3 text-right font-mono text-xs font-bold whitespace-nowrap">{formatINR(Number(l.balance_after_paise))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="md:hidden divide-y divide-surface-border">
          {ledger.map((l) => (
            <div key={String(l.id)} className="p-3.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Badge tone={l.entry_type === 'payment' ? 'green' : 'yellow'}>{String(l.entry_type)}</Badge>
                <span className="font-mono text-xs font-bold text-ink">Bal: {formatINR(Number(l.balance_after_paise))}</span>
              </div>
              <div className="text-xs text-ink">{String(l.description)}</div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-ink-subtle">{formatDateTimeIST(String(l.entry_date))}</span>
                <span className={`font-mono font-semibold ${Number(l.debit_paise) > 0 ? 'text-emerald-green' : 'text-amber-600'}`}>
                  {Number(l.debit_paise) > 0 ? `Paid ${formatINR(Number(l.debit_paise))}` : `Bill ${formatINR(Number(l.credit_paise))}`}
                </span>
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
