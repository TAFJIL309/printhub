'use client';

import React, { useEffect, useState } from 'react';
import { Pencil, Plus, Printer, RefreshCw, Search, Trash2 } from 'lucide-react';
import { DEFAULT_PRINTING_SERVICES, PRICING_UNITS } from '@/lib/constants';
import { formatINR } from '@/lib/format';
import { useApp } from '@/components/providers/AppProvider';
import { Badge, Button, Card, Input, Label, Modal, NumericInput, PageHeader, Select } from '@/components/ui/primitives';

export default function ServicesPage() {
  const { toast } = useApp();
  const [services, setServices] = useState<Array<Record<string, unknown>>>([]);
  const [search, setSearch] = useState('');
  const [seeding, setSeeding] = useState(false);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Record<string, unknown> | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Record<string, unknown> | null>(null);
  const [form, setForm] = useState({
    name: '',
    category: 'Large Format',
    materialType: '',
    printQuality: '',
    pricingUnit: 'sq_ft',
    costPriceRupees: 0,
    sellingPriceRupees: 0,
    minChargeRupees: 100,
    gstRate: 0,
    isAreaBased: true,
  });

  const load = () =>
    fetch('/api/services', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => setServices(d.services || []));
  useEffect(() => {
    load();
  }, []);

  const openAdd = () => {
    setEditing(null);
    setForm({
      name: '',
      category: 'Large Format',
      materialType: '',
      printQuality: '',
      pricingUnit: 'sq_ft',
      costPriceRupees: 0,
      sellingPriceRupees: 0,
      minChargeRupees: 100,
      gstRate: 0,
      isAreaBased: true,
    });
    setOpen(true);
  };

  const openEdit = (s: Record<string, unknown>) => {
    setEditing(s);
    setForm({
      name: String(s.name || ''),
      category: String(s.category || 'Large Format'),
      materialType: String(s.material_type || ''),
      printQuality: String(s.print_quality || ''),
      pricingUnit: String(s.pricing_unit || 'sq_ft'),
      costPriceRupees: Number(s.cost_price_paise || 0) / 100,
      sellingPriceRupees: Number(s.selling_price_paise || 0) / 100,
      minChargeRupees: Number(s.min_charge_paise || 0) / 100,
      gstRate: Number(s.gst_rate || 0),
      isAreaBased: Boolean(s.is_area_based),
    });
    setOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = editing
      ? await fetch('/api/services', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: editing.id, ...form }),
        })
      : await fetch('/api/services', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(form),
        });
    const d = await res.json();
    if (!res.ok) return toast({ title: d.error, tone: 'error' });
    toast({
      title: editing ? `Rate replaced for "${form.name}"` : `Service "${form.name}" created!`,
      description: editing ? 'Old rate deleted from DB. New rate active across POS, Calculator & Orders.' : undefined,
      tone: 'success',
    });
    setOpen(false);
    setEditing(null);
    load();
  };

  const handleSeedDefaults = async () => {
    setSeeding(true);
    try {
      const res = await fetch('/api/services', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'seed_defaults' }),
      });
      const d = await res.json();
      if (!res.ok) return toast({ title: d.error, tone: 'error' });
      toast({
        title: d.inserted > 0 ? `Added ${d.inserted} standard printing rates!` : `All ${DEFAULT_PRINTING_SERVICES.length} standard rates are already loaded.`,
        description: 'Zero demo customers or fake sales were added.',
        tone: 'success',
      });
      load();
    } finally {
      setSeeding(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    const res = await fetch(`/api/services?id=${encodeURIComponent(String(deleteTarget.id))}`, { method: 'DELETE' });
    if (res.ok) {
      toast({ title: `Deleted "${String(deleteTarget.name)}"`, tone: 'info' });
      load();
    }
    setDeleteTarget(null);
  };

  const filtered = services.filter((s) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      String(s.name || '').toLowerCase().includes(q) ||
      String(s.category || '').toLowerCase().includes(q) ||
      String(s.material_type || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Printing Services & Master Rates"
        subtitle={`${services.length} active rates synced with POS, Print Orders & Flex Calculator — update once, replaces old DB rate everywhere`}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            {services.length < DEFAULT_PRINTING_SERVICES.length && (
              <Button size="sm" variant="outline" onClick={handleSeedDefaults} disabled={seeding}>
                <RefreshCw className="h-3.5 w-3.5" /> {seeding ? 'Loading...' : `Load ${DEFAULT_PRINTING_SERVICES.length} Default Rates`}
              </Button>
            )}
            <Button size="sm" onClick={openAdd}>
              <Plus className="h-4 w-4" /> Add Service
            </Button>
          </div>
        }
      />

      <Card className="p-3.5">
        <div className="relative">
          <Search className="h-4 w-4 text-ink-subtle absolute left-3 top-3" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search service, material, or category..."
            className="pl-9"
          />
        </div>
      </Card>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
        {filtered.map((s) => (
          <Card key={String(s.id)} className="p-4 flex flex-col justify-between hover:shadow-card-hover">
            <div>
              <div className="flex items-start justify-between gap-2">
                <div className="h-9 w-9 rounded-xl bg-blue-500/10 text-electric-blue flex items-center justify-center shrink-0">
                  <Printer className="h-4 w-4" />
                </div>
                <Badge tone={s.is_area_based ? 'cyan' : 'purple'}>
                  {String(s.pricing_unit).replace('_', ' ')}
                </Badge>
              </div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-ink-subtle mt-2.5">{String(s.category)}</div>
              <div className="font-bold text-sm text-ink mt-0.5">{String(s.name)}</div>
              <div className="text-[11px] text-ink-subtle mt-1">
                {String(s.material_type || '')} {s.print_quality ? `· ${s.print_quality}` : ''}
              </div>
            </div>
            <div className="flex items-center justify-between pt-3 mt-3 border-t border-surface-border text-xs gap-2">
              <div>
                <div className="font-mono font-bold text-electric-blue">{formatINR(Number(s.selling_price_paise))}</div>
                <div className="text-[10px] text-ink-subtle">Min: {formatINR(Number(s.min_charge_paise))}</div>
              </div>
              <div className="flex items-center gap-1">
                <Button size="sm" variant="outline" onClick={() => openEdit(s)} title="Edit / Replace Rate">
                  <Pencil className="h-3.5 w-3.5" /> Edit
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setDeleteTarget(s)} title="Delete Service" className="text-danger">
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          </Card>
        ))}
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title={editing ? `Update Rate: ${String(editing.name)}` : 'Add Custom Printing Service'}>
        <form onSubmit={handleSave} className="space-y-3">
          <div>
            <Label>Service Name *</Label>
            <Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Category</Label>
              <Input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
            </div>
            <div>
              <Label>Pricing Unit</Label>
              <Select
                value={form.pricingUnit}
                disabled={Boolean(editing)}
                onChange={(e) => setForm({ ...form, pricingUnit: e.target.value, isAreaBased: ['sq_ft', 'sq_in', 'sq_m'].includes(e.target.value) })}
              >
                {PRICING_UNITS.map((u) => <option key={u.key} value={u.key}>{u.label}</option>)}
              </Select>
            </div>
            <div>
              <Label>Material</Label>
              <Input value={form.materialType} onChange={(e) => setForm({ ...form, materialType: e.target.value })} />
            </div>
            <div>
              <Label>GST %</Label>
              <NumericInput value={form.gstRate} onValueChange={(v) => setForm({ ...form, gstRate: v })} min={0} max={100} />
            </div>
            <div>
              <Label>Cost Price (₹)</Label>
              <NumericInput value={form.costPriceRupees} onValueChange={(v) => setForm({ ...form, costPriceRupees: v })} min={0} />
            </div>
            <div>
              <Label>Selling Rate (₹) *</Label>
              <NumericInput value={form.sellingPriceRupees} onValueChange={(v) => setForm({ ...form, sellingPriceRupees: v })} min={0} />
            </div>
            <div className="col-span-2">
              <Label>Minimum Charge (₹)</Label>
              <NumericInput value={form.minChargeRupees} onValueChange={(v) => setForm({ ...form, minChargeRupees: v })} min={0} />
            </div>
          </div>
          {editing && (
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/20 p-2.5 text-[11px] text-emerald-800 dark:text-emerald-200">
              Old rate will be deleted and replaced with <strong>₹{form.sellingPriceRupees}</strong> across Flex Calculator, Print Orders &amp; POS Billing.
            </div>
          )}
          <Button type="submit" className="w-full">
            {editing ? 'Replace Old Rate & Save to DB' : 'Save Service'}
          </Button>
        </form>
      </Modal>

      <Modal open={Boolean(deleteTarget)} onClose={() => setDeleteTarget(null)} title="Delete Service Rate" maxWidth="max-w-sm">
        <div className="space-y-4 text-xs">
          <p className="text-ink-muted">
            Remove <strong>{String(deleteTarget?.name || '')}</strong> from your rate catalog? Past invoices will remain safe.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button variant="danger" size="sm" onClick={confirmDelete}>Delete</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
