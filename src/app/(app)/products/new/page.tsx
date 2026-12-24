'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ImagePlus, Loader2, Save } from 'lucide-react';
import { useApp } from '@/components/providers/AppProvider';
import { Button, Card, Input, Label, NumericInput, PageHeader, Select, Textarea } from '@/components/ui/primitives';

export default function AddProductPage() {
  const router = useRouter();
  const { toast, selectedBranchId } = useApp();
  const [form, setForm] = useState({
    name: '', sku: `SKU-${Date.now().toString().slice(-5)}`, barcode: '', categoryName: 'Paper & Sheets',
    brand: '', hsnCode: '', description: '', imageUrl: '', purchasePriceRupees: 0, mrpRupees: 0,
    sellingPriceRupees: 0, wholesalePriceRupees: 0, openingStock: 10, minStock: 5,
    maxStock: 200, unit: 'pcs', gstRate: 18, rackNumber: '', location: '',
  });
  const [saving, setSaving] = useState(false);
  const [generatingImg, setGeneratingImg] = useState(false);

  const handleAutoImage = async () => {
    if (!form.name.trim()) {
      toast({ title: 'Pehle Product Name likhein (jaise: mug, A4 Paper).', tone: 'warning' });
      return;
    }
    setGeneratingImg(true);
    try {
      const res = await fetch('/api/products/auto-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productName: form.name.trim(), category: form.categoryName }),
      });
      const d = await res.json();
      if (!res.ok) return toast({ title: d.error || 'Image generation failed', tone: 'error' });
      setForm((prev) => ({ ...prev, imageUrl: d.url }));
      toast({ title: 'Auto Photo Generated!', description: `${d.sizeKb} KB saved cleanly.`, tone: 'success' });
    } catch {
      toast({ title: 'Timed out. Try again.', tone: 'error' });
    } finally {
      setGeneratingImg(false);
    }
  };

  const marginPct = form.sellingPriceRupees > 0
    ? (((form.sellingPriceRupees - form.purchasePriceRupees) / form.sellingPriceRupees) * 100).toFixed(1)
    : '0';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const res = await fetch('/api/products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...form, branchId: selectedBranchId || undefined }),
    });
    const d = await res.json();
    setSaving(false);
    if (!res.ok) return toast({ title: d.error, tone: 'error' });
    toast({ title: 'Product added!', description: `Barcode: ${d.barcode}`, tone: 'success' });
    router.push('/products');
  };

  return (
    <div className="space-y-4 max-w-4xl">
      <PageHeader
        title="Add New Product"
        subtitle="Creates SKU, barcode, pricing history & opening stock entry atomically"
        actions={<Link href="/products"><Button variant="outline" size="sm"><ArrowLeft className="h-3.5 w-3.5" /> Back</Button></Link>}
      />

      <Card className="p-6">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2"><Label>Product Name *</Label><Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g., A4 Copier Paper 75 GSM" /></div>
            <div><Label>SKU *</Label><Input required value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} /></div>
            <div><Label>Barcode (auto if blank)</Label><Input value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} /></div>
            <div><Label>Category</Label><Input value={form.categoryName} onChange={(e) => setForm({ ...form, categoryName: e.target.value })} /></div>
            <div><Label>Brand</Label><Input value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} /></div>
            <div><Label>HSN Code</Label><Input value={form.hsnCode} onChange={(e) => setForm({ ...form, hsnCode: e.target.value })} /></div>
            <div><Label>Unit</Label>
              <Select value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })}>
                {['pcs', 'ream', 'pack', 'box', 'set', 'roll', 'sheet', 'bottle', 'kg'].map((u) => <option key={u} value={u}>{u}</option>)}
              </Select>
            </div>
            <div><Label>Rack / Location</Label><Input value={form.rackNumber} onChange={(e) => setForm({ ...form, rackNumber: e.target.value })} placeholder="R-01" /></div>
          </div>

          <div className="pt-4 border-t border-surface-border grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div><Label>Purchase Cost (₹)</Label><NumericInput min={0} value={form.purchasePriceRupees} onValueChange={(v) => setForm({ ...form, purchasePriceRupees: v })} /></div>
            <div><Label>MRP (₹)</Label><NumericInput min={0} value={form.mrpRupees} onValueChange={(v) => setForm({ ...form, mrpRupees: v })} /></div>
            <div><Label>Selling Price (₹)</Label><NumericInput min={0} value={form.sellingPriceRupees} onValueChange={(v) => setForm({ ...form, sellingPriceRupees: v })} /></div>
            <div><Label>Wholesale (₹)</Label><NumericInput min={0} value={form.wholesalePriceRupees} onValueChange={(v) => setForm({ ...form, wholesalePriceRupees: v })} /></div>
            <div><Label>Margin</Label><div className="h-10 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-mono font-bold text-sm flex items-center justify-center">{marginPct}%</div></div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div><Label>Opening Stock</Label><NumericInput min={0} value={form.openingStock} onValueChange={(v) => setForm({ ...form, openingStock: v })} /></div>
            <div><Label>Min Stock Alert</Label><NumericInput min={0} value={form.minStock} onValueChange={(v) => setForm({ ...form, minStock: v })} /></div>
            <div><Label>Max Stock</Label><NumericInput min={0} value={form.maxStock} onValueChange={(v) => setForm({ ...form, maxStock: v })} /></div>
            <div><Label>GST Rate %</Label>
              <Select value={form.gstRate} onChange={(e) => setForm({ ...form, gstRate: Number(e.target.value) })}>
                {[0, 5, 12, 18, 28].map((r) => <option key={r} value={r}>{r}%</option>)}
              </Select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 p-3 rounded-2xl bg-surface-low border border-surface-border">
            <div className="h-20 w-20 rounded-xl overflow-hidden border border-surface-border bg-white flex items-center justify-center shrink-0">
              {form.imageUrl ? (
                <img src={form.imageUrl} alt={form.name || 'Preview'} className="w-full h-full object-cover" />
              ) : (
                <ImagePlus className="h-6 w-6 text-ink-subtle" />
              )}
            </div>
            <div className="space-y-1.5 flex-1 min-w-[200px]">
              <div className="text-xs font-semibold text-ink">Product Photo (Auto-Generate from Product Name)</div>
              <p className="text-[11px] text-ink-subtle">Product name likhne ke baad button dabayein — studio white-background photo apne aap ban jayegi.</p>
              <Button type="button" variant="outline" size="sm" onClick={handleAutoImage} disabled={generatingImg}>
                {generatingImg ? <Loader2 className="h-3.5 w-3.5 animate-spin text-ink-muted" /> : <ImagePlus className="h-3.5 w-3.5 text-ink-muted" />}
                {generatingImg ? 'Generating Photo...' : form.imageUrl ? 'Regenerate Photo' : 'Auto Generate Photo'}
              </Button>
            </div>
          </div>

          <div><Label>Description</Label><Textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
          <Button type="submit" size="lg" disabled={saving}><Save className="h-4 w-4" /> {saving ? 'Saving...' : 'Save Product'}</Button>
        </form>
      </Card>
    </div>
  );
}
