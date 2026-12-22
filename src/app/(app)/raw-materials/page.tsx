'use client';

import React, { useEffect, useState } from 'react';
import { Layers, Pencil, Plus, Trash2 } from 'lucide-react';
import { formatINR } from '@/lib/format';
import { useApp } from '@/components/providers/AppProvider';
import { Badge, Button, Card, Input, Label, Modal, NumericInput, PageHeader, Select } from '@/components/ui/primitives';

export default function RawMaterialsPage() {
  const { toast } = useApp();
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Record<string, unknown> | null>(null);
  const [form, setForm] = useState({
    name: '', materialType: 'flex_roll', unit: 'sq_ft', rollWidthFt: 6, rollLengthFt: 100,
    costPerUnitRupees: 5, currentQty: 600, minQty: 100, batchNumber: '',
  });

  const load = () => fetch('/api/raw-materials', { cache: 'no-store' }).then((r) => r.json()).then((d) => setRows(d.rawMaterials || []));
  useEffect(() => { load(); }, []);

  const openAdd = () => {
    setEditingId(null);
    setForm({ name: '', materialType: 'flex_roll', unit: 'sq_ft', rollWidthFt: 6, rollLengthFt: 100, costPerUnitRupees: 5, currentQty: 600, minQty: 100, batchNumber: '' });
    setOpen(true);
  };

  const openEdit = (rm: Record<string, unknown>) => {
    setEditingId(String(rm.id));
    setForm({
      name: String(rm.name || ''),
      materialType: String(rm.material_type || 'flex_roll'),
      unit: String(rm.unit || 'sq_ft'),
      rollWidthFt: Number(rm.roll_width_ft || 0),
      rollLengthFt: Number(rm.roll_length_ft || 0),
      costPerUnitRupees: Number(rm.cost_per_unit_paise || 0) / 100,
      currentQty: Number(rm.current_qty || 0),
      minQty: Number(rm.min_qty || 0),
      batchNumber: String(rm.batch_number || ''),
    });
    setOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/raw-materials', {
      method: editingId ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(editingId ? { id: editingId, ...form } : form),
    });
    if (res.ok) {
      toast({ title: editingId ? 'Raw material updated!' : 'Raw material roll/item added!', tone: 'success' });
      setOpen(false);
      setEditingId(null);
      load();
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    const res = await fetch(`/api/raw-materials?id=${encodeURIComponent(String(deleteTarget.id))}`, { method: 'DELETE' });
    if (res.ok) {
      toast({ title: 'Raw material deleted!', tone: 'success' });
      setDeleteTarget(null);
      load();
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Printing Raw Materials"
        subtitle="Track flex rolls (width × length = sq.ft), vinyl rolls, CMYK inks, wastage & reusable offcuts"
        actions={<Button size="sm" onClick={openAdd}><Plus className="h-4 w-4" /> Add Raw Material</Button>}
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
              <div className="text-xs text-ink-subtle flex justify-between items-center pt-2 border-t border-surface-border">
                <span>Cost/unit: <strong className="font-mono text-ink">{formatINR(Number(rm.cost_per_unit_paise), true)}</strong></span>
                <div className="flex gap-1.5">
                  <Button size="icon" variant="outline" onClick={() => openEdit(rm)} title="Edit"><Pencil className="h-3.5 w-3.5 text-electric-blue" /></Button>
                  <Button size="icon" variant="outline" onClick={() => setDeleteTarget(rm)} title="Delete"><Trash2 className="h-3.5 w-3.5 text-danger" /></Button>
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title={editingId ? 'Edit Raw Material' : 'Add Raw Material / Roll'}>
        <form onSubmit={handleSave} className="space-y-3">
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
            <div><Label>Current Qty</Label><NumericInput min={0} value={form.currentQty} onValueChange={(v) => setForm({ ...form, currentQty: v })} /></div>
            <div><Label>Min Alert Qty</Label><NumericInput min={0} value={form.minQty} onValueChange={(v) => setForm({ ...form, minQty: v })} /></div>
            <div><Label>Cost/Unit (₹)</Label><NumericInput min={0} value={form.costPerUnitRupees} onValueChange={(v) => setForm({ ...form, costPerUnitRupees: v })} /></div>
            <div><Label>Batch #</Label><Input value={form.batchNumber} onChange={(e) => setForm({ ...form, batchNumber: e.target.value })} /></div>
          </div>
          <Button type="submit" className="w-full">{editingId ? 'Save Changes' : 'Save Raw Material'}</Button>
        </form>
      </Modal>

      <Modal open={Boolean(deleteTarget)} onClose={() => setDeleteTarget(null)} title="Delete Raw Material?">
        <div className="space-y-4">
          <p className="text-sm text-ink-subtle">Delete <strong>{String(deleteTarget?.name || '')}</strong> permanently?</p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button variant="danger" onClick={handleDelete}>Yes, Delete</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
