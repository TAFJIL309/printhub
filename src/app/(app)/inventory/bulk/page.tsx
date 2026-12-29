'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Camera,
  Download,
  Minus,
  Plus,
  RotateCcw,
  Save,
  Search,
  Upload,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { formatINR } from '@/lib/format';
import { applyMarkupFromCost, applyPercentAdjustment } from '@/lib/price-markup';
import { downloadCsv, downloadExcel, downloadPdfTable } from '@/lib/export';
import { optimizeImageForUpload } from '@/lib/image-optimize';
import { useApp } from '@/components/providers/AppProvider';
import { BULK_PRESET_PERCENTS, BulkPercentRateBar, RowPercentCell } from '@/components/inventory/RatePercentControl';
import { Badge, Button, Card, Input, NumericInput, PageHeader } from '@/components/ui/primitives';

interface EditableRow {
  id: string;
  sku: string;
  name: string;
  unit: string;
  image_url: string | null;
  purchasePriceRupees: number;
  origStock: number;
  stockQty: number;
  sellingPriceRupees: number;
  origSell: number;
  mrpRupees: number;
  origMrp: number;
  minStock: number;
  origMin: number;
  rackNumber: string;
  origRack: string;
}

export default function BulkStockUpdatePage() {
  const { branches, selectedBranchId, toast, user } = useApp();
  const [branchId, setBranchId] = useState(selectedBranchId || user?.defaultBranchId || '');
  const [rows, setRows] = useState<EditableRow[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const [onlyLow, setOnlyLow] = useState(false);
  const [reason, setReason] = useState('Bulk stock & price update');
  const [saving, setSaving] = useState(false);
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [canSeeCost, setCanSeeCost] = useState(true);
  const [rateMode, setRateMode] = useState<'cost_markup' | 'selling_delta'>('cost_markup');
  const [syncMrp, setSyncMrp] = useState(false);

  useEffect(() => {
    if (selectedBranchId && selectedBranchId !== branchId) {
      setBranchId(selectedBranchId);
    } else if (!branchId && branches[0]) {
      setBranchId(branches[0].id);
    }
  }, [branches, branchId, selectedBranchId]);

  const load = async (bId: string) => {
    try {
      const qs = bId ? `?branchId=${encodeURIComponent(bId)}` : '';
      const res = await fetch(`/api/products${qs}`, { cache: 'no-store' });
      const d = await res.json();
      if (!res.ok) {
        toast({ title: d.error || 'Could not load products', tone: 'error' });
        return;
      }
      const costAllowed = Boolean(d.canSeeCost ?? true);
      setCanSeeCost(costAllowed);
      if (!costAllowed) setRateMode('selling_delta');
      const mapped: EditableRow[] = (d.products || []).map((p: Record<string, unknown>) => ({
        id: String(p.id),
        sku: String(p.sku),
        name: String(p.name),
        unit: String(p.unit || 'pcs'),
        image_url: (p.image_url as string) || null,
        purchasePriceRupees: Number(p.cost_price_paise || p.purchase_price_paise || 0) / 100,
        origStock: Number(p.current_stock || 0),
        stockQty: Number(p.current_stock || 0),
        origSell: Number(p.selling_price_paise || 0) / 100,
        sellingPriceRupees: Number(p.selling_price_paise || 0) / 100,
        origMrp: Number(p.mrp_paise || 0) / 100,
        mrpRupees: Number(p.mrp_paise || 0) / 100,
        origMin: Number(p.min_stock || 0),
        minStock: Number(p.min_stock || 0),
        origRack: String(p.rack_number || ''),
        rackNumber: String(p.rack_number || ''),
      }));
      setRows(mapped);
      setSelectedIds(new Set());
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Failed to fetch products', tone: 'error' });
    }
  };

  useEffect(() => {
    if (branchId) load(branchId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (onlyLow && r.stockQty > r.minStock) return false;
      if (!q) return true;
      return r.name.toLowerCase().includes(q) || r.sku.toLowerCase().includes(q);
    });
  }, [rows, search, onlyLow]);

  const changedRows = useMemo(
    () =>
      rows.filter(
        (r) =>
          r.stockQty !== r.origStock ||
          r.sellingPriceRupees !== r.origSell ||
          r.mrpRupees !== r.origMrp ||
          r.minStock !== r.origMin ||
          r.rackNumber !== r.origRack
      ),
    [rows]
  );

  const patchRow = (id: string, patch: Partial<EditableRow>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const handleResetAll = () => {
    setRows((prev) =>
      prev.map((r) => ({
        ...r,
        stockQty: r.origStock,
        sellingPriceRupees: r.origSell,
        mrpRupees: r.origMrp,
        minStock: r.origMin,
        rackNumber: r.origRack,
      }))
    );
    toast({ title: 'Reset all unsaved changes', tone: 'info' });
  };

  const applyBulkAdd = (delta: number) => {
    const targetIds = selectedIds.size > 0 ? selectedIds : new Set(filtered.map((r) => r.id));
    if (targetIds.size === 0) {
      return toast({ title: 'No products found to update.', tone: 'warning' });
    }
    setRows((prev) =>
      prev.map((r) =>
        targetIds.has(r.id) ? { ...r, stockQty: Math.max(0, Number((r.stockQty + delta).toFixed(2))) } : r
      )
    );
    toast({
      title: `Applied ${delta > 0 ? '+' : ''}${delta} stock to ${targetIds.size} item(s)`,
      description: 'Click Save All Changes to save permanently.',
      tone: 'info',
    });
  };

  const applyRowPercent = (r: EditableRow, pct: number, modeOverride?: 'cost_markup' | 'selling_delta') => {
    const activeMode = modeOverride ?? rateMode;
    const useCost = activeMode === 'cost_markup' && canSeeCost && r.purchasePriceRupees > 0;
    const nextSell = useCost
      ? applyMarkupFromCost(r.purchasePriceRupees, pct)
      : applyPercentAdjustment(r.sellingPriceRupees, pct);
    const nextMrp = syncMrp
      ? nextSell
      : r.mrpRupees > 0
      ? Math.max(r.mrpRupees, nextSell)
      : nextSell;
    return {
      ...r,
      sellingPriceRupees: nextSell,
      mrpRupees: nextMrp,
      usedCost: useCost,
    };
  };

  const applyBulkPercentPrice = (pct: number) => {
    const targetIds = selectedIds.size > 0 ? selectedIds : new Set(filtered.map((r) => r.id));
    if (targetIds.size === 0) {
      return toast({ title: 'No products found to update.', tone: 'warning' });
    }
    let costBased = 0;
    let sellingBased = 0;
    setRows((prev) =>
      prev.map((r) => {
        if (!targetIds.has(r.id)) return r;
        const next = applyRowPercent(r, pct);
        if (next.usedCost) costBased += 1;
        else sellingBased += 1;
        return {
          ...r,
          sellingPriceRupees: next.sellingPriceRupees,
          mrpRupees: next.mrpRupees,
        };
      })
    );
    const desc =
      rateMode === 'cost_markup' && canSeeCost
        ? sellingBased > 0
          ? `${costBased} updated from Cost + ${pct}%, ${sellingBased} (no Cost) from Selling ${pct > 0 ? '+' : ''}${pct}%. Now click Save!`
          : `Set Selling = Purchase + ${pct}% for ${costBased} item(s). Now click Save!`
        : `Adjusted current Selling by ${pct > 0 ? '+' : ''}${pct}% for ${targetIds.size} item(s). Now click Save!`;
    toast({
      title: `Updated ${targetIds.size} item(s) with ${pct > 0 ? '+' : ''}${pct}%`,
      description: desc,
      tone: 'info',
    });
  };

  const handlePhotoUpload = async (productId: string, file: File) => {
    setUploadingId(productId);
    try {
      const opt = await optimizeImageForUpload(file, 800, 0.82);
      const fd = new FormData();
      fd.append('file', opt.blob, 'product.webp');
      fd.append('productId', productId);
      const res = await fetch('/api/products/media', { method: 'POST', body: fd });
      const d = await res.json();
      if (!res.ok) return toast({ title: d.error, tone: 'error' });
      patchRow(productId, { image_url: d.url });
      toast({
        title: 'Photo optimized & uploaded!',
        description: `${opt.originalKb} KB → ${opt.optimizedKb} KB (ready for web & mobile)`,
        tone: 'success',
      });
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Photo upload failed', tone: 'error' });
    } finally {
      setUploadingId(null);
    }
  };

  const handleSaveAll = async () => {
    if (changedRows.length === 0) {
      return toast({ title: 'No changes to save yet.', tone: 'info' });
    }
    const targetBranch = branchId || branches[0]?.id || user?.defaultBranchId || '';
    if (!targetBranch) {
      return toast({ title: 'Branch not selected — please reload the page.', tone: 'error' });
    }
    setSaving(true);
    try {
      const res = await fetch('/api/products/bulk-update', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          branchId: targetBranch,
          reason,
          items: changedRows.map((r) => ({
            id: r.id,
            ...(r.stockQty !== r.origStock ? { stockQty: Math.max(0, Number(r.stockQty) || 0) } : {}),
            sellingPriceRupees: Math.max(0, Number(r.sellingPriceRupees) || 0),
            mrpRupees: Math.max(0, Number(r.mrpRupees) || 0),
            minStock: Math.max(0, Number(r.minStock) || 0),
            rackNumber: String(r.rackNumber || '').slice(0, 80),
          })),
        }),
      });
      const text = await res.text();
      let d: Record<string, unknown> = {};
      try {
        d = text ? (JSON.parse(text) as Record<string, unknown>) : {};
      } catch {
        throw new Error(res.ok ? 'Invalid server response' : `Save failed (HTTP ${res.status})`);
      }
      if (!res.ok) {
        return toast({ title: String(d.error || `Save failed (HTTP ${res.status})`), tone: 'error' });
      }
      toast({
        title: `Saved ${String(d.updatedProducts || changedRows.length)} product(s)!`,
        description: `Prices updated: ${String(d.priceChangedCount ?? 0)} · Stock changes: ${String(d.stockChangedCount ?? 0)}`,
        tone: 'success',
      });
      await load(targetBranch);
    } catch (err) {
      toast({
        title: 'Save failed',
        description: err instanceof Error ? err.message : 'Network or server error while saving.',
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleExcelImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf);
    const ws = wb.Sheets[wb.SheetNames[0]];
    const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws);
    let matched = 0;
    const bySku = new Map<string, Record<string, unknown>>();
    for (const row of json) {
      const sku = String(row.SKU || row.sku || '').trim().toLowerCase();
      if (sku) bySku.set(sku, row);
    }
    setRows((prev) =>
      prev.map((r) => {
        const hit = bySku.get(r.sku.toLowerCase());
        if (!hit) return r;
        matched += 1;
        return {
          ...r,
          stockQty: hit.Stock !== undefined || hit.stockQty !== undefined ? Math.max(0, Number(hit.Stock ?? hit.stockQty)) : r.stockQty,
          sellingPriceRupees: hit.SellingPrice !== undefined || hit.sellingPrice !== undefined ? Number(hit.SellingPrice ?? hit.sellingPrice) : r.sellingPriceRupees,
          mrpRupees: hit.MRP !== undefined ? Number(hit.MRP) : r.mrpRupees,
          minStock: hit.MinStock !== undefined ? Number(hit.MinStock) : r.minStock,
          rackNumber: hit.Rack !== undefined ? String(hit.Rack) : r.rackNumber,
        };
      })
    );
    toast({ title: `Loaded ${matched} matching SKU(s) from sheet`, description: 'Review & press Save All Changes.', tone: 'info' });
  };

  const headers = ['SKU', 'Product', 'Stock', 'Unit', 'Min Stock', 'MRP (₹)', 'Selling (₹)', 'Rack'];
  const exportBody = filtered.map((r) => [r.sku, r.name, r.stockQty, r.unit, r.minStock, r.mrpRupees, r.sellingPriceRupees, r.rackNumber]);

  const toggleAll = () => {
    if (selectedIds.size === filtered.length) setSelectedIds(new Set());
    else setSelectedIds(new Set(filtered.map((r) => r.id)));
  };

  return (
    <div className="space-y-4 pb-24">
      <PageHeader
        title="Bulk Stock & Rate Editor"
        subtitle="Update stock, percentage margins (5%, 10%, 20%, 50%, custom %), selling rates & photos in bulk"
        badge={changedRows.length > 0 ? <Badge tone="yellow">{changedRows.length} unsaved change(s)</Badge> : undefined}
        actions={
          <>
            {changedRows.length > 0 && (
              <>
                <Button variant="outline" size="sm" onClick={handleResetAll} disabled={saving}>
                  <RotateCcw className="h-3.5 w-3.5" /> Reset
                </Button>
                <Button variant="emerald" size="sm" onClick={handleSaveAll} disabled={saving}>
                  <Save className="h-3.5 w-3.5" /> {saving ? 'Saving...' : `Save All (${changedRows.length})`}
                </Button>
              </>
            )}
            <Link href="/inventory"><Button variant="outline" size="sm"><ArrowLeft className="h-3.5 w-3.5" /> Inventory</Button></Link>
            <label className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[10px] border border-surface-border bg-surface-card text-xs font-medium cursor-pointer hover:bg-surface-high">
              <Upload className="h-3.5 w-3.5" /> Load Sheet
              <input type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={handleExcelImport} />
            </label>
            <Button variant="outline" size="sm" onClick={() => downloadCsv('printhub-stock-sheet', headers, exportBody)}><Download className="h-3.5 w-3.5" /> CSV</Button>
            <Button variant="outline" size="sm" onClick={() => downloadExcel('printhub-stock-sheet', 'Stock', headers, exportBody)}>Excel</Button>
            <Button variant="outline" size="sm" onClick={() => downloadPdfTable('printhub-stock-sheet', 'Bulk Stock Sheet', 'PRINT HUB Barhi Stock Snapshot', headers, exportBody)}>PDF</Button>
          </>
        }
      />

      {/* Unified Import Options Switcher (1 by 1) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl border border-emerald-green bg-emerald-500/10 dark:bg-emerald-500/15">
          <div>
            <div className="text-xs font-bold text-emerald-700 dark:text-emerald-300">1. Bulk Stock &amp; % Rate Editor</div>
            <div className="text-[11px] text-ink-subtle">Edit stock, 5/10/20/50% rates &amp; photos in bulk</div>
          </div>
          <Badge tone="green">Active</Badge>
        </div>
        <Link href="/inventory/import" className="flex items-center justify-between gap-3 p-3.5 rounded-2xl border border-surface-border bg-surface-card hover:border-electric-blue/50 transition-all">
          <div>
            <div className="text-xs font-bold text-ink">2. Photo / PDF Import</div>
            <div className="text-[11px] text-ink-subtle">OCR photo scan, PDF, CSV & Excel import</div>
          </div>
          <Badge tone="slate">Switch</Badge>
        </Link>
      </div>

      {/* Filter & Bulk Action Toolbar */}
      <Card className="p-3.5 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <div className="sm:col-span-6 relative">
            <Search className="h-4 w-4 text-ink-subtle absolute left-3 top-3" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search product or SKU..." className="pl-9" />
          </div>
          <div className="sm:col-span-4">
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason / note" />
          </div>
          <div className="sm:col-span-2 flex items-center">
            <label className="flex items-center gap-2 text-xs font-semibold text-ink-muted cursor-pointer">
              <input type="checkbox" checked={onlyLow} onChange={(e) => setOnlyLow(e.target.checked)} className="accent-danger" /> Low Stock Only
            </label>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-surface-border">
          <Button size="sm" variant="outline" onClick={toggleAll}>
            {selectedIds.size === filtered.length && filtered.length > 0 ? 'Unselect All' : `Select All (${filtered.length})`}
          </Button>
          <span className="text-xs text-ink-subtle">
            {selectedIds.size > 0 ? `${selectedIds.size} selected` : `Applies to all ${filtered.length} shown if none selected`}
          </span>
          <div className="flex flex-wrap gap-1.5 sm:ml-auto">
            <Button size="sm" variant="outline" onClick={() => applyBulkAdd(10)}>+10 Stock</Button>
            <Button size="sm" variant="outline" onClick={() => applyBulkAdd(50)}>+50 Stock</Button>
            <Button size="sm" variant="outline" onClick={() => applyBulkAdd(-5)}>-5 Stock</Button>
            {changedRows.length > 0 && (
              <Button size="sm" variant="emerald" disabled={saving} onClick={handleSaveAll}>
                <Save className="h-3.5 w-3.5" /> {saving ? 'Saving...' : `Save (${changedRows.length})`}
              </Button>
            )}
          </div>
        </div>

        <BulkPercentRateBar
          targetLabel={selectedIds.size > 0 ? `${selectedIds.size} selected` : `All ${filtered.length}`}
          mode={rateMode}
          onModeChange={setRateMode}
          canUseCostMode={canSeeCost}
          syncMrp={syncMrp}
          onSyncMrpChange={setSyncMrp}
          onApplyPercent={applyBulkPercentPrice}
          onInvalidCustomPercent={() =>
            toast({ title: 'Enter a valid percentage like 10, 50, or -15', tone: 'warning' })
          }
        />
      </Card>

      {/* Desktop Editable Spreadsheet Grid */}
      <Card className="hidden xl:block overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-surface-low border-b border-surface-border uppercase text-ink-subtle">
              <tr>
                <th className="py-3 px-2.5 text-center w-9">
                  <input type="checkbox" checked={filtered.length > 0 && selectedIds.size === filtered.length} onChange={toggleAll} className="accent-electric-blue" />
                </th>
                <th className="py-3 px-2.5 text-left">Photo &amp; Product</th>
                <th className="py-3 px-2 text-right whitespace-nowrap">Cur</th>
                <th className="py-3 px-2 text-center whitespace-nowrap">New Qty</th>
                <th className="py-3 px-2 text-right whitespace-nowrap">Min</th>
                {canSeeCost && <th className="py-3 px-2 text-right whitespace-nowrap">Cost ₹</th>}
                <th className="py-3 px-2 text-center whitespace-nowrap">Rate % (5/10/20)</th>
                <th className="py-3 px-2 text-right whitespace-nowrap">MRP (₹)</th>
                <th className="py-3 px-2 text-right whitespace-nowrap">Selling (₹)</th>
                <th className="py-3 px-2.5 text-left">Rack</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {filtered.map((r) => {
                const isDirty = r.stockQty !== r.origStock || r.sellingPriceRupees !== r.origSell || r.mrpRupees !== r.origMrp || r.minStock !== r.origMin || r.rackNumber !== r.origRack;
                return (
                  <tr key={r.id} className={isDirty ? 'bg-blue-500/10' : 'hover:bg-surface-low/50'}>
                    <td className="py-2.5 px-2.5 text-center">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(r.id)}
                        onChange={() => {
                          const next = new Set(selectedIds);
                          if (next.has(r.id)) next.delete(r.id); else next.add(r.id);
                          setSelectedIds(next);
                        }}
                        className="accent-electric-blue h-4 w-4"
                      />
                    </td>
                    <td className="py-2.5 px-2.5">
                      <div className="flex items-center gap-2">
                        <label className="relative h-9 w-9 rounded-xl overflow-hidden border border-surface-border bg-surface-high shrink-0 cursor-pointer group" title="Click to upload optimized photo">
                          {r.image_url ? (
                            <img src={r.image_url} alt={r.name} className="w-full h-full object-cover" />
                          ) : (
                            <Camera className="h-4 w-4 m-2.5 text-ink-subtle" />
                          )}
                          <span className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity">
                            <Camera className="h-3.5 w-3.5" />
                          </span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            disabled={uploadingId === r.id}
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) handlePhotoUpload(r.id, f);
                            }}
                          />
                        </label>
                        <div className="min-w-0 max-w-[190px]">
                          <div className="font-semibold text-ink truncate" title={r.name}>{r.name}</div>
                          <div className="font-mono text-[10px] text-ink-subtle truncate">{r.sku} · {r.unit}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono">
                      <Badge tone={r.origStock <= r.origMin ? 'red' : 'slate'}>{r.origStock}</Badge>
                    </td>
                    <td className="py-2.5 px-2">
                      <div className="flex items-center justify-center gap-1">
                        <button type="button" onClick={() => patchRow(r.id, { stockQty: Math.max(0, r.stockQty - 1) })} className="h-7 w-6 rounded-lg border border-surface-border flex items-center justify-center hover:bg-surface-high"><Minus className="h-3 w-3" /></button>
                        <NumericInput min={0} value={r.stockQty} onValueChange={(v) => patchRow(r.id, { stockQty: v })} className="w-16 h-7 text-center text-xs px-1" />
                        <button type="button" onClick={() => patchRow(r.id, { stockQty: r.stockQty + 1 })} className="h-7 w-6 rounded-lg border border-surface-border flex items-center justify-center hover:bg-surface-high"><Plus className="h-3 w-3" /></button>
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-right"><NumericInput min={0} value={r.minStock} onValueChange={(v) => patchRow(r.id, { minStock: v })} className="w-14 h-7 text-right text-xs ml-auto px-1" /></td>
                    {canSeeCost && (
                      <td className="py-2.5 px-2 text-right font-mono text-ink-muted whitespace-nowrap">
                        {r.purchasePriceRupees > 0 ? `₹${r.purchasePriceRupees}` : '—'}
                      </td>
                    )}
                    <td className="py-2.5 px-2 text-center">
                      <RowPercentCell
                        costPrice={r.purchasePriceRupees}
                        sellingPrice={r.sellingPriceRupees}
                        useCostBase={rateMode === 'cost_markup' && canSeeCost}
                        onSelectPercent={(pct) => {
                          const updated = applyRowPercent(r, pct);
                          patchRow(r.id, {
                            sellingPriceRupees: updated.sellingPriceRupees,
                            mrpRupees: updated.mrpRupees,
                          });
                        }}
                      />
                    </td>
                    <td className="py-2.5 px-2 text-right"><NumericInput min={0} value={r.mrpRupees} onValueChange={(v) => patchRow(r.id, { mrpRupees: v })} className="w-[72px] h-7 text-right text-xs ml-auto px-1.5" /></td>
                    <td className="py-2.5 px-2 text-right"><NumericInput min={0} value={r.sellingPriceRupees} onValueChange={(v) => patchRow(r.id, { sellingPriceRupees: v })} className="w-[72px] h-7 text-right text-xs ml-auto px-1.5 font-semibold" /></td>
                    <td className="py-2.5 px-2.5"><Input value={r.rackNumber} onChange={(e) => patchRow(r.id, { rackNumber: e.target.value })} className="w-16 h-7 text-xs px-1.5" /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Mobile & Tablet Touch Cards */}
      <div className="xl:hidden space-y-3">
        {filtered.map((r) => {
          const isDirty = r.stockQty !== r.origStock || r.sellingPriceRupees !== r.origSell || r.mrpRupees !== r.origMrp;
          return (
            <Card key={r.id} className={`p-3.5 space-y-3 ${isDirty ? 'border-electric-blue ring-1 ring-electric-blue/30' : ''}`}>
              <div className="flex items-start gap-3">
                <input
                  type="checkbox"
                  checked={selectedIds.has(r.id)}
                  onChange={() => {
                    const next = new Set(selectedIds);
                    if (next.has(r.id)) next.delete(r.id); else next.add(r.id);
                    setSelectedIds(next);
                  }}
                  className="mt-3 h-5 w-5 accent-electric-blue shrink-0"
                />
                <label className="relative h-14 w-14 rounded-2xl overflow-hidden border border-surface-border bg-surface-high shrink-0 cursor-pointer">
                  {r.image_url ? (
                    <img src={r.image_url} alt={r.name} className="w-full h-full object-cover" />
                  ) : (
                    <Camera className="h-5 w-5 m-4 text-ink-subtle" />
                  )}
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handlePhotoUpload(r.id, f);
                    }}
                  />
                </label>
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-sm text-ink truncate">{r.name}</div>
                  <div className="text-[11px] font-mono text-ink-subtle">
                    {r.sku} · Prev: {r.origStock} {r.unit}
                    {canSeeCost && r.purchasePriceRupees > 0 ? ` · Cost ₹${r.purchasePriceRupees}` : ''}
                  </div>
                  <div className="text-[11px] font-mono text-emerald-green font-semibold mt-0.5">{formatINR(Math.round(r.sellingPriceRupees * 100))}</div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 items-center">
                <div className="col-span-2 flex items-center gap-1.5">
                  <button type="button" onClick={() => patchRow(r.id, { stockQty: Math.max(0, r.stockQty - 1) })} className="h-10 w-10 rounded-xl border border-surface-border bg-surface-low flex items-center justify-center active:scale-95"><Minus className="h-4 w-4" /></button>
                  <NumericInput min={0} value={r.stockQty} onValueChange={(v) => patchRow(r.id, { stockQty: v })} className="h-10 text-center font-bold text-base" />
                  <button type="button" onClick={() => patchRow(r.id, { stockQty: r.stockQty + 1 })} className="h-10 w-10 rounded-xl border border-surface-border bg-surface-low flex items-center justify-center active:scale-95"><Plus className="h-4 w-4" /></button>
                </div>
                <div>
                  <NumericInput min={0} value={r.sellingPriceRupees} onValueChange={(v) => patchRow(r.id, { sellingPriceRupees: v })} className="h-10 text-right text-xs" placeholder="Rate ₹" />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-surface-border text-xs">
                <span className="text-[11px] text-ink-subtle font-medium">Rate %:</span>
                <div className="flex flex-wrap gap-1">
                  {BULK_PRESET_PERCENTS.map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => {
                        const updated = applyRowPercent(r, pct);
                        patchRow(r.id, {
                          sellingPriceRupees: updated.sellingPriceRupees,
                          mrpRupees: updated.mrpRupees,
                        });
                      }}
                      className="px-2.5 py-1 rounded-lg border border-electric-blue/35 text-electric-blue font-mono font-bold text-[11px] hover:bg-electric-blue/10"
                    >
                      +{pct}%
                    </button>
                  ))}
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      {/* Sticky Save Bar (Desktop + Mobile) */}
      <div className="fixed bottom-16 lg:bottom-4 left-3 right-3 lg:left-[260px] lg:right-6 z-40">
        <div className="max-w-3xl mx-auto bg-deep-navy text-white rounded-2xl shadow-glass px-4 py-3 flex items-center justify-between gap-3 border border-white/10">
          <div className="text-xs sm:text-sm">
            <strong>{changedRows.length}</strong> product(s) modified
            <span className="hidden sm:inline text-slate-300 ml-2">· Saves atomically with stock movements &amp; price history</span>
          </div>
          <div className="flex items-center gap-2">
            {changedRows.length > 0 && (
              <Button variant="outline" size="sm" disabled={saving} onClick={handleResetAll} className="border-white/25 text-white hover:bg-white/10 bg-transparent">
                <RotateCcw className="h-3.5 w-3.5" /> Reset
              </Button>
            )}
            <Button variant="emerald" size="md" disabled={saving || changedRows.length === 0} onClick={handleSaveAll}>
              <Save className="h-4 w-4" /> {saving ? 'Saving...' : `Save All (${changedRows.length})`}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
