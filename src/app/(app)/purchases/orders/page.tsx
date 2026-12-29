'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Plus, Sparkles, Truck } from 'lucide-react';
import { useApp } from '@/components/providers/AppProvider';
import { formatDateIST, formatINR } from '@/lib/format';
import type { AutopilotActionItem, AutopilotReport } from '@/lib/autopilot';
import { Badge, Button, Card, Input, Label, Modal, NumericInput, PageHeader, Select } from '@/components/ui/primitives';

export default function PurchaseOrdersPage() {
  const { branches, selectedBranchId, toast } = useApp();
  const [pos, setPos] = useState<Array<Record<string, unknown>>>([]);
  const [suppliers, setSuppliers] = useState<Array<Record<string, unknown>>>([]);
  const [lowItems, setLowItems] = useState<AutopilotActionItem[]>([]);
  const [reorderEstPaise, setReorderEstPaise] = useState(0);
  const [creatingAutoPo, setCreatingAutoPo] = useState(false);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ supplierId: '', totalRupees: 5000, expectedDate: '', notes: '' });

  const load = useCallback(() => {
    fetch('/api/purchases', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setPos(d.purchaseOrders || []);
      })
      .catch(() => undefined);

    fetch('/api/autopilot', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: (AutopilotReport & { ok?: boolean }) | null) => {
        if (!d?.ok) return;
        const lowDec = d.decisions.find((dec) => dec.category === 'low_stock');
        setLowItems(lowDec?.items || []);
        setReorderEstPaise(Number(d.metrics?.reorderEstPaise || 0));
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    load();
    fetch('/api/suppliers', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.suppliers) {
          setSuppliers(d.suppliers);
          if (d.suppliers[0]) setForm((f) => ({ ...f, supplierId: String(d.suppliers[0].id) }));
        }
      })
      .catch(() => undefined);
  }, [load]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/purchases', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'po', branchId: selectedBranchId || branches[0]?.id, ...form }),
    });
    if (res.ok) {
      toast({ title: 'Purchase Order created!', tone: 'success' });
      setOpen(false);
      load();
    } else {
      const d = await res.json().catch(() => ({}));
      toast({ title: d.error || 'Could not create PO', tone: 'error' });
    }
  };

  const handleAutoCreatePo = async (productId?: string) => {
    setCreatingAutoPo(true);
    try {
      const res = await fetch('/api/autopilot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actionType: 'create_auto_po',
          branchId: selectedBranchId || branches[0]?.id,
          productId,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        toast({ title: d.error || 'Auto-PO failed', tone: 'error' });
        return;
      }
      if (d.createdCount > 0) {
        toast({
          title: `Created ${d.createdCount} Purchase Order(s): ${(d.poNumbers || []).join(', ')}`,
          description: 'Grouped automatically by supplier with suggested restock qty.',
          tone: 'success',
        });
        load();
      } else {
        toast({ title: 'No low-stock retail products pending PO.', tone: 'info' });
      }
    } finally {
      setCreatingAutoPo(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Smart Purchase Orders"
        subtitle="Autopilot low-stock reorder suggestions + 1-click supplier Purchase Orders"
        actions={
          <div className="flex flex-wrap gap-2">
            {lowItems.some((it) => it.productId) && (
              <Button size="sm" variant="emerald" disabled={creatingAutoPo} onClick={() => handleAutoCreatePo()}>
                <Sparkles className="h-3.5 w-3.5" /> {creatingAutoPo ? 'Generating...' : 'Auto-Create Reorder PO'}
              </Button>
            )}
            <Button size="sm" onClick={() => setOpen(true)}>
              <Plus className="h-4 w-4" /> New PO
            </Button>
          </div>
        }
      />

      {lowItems.length > 0 && (
        <Card className="p-4 border-amber-500/35 bg-amber-500/5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-ink flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                Autopilot Reorder Recommendations ({lowItems.length})
              </div>
              <p className="text-[11px] text-ink-subtle">
                Minimum stock se kam items detected · Est. restock budget:{' '}
                <strong className="font-mono text-ink">{formatINR(reorderEstPaise)}</strong>
              </p>
            </div>
            {lowItems.some((it) => it.productId) && (
              <Button size="sm" variant="outline" disabled={creatingAutoPo} onClick={() => handleAutoCreatePo()}>
                Generate PO for All
              </Button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {lowItems.map((it) => (
              <div
                key={it.id}
                className="rounded-xl bg-surface-card border border-surface-border px-3 py-2 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-ink truncate">{it.label}</div>
                  <div className="text-[11px] text-ink-subtle truncate">{it.detail}</div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {it.amountLabel && <Badge tone="yellow">{it.amountLabel}</Badge>}
                  {it.productId && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-6 px-2 text-[10.5px]"
                      disabled={creatingAutoPo}
                      onClick={() => handleAutoCreatePo(it.productId)}
                    >
                      PO
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card className="p-5">
        {pos.length === 0 ? (
          <p className="text-xs text-ink-subtle py-6 text-center">No purchase orders created yet.</p>
        ) : (
          <div className="space-y-2">
            {pos.map((po) => (
              <div
                key={String(po.id)}
                className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-surface-low border border-surface-border text-sm"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-bold text-electric-blue">{String(po.po_number)}</span>
                    <strong>{String(po.supplier_name)}</strong>
                    <Badge tone={po.status === 'received' ? 'green' : po.status === 'draft' ? 'yellow' : 'blue'}>
                      {String(po.status)}
                    </Badge>
                  </div>
                  <div className="text-xs text-ink-subtle mt-0.5 truncate">
                    {formatDateIST(String(po.order_date))} · {String(po.notes || '')}
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <div className="text-right font-mono font-bold">{formatINR(Number(po.total_paise))}</div>
                  <Link href="/purchases/new">
                    <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs">
                      <Truck className="h-3.5 w-3.5" /> Receive Stock <ArrowRight className="h-3 w-3" />
                    </Button>
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal open={open} onClose={() => setOpen(false)} title="Create Purchase Order">
        <form onSubmit={handleAdd} className="space-y-3">
          <div>
            <Label>Supplier</Label>
            <Select value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })}>
              {suppliers.map((s) => (
                <option key={String(s.id)} value={String(s.id)}>
                  {String(s.name)}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Expected Total (₹)</Label>
            <NumericInput min={0} required value={form.totalRupees} onValueChange={(v) => setForm({ ...form, totalRupees: v })} />
          </div>
          <div>
            <Label>Expected Date</Label>
            <Input type="date" value={form.expectedDate} onChange={(e) => setForm({ ...form, expectedDate: e.target.value })} />
          </div>
          <div>
            <Label>Notes / Items</Label>
            <Input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>
          <Button type="submit" className="w-full">
            Issue Purchase Order
          </Button>
        </form>
      </Modal>
    </div>
  );
}
