'use client';

import React, { useEffect, useState } from 'react';
import { useApp } from '@/components/providers/AppProvider';
import { Button, Card, Label, NumericInput, PageHeader, Select, Textarea } from '@/components/ui/primitives';

export default function StockAdjustmentPage() {
  const { branches, toast } = useApp();
  const [products, setProducts] = useState<Array<Record<string, unknown>>>([]);
  const [branchId, setBranchId] = useState('');
  const [itemId, setItemId] = useState('');
  const [physicalQty, setPhysicalQty] = useState(0);
  const [reason, setReason] = useState('Physical stock verification');
  const [isDamaged, setIsDamaged] = useState(false);

  useEffect(() => {
    fetch('/api/products').then((r) => r.json()).then((d) => {
      setProducts(d.products || []);
      if (d.products?.[0]) setItemId(String(d.products[0].id));
    });
    if (branches[0] && !branchId) setBranchId(branches[0].id);
  }, [branches]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/inventory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'adjust', branchId, itemType: 'product', itemId, physicalQty, reason, isDamaged }),
    });
    const d = await res.json();
    if (!res.ok) return toast({ title: d.error, tone: 'error' });
    toast({ title: 'Stock Adjusted!', description: `System: ${d.sysQty} → Physical: ${d.physicalQty} (Δ ${d.delta})`, tone: 'success' });
  };

  return (
    <div className="space-y-4 max-w-2xl">
      <PageHeader title="Physical Stock Adjustment" subtitle="Reconcile counted stock or move damaged items out of sellable stock" />
      <Card className="p-6">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div><Label>Product</Label><Select required value={itemId} onChange={(e) => setItemId(e.target.value)}>{products.map((p) => <option key={String(p.id)} value={String(p.id)}>{String(p.name)} ({String(p.current_stock)} {String(p.unit)})</option>)}</Select></div>
          <div><Label>Actual Physical Quantity</Label><NumericInput min={0} required value={physicalQty} onValueChange={setPhysicalQty} /></div>
          <label className="flex items-center gap-2 text-xs font-medium text-ink-muted cursor-pointer">
            <input type="checkbox" checked={isDamaged} onChange={(e) => setIsDamaged(e.target.checked)} className="accent-danger" /> Record shortage as Damaged Stock
          </label>
          <div><Label>Adjustment Reason *</Label><Textarea required value={reason} onChange={(e) => setReason(e.target.value)} /></div>
          <Button type="submit" size="lg" className="w-full">Apply Stock Adjustment</Button>
        </form>
      </Card>
    </div>
  );
}
