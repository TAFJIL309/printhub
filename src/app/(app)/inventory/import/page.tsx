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
import { extractPdfOnClient, renderPdfPagesToImages } from '@/lib/pdf-client-extract';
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
  const [autoSaveDb, setAutoSaveDb] = useState(true);
  const [lastAutoSaved, setLastAutoSaved] = useState<{
    imported: number;
    updated: number;
    items: ExtractedProductRow[];
  } | null>(null);

  useEffect(() => {
    if (!branchId && branches[0]) setBranchId(branches[0].id);
  }, [branches, branchId]);

  const saveRowsToDatabase = async (
    targetRows: ExtractedProductRow[],
    sourceLabel: string,
    photoUrlOverride?: string | null
  ): Promise<boolean> => {
    const cleanRows = targetRows.filter((r) => r.name.trim().length > 0);
    if (cleanRows.length === 0) return false;
    const effectiveBranch = branchId || branches[0]?.id || user?.defaultBranchId || '';
    const res = await fetch('/api/products/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        branchId: effectiveBranch,
        source: sourceLabel,
        imageUrl: photoUrlOverride ?? (attachPhoto ? uploadedPhotoUrl : null),
        rows: cleanRows.map((r) => ({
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
    if (!res.ok) {
      toast({ title: d.error || 'Could not auto-save items', tone: 'error' });
      return false;
    }
    setLastAutoSaved({ imported: Number(d.imported || 0), updated: Number(d.updated || 0), items: cleanRows });
    setRows([]);
    toast({
      title: `Auto-Saved ${cleanRows.length} item(s) to Database!`,
      description: `New: ${d.imported} · Existing stock updated: ${d.updated}`,
      tone: 'success',
    });
    return true;
  };

  const runDeepOcrOnImages = async (
    sources: Array<File | string>,
    labelPrefix: string
  ): Promise<{ text: string; parsed: ExtractedProductRow[] }> => {
    const { createWorker, PSM } = await import('tesseract.js');
    const worker = await createWorker('eng', 1, {
      logger: (m: { status?: string; progress?: number }) => {
        if (m.status) {
          setProgressMsg(`${labelPrefix}: ${m.status}${m.progress ? ` (${Math.round(m.progress * 100)}%)` : ''}`);
        }
      },
    });
    const combinedChunks: string[] = [];
    try {
      await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
      for (let i = 0; i < sources.length; i++) {
        setProgressMsg(`${labelPrefix}: enhancing page ${i + 1}/${sources.length} for sharp OCR...`);
        const pass1 = await preprocessImageForOcr(sources[i], { binarize: false, minWidth: 1800, maxWidth: 2400 });
        if (i === 0 && typeof sources[i] === 'string') setPreviewUrl(pass1.previewUrl);

        const r1 = await worker.recognize(pass1.dataUrl);
        let bestText = String(r1.data?.text || '').trim();
        let bestRows = parseProductsFromText(bestText);

        // Dual-pass fallback: try sharp binarized black/white + auto layout detection
        if (bestRows.length === 0) {
          setProgressMsg(`${labelPrefix}: deep contrast pass ${i + 1}/${sources.length}...`);
          await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
          const pass2 = await preprocessImageForOcr(sources[i], { binarize: true, minWidth: 1900, maxWidth: 2400 });
          const r2 = await worker.recognize(pass2.dataUrl);
          const text2 = String(r2.data?.text || '').trim();
          const rows2 = parseProductsFromText(text2);
          if (rows2.length > bestRows.length || text2.length > bestText.length + 20) {
            bestText = text2;
            bestRows = rows2;
          }
          await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
        }
        if (bestText) combinedChunks.push(bestText);
      }
    } finally {
      await worker.terminate();
    }
    const text = combinedChunks.join('\n').trim();
    return { text, parsed: parseProductsFromText(text) };
  };

  const finishExtractedItems = async (
    foundRows: ExtractedProductRow[],
    sourceLabel: string,
    photoUrlOverride?: string | null
  ) => {
    if (autoSaveDb) {
      setProgressMsg(`Auto-saving ${foundRows.length} item(s) to database...`);
      const saved = await saveRowsToDatabase(foundRows, sourceLabel, photoUrlOverride);
      if (!saved) setRows(foundRows);
    } else {
      setRows(foundRows);
      toast({
        title: `Auto-Fetched ${foundRows.length} item(s)!`,
        description: 'Review prices & qty, phir "Add All" dabayein.',
        tone: 'success',
      });
    }
  };

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setNotice('');
    setLastAutoSaved(null);
    setScannedPdfPages([]);
    setBusy(true);
    setProgressMsg('Optimizing photo for deep OCR scan...');
    try {
      const opt = await optimizeImageForUpload(file, 2000, 0.92);
      setPreviewUrl(opt.dataUrl);

      let uploadedUrl: string | null = null;
      const fd = new FormData();
      fd.append('file', opt.blob, 'scan.webp');
      const upRes = await fetch('/api/products/media', { method: 'POST', body: fd });
      const upD = await upRes.json().catch(() => ({}));
      if (upRes.ok && upD.url) {
        uploadedUrl = upD.url;
        setUploadedPhotoUrl(upD.url);
      }

      try {
        const { text, parsed } = await runDeepOcrOnImages([file], 'Photo OCR');
        setRawText(text);
        if (parsed.length > 0) {
          await finishExtractedItems(parsed, 'photo_auto_import', attachPhoto ? uploadedUrl : null);
        } else {
          setNotice(
            'Photo read ho gayi, par item/price rows clear detect nahi hui. Neeche text me "Item Name Price" ya "Name | Qty | Purchase | Selling | Unit" likh kar "Parse Text to Rows" dabayein (ya zyada clear straight photo upload karein).'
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
    e.target.value = '';
    if (!file) return;
    setNotice('');
    setLastAutoSaved(null);
    setScannedPdfPages([]);
    setBusy(true);
    setProgressMsg('Analyzing PDF directly in browser...');
    try {
      // 1) Fast browser-side text extraction (zero Vercel 4.5MB limit!)
      let clientRawText = '';
      let clientTotalPages = 1;
      let clientScanned = true;
      let parsedFromText: ExtractedProductRow[] = [];

      try {
        const cRes = await extractPdfOnClient(file, {
          onProgress: (m) => setProgressMsg(m),
        });
        clientRawText = cRes.rawText;
        clientTotalPages = cRes.totalPages;
        clientScanned = cRes.isScannedLikely;
        parsedFromText = clientScanned ? [] : parseProductsFromText(clientRawText);
        if (clientRawText) setRawText(clientRawText);
      } catch {
        // Fallback to server extractor if browser pdfjs failed to init
        setProgressMsg('Reading PDF on server...');
        const fd = new FormData();
        fd.append('file', file);
        const res = await fetch('/api/products/extract-pdf', { method: 'POST', body: fd });
        const d = await res.json();
        if (res.ok) {
          clientRawText = d.rawText || '';
          clientTotalPages = d.totalPages || 1;
          clientScanned = Boolean(d.isScannedLikely);
          parsedFromText = d.products || [];
          if (clientRawText) setRawText(clientRawText);
          if ((d.scannedPages || []).length > 0 && (clientScanned || parsedFromText.length === 0)) {
            setScannedPdfPages(d.scannedPages);
            const { text, parsed } = await runDeepOcrOnImages(d.scannedPages, `PDF OCR (${file.name})`);
            const merged = [clientRawText, text].filter(Boolean).join('\n').trim();
            setRawText(merged);
            const finalRows = parsed.length > 0 ? parsed : parseProductsFromText(merged);
            if (finalRows.length > 0) {
              await finishExtractedItems(finalRows, 'pdf_ocr_import', null);
              return;
            }
          }
        }
      }

      if (parsedFromText.length > 0 && !clientScanned) {
        await finishExtractedItems(parsedFromText, 'pdf_auto_import', null);
        return;
      }

      // 2) Render EVERY PDF page (up to 4) directly on browser <canvas> for crisp OCR!
      //    Works for scanned JPEGs, CCITT fax PDFs, vector invoices, rotated pages & huge PDFs!
      try {
        const rendered = await renderPdfPagesToImages(file, {
          maxPages: 4,
          targetWidth: 1950,
          onProgress: (m) => setProgressMsg(m),
        });
        if (rendered.length > 0) {
          setScannedPdfPages(rendered);
          setProgressMsg(`Running deep OCR on ${rendered.length} rendered PDF page(s)...`);
          const { text, parsed } = await runDeepOcrOnImages(rendered, `PDF OCR (${file.name})`);
          const merged = [clientRawText, text].filter(Boolean).join('\n').trim();
          setRawText(merged);
          const finalRows = parsed.length > 0 ? parsed : parseProductsFromText(merged);
          if (finalRows.length > 0) {
            await finishExtractedItems(finalRows, 'pdf_ocr_import', null);
          } else {
            setNotice(
              `PDF "${file.name}" (${rendered.length} page) read ho gaya, par item/price lines clear match nahi hui. Neeche text dekhkar fix karein aur "Parse Text to Rows" dabayein.`
            );
          }
          return;
        }
      } catch (renderErr) {
        setNotice(
          `PDF "${file.name}" (${clientTotalPages} page) render karne me error aaya (${renderErr instanceof Error ? renderErr.message : 'unknown'}). Iska screenshot/photo lekar Photo OCR tab me upload karein.`
        );
        return;
      }

      setNotice(
        `PDF "${file.name}" (${clientTotalPages} page) me automatic items detect nahi hue. Screenshot/Photo lekar Photo OCR tab try karein ya neeche paste karein.`
      );
    } finally {
      setBusy(false);
      setProgressMsg('');
    }
  };

  const handleCsvSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLastAutoSaved(null);
    setBusy(true);
    try {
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
      if (mapped.length === 0) {
        toast({ title: 'Spreadsheet me valid item rows nahi mili.', tone: 'warning' });
        return;
      }
      await finishExtractedItems(mapped, 'csv_auto_import', null);
    } finally {
      setBusy(false);
      setProgressMsg('');
    }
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
      const ok = await saveRowsToDatabase(rows, `${tab}_import`);
      if (ok) setRawText('');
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
          <div className="text-xs text-ink-muted flex-1 space-y-1.5">
            <div>
              Shop: <strong className="text-ink">PRINT HUB – Barhi</strong> · Upload PDF/Photo — items aur price auto-fetch hote hain.
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-ink cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoSaveDb}
                onChange={(e) => setAutoSaveDb(e.target.checked)}
                className="h-4 w-4 accent-emerald-600 rounded"
              />
              <span>Auto-Save to Database</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${autoSaveDb ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-surface-low text-ink-subtle border border-surface-border'}`}>
                {autoSaveDb ? 'ON (Instant Save)' : 'OFF (Review First)'}
              </span>
            </label>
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

        {lastAutoSaved && (
          <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-bold text-sm">
                <CheckCircle2 className="h-4 w-4" />
                Auto-Saved {lastAutoSaved.items.length} item(s) to Database! (New: {lastAutoSaved.imported} · Stock Updated: {lastAutoSaved.updated})
              </div>
              <div className="flex gap-2">
                <Link href="/products"><Button size="sm" variant="outline">View Products</Button></Link>
                <Link href="/inventory"><Button size="sm" variant="emerald">View Inventory</Button></Link>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {lastAutoSaved.items.slice(0, 12).map((it, idx) => (
                <span key={idx} className="px-2.5 py-1 rounded-full bg-surface-card border border-surface-border text-[11px] font-medium text-ink">
                  {it.name} · <strong>{it.qty} {it.unit}</strong> @ ₹{it.purchasePrice}
                </span>
              ))}
              {lastAutoSaved.items.length > 12 && (
                <span className="text-[11px] text-ink-subtle self-center">+{lastAutoSaved.items.length - 12} more</span>
              )}
            </div>
          </div>
        )}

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
