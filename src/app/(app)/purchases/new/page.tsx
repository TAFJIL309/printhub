'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Camera, FileSpreadsheet, FileText, Loader2, Plus, Sparkles, Trash2 } from 'lucide-react';
import * as XLSX from 'xlsx';
import { useApp } from '@/components/providers/AppProvider';
import { todayISOIST } from '@/lib/format';
import { parsePurchaseBillFromText } from '@/lib/document-parser';
import { preprocessImageForOcr } from '@/lib/image-preprocess';
import { Badge, Button, Card, Input, Label, NumericInput, PageHeader, Select } from '@/components/ui/primitives';

interface PurchaseRow {
  itemType: 'product' | 'raw_material';
  itemId: string;
  itemName: string;
  qty: number;
  unitPriceRupees: number;
  taxRate: number;
  unit?: string;
}

export default function NewPurchasePage() {
  const router = useRouter();
  const { branches, selectedBranchId, toast } = useApp();
  const [suppliers, setSuppliers] = useState<Array<Record<string, unknown>>>([]);
  const [products, setProducts] = useState<Array<Record<string, unknown>>>([]);
  const [rawMats, setRawMats] = useState<Array<Record<string, unknown>>>([]);

  const [supplierId, setSupplierId] = useState('');
  const [autoSupplier, setAutoSupplier] = useState({ name: '', mobile: '', gstin: '', address: '' });
  const [invoiceNumber, setInvoiceNumber] = useState(`PUR-${Date.now().toString().slice(-4)}`);
  const [purchaseDate, setPurchaseDate] = useState(todayISOIST());
  const [paidRupees, setPaidRupees] = useState(0);
  const [paymentMode, setPaymentMode] = useState('credit');
  const [transportRupees, setTransportRupees] = useState(0);
  const [items, setItems] = useState<PurchaseRow[]>([]);
  const [scanning, setScanning] = useState<string>('');
  const [scanSummary, setScanSummary] = useState<string>('');
  const [billFileUrl, setBillFileUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    Promise.all([fetch('/api/suppliers'), fetch('/api/products'), fetch('/api/raw-materials')]).then(async ([s, p, rm]) => {
      const [sD, pD, rmD] = await Promise.all([s.json(), p.json(), rm.json()]);
      setSuppliers(sD.suppliers || []);
      setProducts(pD.products || []);
      setRawMats(rmD.rawMaterials || []);
      if (sD.suppliers?.[0]) setSupplierId(String(sD.suppliers[0].id));
      if (pD.products?.[0]) {
        const first = pD.products[0];
        setItems([{ itemType: 'product', itemId: String(first.id), itemName: String(first.name), qty: 10, unitPriceRupees: Number(first.cost_price_paise || 0) / 100 || 100, taxRate: 12 }]);
      }
    });
  }, []);

  const applyParsedBill = (parsed: ReturnType<typeof parsePurchaseBillFromText>, label: string) => {
    // Try matching existing supplier by GSTIN, Mobile, or Name
    const mob10 = parsed.supplierMobile.replace(/\D/g, '').slice(-10);
    const matchedSup = suppliers.find((s) => {
      if (parsed.supplierGstin && String(s.gstin || '').toUpperCase() === parsed.supplierGstin.toUpperCase()) return true;
      if (mob10.length === 10 && String(s.mobile || '').replace(/\D/g, '').endsWith(mob10)) return true;
      if (parsed.supplierName && String(s.name || '').toLowerCase() === parsed.supplierName.toLowerCase()) return true;
      return false;
    });

    if (matchedSup) {
      setSupplierId(String(matchedSup.id));
      setAutoSupplier({ name: '', mobile: '', gstin: '', address: '' });
    } else if (parsed.supplierName || parsed.supplierMobile || parsed.supplierGstin) {
      setSupplierId(''); // Auto-create on save!
      setAutoSupplier({
        name: parsed.supplierName,
        mobile: parsed.supplierMobile,
        gstin: parsed.supplierGstin,
        address: parsed.supplierAddress,
      });
    }

    if (parsed.invoiceNumber) setInvoiceNumber(parsed.invoiceNumber);
    if (parsed.invoiceDate) setPurchaseDate(parsed.invoiceDate);

    if (parsed.items.length > 0) {
      const mapped: PurchaseRow[] = parsed.items.map((it) => {
        const matchedProd = products.find((p) => String(p.name || '').toLowerCase() === it.name.toLowerCase());
        return {
          itemType: 'product',
          itemId: matchedProd ? String(matchedProd.id) : '', // Blank = auto-create product & stock!
          itemName: it.name,
          qty: Math.max(1, it.qty),
          unitPriceRupees: it.purchasePrice,
          taxRate: it.gstRate || 0,
          unit: it.unit || 'pcs',
        };
      });
      setItems(mapped);
    }

    setScanSummary(
      `${label}: Supplier ${matchedSup ? `"${String(matchedSup.name)}" matched` : parsed.supplierName ? `"${parsed.supplierName}" (auto-create)` : 'not detected'} · ${parsed.items.length} item(s) extracted.`
    );
    toast({
      title: 'Bill Scanned!',
      description: `${parsed.items.length} item(s) auto-filled. Verify & click Save!`,
      tone: parsed.items.length > 0 ? 'success' : 'warning',
    });
  };

  const runPurchaseOcr = async (sources: Array<File | string>, label: string) => {
    const { createWorker } = await import('tesseract.js');
    const worker = await createWorker('eng', 1);
    const chunks: string[] = [];
    try {
      for (let i = 0; i < sources.length; i++) {
        setScanning(`${label}: deep OCR page ${i + 1}/${sources.length}...`);
        const pass1 = await preprocessImageForOcr(sources[i], { binarize: false, minWidth: 1700, maxWidth: 2400 });
        const r1 = await worker.recognize(pass1.dataUrl);
        let bestText = String(r1.data?.text || '').trim();
        let bestItems = parsePurchaseBillFromText(bestText).items;
        if (bestItems.length === 0) {
          const pass2 = await preprocessImageForOcr(sources[i], { binarize: true, minWidth: 1800, maxWidth: 2400 });
          const r2 = await worker.recognize(pass2.dataUrl);
          const text2 = String(r2.data?.text || '').trim();
          const items2 = parsePurchaseBillFromText(text2).items;
          if (items2.length > bestItems.length || text2.length > bestText.length + 25) {
            bestText = text2;
          }
        }
        if (bestText) chunks.push(bestText);
      }
    } finally {
      await worker.terminate();
    }
    return chunks.join('\n').trim();
  };

  const uploadBillCopy = async (file: File) => {
    try {
      const fd = new FormData();
      fd.append('file', file);
      const r = await fetch('/api/purchases/bill-file', { method: 'POST', body: fd });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.url) setBillFileUrl(d.url);
    } catch {
      // non-fatal
    }
  };

  const handleScanPdf = async (file: File) => {
    setScanning('Uploading bill copy & scanning PDF bill...');
    try {
      const billPromise = uploadBillCopy(file);
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/products/extract-pdf', { method: 'POST', body: fd });
      const d = await res.json();
      await billPromise;
      if (!res.ok) return toast({ title: d.error || 'Could not read PDF', tone: 'error' });

      let fullText = String(d.rawText || '');
      const scannedPages = (d.scannedPages || []) as string[];
      if ((d.isScannedLikely || parsePurchaseBillFromText(fullText).items.length === 0) && scannedPages.length > 0) {
        const ocrText = await runPurchaseOcr(scannedPages, `PDF (${file.name})`);
        fullText = [fullText, ocrText].filter(Boolean).join('\n').trim();
      }
      const parsed = parsePurchaseBillFromText(fullText);
      applyParsedBill(parsed, `PDF (${file.name})`);
      if (d.isScannedLikely && parsed.items.length === 0) {
        toast({ title: 'Could not read all rows from scanned PDF', description: 'Try a sharper photo scan or fill remaining items manually.', tone: 'warning' });
      }
    } finally {
      setScanning('');
    }
  };

  const handleScanExcel = async (file: File) => {
    setScanning('Reading Excel / CSV...');
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf);
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws);
      if (rows.length === 0) return toast({ title: 'No rows found in Excel/CSV.', tone: 'warning' });

      const first = rows[0];
      const supName = String(first.Supplier || first.supplier || first['Supplier Name'] || '').trim();
      const supMob = String(first.Mobile || first.mobile || first.Phone || '').trim();
      const supGst = String(first.GSTIN || first.gstin || '').trim();
      const invNo = String(first.Invoice || first.invoiceNumber || first['Invoice No'] || '').trim();

      const extracted: PurchaseRow[] = rows
        .map((r) => {
          const name = String(r.Name || r.Item || r.Product || r['Item Name'] || r.name || '').trim();
          const matchedProd = products.find((p) => String(p.name || '').toLowerCase() === name.toLowerCase());
          return {
            itemType: 'product' as const,
            itemId: matchedProd ? String(matchedProd.id) : '',
            itemName: name,
            qty: Number(r.Qty || r.Quantity || r.qty || r.Stock || 1),
            unitPriceRupees: Number(r.Rate || r.Cost || r.PurchasePrice || r.Price || r.rate || 0),
            taxRate: Number(r.GST || r.Tax || r.gstRate || 0),
            unit: String(r.Unit || r.unit || 'pcs'),
          };
        })
        .filter((r) => r.itemName.length >= 2);

      if (supName || supMob || supGst) {
        const matched = suppliers.find((s) => String(s.name || '').toLowerCase() === supName.toLowerCase());
        if (matched) {
          setSupplierId(String(matched.id));
        } else {
          setSupplierId('');
          setAutoSupplier({ name: supName, mobile: supMob, gstin: supGst, address: '' });
        }
      }
      if (invNo) setInvoiceNumber(invNo);
      if (extracted.length > 0) setItems(extracted);
      setScanSummary(`Excel (${file.name}): ${extracted.length} item(s) loaded.`);
      toast({ title: `Loaded ${extracted.length} row(s) from Excel/CSV!`, tone: 'success' });
    } catch {
      toast({ title: 'Could not read Excel/CSV file.', tone: 'error' });
    } finally {
      setScanning('');
    }
  };

  const handleScanPhoto = async (file: File) => {
    setScanning('Uploading bill copy & running deep OCR...');
    try {
      const billPromise = uploadBillCopy(file);
      const text = await runPurchaseOcr([file], `Photo (${file.name})`);
      await billPromise;
      const parsed = parsePurchaseBillFromText(text);
      applyParsedBill(parsed, `Photo (${file.name})`);
    } catch {
      toast({ title: 'OCR failed. Try a clearer, well-lit bill photo.', tone: 'error' });
    } finally {
      setScanning('');
    }
  };

  const totalEst = items.reduce((s, it) => s + it.qty * it.unitPriceRupees * (1 + it.taxRate / 100), 0) + transportRupees;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (items.length === 0) return toast({ title: 'Add or scan at least one item.', tone: 'warning' });
    if (!supplierId && !autoSupplier.name.trim()) {
      return toast({ title: 'Select an existing supplier or enter scanned supplier name.', tone: 'warning' });
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/purchases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          branchId: selectedBranchId || branches[0]?.id,
          supplierId: supplierId || undefined,
          autoSupplier: !supplierId ? autoSupplier : undefined,
          invoiceNumber,
          purchaseDate,
          transportRupees,
          paidRupees,
          paymentMode,
          status: 'received',
          billFileUrl: billFileUrl || null,
          items: items.map((x) => ({ ...x, discountRupees: 0 })),
        }),
      });
      const d = await res.json();
      if (!res.ok) return toast({ title: d.error, tone: 'error' });
      toast({
        title: 'Purchase Received & Stock Updated!',
        description: `${d.autoCreatedSupplier ? 'New Supplier created · ' : ''}${d.autoCreatedProducts ? `${d.autoCreatedProducts} new Product(s) created · ` : ''}Inventory & Ledger synced.`,
        tone: 'success',
      });
      router.push('/purchases');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4 max-w-5xl">
      <PageHeader
        title="Record New Purchase & Goods Receipt"
        subtitle="Scan any PDF, Excel/CSV, or Bill Photo — automatically fills supplier, creates missing products & updates inventory"
      />

      {/* Smart Bill Scanner */}
      <Card className="p-5 bg-gradient-to-br from-blue-500/5 via-cyan/5 to-purple/5 border-electric-blue/25 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display font-bold text-sm text-ink flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-electric-blue" /> Smart Bill Scanner (Auto Supplier + Items + Inventory)
            </h3>
            <p className="text-[11px] text-ink-subtle mt-0.5">
              Bill PDF, Excel/CSV ya Camera Photo upload karein — supplier name, mobile, GSTIN, invoice # aur saare items automatically fill ho jayenge.
            </p>
          </div>
          {scanning && (
            <Badge tone="blue"><Loader2 className="h-3 w-3 animate-spin" /> {scanning}</Badge>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <label className="cursor-pointer flex items-center justify-center gap-2 h-11 rounded-xl border border-surface-border bg-surface-card hover:border-electric-blue/60 text-xs font-semibold text-ink transition-colors">
            <FileText className="h-4 w-4 text-magenta" /> Upload PDF Bill
            <input type="file" accept=".pdf,application/pdf" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleScanPdf(f); e.target.value = ''; }} />
          </label>
          <label className="cursor-pointer flex items-center justify-center gap-2 h-11 rounded-xl border border-surface-border bg-surface-card hover:border-emerald-500/60 text-xs font-semibold text-ink transition-colors">
            <FileSpreadsheet className="h-4 w-4 text-emerald-green" /> Upload Excel / CSV
            <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleScanExcel(f); e.target.value = ''; }} />
          </label>
          <label className="cursor-pointer flex items-center justify-center gap-2 h-11 rounded-xl border border-surface-border bg-surface-card hover:border-cyan/60 text-xs font-semibold text-ink transition-colors">
            <Camera className="h-4 w-4 text-electric-blue" /> Scan Photo (OCR)
            <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleScanPhoto(f); e.target.value = ''; }} />
          </label>
        </div>
        {scanSummary && (
          <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-xl px-3 py-2">
            {scanSummary}
          </div>
        )}
      </Card>

      <Card className="p-6">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <Label>Supplier</Label>
              <Select
                value={supplierId}
                onChange={(e) => {
                  setSupplierId(e.target.value);
                  if (e.target.value) setAutoSupplier({ name: '', mobile: '', gstin: '', address: '' });
                }}
              >
                <option value="">+ Auto-Create / New Supplier from Bill</option>
                {suppliers.map((s) => (
                  <option key={String(s.id)} value={String(s.id)}>{String(s.name)}</option>
                ))}
              </Select>
            </div>
            <div><Label>Supplier Invoice #</Label><Input required value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} /></div>
            <div><Label>Date</Label><Input type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} /></div>
          </div>

          {/* Auto-Create New Supplier Panel */}
          {!supplierId && (
            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div><Label className="text-[11px]">New Supplier Name *</Label><Input required placeholder="e.g. R.K. Traders" value={autoSupplier.name} onChange={(e) => setAutoSupplier({ ...autoSupplier, name: e.target.value })} /></div>
              <div><Label className="text-[11px]">Mobile Number</Label><Input placeholder="9876543210" value={autoSupplier.mobile} onChange={(e) => setAutoSupplier({ ...autoSupplier, mobile: e.target.value })} /></div>
              <div><Label className="text-[11px]">GSTIN</Label><Input placeholder="20ABCDE1234F1Z5" value={autoSupplier.gstin} onChange={(e) => setAutoSupplier({ ...autoSupplier, gstin: e.target.value })} /></div>
              <div><Label className="text-[11px]">Address</Label><Input placeholder="Market / City" value={autoSupplier.address} onChange={(e) => setAutoSupplier({ ...autoSupplier, address: e.target.value })} /></div>
            </div>
          )}

          <div className="space-y-2.5 pt-2 border-t border-surface-border">
            <div className="flex justify-between items-center">
              <span className="text-xs font-bold text-ink">Purchased Items ({items.length})</span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setItems([...items, { itemType: 'product', itemId: '', itemName: '', qty: 1, unitPriceRupees: 0, taxRate: 0, unit: 'pcs' }])}
                >
                  <Plus className="h-3.5 w-3.5" /> Add New Item
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const first = products[0];
                    if (first) setItems([...items, { itemType: 'product', itemId: String(first.id), itemName: String(first.name), qty: 5, unitPriceRupees: Number(first.cost_price_paise || 0) / 100 || 100, taxRate: 12 }]);
                  }}
                >
                  <Plus className="h-3.5 w-3.5" /> Existing Product
                </Button>
              </div>
            </div>
            {items.map((it, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-end bg-surface-low p-2.5 rounded-xl border border-surface-border">
                <div className="col-span-6 sm:col-span-2">
                  <Label className="text-[10px]">Type</Label>
                  <Select value={it.itemType} onChange={(e) => {
                    const t = e.target.value as 'product' | 'raw_material';
                    const next = [...items];
                    next[idx] = { ...it, itemType: t, itemId: '', itemName: it.itemName };
                    setItems(next);
                  }} className="h-9 text-xs">
                    <option value="product">Product</option><option value="raw_material">Raw Mat</option>
                  </Select>
                </div>
                <div className="col-span-6 sm:col-span-4">
                  <Label className="text-[10px] flex items-center justify-between">
                    <span>Item Name</span>
                    {!it.itemId && it.itemName && <span className="text-[9px] font-bold text-emerald-600 dark:text-emerald-400">AUTO-ADD</span>}
                  </Label>
                  {it.itemId ? (
                    <Select value={it.itemId} onChange={(e) => {
                      const list = it.itemType === 'product' ? products : rawMats;
                      const found = list.find((x) => x.id === e.target.value);
                      const next = [...items];
                      next[idx] = { ...it, itemId: e.target.value, itemName: found ? String(found.name) : '' };
                      setItems(next);
                    }} className="h-9 text-xs">
                      <option value="">+ Custom / New Item</option>
                      {(it.itemType === 'product' ? products : rawMats).map((x) => <option key={String(x.id)} value={String(x.id)}>{String(x.name)}</option>)}
                    </Select>
                  ) : (
                    <Input
                      className="h-9 text-xs"
                      required
                      placeholder="New product/material name"
                      value={it.itemName}
                      onChange={(e) => { const next = [...items]; next[idx].itemName = e.target.value; setItems(next); }}
                    />
                  )}
                </div>
                <div className="col-span-4 sm:col-span-2"><Label className="text-[10px]">Qty</Label><NumericInput className="h-9 text-xs" min={0} value={it.qty} onValueChange={(v) => { const next = [...items]; next[idx].qty = v; setItems(next); }} /></div>
                <div className="col-span-4 sm:col-span-2"><Label className="text-[10px]">Cost ₹</Label><NumericInput className="h-9 text-xs" min={0} value={it.unitPriceRupees} onValueChange={(v) => { const next = [...items]; next[idx].unitPriceRupees = v; setItems(next); }} /></div>
                <div className="col-span-3 sm:col-span-1"><Label className="text-[10px]">GST%</Label><NumericInput className="h-9 text-xs" min={0} max={28} value={it.taxRate} onValueChange={(v) => { const next = [...items]; next[idx].taxRate = v; setItems(next); }} /></div>
                <div className="col-span-1 text-right"><Button type="button" size="icon" variant="ghost" onClick={() => setItems(items.filter((_, i) => i !== idx))}><Trash2 className="h-3.5 w-3.5 text-danger" /></Button></div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-3 border-t border-surface-border">
            <div><Label>Transport ₹</Label><NumericInput min={0} value={transportRupees} onValueChange={setTransportRupees} /></div>
            <div><Label>Paid Now ₹</Label><NumericInput min={0} value={paidRupees} onValueChange={setPaidRupees} /></div>
            <div><Label>Payment Mode</Label><Select value={paymentMode} onChange={(e) => setPaymentMode(e.target.value)}><option value="credit">Credit</option><option value="bank_transfer">Bank Transfer</option><option value="upi">UPI</option><option value="cash">Cash</option></Select></div>
            <div><Label>Est. Total</Label><div className="h-10 rounded-xl bg-blue-500/10 text-electric-blue font-mono font-bold flex items-center justify-center">₹{totalEst.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</div></div>
          </div>
          <Button type="submit" size="lg" className="w-full" disabled={submitting}>
            {submitting ? 'Saving Purchase & Updating Inventory...' : 'Receive Goods, Auto-Create Missing Items & Update Stock'}
          </Button>
        </form>
      </Card>
    </div>
  );
}
