'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { AlertTriangle, ArrowLeft, Camera, ImagePlus, Loader2, Save } from 'lucide-react';
import { useApp } from '@/components/providers/AppProvider';
import { formatDateTimeIST, formatINR } from '@/lib/format';
import { optimizeImageForUpload } from '@/lib/image-optimize';
import { Code39Barcode } from '@/components/common/Code39Barcode';
import { Badge, Button, Card, Input, Label, NumericInput, PageHeader, Textarea } from '@/components/ui/primitives';

export default function ProductDetailPage() {
  const params = useParams<{ id: string }>();
  const { toast, hasPerm } = useApp();
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    name: '',
    sku: '',
    barcode: '',
    brand: '',
    hsnCode: '',
    unit: 'pcs',
    gstRate: 0,
    costPriceRupees: 0,
    mrpRupees: 0,
    sellingPriceRupees: 0,
    wholesalePriceRupees: 0,
    physicalQty: 0,
    minStock: 5,
    maxStock: 500,
    rackNumber: '',
    location: '',
    description: '',
    stockReason: 'Updated from Product Edit',
    isActive: true,
    branchId: '',
  });

  const hydrateForm = (d: Record<string, unknown>) => {
    const p = (d.product || {}) as Record<string, unknown>;
    const bs = (d.branchStock as Array<Record<string, unknown>>) || [];
    const primaryStock = bs[0] || {};
    setForm({
      name: String(p.name || ''),
      sku: String(p.sku || ''),
      barcode: String(p.barcode || ''),
      brand: String(p.brand || ''),
      hsnCode: String(p.hsn_code || ''),
      unit: String(p.unit || 'pcs'),
      gstRate: Number(p.gst_rate || 0),
      costPriceRupees: Number(p.cost_price_paise || 0) / 100,
      mrpRupees: Number(p.mrp_paise || 0) / 100,
      sellingPriceRupees: Number(p.selling_price_paise || 0) / 100,
      wholesalePriceRupees: Number(p.wholesale_price_paise || 0) / 100,
      physicalQty: Number(primaryStock.qty_on_hand || 0),
      minStock: Number(p.min_stock ?? 5),
      maxStock: Number(p.max_stock ?? 500),
      rackNumber: String(p.rack_number || ''),
      location: String(p.location || ''),
      description: String(p.description || ''),
      stockReason: 'Updated from Product Edit',
      isActive: Boolean(p.is_active ?? 1),
      branchId: String(primaryStock.branch_id || ''),
    });
  };

  const load = () => {
    setLoading(true);
    setLoadError('');
    return fetch(`/api/products/${encodeURIComponent(params.id)}`, { cache: 'no-store' })
      .then(async (r) => {
        const d = (await r.json().catch(() => ({}))) as Record<string, unknown>;
        if (!r.ok || !d?.product) {
          throw new Error(String(d?.error || 'Product not found'));
        }
        setData(d);
        hydrateForm(d);
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : 'Unable to load product');
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, [params.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleAutoImage = async (p: Record<string, unknown>) => {
    setGenerating(true);
    try {
      const res = await fetch('/api/products/auto-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId: String(p.id), productName: form.name || String(p.name) }),
      });
      const d = await res.json();
      if (!res.ok) return toast({ title: d.error || 'Failed', tone: 'error' });
      toast({ title: 'Auto Photo Generated!', tone: 'success' });
      load();
    } finally {
      setGenerating(false);
    }
  };

  const handlePhotoUpload = async (file: File) => {
    try {
      const opt = await optimizeImageForUpload(file, 800, 0.82);
      const fd = new FormData();
      fd.append('file', opt.blob, 'product.webp');
      fd.append('productId', String(params.id));
      const res = await fetch('/api/products/media', { method: 'POST', body: fd });
      const d = await res.json();
      if (!res.ok) return toast({ title: d.error, tone: 'error' });
      toast({ title: 'Photo updated!', description: `${opt.originalKb} KB → ${opt.optimizedKb} KB`, tone: 'success' });
      load();
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Upload failed', tone: 'error' });
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.sku.trim()) {
      return toast({ title: 'Name and SKU are required.', tone: 'warning' });
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/products/${params.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          purchasePriceRupees: form.costPriceRupees,
        }),
      });
      const d = await res.json();
      if (!res.ok) return toast({ title: d.error || 'Save failed', tone: 'error' });
      toast({
        title: 'Product Updated Successfully!',
        description:
          form.physicalQty < 5
            ? `⚠️ Low Stock Warning: "${form.name}" ka stock sirf ${form.physicalQty} ${form.unit} bacha hai!`
            : `Price ${formatINR(Math.round(form.sellingPriceRupees * 100))} · Stock ${form.physicalQty} ${form.unit}`,
        tone: form.physicalQty < 5 ? 'warning' : 'success',
      });
      load();
    } finally {
      setSaving(false);
    }
  };

  if (loading && !data?.product) return <div className="py-12 text-center text-sm text-ink-subtle">Loading product...</div>;
  if (loadError || !data?.product) {
    return (
      <div className="py-12 text-center space-y-3">
        <p className="text-sm font-medium text-danger">{loadError || 'Product not found'}</p>
        <div className="flex items-center justify-center gap-2">
          <Button variant="secondary" size="sm" onClick={load}>Retry</Button>
          <Link href="/products"><Button variant="ghost" size="sm"><ArrowLeft className="h-4 w-4" /> Products</Button></Link>
        </div>
      </div>
    );
  }
  const p = data.product as Record<string, unknown>;
  const branchStock = (data.branchStock as Array<Record<string, unknown>>) || [];
  const movements = (data.movements as Array<Record<string, unknown>>) || [];
  const currentQty = branchStock.reduce((s, b) => s + Number(b.qty_on_hand || 0), 0);
  const isLow = currentQty < 5 || currentQty <= Number(p.min_stock || 0);
  const canEdit = hasPerm('manage_inventory');

  return (
    <div className="space-y-5">
      <PageHeader
        title={`Edit Product: ${String(p.name)}`}
        subtitle="Update name, SKU, barcode, prices, GST, min-stock alert & direct stock quantity"
        actions={
          <div className="flex gap-2">
            <Link href="/inventory"><Button variant="outline" size="sm">Inventory</Button></Link>
            <Link href="/products"><Button variant="outline" size="sm"><ArrowLeft className="h-3.5 w-3.5" /> Back</Button></Link>
          </div>
        }
      />

      {isLow && (
        <div className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-2 ${currentQty <= 0 ? 'bg-red-500/10 border-red-500/35 text-red-700 dark:text-red-300' : 'bg-amber-500/15 border-amber-500/35 text-amber-800 dark:text-amber-200'}`}>
          <div className="flex items-center gap-2.5 text-sm font-bold">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            <span>
              {currentQty <= 0
                ? `OUT OF STOCK WARNING: "${String(p.name)}" khatam ho chuka hai (0 ${String(p.unit)})!`
                : `LOW STOCK WARNING: "${String(p.name)}" ka stock 5 se kam hai (${currentQty} ${String(p.unit)} bache hain)!`}
            </span>
          </div>
          <Badge tone={currentQty <= 0 ? 'red' : 'yellow'}>Restock Needed</Badge>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Left: Photo & Barcode */}
        <Card className="p-5 space-y-4 h-fit">
          <label className="block relative w-full h-48 rounded-2xl overflow-hidden border border-surface-border bg-surface-low cursor-pointer group">
            {Boolean(p.image_url) ? (
              <img src={String(p.image_url)} alt={String(p.name)} className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center text-xs text-ink-subtle gap-1.5">
                <Camera className="h-6 w-6 opacity-50" />
                Click to upload photo
              </div>
            )}
            <span className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white text-xs font-semibold transition-opacity">
              <Camera className="h-4 w-4 mr-1.5" /> Change Photo
            </span>
            <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handlePhotoUpload(f); }} />
          </label>
          <Button variant="outline" size="sm" className="w-full" disabled={generating || !canEdit} onClick={() => handleAutoImage(p)}>
            {generating ? <Loader2 className="h-3.5 w-3.5 animate-spin text-ink-muted" /> : <ImagePlus className="h-3.5 w-3.5 text-ink-muted" />}
            {generating ? 'Generating Photo...' : p.image_url ? 'Regenerate Auto Photo' : 'Auto Generate Photo'}
          </Button>
          <div className="pt-3 border-t border-surface-border text-center">
            <Code39Barcode value={String(form.barcode || form.sku || p.sku)} />
          </div>
          <div className="pt-2 border-t border-surface-border flex items-center justify-between text-xs">
            <span className="text-ink-subtle font-semibold">Live Stock</span>
            <Badge tone={currentQty <= 0 ? 'red' : isLow ? 'yellow' : 'green'}>
              {currentQty} {String(p.unit)}
            </Badge>
          </div>
        </Card>

        {/* Right: Full Editable Product + Stock Form */}
        <div className="lg:col-span-2 space-y-5">
          <Card className="p-5">
            <h3 className="font-display font-bold text-base text-ink mb-4">Product Details, Price &amp; Stock Edit</h3>
            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <Label>Product Name *</Label>
                  <Input required disabled={!canEdit} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                </div>
                <div>
                  <Label>SKU *</Label>
                  <Input required disabled={!canEdit} className="font-mono" value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} />
                </div>
                <div>
                  <Label>Barcode</Label>
                  <Input disabled={!canEdit} className="font-mono" value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} />
                </div>
                <div>
                  <Label>Brand</Label>
                  <Input disabled={!canEdit} value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} />
                </div>
                <div>
                  <Label>HSN Code</Label>
                  <Input disabled={!canEdit} className="font-mono" value={form.hsnCode} onChange={(e) => setForm({ ...form, hsnCode: e.target.value })} />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label>Unit</Label>
                    <Input disabled={!canEdit} value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} placeholder="pcs" />
                  </div>
                  <div>
                    <Label>GST %</Label>
                    <NumericInput disabled={!canEdit} min={0} max={100} value={form.gstRate} onValueChange={(v) => setForm({ ...form, gstRate: v })} />
                  </div>
                </div>
              </div>

              {/* Pricing Row */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-surface-border">
                <div>
                  <Label>Cost / Purchase (₹)</Label>
                  <NumericInput disabled={!canEdit} min={0} value={form.costPriceRupees} onValueChange={(v) => setForm({ ...form, costPriceRupees: v })} />
                </div>
                <div>
                  <Label>MRP (₹)</Label>
                  <NumericInput disabled={!canEdit} min={0} value={form.mrpRupees} onValueChange={(v) => setForm({ ...form, mrpRupees: v })} />
                </div>
                <div>
                  <Label className="text-emerald-700 dark:text-emerald-400">Selling Price (₹)</Label>
                  <NumericInput disabled={!canEdit} min={0} value={form.sellingPriceRupees} onValueChange={(v) => setForm({ ...form, sellingPriceRupees: v })} />
                </div>
                <div>
                  <Label>Wholesale (₹)</Label>
                  <NumericInput disabled={!canEdit} min={0} value={form.wholesalePriceRupees} onValueChange={(v) => setForm({ ...form, wholesalePriceRupees: v })} />
                </div>
              </div>

              {/* Stock Control Row */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-surface-border">
                <div>
                  <Label className="text-electric-blue dark:text-cyan">Stock Qty ({form.unit})</Label>
                  <NumericInput disabled={!canEdit} min={0} value={form.physicalQty} onValueChange={(v) => setForm({ ...form, physicalQty: v })} />
                </div>
                <div>
                  <Label>Low Alert Qty</Label>
                  <NumericInput disabled={!canEdit} min={0} value={form.minStock} onValueChange={(v) => setForm({ ...form, minStock: v })} />
                </div>
                <div>
                  <Label>Max Stock</Label>
                  <NumericInput disabled={!canEdit} min={0} value={form.maxStock} onValueChange={(v) => setForm({ ...form, maxStock: v })} />
                </div>
                <div>
                  <Label>Rack / Location</Label>
                  <Input disabled={!canEdit} value={form.rackNumber} onChange={(e) => setForm({ ...form, rackNumber: e.target.value })} placeholder="A1" />
                </div>
              </div>

              <div>
                <Label>Description</Label>
                <Textarea rows={2} disabled={!canEdit} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <label className="flex items-center gap-2 text-xs font-semibold text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canEdit}
                    checked={form.isActive}
                    onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                    className="accent-electric-blue h-4 w-4"
                  />
                  Active in POS Catalog
                </label>
                {canEdit && (
                  <Button type="submit" variant="emerald" size="lg" disabled={saving}>
                    <Save className="h-4 w-4" /> {saving ? 'Saving...' : 'Save All Changes'}
                  </Button>
                )}
              </div>
            </form>
          </Card>

          <Card className="p-5">
            <h3 className="font-display font-bold text-base mb-3">Stock Movement History</h3>
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {movements.length === 0 ? (
                <p className="text-xs text-ink-subtle">No movements recorded yet.</p>
              ) : (
                movements.map((m, i) => (
                  <div key={i} className="flex items-center justify-between text-xs py-2 border-b border-surface-border last:border-0">
                    <div>
                      <span className="font-semibold text-ink uppercase">{String(m.movement_type).replace('_', ' ')}</span>
                      <span className="text-ink-subtle ml-2">{String(m.notes || '')}</span>
                      <div className="text-[10px] text-ink-subtle">{formatDateTimeIST(String(m.created_at))}</div>
                    </div>
                    <span className={`font-mono font-bold ${Number(m.qty_delta) >= 0 ? 'text-emerald-green' : 'text-danger'}`}>
                      {Number(m.qty_delta) >= 0 ? '+' : ''}{Number(m.qty_delta)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
