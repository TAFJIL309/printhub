'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  Plus,
  ScanLine,
  Trash2,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { parseProductsFromText, type ExtractedProductRow } from '@/lib/document-parser';
import { optimizeImageForUpload } from '@/lib/image-optimize';
import { useApp } from '@/components/providers/AppProvider';
import { Badge, Button, Card, Input, Label, NumericInput, PageHeader, Textarea } from '@/components/ui/primitives';

export default function PhotoPdfImportPage() {
  const { branches, selectedBranchId, user, toast } = useApp();
  const [branchId, setBranchId] = useState(selectedBranchId || user?.defaultBranchId || '');
  const [tab, setTab] = useState<'photo' | 'pdf' | 'csv' | 'text'>('photo');
  const [busy, setBusy] = useState(false);
  const [progressMsg, setProgressMsg] = useState('');
  const [rawText, setRawText] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [uploadedPhotoUrl, setUploadedPhotoUrl] = useState<string | null>(null);
  const [rows, setRows] = useState<ExtractedProductRow[]>([]);
  const [notice, setNotice] = useState('');
  const [attachPhoto, setAttachPhoto] = useState(false);

  useEffect(() => {
    if (!branchId && branches[0]) setBranchId(branches[0].id);
  }, [branches, branchId]);

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setNotice('');
    setBusy(true);
    setProgressMsg('Optimizing photo for OCR & mobile...');
    try {
      const opt = await optimizeImageForUpload(file, 1600, 0.9);
      setPreviewUrl(opt.dataUrl);

      // Upload optimized photo copy in case user wants to attach it as product image
      const fd = new FormData();
      fd.append('file', opt.blob, 'scan.webp');
      const upRes = await fetch('/api/products/media', { method: 'POST', body: fd });
      const upD = await upRes.json();
      if (upRes.ok && upD.url) setUploadedPhotoUrl(upD.url);

      // Run genuine browser-side Tesseract.js OCR
      setProgressMsg('Running OCR text scan on photo (English/Numbers)...');
      try {
        const { createWorker } = await import('tesseract.js');
        const worker = await createWorker('eng', 1, {
          logger: (m: { status?: string; progress?: number }) => {
            if (m.status) {
              setProgressMsg(`${m.status}${m.progress ? ` (${Math.round(m.progress * 100)}%)` : ''}`);
            }
          },
        });
        const { data } = await worker.recognize(opt.dataUrl);
        await worker.terminate();
        const extracted = String(data.text || '').trim();
        setRawText(extracted);
        const parsed = parseProductsFromText(extracted);
        if (parsed.length > 0) {
          setRows(parsed);
          toast({ title: `Extracted ${parsed.length} product row(s) from photo!`, description: 'Review & edit before importing.', tone: 'success' });
        } else {
          setNotice('OCR finished, but no clear table rows were auto-detected. Edit the scanned text below (format: Name | Qty | Purchase | Selling | Unit) and click "Parse Text to Rows".');
        }
      } catch {
        setNotice('Live OCR language download requires internet access. You can type/paste lines from the photo preview below in the format "Item Name | Qty | Cost | Selling | Unit" and click Parse!');
      }
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Photo scan error', tone: 'error' });
    } finally {
      setBusy(false);
      setProgressMsg('');
    }
  };

  const handlePdfSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setNotice('');
    setBusy(true);
    setProgressMsg('Extracting text from PDF on server...');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/products/extract-pdf', { method: 'POST', body: fd });
      const d = await res.json();
      if (!res.ok) {
        toast({ title: d.error || 'PDF read error', tone: 'error' });
        return;
      }
      setRawText(d.rawText || '');
      if (d.isScannedLikely) {
        setNotice(`PDF "${d.fileName}" (${d.totalPages} page) appears to be a scanned image with almost no embedded text. Take a screenshot/photo of the page and use the Photo OCR tab, or paste lines below.`);
      } else if ((d.products || []).length > 0) {
        setRows(d.products);
        toast({ title: `Parsed ${d.products.length} product row(s) from PDF!`, tone: 'success' });
      } else {
        setNotice(`Text extracted from ${d.totalPages} page(s), but line format was irregular. Review/clean the text below and click "Parse Text to Rows".`);
      }
    } finally {
      setBusy(false);
      setProgressMsg('');
    }
  };

  const handleCsvSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf);
    const ws = wb.Sheets[wb.SheetNames[0]];
    const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws);
    const mapped: ExtractedProductRow[] = json
      .filter((r) => String(r.Name || r.name || '').trim())
      .map((r, idx) => ({
        sku: String(r.SKU || r.sku || `IMP-${idx + 1}`),
        name: String(r.Name || r.name || '').trim(),
        qty: Math.max(0, Number(r.Stock || r.Qty || r.qty || r.openingStock || 0)),
        purchasePrice: Math.max(0, Number(r.PurchasePrice || r.Rate || r.purchasePrice || 0)),
        sellingPrice: Math.max(0, Number(r.SellingPrice || r.sellingPrice || r.Rate || 0)),
        mrp: Math.max(0, Number(r.MRP || r.mrp || r.SellingPrice || 0)),
        unit: String(r.Unit || r.unit || 'pcs'),
        gstRate: Number(r.GST || r.gstRate || 0),
      }));
    setRows(mapped);
    toast({ title: `Loaded ${mapped.length} row(s) from spreadsheet!`, tone: 'success' });
  };

  const handleParseText = () => {
    const parsed = parseProductsFromText(rawText);
    if (parsed.length === 0) {
      return toast({ title: 'No product lines detected. Use: Item Name | Qty | Cost | Selling | Unit', tone: 'warning' });
    }
    setRows(parsed);
    setNotice('');
    toast({ title: `Parsed ${parsed.length} product row(s)!`, tone: 'success' });
  };

  const handleImportAll = async () => {
    if (rows.length === 0) return toast({ title: 'Add or parse at least one product row first.', tone: 'warning' });
    setBusy(true);
    try {
      const res = await fetch('/api/products/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          branchId,
          source: `${tab}_import`,
          imageUrl: attachPhoto ? uploadedPhotoUrl : null,
          rows: rows.map((r) => ({
            sku: r.sku,
            name: r.name,
            openingStock: r.qty,
            purchasePrice: r.purchasePrice,
            sellingPrice: r.sellingPrice || r.purchasePrice,
            mrp: r.mrp || r.sellingPrice || r.purchasePrice,
            unit: r.unit,
            gstRate: r.gstRate,
          })),
        }),
      });
      const d = await res.json();
      if (!res.ok) return toast({ title: d.error, tone: 'error' });
      toast({
        title: 'All Products Added to Inventory!',
        description: `New: ${d.imported} · Existing stock increased: ${d.updated}`,
        tone: 'success',
      });
      setRows([]);
      setRawText('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5 pb-24">
      <PageHeader
        title="Import — Photo / PDF / Sheet"
        subtitle="Scan a supplier bill photo (OCR), extract from a PDF price list, upload CSV/Excel, or paste lines — adds new products or tops up existing stock atomically"
        actions={
          <>
            <Link href="/products"><Button variant="outline" size="sm"><ArrowLeft className="h-3.5 w-3.5" /> Products</Button></Link>
            <Link href="/inventory"><Button variant="outline" size="sm">Inventory</Button></Link>
          </>
        }
      />

      {/* Unified Import Options Switcher (1 by 1) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <Link href="/inventory/bulk" className="flex items-center justify-between gap-3 p-3.5 rounded-2xl border border-surface-border bg-surface-card hover:border-electric-blue/50 transition-all">
          <div>
            <div className="text-xs font-bold text-ink">1. Bulk Stock Update</div>
            <div className="text-[11px] text-ink-subtle">Edit stock, prices & photos in bulk</div>
          </div>
          <Badge tone="slate">Switch</Badge>
        </Link>
        <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl border border-electric-blue bg-blue-500/10 dark:bg-blue-500/15">
          <div>
            <div className="text-xs font-bold text-electric-blue dark:text-blue-300">2. Photo / PDF Import</div>
            <div className="text-[11px] text-ink-subtle">OCR photo scan, PDF, CSV & Excel import</div>
          </div>
          <Badge tone="blue">Active</Badge>
        </div>
      </div>

      {/* Source Tabs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {[
          { key: 'photo', label: 'Photo / Camera (OCR)', icon: <Camera className="h-4 w-4" /> },
          { key: 'pdf', label: 'PDF Invoice / List', icon: <FileText className="h-4 w-4" /> },
          { key: 'csv', label: 'CSV / Excel Sheet', icon: <FileSpreadsheet className="h-4 w-4" /> },
          { key: 'text', label: 'Paste List Text', icon: <ScanLine className="h-4 w-4" /> },
        ].map((item) => (
          <button
            key={item.key}
            onClick={() => { setTab(item.key as typeof tab); setNotice(''); }}
            className={`flex items-center justify-center gap-2 p-3 rounded-2xl border text-xs font-bold transition-all ${
              tab === item.key
                ? 'bg-electric-blue text-white border-electric-blue shadow-sm'
                : 'bg-surface-card border-surface-border text-ink-muted hover:text-ink'
            }`}
          >
            {item.icon}
            <span className="truncate">{item.label}</span>
          </button>
        ))}
      </div>

      {/* Upload / Input Panel */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
          <div className="text-xs text-ink-muted flex-1">
            Shop: <strong className="text-ink">PRINT HUB – Barhi</strong> · New items are created automatically; matching SKUs/names add directly to existing stock.
          </div>
          {tab === 'photo' && (
            <label className="h-10 px-4 rounded-xl bg-electric-blue hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer">
              <Camera className="h-4 w-4" /> Upload / Capture Bill Photo
              <input type="file" accept="image/*" capture="environment" className="hidden" onChange={handlePhotoSelect} />
            </label>
          )}
          {tab === 'pdf' && (
            <label className="h-10 px-4 rounded-xl bg-electric-blue hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer">
              <FileText className="h-4 w-4" /> Upload Supplier PDF
              <input type="file" accept=".pdf,application/pdf" className="hidden" onChange={handlePdfSelect} />
            </label>
          )}
          {tab === 'csv' && (
            <label className="h-10 px-4 rounded-xl bg-electric-blue hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer">
              <FileSpreadsheet className="h-4 w-4" /> Upload CSV / Excel
              <input type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={handleCsvSelect} />
            </label>
          )}
        </div>

        {busy && progressMsg && (
          <div className="rounded-xl bg-blue-500/10 border border-electric-blue/30 px-4 py-3 text-xs font-semibold text-electric-blue animate-pulse">
            {progressMsg}
          </div>
        )}

        {notice && (
          <div className="rounded-xl bg-amber-500/15 dark:bg-amber-500/20 border border-amber-500/30 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
            {notice}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {previewUrl && tab === 'photo' && (
            <div className="lg:col-span-4 space-y-2">
              <Label>Scanned Photo Preview</Label>
              <img src={previewUrl} alt="Uploaded supplier bill preview" className="w-full max-h-64 object-contain rounded-xl border border-surface-border bg-white" />
              <label className="flex items-center gap-2 text-xs text-ink-muted cursor-pointer">
                <input type="checkbox" checked={attachPhoto} onChange={(e) => setAttachPhoto(e.target.checked)} className="accent-electric-blue" />
                Also attach this photo to imported products
              </label>
            </div>
          )}
          <div className={previewUrl && tab === 'photo' ? 'lg:col-span-8 space-y-2' : 'lg:col-span-12 space-y-2'}>
            <Label>Extracted / Editable Text (Format: <code className="font-mono">Name | Qty | Purchase | Selling | Unit</code>)</Label>
            <Textarea
              rows={5}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={'Example:\nA4 Copier Paper | 20 | 210 | 265 | ream\nMarker Pen Blue | 50 | 12 | 20 | pcs\nGlossy Photo Paper 4x6 15 pack @ 145'}
              className="font-mono text-xs"
            />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={handleParseText}>
                <ScanLine className="h-3.5 w-3.5" /> Parse Text to Rows
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  setRows((prev) => [
                    ...prev,
                    { sku: `IMP-${Date.now().toString().slice(-4)}`, name: '', qty: 1, purchasePrice: 0, sellingPrice: 0, mrp: 0, unit: 'pcs', gstRate: 0 },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" /> Add Blank Row
              </Button>
            </div>
          </div>
        </div>
      </Card>

      {/* Editable Review Grid */}
      {rows.length > 0 && (
        <Card className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display font-bold text-base text-ink">Review & Edit Extracted Products ({rows.length})</h3>
              <p className="text-xs text-ink-subtle">Matching SKU/Name will add to existing stock; new items are created automatically with barcodes.</p>
            </div>
            <Badge tone="green">Ready to Import</Badge>
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-surface-low border-b border-surface-border uppercase text-ink-subtle">
                <tr>
                  <th className="py-2.5 px-2 text-left">SKU</th>
                  <th className="py-2.5 px-2 text-left">Product Name *</th>
                  <th className="py-2.5 px-2 text-right">Qty</th>
                  <th className="py-2.5 px-2 text-left">Unit</th>
                  <th className="py-2.5 px-2 text-right">Purchase ₹</th>
                  <th className="py-2.5 px-2 text-right">Selling ₹</th>
                  <th className="py-2.5 px-2 text-right">MRP ₹</th>
                  <th className="py-2.5 px-2 text-center">GST%</th>
                  <th className="py-2.5 px-2"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-border">
                {rows.map((r, idx) => (
                  <tr key={idx}>
                    <td className="py-2 px-1"><Input className="h-8 text-xs font-mono w-28" value={r.sku} onChange={(e) => { const n = [...rows]; n[idx].sku = e.target.value; setRows(n); }} /></td>
                    <td className="py-2 px-1"><Input className="h-8 text-xs min-w-[180px]" value={r.name} onChange={(e) => { const n = [...rows]; n[idx].name = e.target.value; setRows(n); }} /></td>
                    <td className="py-2 px-1"><NumericInput min={0} className="h-8 text-xs w-20 text-right" value={r.qty} onValueChange={(v) => { const n = [...rows]; n[idx].qty = v; setRows(n); }} /></td>
                    <td className="py-2 px-1"><Input className="h-8 text-xs w-16" value={r.unit} onChange={(e) => { const n = [...rows]; n[idx].unit = e.target.value; setRows(n); }} /></td>
                    <td className="py-2 px-1"><NumericInput min={0} className="h-8 text-xs w-20 text-right" value={r.purchasePrice} onValueChange={(v) => { const n = [...rows]; n[idx].purchasePrice = v; setRows(n); }} /></td>
                    <td className="py-2 px-1"><NumericInput min={0} className="h-8 text-xs w-20 text-right" value={r.sellingPrice} onValueChange={(v) => { const n = [...rows]; n[idx].sellingPrice = v; setRows(n); }} /></td>
                    <td className="py-2 px-1"><NumericInput min={0} className="h-8 text-xs w-20 text-right" value={r.mrp} onValueChange={(v) => { const n = [...rows]; n[idx].mrp = v; setRows(n); }} /></td>
                    <td className="py-2 px-1"><NumericInput min={0} className="h-8 text-xs w-14 text-center" value={r.gstRate} onValueChange={(v) => { const n = [...rows]; n[idx].gstRate = v; setRows(n); }} /></td>
                    <td className="py-2 px-1 text-right"><Button size="icon" variant="ghost" onClick={() => setRows(rows.filter((_, i) => i !== idx))}><Trash2 className="h-3.5 w-3.5 text-danger" /></Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <div className="md:hidden space-y-3">
            {rows.map((r, idx) => (
              <div key={idx} className="p-3 rounded-xl bg-surface-low border border-surface-border space-y-2">
                <div className="flex gap-2">
                  <Input className="h-9 text-xs flex-1" placeholder="Product Name" value={r.name} onChange={(e) => { const n = [...rows]; n[idx].name = e.target.value; setRows(n); }} />
                  <Button size="icon" variant="ghost" onClick={() => setRows(rows.filter((_, i) => i !== idx))}><Trash2 className="h-4 w-4 text-danger" /></Button>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <NumericInput min={0} className="h-9 text-xs" placeholder="Qty" value={r.qty} onValueChange={(v) => { const n = [...rows]; n[idx].qty = v; setRows(n); }} />
                  <NumericInput min={0} className="h-9 text-xs" placeholder="Cost ₹" value={r.purchasePrice} onValueChange={(v) => { const n = [...rows]; n[idx].purchasePrice = v; setRows(n); }} />
                  <NumericInput min={0} className="h-9 text-xs" placeholder="Sell ₹" value={r.sellingPrice} onValueChange={(v) => { const n = [...rows]; n[idx].sellingPrice = v; setRows(n); }} />
                </div>
              </div>
            ))}
          </div>

          <Button variant="emerald" size="lg" className="w-full" disabled={busy} onClick={handleImportAll}>
            <CheckCircle2 className="h-5 w-5" /> {busy ? 'Importing...' : `Add All ${rows.length} Product(s) to Inventory & Stock`}
          </Button>
        </Card>
      )}
    </div>
  );
}
