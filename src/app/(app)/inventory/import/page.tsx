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
import { guessProductCategory, parseProductsFromText, type ExtractedProductRow } from '@/lib/document-parser';
import { optimizeImageForUpload } from '@/lib/image-optimize';
import { preprocessImageForOcr } from '@/lib/image-preprocess';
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
  const [scannedPdfPages, setScannedPdfPages] = useState<string[]>([]);
  const [uploadedPhotoUrl, setUploadedPhotoUrl] = useState<string | null>(null);
  const [rows, setRows] = useState<ExtractedProductRow[]>([]);
  const [notice, setNotice] = useState('');
  const [attachPhoto, setAttachPhoto] = useState(false);

  useEffect(() => {
    if (!branchId && branches[0]) setBranchId(branches[0].id);
  }, [branches, branchId]);

  const runDeepOcrOnImages = async (
    sources: Array<File | string>,
    labelPrefix: string
  ): Promise<{ text: string; parsed: ExtractedProductRow[] }> => {
    const { createWorker } = await import('tesseract.js');
    const worker = await createWorker('eng', 1, {
      logger: (m: { status?: string; progress?: number }) => {
        if (m.status) {
          setProgressMsg(`${labelPrefix}: ${m.status}${m.progress ? ` (${Math.round(m.progress * 100)}%)` : ''}`);
        }
      },
    });
    const combinedChunks: string[] = [];
    try {
      for (let i = 0; i < sources.length; i++) {
        setProgressMsg(`${labelPrefix}: enhancing page ${i + 1}/${sources.length} for sharp OCR...`);
        const pass1 = await preprocessImageForOcr(sources[i], { binarize: false, minWidth: 1700, maxWidth: 2400 });
        if (i === 0 && typeof sources[i] === 'string') setPreviewUrl(pass1.previewUrl);

        const r1 = await worker.recognize(pass1.dataUrl);
        let bestText = String(r1.data?.text || '').trim();
        let bestRows = parseProductsFromText(bestText);

        // Dual-pass fallback: if grayscale contrast finds 0 rows, try sharp binarized black/white pass!
        if (bestRows.length === 0) {
          setProgressMsg(`${labelPrefix}: deep contrast pass ${i + 1}/${sources.length}...`);
          const pass2 = await preprocessImageForOcr(sources[i], { binarize: true, minWidth: 1800, maxWidth: 2400 });
          const r2 = await worker.recognize(pass2.dataUrl);
          const text2 = String(r2.data?.text || '').trim();
          const rows2 = parseProductsFromText(text2);
          if (rows2.length > bestRows.length || text2.length > bestText.length + 25) {
            bestText = text2;
            bestRows = rows2;
          }
        }
        if (bestText) combinedChunks.push(bestText);
      }
    } finally {
      await worker.terminate();
    }
    const text = combinedChunks.join('\n').trim();
    return { text, parsed: parseProductsFromText(text) };
  };

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setNotice('');
    setScannedPdfPages([]);
    setBusy(true);
    setProgressMsg('Optimizing photo for deep OCR scan...');
    try {
      const opt = await optimizeImageForUpload(file, 2000, 0.92);
      setPreviewUrl(opt.dataUrl);

      // Upload optimized photo copy in case user wants to attach it as product image
      const fd = new FormData();
      fd.append('file', opt.blob, 'scan.webp');
      const upRes = await fetch('/api/products/media', { method: 'POST', body: fd });
      const upD = await upRes.json().catch(() => ({}));
      if (upRes.ok && upD.url) setUploadedPhotoUrl(upD.url);

      try {
        const { text, parsed } = await runDeepOcrOnImages([file], 'Photo OCR');
        setRawText(text);
        if (parsed.length > 0) {
          setRows(parsed);
          toast({
            title: `Deep Scan: ${parsed.length} item(s) extracted!`,
            description: 'Prices, Qty, GST & HSN auto-filled — review karke Inventory me add karein.',
            tone: 'success',
          });
        } else {
          setNotice(
            'Photo read ho gayi, par table rows clear detect nahi hui. Neeche text me "Name | Qty | Purchase | Selling | Unit" format me line fix karke "Parse Text to Rows" dabayein (ya zyada clear straight photo lein).'
          );
        }
      } catch {
        setNotice(
          'Live OCR engine load nahi hua (internet check karein). Neeche preview dekhkar "Item Name | Qty | Cost | Selling | Unit" likh kar Parse dabayein!'
        );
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
    setScannedPdfPages([]);
    setBusy(true);
    setProgressMsg('Reading PDF structure & table columns on server...');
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

      if ((d.products || []).length > 0 && !d.isScannedLikely) {
        setRows(d.products);
        toast({
          title: `Parsed ${d.products.length} item(s) from PDF table!`,
          description: 'Review prices & qty, phir Inventory me add karein.',
          tone: 'success',
        });
        return;
      }

      // Scanned PDF (e.g. mobile scan / image PDF): AUTO-OCR every extracted page image right here!
      const pageImgs = (d.scannedPages || []) as string[];
      if (pageImgs.length > 0) {
        setScannedPdfPages(pageImgs);
        setProgressMsg(`Scanned PDF detected (${pageImgs.length} page) — running automatic deep OCR...`);
        try {
          const { text, parsed } = await runDeepOcrOnImages(pageImgs, `PDF OCR (${d.fileName})`);
          const mergedText = [d.rawText, text].filter(Boolean).join('\n').trim();
          setRawText(mergedText);
          const finalRows = parsed.length > 0 ? parsed : parseProductsFromText(mergedText);
          if (finalRows.length > 0) {
            setRows(finalRows);
            toast({
              title: `Scanned PDF Auto-Analyzed: ${finalRows.length} item(s)!`,
              description: 'Item, Qty, Purchase Price, Selling Price & GST auto-fill ho gaye — review & import karein.',
              tone: 'success',
            });
          } else {
            setNotice(
              `Scanned PDF "${d.fileName}" (${pageImgs.length} page) auto-OCR ho gaya, lekin table lines unclear thi. Neeche extracted text check/edit karke "Parse Text to Rows" dabayein.`
            );
          }
        } catch {
          setNotice(
            `Scanned PDF "${d.fileName}" ki image nikal gayi hai (${pageImgs.length} page), lekin OCR load nahi hua. Internet check karke dobara upload karein ya neeche lines paste karein.`
          );
        }
        return;
      }

      if (d.isScannedLikely) {
        setNotice(
          `PDF "${d.fileName}" (${d.totalPages} page) scanned hai par embedded page bitmap standard format me nahi mila. Screenshot/Photo lekar Photo OCR tab me upload karein.`
        );
      } else {
        setNotice(
          `Text extracted from ${d.totalPages} page(s), but line format was irregular. Review/clean the text below and click "Parse Text to Rows".`
        );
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
      .filter((r) => String(r.Name || r.Item || r.Product || r['Item Name'] || r.Particulars || r.name || '').trim())
      .map((r, idx) => {
        const name = String(r.Name || r.Item || r.Product || r['Item Name'] || r.Particulars || r.name || '').trim();
        const purchase = Math.max(0, Number(r.PurchasePrice || r.Cost || r.Rate || r.Price || r.purchasePrice || 0));
        const sell = Math.max(0, Number(r.SellingPrice || r['Sell Price'] || r.sellingPrice || (purchase > 0 ? Math.round(purchase * 1.2) : 0)));
        return {
          sku: String(r.SKU || r.sku || r.Code || `IMP-${idx + 1}`),
          name,
          qty: Math.max(0, Number(r.Stock || r.Qty || r.Quantity || r.qty || r.openingStock || 1)),
          purchasePrice: purchase,
          sellingPrice: sell,
          mrp: Math.max(sell, Number(r.MRP || r.mrp || sell)),
          unit: String(r.Unit || r.unit || 'pcs'),
          gstRate: Number(r.GST || r['GST%'] || r.Tax || r.gstRate || 0),
          hsnCode: String(r.HSN || r['HSN Code'] || r.hsnCode || '').trim(),
          category: guessProductCategory(name),
        };
      });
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
            hsnCode: r.hsnCode || undefined,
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
          {scannedPdfPages.length > 0 && tab === 'pdf' && (
            <div className="lg:col-span-4 space-y-2">
              <Label>Scanned PDF Page Preview ({scannedPdfPages.length})</Label>
              <div className="grid grid-cols-1 gap-2 max-h-64 overflow-y-auto">
                {scannedPdfPages.map((pgUrl, i) => (
                  <img key={i} src={pgUrl} alt={`PDF page ${i + 1}`} className="w-full object-contain rounded-xl border border-surface-border bg-white" />
                ))}
              </div>
            </div>
          )}
          <div className={(previewUrl && tab === 'photo') || (scannedPdfPages.length > 0 && tab === 'pdf') ? 'lg:col-span-8 space-y-2' : 'lg:col-span-12 space-y-2'}>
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
                  <th className="py-2.5 px-2 text-left">HSN</th>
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
                    <td className="py-2 px-1">
                      <Input className="h-8 text-xs min-w-[180px]" value={r.name} onChange={(e) => { const n = [...rows]; n[idx].name = e.target.value; setRows(n); }} />
                      {r.category && <div className="text-[10px] text-ink-subtle mt-0.5 pl-1">{r.category}</div>}
                    </td>
                    <td className="py-2 px-1"><Input className="h-8 text-xs font-mono w-20" placeholder="HSN" value={r.hsnCode || ''} onChange={(e) => { const n = [...rows]; n[idx].hsnCode = e.target.value; setRows(n); }} /></td>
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
