'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Trash2 } from 'lucide-react';
import { useApp } from '@/components/providers/AppProvider';
import { todayISOIST } from '@/lib/format';
import { Button, Card, Input, Label, NumericInput, PageHeader, Select } from '@/components/ui/primitives';

export default function NewPurchasePage() {
  const router = useRouter();
  const { branches, selectedBranchId, toast } = useApp();
  const [suppliers, setSuppliers] = useState<Array<Record<string, unknown>>>([]);
  const [products, setProducts] = useState<Array<Record<string, unknown>>>([]);
  const [rawMats, setRawMats] = useState<Array<Record<string, unknown>>>([]);

  const [supplierId, setSupplierId] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState(`PUR-${Date.now().toString().slice(-4)}`);
  const [purchaseDate, setPurchaseDate] = useState(todayISOIST());
  const [paidRupees, setPaidRupees] = useState(0);
  const [paymentMode, setPaymentMode] = useState('credit');
  const [transportRupees, setTransportRupees] = useState(0);
  const [items, setItems] = useState<Array<{ itemType: 'product' | 'raw_material'; itemId: string; itemName: string; qty: number; unitPriceRupees: number; taxRate: number }>>([]);

  useEffect(() => {
    Promise.all([fetch('/api/suppliers'), fetch('/api/products'), fetch('/api/raw-materials')]).then(async ([s, p, rm]) => {
      const [sD, pD, rmD] = await Promise.all([s.json(), p.json(), rm.json()]);
      setSuppliers(sD.suppliers || []);
      setProducts(pD.products || []);
      setRawMats(rmD.rawMaterials || []);
      if (sD.suppliers?.[0]) setSupplierId(String(sD.suppliers[0].id));
      if (pD.products?.[0]) {
        const first = pD.products[0];
        setItems([{ itemType: 'product', itemId: String(first.id), itemName: String(first.name), qty: 10, unitPriceRupees: Number(first.cost_price_paise || 0) / 100 || 100, taxRate: 12 }]);
      }
    });
  }, []);

  const totalEst = items.reduce((s, it) => s + it.qty * it.unitPriceRupees * (1 + it.taxRate / 100), 0) + transportRupees;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/purchases', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        branchId: selectedBranchId || branches[0]?.id,
        supplierId, invoiceNumber, purchaseDate, transportRupees, paidRupees,
        paymentMode, status: 'received', items: items.map((x) => ({ ...x, discountRupees: 0 })),
      }),
    });
    const d = await res.json();
    if (!res.ok) return toast({ title: d.error, tone: 'error' });
    toast({ title: 'Purchase Received!', description: 'Stock, supplier ledger & Inventory Asset updated.', tone: 'success' });
    router.push('/purchases');
  };

  return (
    <div className="space-y-4 max-w-4xl">
      <PageHeader title="Record New Purchase & Goods Receipt" subtitle="Atomically increases inventory, updates weighted cost & posts Inventory Asset journal entry" />
      <Card className="p-6">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div><Label>Supplier</Label><Select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>{suppliers.map((s) => <option key={String(s.id)} value={String(s.id)}>{String(s.name)}</option>)}</Select></div>
            <div><Label>Supplier Invoice #</Label><Input required value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} /></div>
            <div><Label>Date</Label><Input type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} /></div>
          </div>

          <div className="space-y-2.5 pt-2 border-t border-surface-border">
            <div className="flex justify-between items-center">
              <span className="text-xs font-bold text-ink">Purchased Items</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  const first = products[0];
                  if (first) setItems([...items, { itemType: 'product', itemId: String(first.id), itemName: String(first.name), qty: 5, unitPriceRupees: Number(first.cost_price_paise || 0) / 100 || 100, taxRate: 12 }]);
                }}
              >
                <Plus className="h-3.5 w-3.5" /> Add Row
              </Button>
            </div>
            {items.map((it, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-end bg-surface-low p-2.5 rounded-xl border border-surface-border">
                <div className="col-span-3">
                  <Label className="text-[10px]">Type</Label>
                  <Select value={it.itemType} onChange={(e) => {
                    const t = e.target.value as 'product' | 'raw_material';
                    const src = t === 'product' ? products[0] : rawMats[0];
                    const next = [...items];
                    next[idx] = { ...it, itemType: t, itemId: String(src?.id || ''), itemName: String(src?.name || '') };
                    setItems(next);
                  }} className="h-9 text-xs">
                    <option value="product">Product</option><option value="raw_material">Raw Material</option>
                  </Select>
                </div>
                <div className="col-span-4">
                  <Label className="text-[10px]">Item</Label>
                  <Select value={it.itemId} onChange={(e) => {
                    const list = it.itemType === 'product' ? products : rawMats;
                    const found = list.find((x) => x.id === e.target.value);
                    const next = [...items];
                    next[idx] = { ...it, itemId: e.target.value, itemName: String(found?.name || '') };
                    setItems(next);
                  }} className="h-9 text-xs">
                    {(it.itemType === 'product' ? products : rawMats).map((x) => <option key={String(x.id)} value={String(x.id)}>{String(x.name)}</option>)}
                  </Select>
                </div>
                <div className="col-span-2"><Label className="text-[10px]">Qty</Label><NumericInput className="h-9 text-xs" min={0} value={it.qty} onValueChange={(v) => { const next = [...items]; next[idx].qty = v; setItems(next); }} /></div>
                <div className="col-span-2"><Label className="text-[10px]">Cost ₹</Label><NumericInput className="h-9 text-xs" min={0} value={it.unitPriceRupees} onValueChange={(v) => { const next = [...items]; next[idx].unitPriceRupees = v; setItems(next); }} /></div>
                <div className="col-span-1 text-right"><Button type="button" size="icon" variant="ghost" onClick={() => setItems(items.filter((_, i) => i !== idx))}><Trash2 className="h-3.5 w-3.5 text-danger" /></Button></div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-3 border-t border-surface-border">
            <div><Label>Transport ₹</Label><NumericInput min={0} value={transportRupees} onValueChange={setTransportRupees} /></div>
            <div><Label>Paid Now ₹</Label><NumericInput min={0} value={paidRupees} onValueChange={setPaidRupees} /></div>
            <div><Label>Payment Mode</Label><Select value={paymentMode} onChange={(e) => setPaymentMode(e.target.value)}><option value="credit">Credit</option><option value="bank_transfer">Bank Transfer</option><option value="upi">UPI</option><option value="cash">Cash</option></Select></div>
            <div><Label>Est. Total</Label><div className="h-10 rounded-xl bg-blue-500/10 text-electric-blue font-mono font-bold flex items-center justify-center">₹{totalEst.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</div></div>
          </div>
          <Button type="submit" size="lg" className="w-full">Receive Goods & Update Stock</Button>
        </form>
      </Card>
    </div>
  );
}
