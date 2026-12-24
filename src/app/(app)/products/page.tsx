'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Camera, Download, Loader2, Pencil, Plus, Search, Sparkles, Trash2 } from 'lucide-react';
import * as XLSX from 'xlsx';
import { formatINR } from '@/lib/format';
import { downloadCsv, downloadExcel, downloadPdfTable } from '@/lib/export';
import { optimizeImageForUpload } from '@/lib/image-optimize';
import { useApp } from '@/components/providers/AppProvider';
import { Badge, Button, Card, Input, Modal, PageHeader } from '@/components/ui/primitives';
import { ImportMenu } from '@/components/inventory/ImportMenu';

export default function ProductsPage() {
  const { toast, hasPerm, selectedBranchId } = useApp();
  const [products, setProducts] = useState<Array<Record<string, unknown>>>([]);
  const [canSeeCost, setCanSeeCost] = useState(false);
  const [q, setQ] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Record<string, unknown> | null>(null);
  const [generatingId, setGeneratingId] = useState<string | null>(null);

  const handleAutoImage = async (p: Record<string, unknown>) => {
    const pid = String(p.id);
    setGeneratingId(pid);
    try {
      const res = await fetch('/api/products/auto-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId: pid,
          productName: String(p.name),
          category: String(p.category_name || ''),
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        toast({ title: d.error || 'Could not generate image', tone: 'error' });
        return;
      }
      toast({
        title: `Auto Photo ready for "${String(p.name)}"!`,
        description: `Saved to cloud storage (${d.sizeKb} KB)`,
        tone: 'success',
      });
      load();
    } catch {
      toast({ title: 'Image generation timed out. Try again.', tone: 'error' });
    } finally {
      setGeneratingId(null);
    }
  };

  const load = async () => {
    const qs = new URLSearchParams();
    if (q) qs.set('q', q);
    if (selectedBranchId) qs.set('branchId', selectedBranchId);
    const res = await fetch(`/api/products?${qs.toString()}`);
    const d = await res.json();
    setProducts(d.products || []);
    setCanSeeCost(Boolean(d.canSeeCost));
  };

  useEffect(() => { load(); }, [selectedBranchId]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf);
    const ws = wb.Sheets[wb.SheetNames[0]];
    const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws);
    const rows = json.map((r) => ({
      sku: String(r.SKU || r.sku || ''),
      name: String(r.Name || r.name || ''),
      barcode: String(r.Barcode || r.barcode || ''),
      brand: String(r.Brand || r.brand || ''),
      hsnCode: String(r.HSN || r.hsnCode || ''),
      purchasePrice: Number(r.PurchasePrice || r.purchasePrice || 0),
      mrp: Number(r.MRP || r.mrp || 0),
      sellingPrice: Number(r.SellingPrice || r.sellingPrice || 0),
      openingStock: Number(r.Stock || r.openingStock || 0),
      unit: String(r.Unit || r.unit || 'pcs'),
      gstRate: Number(r.GST || r.gstRate || 0),
    }));
    const res = await fetch('/api/products/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rows, branchId: selectedBranchId || undefined }),
    });
    const d = await res.json();
    if (!res.ok) return toast({ title: d.error, tone: 'error' });
    toast({ title: `Imported ${d.imported} product(s)!`, tone: 'success' });
    load();
  };

  const handlePhotoUpload = async (productId: string, file: File) => {
    try {
      const opt = await optimizeImageForUpload(file, 800, 0.82);
      const fd = new FormData();
      fd.append('file', opt.blob, 'product.webp');
      fd.append('productId', productId);
      const res = await fetch('/api/products/media', { method: 'POST', body: fd });
      const d = await res.json();
      if (!res.ok) return toast({ title: d.error, tone: 'error' });
      toast({ title: 'Photo optimized & updated!', description: `${opt.originalKb} KB → ${opt.optimizedKb} KB`, tone: 'success' });
      load();
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Upload failed', tone: 'error' });
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    const res = await fetch(`/api/products?id=${encodeURIComponent(String(deleteTarget.id))}`, { method: 'DELETE' });
    const d = await res.json();
    if (!res.ok) return toast({ title: d.error || 'Delete failed', tone: 'error' });
    toast({ title: 'Product deleted!', tone: 'success' });
    setDeleteTarget(null);
    load();
  };

  const headers = ['SKU', 'Barcode', 'Name', 'Brand', 'MRP (₹)', 'Retail (₹)', 'Wholesale (₹)', 'Stock', 'Unit', 'GST %'];
  const exportRows = products.map((p) => [
    String(p.sku), String(p.barcode || ''), String(p.name), String(p.brand || ''), Number(p.mrp_paise) / 100,
    Number(p.selling_price_paise) / 100, Number(p.wholesale_price_paise) / 100, Number(p.current_stock), String(p.unit), Number(p.gst_rate),
  ]);
  const lowProducts = products.filter((p) => {
    const st = Number(p.current_stock || 0);
    return st < 5 || st <= Number(p.min_stock || 0);
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Retail Products"
        subtitle="Bulk stock updates, compressed product photos, PDF/Excel/CSV export — optimized for Web & Mobile"
        actions={
          <>
            {hasPerm('manage_inventory') && (
              <ImportMenu onQuickFileChange={handleImport} />
            )}
            <Button variant="outline" size="sm" onClick={() => downloadCsv('printhub-products', headers, exportRows)}><Download className="h-3.5 w-3.5" /> CSV</Button>
            <Button variant="outline" size="sm" onClick={() => downloadExcel('printhub-products', 'Products', headers, exportRows)}>Excel</Button>
            <Button variant="outline" size="sm" onClick={() => downloadPdfTable('printhub-products', 'Products Catalog', 'All Types of Printing Solutions | PRINT HUB', headers, exportRows)}>PDF</Button>
            {hasPerm('manage_inventory') && (
              <Link href="/products/new"><Button size="sm"><Plus className="h-4 w-4" /> Add Product</Button></Link>
            )}
          </>
        }
      />

      <Card className="p-3 sm:p-3.5 flex gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="h-4 w-4 text-ink-subtle absolute left-3 top-3" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && load()} placeholder="Search name, SKU, barcode..." className="pl-9 text-xs sm:text-sm" />
        </div>
        <Button variant="outline" onClick={load} className="shrink-0 px-3 sm:px-4">Search</Button>
      </Card>

      {lowProducts.length > 0 && (
        <Card className="p-3.5 sm:p-4 border-amber-500/40 bg-amber-500/10 space-y-2 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-amber-900 dark:text-amber-100 min-w-0">
              <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="truncate">Low Stock Warning ({lowProducts.length}) — 5 se kam!</span>
            </div>
            <Link href="/inventory" className="text-xs font-semibold text-electric-blue hover:underline shrink-0">Manage Inventory →</Link>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {lowProducts.map((p) => (
              <Link
                key={String(p.id)}
                href={`/products/${p.id}`}
                className="inline-flex items-center gap-1.5 max-w-full px-2.5 py-1 rounded-xl text-[11.5px] font-semibold bg-surface-card border border-amber-500/35 text-ink hover:border-electric-blue"
              >
                <span className="truncate min-w-0">{String(p.name)}</span>
                <span className="font-mono font-bold text-danger shrink-0 whitespace-nowrap">({Number(p.current_stock || 0)} {String(p.unit)})</span>
                <Pencil className="h-3 w-3 text-electric-blue shrink-0" />
              </Link>
            ))}
          </div>
        </Card>
      )}

      {/* Desktop Table */}
      <Card className="hidden md:block overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface-low border-b border-surface-border text-[11px] uppercase tracking-wider text-ink-subtle">
              <tr>
                <th className="py-3 px-4 text-left">Product</th>
                <th className="py-3 px-4 text-left">SKU / Barcode</th>
                {canSeeCost && <th className="py-3 px-4 text-right">Cost</th>}
                <th className="py-3 px-4 text-right">MRP</th>
                <th className="py-3 px-4 text-right">Selling</th>
                <th className="py-3 px-4 text-right">Stock</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {products.map((p) => {
                const st = Number(p.current_stock || 0);
                const low = st < 5 || st <= Number(p.min_stock || 0);
                return (
                  <tr key={String(p.id)} className="hover:bg-surface-low/60">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-3">
                        <label className="relative h-11 w-11 rounded-xl overflow-hidden border border-surface-border bg-surface-high shrink-0 cursor-pointer group" title="Upload optimized photo">
                          {p.image_url ? (
                            <img src={String(p.image_url)} alt={String(p.name)} className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[10px] font-mono font-bold text-ink-subtle">{String(p.sku).slice(0, 4)}</div>
                          )}
                          <span className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity">
                            <Camera className="h-3.5 w-3.5" />
                          </span>
                          <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handlePhotoUpload(String(p.id), f); }} />
                        </label>
                        <div>
                          <div className="font-semibold text-ink">{String(p.name)}</div>
                          <div className="text-[11px] text-ink-subtle">{String(p.category_name || 'General')} · {String(p.brand || '')}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-ink-muted">
                      <div>{String(p.sku)}</div>
                      <div className="text-[10px] text-ink-subtle">{String(p.barcode || '')}</div>
                    </td>
                    {canSeeCost && <td className="py-3 px-4 text-right font-mono text-xs text-ink-muted">{formatINR(Number(p.cost_price_paise))}</td>}
                    <td className="py-3 px-4 text-right font-mono text-xs text-ink-subtle line-through">{formatINR(Number(p.mrp_paise))}</td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-emerald-green">{formatINR(Number(p.selling_price_paise))}</td>
                    <td className="py-3 px-4 text-right"><Badge tone={low ? 'red' : 'green'}>{st} {String(p.unit)}</Badge></td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex gap-1.5">
                        {hasPerm('manage_inventory') && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={generatingId === String(p.id)}
                            onClick={() => handleAutoImage(p)}
                            title={`Auto generate studio photo for ${String(p.name)}`}
                            className="text-purple"
                          >
                            {generatingId === String(p.id) ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Sparkles className="h-3.5 w-3.5" />
                            )}
                            <span className="hidden xl:inline">{generatingId === String(p.id) ? 'Generating...' : 'Auto Photo'}</span>
                          </Button>
                        )}
                        <Link href={`/products/${p.id}`}><Button size="sm" variant="outline"><Pencil className="h-3.5 w-3.5 text-electric-blue" /> Edit</Button></Link>
                        {hasPerm('manage_inventory') && (
                          <Button size="icon" variant="outline" onClick={() => setDeleteTarget(p)} title="Delete Product"><Trash2 className="h-3.5 w-3.5 text-danger" /></Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Mobile Touch Cards */}
      <div className="md:hidden grid grid-cols-1 gap-3">
        {products.map((p) => {
          const st = Number(p.current_stock || 0);
          const low = st <= Number(p.min_stock || 5);
          return (
            <Card key={String(p.id)} className="p-3.5 flex items-center gap-3">
              <label className="relative h-16 w-16 rounded-2xl overflow-hidden border border-surface-border bg-surface-high shrink-0 cursor-pointer">
                {p.image_url ? (
                  <img src={String(p.image_url)} alt={String(p.name)} className="w-full h-full object-cover" />
                ) : (
                  <Camera className="h-5 w-5 m-5 text-ink-subtle" />
                )}
                <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handlePhotoUpload(String(p.id), f); }} />
              </label>
              <div className="flex-1 min-w-0">
                <Link href={`/products/${p.id}`} className="font-bold text-sm text-ink truncate block">{String(p.name)}</Link>
                <div className="text-[11px] font-mono text-ink-subtle">{String(p.sku)}</div>
                <div className="flex items-center justify-between mt-1.5 gap-2">
                  <span className="font-mono font-bold text-sm text-emerald-green">{formatINR(Number(p.selling_price_paise))}</span>
                  <div className="flex items-center gap-1.5">
                    <Badge tone={low ? 'red' : 'green'}>{st} {String(p.unit)}</Badge>
                    {hasPerm('manage_inventory') && (
                      <Button
                        size="icon"
                        variant="outline"
                        disabled={generatingId === String(p.id)}
                        onClick={() => handleAutoImage(p)}
                        title="Auto Photo"
                      >
                        {generatingId === String(p.id) ? <Loader2 className="h-3.5 w-3.5 animate-spin text-purple" /> : <Sparkles className="h-3.5 w-3.5 text-purple" />}
                      </Button>
                    )}
                    <Link href={`/products/${p.id}`}><Button size="icon" variant="outline" title="Edit"><Pencil className="h-3.5 w-3.5 text-electric-blue" /></Button></Link>
                    {hasPerm('manage_inventory') && (
                      <Button size="icon" variant="outline" onClick={() => setDeleteTarget(p)} title="Delete"><Trash2 className="h-3.5 w-3.5 text-danger" /></Button>
                    )}
                  </div>
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      <Modal open={Boolean(deleteTarget)} onClose={() => setDeleteTarget(null)} title="Delete Product?">
        <div className="space-y-4">
          <p className="text-sm text-ink-subtle"><strong>{String(deleteTarget?.name || '')}</strong> ko Products aur Inventory database se permanently delete kar diya jayega. Purane bills me naam aur price safe rahenge.</p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button variant="danger" onClick={handleDelete}>Yes, Delete</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
