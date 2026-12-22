'use client';

import React, { useEffect, useState } from 'react';
import { formatDateIST, formatINR } from '@/lib/format';
import { useApp } from '@/components/providers/AppProvider';
import { Button, Card, Input, Label, NumericInput, PageHeader, Select } from '@/components/ui/primitives';

export default function PurchaseReturnsPage() {
  const { toast } = useApp();
  const [purchases, setPurchases] = useState<Array<Record<string, unknown>>>([]);
  const [returns, setReturns] = useState<Array<Record<string, unknown>>>([]);
  const [purchaseId, setPurchaseId] = useState('');
  const [totalRupees, setTotalRupees] = useState(0);
  const [reason, setReason] = useState('Damaged material');

  const load = () => fetch('/api/purchases').then((r) => r.json()).then((d) => {
    setPurchases(d.purchases || []);
    setReturns(d.returns || []);
    if (d.purchases?.[0] && !purchaseId) setPurchaseId(String(d.purchases[0].id));
  });
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/purchases', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'return', purchaseId, totalRupees, reason }),
    });
    if (res.ok) { toast({ title: 'Purchase return recorded!', tone: 'success' }); setTotalRupees(0); load(); }
  };

  return (
    <div className="space-y-4">
      <PageHeader title="Purchase Returns & Debit Notes" subtitle="Return defective stock to suppliers and adjust payable ledger" />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card className="p-5 lg:col-span-5">
          <form onSubmit={handleReturn} className="space-y-3">
            <div><Label>Original Purchase Bill</Label><Select value={purchaseId} onChange={(e) => setPurchaseId(e.target.value)}>{purchases.map((p) => <option key={String(p.id)} value={String(p.id)}>{String(p.invoice_number)} — {String(p.supplier_name)}</option>)}</Select></div>
            <div><Label>Return Amount (₹)</Label><NumericInput min={0} required value={totalRupees} onValueChange={setTotalRupees} /></div>
            <div><Label>Reason</Label><Input required value={reason} onChange={(e) => setReason(e.target.value)} /></div>
            <Button type="submit" className="w-full">Record Return</Button>
          </form>
        </Card>
        <Card className="p-5 lg:col-span-7">
          <h3 className="font-display font-bold text-base mb-3">Return History</h3>
          {returns.length === 0 ? <p className="text-xs text-ink-subtle py-6 text-center">No purchase returns recorded.</p> : returns.map((r) => (
            <div key={String(r.id)} className="flex justify-between items-center p-3 rounded-xl bg-surface-low border border-surface-border mb-2 text-xs">
              <div><strong className="font-mono">{String(r.return_number)}</strong> · {String(r.supplier_name)}<div className="text-ink-subtle">{String(r.reason)} · {formatDateIST(String(r.return_date))}</div></div>
              <strong className="font-mono text-emerald-green">{formatINR(Number(r.total_paise))}</strong>
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}
