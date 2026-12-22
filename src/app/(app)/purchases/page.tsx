'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { FileSpreadsheet, Plus, RotateCcw } from 'lucide-react';
import { formatDateIST, formatINR } from '@/lib/format';
import { Badge, Button, Card, PageHeader } from '@/components/ui/primitives';

export default function PurchasesPage() {
  const [purchases, setPurchases] = useState<Array<Record<string, unknown>>>([]);
  useEffect(() => { fetch('/api/purchases').then((r) => r.json()).then((d) => setPurchases(d.purchases || [])); }, []);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Purchase History"
        subtitle="Goods received automatically update inventory, weighted-avg costing, supplier ledger & Inventory Asset"
        actions={
          <>
            <Link href="/purchases/orders"><Button variant="outline" size="sm"><FileSpreadsheet className="h-3.5 w-3.5" /> Purchase Orders</Button></Link>
            <Link href="/purchases/returns"><Button variant="outline" size="sm"><RotateCcw className="h-3.5 w-3.5" /> Returns</Button></Link>
            <Link href="/purchases/new"><Button size="sm"><Plus className="h-4 w-4" /> New Purchase</Button></Link>
          </>
        }
      />
      <Card className="overflow-hidden">
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface-low border-b border-surface-border text-[11px] uppercase text-ink-subtle">
              <tr><th className="py-3 px-4 text-left whitespace-nowrap">Invoice #</th><th className="py-3 px-4 text-left">Supplier</th><th className="py-3 px-4 text-right whitespace-nowrap">Total</th><th className="py-3 px-4 text-right whitespace-nowrap">Paid</th><th className="py-3 px-4 text-right whitespace-nowrap">Due</th><th className="py-3 px-4 text-center">Status</th></tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {purchases.map((p) => (
                <tr key={String(p.id)} className="hover:bg-surface-low/60">
                  <td className="py-3 px-4"><div className="font-mono font-bold text-electric-blue whitespace-nowrap">{String(p.invoice_number)}</div><div className="text-[11px] text-ink-subtle">{formatDateIST(String(p.purchase_date))}</div></td>
                  <td className="py-3 px-4 font-semibold text-ink">{String(p.supplier_name)}</td>
                  <td className="py-3 px-4 text-right font-mono font-bold whitespace-nowrap">{formatINR(Number(p.total_paise))}</td>
                  <td className="py-3 px-4 text-right font-mono text-xs text-emerald-green whitespace-nowrap">{formatINR(Number(p.paid_paise))}</td>
                  <td className="py-3 px-4 text-right font-mono text-xs text-amber-600 whitespace-nowrap">{formatINR(Number(p.due_paise))}</td>
                  <td className="py-3 px-4 text-center"><Badge tone={p.status === 'received' ? 'green' : 'yellow'}>{String(p.status)}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="md:hidden divide-y divide-surface-border">
          {purchases.map((p) => (
            <div key={String(p.id)} className="p-3.5 space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-mono font-bold text-xs text-electric-blue">{String(p.invoice_number)}</div>
                  <div className="text-xs font-semibold text-ink">{String(p.supplier_name)}</div>
                </div>
                <Badge tone={p.status === 'received' ? 'green' : 'yellow'}>{String(p.status)}</Badge>
              </div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-ink-subtle">{formatDateIST(String(p.purchase_date))}</span>
                <span className="font-mono font-bold text-ink">{formatINR(Number(p.total_paise))} {Number(p.due_paise) > 0 && <span className="text-amber-600">(Due {formatINR(Number(p.due_paise))})</span>}</span>
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
