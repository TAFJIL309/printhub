'use client';

import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { useApp } from '@/components/providers/AppProvider';
import { formatDateIST, formatINR } from '@/lib/format';
import { Badge, Button, Card, Input, Label, Modal, NumericInput, PageHeader, Select } from '@/components/ui/primitives';

export default function PurchaseOrdersPage() {
  const { branches, toast } = useApp();
  const [pos, setPos] = useState<Array<Record<string, unknown>>>([]);
  const [suppliers, setSuppliers] = useState<Array<Record<string, unknown>>>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ supplierId: '', totalRupees: 5000, expectedDate: '', notes: '' });

  const load = () => fetch('/api/purchases').then((r) => r.json()).then((d) => setPos(d.purchaseOrders || []));
  useEffect(() => {
    load();
    fetch('/api/suppliers').then((r) => r.json()).then((d) => {
      setSuppliers(d.suppliers || []);
      if (d.suppliers?.[0]) setForm((f) => ({ ...f, supplierId: String(d.suppliers[0].id) }));
    });
  }, []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/purchases', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'po', branchId: branches[0]?.id, ...form }),
    });
    if (res.ok) { toast({ title: 'Purchase Order created!', tone: 'success' }); setOpen(false); load(); }
  };

  return (
    <div className="space-y-4">
      <PageHeader title="Purchase Orders" subtitle="Issue purchase orders before receiving stock" actions={<Button size="sm" onClick={() => setOpen(true)}><Plus className="h-4 w-4" /> New PO</Button>} />
      <Card className="p-5">
        {pos.length === 0 ? <p className="text-xs text-ink-subtle py-6 text-center">No purchase orders created yet.</p> : (
          <div className="space-y-2">
            {pos.map((po) => (
              <div key={String(po.id)} className="flex items-center justify-between p-3 rounded-xl bg-surface-low border border-surface-border text-sm">
                <div>
                  <span className="font-mono font-bold text-electric-blue">{String(po.po_number)}</span> · <strong>{String(po.supplier_name)}</strong>
                  <div className="text-xs text-ink-subtle">{formatDateIST(String(po.order_date))} · {String(po.notes || '')}</div>
                </div>
                <div className="text-right">
                  <div className="font-mono font-bold">{formatINR(Number(po.total_paise))}</div>
                  <Badge tone="blue">{String(po.status)}</Badge>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
      <Modal open={open} onClose={() => setOpen(false)} title="Create Purchase Order">
        <form onSubmit={handleAdd} className="space-y-3">
          <div><Label>Supplier</Label><Select value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })}>{suppliers.map((s) => <option key={String(s.id)} value={String(s.id)}>{String(s.name)}</option>)}</Select></div>
          <div><Label>Expected Total (₹)</Label><NumericInput min={0} required value={form.totalRupees} onValueChange={(v) => setForm({ ...form, totalRupees: v })} /></div>
          <div><Label>Expected Date</Label><Input type="date" value={form.expectedDate} onChange={(e) => setForm({ ...form, expectedDate: e.target.value })} /></div>
          <div><Label>Notes / Items</Label><Input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
          <Button type="submit" className="w-full">Issue Purchase Order</Button>
        </form>
      </Modal>
    </div>
  );
}
