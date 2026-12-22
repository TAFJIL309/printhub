'use client';

import React, { useEffect, useState } from 'react';
import { Layers, Plus } from 'lucide-react';
import { formatINR } from '@/lib/format';
import { useApp } from '@/components/providers/AppProvider';
import { Badge, Button, Card, Input, Label, Modal, NumericInput, PageHeader, Select } from '@/components/ui/primitives';

export default function RawMaterialsPage() {
  const { toast } = useApp();
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    name: '', materialType: 'flex_roll', unit: 'sq_ft', rollWidthFt: 6, rollLengthFt: 100,
    costPerUnitRupees: 5, currentQty: 600, minQty: 100, batchNumber: '',
  });

  const load = () => fetch('/api/raw-materials').then((r) => r.json()).then((d) => setRows(d.rawMaterials || []));
  useEffect(() => { load(); }, []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/raw-materials', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form),
    });
    if (res.ok) {
      toast({ title: 'Raw material roll/item added!', tone: 'success' });
      setOpen(false);
      load();
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Printing Raw Materials"
        subtitle="Track flex rolls (width × length = sq.ft), vinyl rolls, CMYK inks, wastage & reusable offcuts"
        actions={<Button size="sm" onClick={() => setOpen(true)}><Plus className="h-4 w-4" /> Add Raw Material</Button>}
      />

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {rows.map((rm) => {
          const totalArea = Number(rm.usable_area_sqft || 0);
          const rem = Number(rm.remaining_area_sqft ?? rm.current_qty);
          const pct = totalArea > 0 ? Math.min(100, Math.round((rem / totalArea) * 100)) : 100;
          const isLow = Number(rm.current_qty) <= Number(rm.min_qty);
          return (
            <Card key={String(rm.id)} className="p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="h-10 w-10 rounded-xl bg-cyan-500/15 dark:bg-cyan-500/20 text-cyan dark:text-cyan-300 flex items-center justify-center">
                    <Layers className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="font-bold text-sm text-ink">{String(rm.name)}</div>
                    <div className="text-[11px] font-mono text-ink-subtle">{String(rm.code)} · Batch: {String(rm.batch_number || '—')}</div>
                  </div>
                </div>
                <Badge tone={isLow ? 'red' : 'green'}>{isLow ? 'Low' : 'OK'}</Badge>
              </div>

              {totalArea > 0 && (
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-ink-subtle">Roll {String(rm.roll_width_ft)}ft × {String(rm.roll_length_ft)}ft ({totalArea} sq.ft)</span>
                    <span className="font-mono font-bold text-ink">{pct}% left</span>
                  </div>
                  <div className="h-2 rounded-full bg-surface-high overflow-hidden">
                    <div className={`h-full rounded-full ${isLow ? 'bg-danger' : 'bg-cyan'}`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2 text-xs pt-2 border-t border-surface-border">
                <div><span className="text-[10px] text-ink-subtle block">Available</span><strong className="font-mono">{Number(rm.current_qty)} {String(rm.unit)}</strong></div>
                <div><span className="text-[10px] text-ink-subtle block">Wastage</span><strong className="font-mono text-amber-600">{Number(rm.wastage_qty)}</strong></div>
                <div><span className="text-[10px] text-ink-subtle block">Offcuts</span><strong className="font-mono text-emerald-green">{Number(rm.offcut_qty)}</strong></div>
              </div>
              <div className="text-xs text-ink-subtle flex justify-between">
                <span>Cost/unit: <strong className="font-mono text-ink">{formatINR(Number(rm.cost_per_unit_paise), true)}</strong></span>
                <span>{String(rm.supplier_name || '')}</span>
              </div>
            </Card>
          );
        })}
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Add Raw Material / Roll">
        <form onSubmit={handleAdd} className="space-y-3">
          <div><Label>Material Name</Label><Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g., Frontlit Flex Roll 8ft × 100ft" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Type</Label>
              <Select value={form.materialType} onChange={(e) => setForm({ ...form, materialType: e.target.value })}>
                <option value="flex_roll">Flex Roll</option><option value="vinyl_roll">Vinyl Roll</option><option value="ink">Ink</option>
                <option value="sunboard">Sunboard</option><option value="lamination">Lamination</option><option value="eyelets">Eyelets</option>
              </Select>
            </div>
            <div><Label>Unit</Label><Input value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} /></div>
            <div><Label>Roll Width (ft)</Label><NumericInput min={0} value={form.rollWidthFt} onValueChange={(v) => setForm({ ...form, rollWidthFt: v })} /></div>
            <div><Label>Roll Length (ft)</Label><NumericInput min={0} value={form.rollLengthFt} onValueChange={(v) => setForm({ ...form, rollLengthFt: v })} /></div>
            <div><Label>Cost/Unit (₹)</Label><NumericInput min={0} value={form.costPerUnitRupees} onValueChange={(v) => setForm({ ...form, costPerUnitRupees: v })} /></div>
            <div><Label>Batch #</Label><Input value={form.batchNumber} onChange={(e) => setForm({ ...form, batchNumber: e.target.value })} /></div>
          </div>
          <Button type="submit" className="w-full">Save Raw Material</Button>
        </form>
      </Modal>
    </div>
  );
}
