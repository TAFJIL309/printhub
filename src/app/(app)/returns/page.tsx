'use client';

import React, { useEffect, useState } from 'react';
import { formatDateTimeIST, formatINR } from '@/lib/format';
import { useApp } from '@/components/providers/AppProvider';
import { Badge, Button, Card, Input, Label, NumericInput, PageHeader, Select } from '@/components/ui/primitives';

export default function ReturnsPage() {
  const { toast } = useApp();
  const [returns, setReturns] = useState<Array<Record<string, unknown>>>([]);
  const [invoices, setInvoices] = useState<Array<Record<string, unknown>>>([]);
  const [saleId, setSaleId] = useState('');
  const [saleItems, setSaleItems] = useState<Array<Record<string, unknown>>>([]);
  const [selectedItemId, setSelectedItemId] = useState('');
  const [qty, setQty] = useState(1);
  const [isDamaged, setIsDamaged] = useState(false);
  const [reason, setReason] = useState('Customer exchange');
  const [refundMethod, setRefundMethod] = useState('ledger_credit');

  const load = () => {
    fetch('/api/returns').then((r) => r.json()).then((d) => setReturns(d.returns || []));
    fetch('/api/invoices').then((r) => r.json()).then((d) => setInvoices((d.invoices || []).filter((i: Record<string, unknown>) => i.status === 'completed')));
  };
  useEffect(() => { load(); }, []);

  useEffect(() => {
    if (!saleId) return;
    fetch(`/api/invoices/${saleId}`).then((r) => r.json()).then((d) => {
      setSaleItems(d.items || []);
      if (d.items?.[0]) setSelectedItemId(String(d.items[0].id));
    });
  }, [saleId]);

  const handleReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/returns', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ saleId, reason, refundMethod, items: [{ saleItemId: selectedItemId, qty, isDamaged }] }),
    });
    const d = await res.json();
    if (!res.ok) return toast({ title: d.error, tone: 'error' });
    toast({ title: `Return ${d.returnNumber} (${d.creditNoteNumber}) processed!`, tone: 'success' });
    load();
  };

  return (
    <div className="space-y-4">
      <PageHeader title="Sales Returns, Exchanges & Credit Notes" subtitle="Prevents returning more than original quantity and separates damaged vs resellable stock" />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card className="p-5 lg:col-span-5">
          <form onSubmit={handleReturn} className="space-y-3">
            <div><Label>Original Invoice</Label><Select required value={saleId} onChange={(e) => setSaleId(e.target.value)}><option value="">Select Invoice...</option>{invoices.map((i) => <option key={String(i.id)} value={String(i.id)}>{String(i.invoice_number)} — {String(i.customer_name)}</option>)}</Select></div>
            {saleItems.length > 0 && (
              <div><Label>Item to Return</Label><Select value={selectedItemId} onChange={(e) => setSelectedItemId(e.target.value)}>{saleItems.map((it) => <option key={String(it.id)} value={String(it.id)}>{String(it.item_name)} (Max: {Number(it.qty) - Number(it.returned_qty)})</option>)}</Select></div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Qty</Label><NumericInput min={1} value={qty} onValueChange={setQty} /></div>
              <div><Label>Refund Mode</Label><Select value={refundMethod} onChange={(e) => setRefundMethod(e.target.value)}><option value="ledger_credit">Khata Credit</option><option value="cash">Cash Refund</option><option value="upi">UPI Refund</option></Select></div>
            </div>
            <label className="flex items-center gap-2 text-xs text-ink-muted cursor-pointer"><input type="checkbox" checked={isDamaged} onChange={(e) => setIsDamaged(e.target.checked)} className="accent-danger" /> Damaged item (do NOT add back to sellable stock)</label>
            <div><Label>Reason</Label><Input required value={reason} onChange={(e) => setReason(e.target.value)} /></div>
            <Button type="submit" className="w-full" disabled={!saleId || !selectedItemId}>Process Return & Credit Note</Button>
          </form>
        </Card>
        <Card className="p-5 lg:col-span-7">
          <h3 className="font-display font-bold text-base mb-3">Return History</h3>
          {returns.length === 0 ? <p className="text-xs text-ink-subtle py-6 text-center">No returns yet.</p> : returns.map((r) => (
            <div key={String(r.id)} className="flex justify-between items-center p-3 rounded-xl bg-surface-low border border-surface-border mb-2 text-xs">
              <div><strong className="font-mono text-electric-blue">{String(r.return_number)}</strong> ({String(r.credit_note_number)}) · {String(r.customer_name)}<div className="text-ink-subtle">{String(r.reason)} · {formatDateTimeIST(String(r.return_date))}</div></div>
              <div className="text-right"><strong className="font-mono text-danger">{formatINR(Number(r.total_refund_paise))}</strong><div><Badge tone="purple">{String(r.refund_method)}</Badge></div></div>
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}
