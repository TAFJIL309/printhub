'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Landmark, QrCode, Wallet } from 'lucide-react';
import { formatDateTimeIST, formatINR } from '@/lib/format';
import { Badge, Button, Card, PageHeader } from '@/components/ui/primitives';

export default function PaymentsPage() {
  const [data, setData] = useState<Record<string, unknown>>({});
  useEffect(() => { fetch('/api/payments').then((r) => r.json()).then(setData); }, []);
  const payments = (data.payments as Array<Record<string, unknown>>) || [];
  const gateways = (data.gateways as Record<string, boolean>) || {};

  return (
    <div className="space-y-4">
      <PageHeader
        title="Payment Management"
        subtitle="Cash, UPI, QR, bank transfers & payment gateway verification status"
        actions={
          <>
            <Link href="/bank-accounts"><Button variant="outline" size="sm"><Landmark className="h-3.5 w-3.5" /> Bank Accounts</Button></Link>
            <Link href="/upi-settings"><Button variant="outline" size="sm"><QrCode className="h-3.5 w-3.5" /> UPI & QR</Button></Link>
            <Link href="/payments/receive"><Button size="sm"><Wallet className="h-3.5 w-3.5" /> Receive Payment</Button></Link>
          </>
        }
      />

      <Card className="p-4 flex flex-wrap items-center justify-between gap-3 bg-surface-low">
        <div className="text-xs text-ink-muted">
          <strong>Online Payment Gateways:</strong>{' '}
          Razorpay ({gateways.razorpayConfigured ? 'Configured' : 'Requires API Keys'}) ·{' '}
          Cashfree ({gateways.cashfreeConfigured ? 'Configured' : 'Requires API Keys'})
        </div>
        <Badge tone="yellow">Manual UPI QR never auto-confirms payment</Badge>
      </Card>

      <Card className="overflow-hidden">
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface-low border-b border-surface-border text-[11px] uppercase text-ink-subtle">
              <tr><th className="py-3 px-4 text-left whitespace-nowrap">Payment #</th><th className="py-3 px-4 text-left">Party</th><th className="py-3 px-4 text-left">Method</th><th className="py-3 px-4 text-left whitespace-nowrap">Date</th><th className="py-3 px-4 text-center">Direction</th><th className="py-3 px-4 text-right whitespace-nowrap">Amount</th></tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {payments.map((p) => (
                <tr key={String(p.id)}>
                  <td className="py-3 px-4 font-mono text-xs font-bold text-electric-blue whitespace-nowrap">{String(p.payment_number)}</td>
                  <td className="py-3 px-4 text-xs font-semibold text-ink">{String(p.party_name)}</td>
                  <td className="py-3 px-4"><Badge tone="cyan">{String(p.method).toUpperCase()}</Badge></td>
                  <td className="py-3 px-4 text-xs text-ink-subtle whitespace-nowrap">{formatDateTimeIST(String(p.payment_date))}</td>
                  <td className="py-3 px-4 text-center"><Badge tone={p.direction === 'in' ? 'green' : 'red'}>{p.direction === 'in' ? 'IN' : 'OUT'}</Badge></td>
                  <td className={`py-3 px-4 text-right font-mono font-bold whitespace-nowrap ${p.direction === 'in' ? 'text-emerald-green' : 'text-danger'}`}>{formatINR(Number(p.amount_paise), true)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="md:hidden divide-y divide-surface-border">
          {payments.map((p) => (
            <div key={String(p.id)} className="p-3.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-bold text-electric-blue">{String(p.payment_number)}</span>
                <span className={`font-mono font-bold text-sm ${p.direction === 'in' ? 'text-emerald-green' : 'text-danger'}`}>{formatINR(Number(p.amount_paise), true)}</span>
              </div>
              <div className="text-xs font-semibold text-ink">{String(p.party_name)}</div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-ink-subtle">{formatDateTimeIST(String(p.payment_date))}</span>
                <div className="flex gap-1.5">
                  <Badge tone="cyan">{String(p.method).toUpperCase()}</Badge>
                  <Badge tone={p.direction === 'in' ? 'green' : 'red'}>{p.direction === 'in' ? 'IN' : 'OUT'}</Badge>
                </div>
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
