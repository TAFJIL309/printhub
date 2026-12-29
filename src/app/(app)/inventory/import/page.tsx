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
import {
  guessProductCategory,
  parseProductsFromText,
  parsePurchaseBillFromText,
  type ExtractedProductRow,
} from '@/lib/document-parser';
import { formatINR, todayISOIST } from '@/lib/format';
import { applyMarkupFromCost, applyPercentAdjustment } from '@/lib/price-markup';
import { optimizeImageForUpload } from '@/lib/image-optimize';
import { preprocessImageForOcr } from '@/lib/image-preprocess';
import { extractPdfOnClient, renderPdfPagesToImages } from '@/lib/pdf-client-extract';
import { useApp } from '@/components/providers/AppProvider';
import { BULK_PRESET_PERCENTS, BulkPercentRateBar, RowPercentCell } from '@/components/inventory/RatePercentControl';
import { Badge, Button, Card, Input, Label, NumericInput, PageHeader, Select, Textarea } from '@/components/ui/primitives';

interface SupplierOption {
  id: string;
  name: string;
  mobile?: string | null;
  gstin?: string | null;
}

interface ExistingProductInfo {
  id: string;
  name: string;
  sku: string;
  current_stock: number;
}

export default function PhotoPdfImportPage() {
  const { branches, selectedBranchId, user, toast } = useApp();
  const [branchId, setBranchId] = useState(selectedBranchId || user?.defaultBranchId || '');
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [existingProducts, setExistingProducts] = useState<ExistingProductInfo[]>([]);
  const [rowActions, setRowActions] = useState<Record<number, 'add' | 'skip'>>({});
  const [tab, setTab] = useState<'pdf' | 'photo' | 'csv' | 'text'>('pdf');
  const [busy, setBusy] = useState(false);
  const [progressMsg, setProgressMsg] = useState('');
  const [rawText, setRawText] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [scannedPdfPages, setScannedPdfPages] = useState<string[]>([]);
  const [rows, setRows] = useState<ExtractedProductRow[]>([]);
  const [notice, setNotice] = useState('');

  // Default: Review mode (user can toggle Instant Auto-Save ON anytime!)
  const [instantAutoSave, setInstantAutoSave] = useState(false);

  // Purchase & Supplier metadata auto-filled from uploaded bill
  const [supplierId, setSupplierId] = useState('');
  const [autoSupplier, setAutoSupplier] = useState({ name: '', mobile: '', gstin: '', address: '' });
  const [invoiceNumber, setInvoiceNumber] = useState(`PUR-${Date.now().toString().slice(-5)}`);
  const [purchaseDate, setPurchaseDate] = useState(todayISOIST());
  const [paidRupees, setPaidRupees] = useState(0);
  const [paymentMode, setPaymentMode] = useState('credit');
  const [rateMode, setRateMode] = useState<'cost_markup' | 'selling_delta'>('cost_markup');
  const [syncMrp, setSyncMrp] = useState(true);

  const [lastSaved, setLastSaved] = useState<{
    kind: 'purchase' | 'inventory';
    invoiceNumber?: string;
    supplierName?: string;
    purchaseDate?: string;
    totalRupees?: number;
    imported: number;
    updated: number;
    items: ExtractedProductRow[];
  } | null>(null);

  useEffect(() => {
    if (!branchId && branches[0]) setBranchId(branches[0].id);
  }, [branches, branchId]);

  const loadCatalog = () => {
    fetch('/api/suppliers')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.suppliers) setSuppliers(d.suppliers);
      })
      .catch(() => undefined);
    fetch('/api/products', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (Array.isArray(d?.products)) {
          setExistingProducts(
            d.products.map((p: Record<string, unknown>) => ({
              id: String(p.id),
              name: String(p.name || ''),
              sku: String(p.sku || ''),
              current_stock: Number(p.current_stock || 0),
            }))
          );
        }
      })
      .catch(() => undefined);
  };

  useEffect(() => {
    loadCatalog();
  }, []);

  const findExistingMatch = (r: ExtractedProductRow): ExistingProductInfo | null => {
    const nm = r.name.trim().toLowerCase();
    const sk = r.sku.trim().toLowerCase();
    return (
      existingProducts.find(
        (p) => (nm && p.name.trim().toLowerCase() === nm) || (sk && !sk.startsWith('imp-') && p.sku.trim().toLowerCase() === sk)
      ) || null
    );
  };

  const removeRow = (removeIdx: number) => {
    setRows((prev) => prev.filter((_, i) => i !== removeIdx));
    setRowActions((prev) => {
      const next: Record<number, 'add' | 'skip'> = {};
      Object.entries(prev).forEach(([k, v]) => {
        const i = Number(k);
        if (i < removeIdx) next[i] = v;
        else if (i > removeIdx) next[i - 1] = v;
      });
      return next;
    });
  };

  const activeRows = rows.filter((_, idx) => (rowActions[idx] || 'add') !== 'skip');
  const duplicateRowIndices = rows
    .map((r, idx) => (findExistingMatch(r) ? idx : -1))
    .filter((i) => i >= 0);

  const applySupplierMetaFromText = (
    parsedBill: ReturnType<typeof parsePurchaseBillFromText>
  ): { matchedId: string; supDraft: { name: string; mobile: string; gstin: string; address: string }; invNo: string; invDate: string } => {
    const mob10 = parsedBill.supplierMobile.replace(/\D/g, '').slice(-10);
    const matched = suppliers.find((s) => {
      if (parsedBill.supplierGstin && String(s.gstin || '').toUpperCase() === parsedBill.supplierGstin.toUpperCase()) return true;
      if (mob10.length === 10 && String(s.mobile || '').replace(/\D/g, '').endsWith(mob10)) return true;
      if (parsedBill.supplierName && String(s.name || '').toLowerCase() === parsedBill.supplierName.toLowerCase()) return true;
      return false;
    });

    const supDraft = {
      name: parsedBill.supplierName || '',
      mobile: parsedBill.supplierMobile || '',
      gstin: parsedBill.supplierGstin || '',
      address: parsedBill.supplierAddress || '',
    };
    const invNo = parsedBill.invoiceNumber || `PUR-${Date.now().toString().slice(-5)}`;
    const invDate = parsedBill.invoiceDate || todayISOIST();

    if (matched) {
      setSupplierId(matched.id);
      setAutoSupplier({ name: '', mobile: '', gstin: '', address: '' });
    } else {
      setSupplierId('');
      setAutoSupplier(supDraft);
    }
    setInvoiceNumber(invNo);
    setPurchaseDate(invDate);
    return { matchedId: matched?.id || '', supDraft, invNo, invDate };
  };

  const savePurchaseAndInventory = async (
    targetRows: ExtractedProductRow[],
    opts?: {
      matchedSupplierId?: string;
      supDraft?: { name: string; mobile: string; gstin: string; address: string };
      invNo?: string;
      invDate?: string;
      allowFallbackSupplier?: boolean;
    }
  ): Promise<boolean> => {
    const cleanRows = targetRows.filter((r) => r.name.trim().length > 0 && Number(r.qty) > 0);
    if (cleanRows.length === 0) {
      toast({ title: 'Add or scan at least one valid item with Qty > 0.', tone: 'warning' });
      return false;
    }
    const useSupId = opts?.matchedSupplierId !== undefined ? opts.matchedSupplierId : supplierId;
    const useAutoSup = opts?.supDraft ?? autoSupplier;
    const finalAutoSup =
      !useSupId && !useAutoSup.name.trim() && opts?.allowFallbackSupplier
        ? { ...useAutoSup, name: 'General Supplier' }
        : useAutoSup;

    if (!useSupId && !finalAutoSup.name.trim() && !finalAutoSup.mobile.trim() && !finalAutoSup.gstin.trim()) {
      toast({
        title: 'Supplier name required',
        description: 'Select an existing supplier or type the supplier name from the bill.',
        tone: 'warning',
      });
      return false;
    }

    const effectiveBranch = branchId || branches[0]?.id || user?.defaultBranchId || '';
    const finalInvNo = (opts?.invNo ?? invoiceNumber).trim() || `PUR-${Date.now().toString().slice(-5)}`;
    const finalDate = (opts?.invDate ?? purchaseDate) || todayISOIST();
    const totalRupees = cleanRows.reduce((s, r) => s + r.qty * r.purchasePrice * (1 + (r.gstRate || 0) / 100), 0);

    const res = await fetch('/api/purchases', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        branchId: effectiveBranch,
        supplierId: useSupId || undefined,
        autoSupplier: !useSupId ? finalAutoSup : undefined,
        invoiceNumber: finalInvNo,
        purchaseDate: finalDate,
        paidRupees: Math.min(totalRupees, Math.max(0, paidRupees)),
        paymentMode: paidRupees > 0 && paymentMode === 'credit' ? 'cash' : paymentMode,
        status: 'received',
        billFileUrl: null,
        notes: `Imported via Smart Bill Upload (${tab.toUpperCase()} — text only, no cloud file)`,
        items: cleanRows.map((r) => ({
          itemType: 'product',
          itemId: '',
          itemName: r.name.trim(),
          sku: r.sku,
          hsnCode: r.hsnCode || '',
          unit: r.unit || 'pcs',
          qty: Math.max(1, Number(r.qty || 1)),
          unitPriceRupees: Math.max(0, Number(r.purchasePrice || 0)),
          sellingPriceRupees: Math.max(0, Number(r.sellingPrice || 0)),
          mrpRupees: Math.max(0, Number(r.mrp || r.sellingPrice || 0)),
          discountRupees: 0,
          taxRate: Math.max(0, Number(r.gstRate || 0)),
        })),
      }),
    });

    const d = await res.json();
    if (!res.ok) {
      toast({ title: d.error || 'Could not save purchase bill', tone: 'error' });
      return false;
    }

    const supDisplay =
      suppliers.find((s) => s.id === useSupId)?.name || finalAutoSup.name || 'Supplier';
    setLastSaved({
      kind: 'purchase',
      invoiceNumber: finalInvNo,
      supplierName: supDisplay,
      purchaseDate: finalDate,
      totalRupees,
      imported: Number(d.autoCreatedProducts || 0),
      updated: Math.max(0, cleanRows.length - Number(d.autoCreatedProducts || 0)),
      items: cleanRows,
    });
    setRows([]);
    setRowActions({});
    setRawText('');
    setPaidRupees(0);
    setPaymentMode('credit');
    loadCatalog();
    toast({
      title: 'Purchase & Inventory Saved!',
      description: `Bill ${finalInvNo} · ${supDisplay} · ${cleanRows.length} item(s) updated in stock (no file uploaded to cloud).`,
      tone: 'success',
    });
    return true;
  };

  const saveInventoryOnly = async (targetRows: ExtractedProductRow[], sourceLabel: string): Promise<boolean> => {
    const cleanRows = targetRows.filter((r) => r.name.trim().length > 0);
    if (cleanRows.length === 0) return false;
    const effectiveBranch = branchId || branches[0]?.id || user?.defaultBranchId || '';
    const res = await fetch('/api/products/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        branchId: effectiveBranch,
        source: sourceLabel,
        imageUrl: null,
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
      toast({ title: d.error || 'Could not update inventory', tone: 'error' });
      return false;
    }
    setLastSaved({
      kind: 'inventory',
      imported: Number(d.imported || 0),
      updated: Number(d.updated || 0),
      items: cleanRows,
    });
    setRows([]);
    setRowActions({});
    setRawText('');
    loadCatalog();
    toast({
      title: 'Inventory Stock Updated!',
      description: `New: ${d.imported} · Stock increased: ${d.updated}`,
      tone: 'success',
    });
    return true;
  };

  const runDeepOcrOnImages = async (
    sources: Array<File | string>,
    labelPrefix: string
  ): Promise<{ text: string; parsedBill: ReturnType<typeof parsePurchaseBillFromText> }> => {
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
    return { text, parsedBill: parsePurchaseBillFromText(text) };
  };

  const finishExtractedBill = async (billData: ReturnType<typeof parsePurchaseBillFromText>) => {
    const meta = applySupplierMetaFromText(billData);
    setRows(billData.items);
    setRowActions({});

    if (instantAutoSave && billData.items.length > 0) {
      setProgressMsg('Auto-saving Purchase & Inventory (text only)...');
      const ok = await savePurchaseAndInventory(billData.items, {
        matchedSupplierId: meta.matchedId,
        supDraft: meta.supDraft,
        invNo: meta.invNo,
        invDate: meta.invDate,
        allowFallbackSupplier: true,
      });
      if (!ok) setRows(billData.items);
    } else if (billData.items.length > 0) {
      toast({
        title: `Fetched ${billData.items.length} item(s) + bill details!`,
        description: `${meta.matchedId ? 'Existing supplier matched' : meta.supDraft.name ? `Supplier "${meta.supDraft.name}" detected` : 'Select/enter supplier'} — review & click Save.`,
        tone: 'success',
      });
    }
  };

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setNotice('');
    setLastSaved(null);
    setScannedPdfPages([]);
    setBusy(true);
    setProgressMsg('Reading photo locally in browser (0 MB cloud upload)...');
    try {
      const opt = await optimizeImageForUpload(file, 2000, 0.92);
      setPreviewUrl(opt.dataUrl);

      try {
        const { text, parsedBill } = await runDeepOcrOnImages([file], 'Photo OCR');
        setRawText(text);
        if (parsedBill.items.length > 0) {
          await finishExtractedBill(parsedBill);
        } else {
          applySupplierMetaFromText(parsedBill);
          setNotice(
            'Photo browser me read hua (cloud par koi file upload nahi hui), par item rows clear detect nahi hui. Neeche text me "Item Name Price" ya "Name | Qty | Purchase | Selling | Unit" likh kar "Parse Text to Rows" dabayein.'
          );
        }
      } catch {
        setNotice(
          'Live OCR load nahi hua (internet check karein). Cloud par koi file upload nahi hui — neeche rows likh kar Parse dabayein!'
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
    setLastSaved(null);
    setScannedPdfPages([]);
    setBusy(true);
    setProgressMsg('Scanning PDF locally in browser (0 MB cloud upload)...');
    try {
      let clientRawText = '';
      let clientTotalPages = 1;
      let clientScanned = true;
      let textBill: ReturnType<typeof parsePurchaseBillFromText> | null = null;

      try {
        const cRes = await extractPdfOnClient(file, {
          onProgress: (m) => setProgressMsg(m),
        });
        clientRawText = cRes.rawText;
        clientTotalPages = cRes.totalPages;
        clientScanned = cRes.isScannedLikely;
        if (clientRawText) {
          setRawText(clientRawText);
          if (!clientScanned) textBill = parsePurchaseBillFromText(clientRawText);
        }
      } catch {
        setProgressMsg('Reading PDF text in memory...');
        const fd = new FormData();
        fd.append('file', file);
        const res = await fetch('/api/products/extract-pdf', { method: 'POST', body: fd });
        const d = await res.json();
        if (res.ok) {
          clientRawText = d.rawText || '';
          clientTotalPages = d.totalPages || 1;
          clientScanned = Boolean(d.isScannedLikely);
          if (clientRawText) setRawText(clientRawText);
          if (!clientScanned) textBill = parsePurchaseBillFromText(clientRawText);
          if ((d.scannedPages || []).length > 0 && (clientScanned || !textBill?.items.length)) {
            setScannedPdfPages(d.scannedPages);
            const { text } = await runDeepOcrOnImages(d.scannedPages, `PDF OCR (${file.name})`);
            const merged = [clientRawText, text].filter(Boolean).join('\n').trim();
            setRawText(merged);
            const mergedBill = parsePurchaseBillFromText(merged);
            if (mergedBill.items.length > 0) {
              await finishExtractedBill(mergedBill);
              return;
            }
          }
        }
      }

      if (textBill && textBill.items.length > 0 && !clientScanned) {
        await finishExtractedBill(textBill);
        return;
      }

      // Render PDF pages onto high-res browser <canvas> for crisp OCR!
      try {
        const rendered = await renderPdfPagesToImages(file, {
          maxPages: 4,
          targetWidth: 1950,
          onProgress: (m) => setProgressMsg(m),
        });
        if (rendered.length > 0) {
          setScannedPdfPages(rendered);
          setProgressMsg(`Running deep OCR on ${rendered.length} rendered PDF page(s)...`);
          const { text } = await runDeepOcrOnImages(rendered, `PDF OCR (${file.name})`);
          const merged = [clientRawText, text].filter(Boolean).join('\n').trim();
          setRawText(merged);
          const finalBill = parsePurchaseBillFromText(merged);
          if (finalBill.items.length > 0) {
            await finishExtractedBill(finalBill);
          } else {
            applySupplierMetaFromText(finalBill);
            setNotice(
              `PDF "${file.name}" (${rendered.length} page) browser me read ho gaya (cloud me file save nahi hui), par item rows clear match nahi hui. Neeche text fix karke "Parse Text to Rows" dabayein.`
            );
          }
          return;
        }
      } catch (renderErr) {
        setNotice(
          `PDF "${file.name}" (${clientTotalPages} page) render error (${renderErr instanceof Error ? renderErr.message : 'unknown'}). Photo OCR tab try karein.`
        );
        return;
      }

      setNotice(
        `PDF "${file.name}" (${clientTotalPages} page) se items detect nahi hue. Screenshot/Photo OCR tab try karein ya neeche paste karein.`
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
    setLastSaved(null);
    setBusy(true);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf);
      const ws = wb.Sheets[wb.SheetNames[0]];
      const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws);
      const first = json[0] || {};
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
      const billData = {
        supplierName: String(first.Supplier || first.supplier || first['Supplier Name'] || '').trim(),
        supplierMobile: String(first.Mobile || first.mobile || first.Phone || '').trim(),
        supplierGstin: String(first.GSTIN || first.gstin || '').trim(),
        supplierAddress: '',
        invoiceNumber: String(first.Invoice || first.invoiceNumber || first['Invoice No'] || '').trim(),
        invoiceDate: '',
        items: mapped,
      };
      await finishExtractedBill(billData);
    } finally {
      setBusy(false);
      setProgressMsg('');
    }
  };

  const handleParseText = () => {
    const billData = parsePurchaseBillFromText(rawText);
    if (billData.items.length === 0) {
      return toast({ title: 'No product lines detected. Use: Item Name Price OR Name | Qty | Cost | Selling | Unit', tone: 'warning' });
    }
    applySupplierMetaFromText(billData);
    setRows(billData.items);
    setRowActions({});
    setNotice('');
    toast({ title: `Parsed ${billData.items.length} item(s) + bill details!`, tone: 'success' });
  };

  const applyPercentToRowObj = (
    r: ExtractedProductRow,
    pct: number,
    modeOverride?: 'cost_markup' | 'selling_delta'
  ): ExtractedProductRow => {
    const activeMode = modeOverride ?? rateMode;
    const useCost = activeMode === 'cost_markup' && r.purchasePrice > 0;
    const nextSell = useCost
      ? applyMarkupFromCost(r.purchasePrice, pct)
      : applyPercentAdjustment(r.sellingPrice || r.purchasePrice, pct);
    const nextMrp = syncMrp
      ? nextSell
      : r.mrp > 0
      ? Math.max(r.mrp, nextSell)
      : nextSell;
    return {
      ...r,
      sellingPrice: nextSell,
      mrp: nextMrp,
    };
  };

  const applyImportRowPercent = (idx: number, pct: number) => {
    setRows((prev) => prev.map((r, i) => (i === idx ? applyPercentToRowObj(r, pct) : r)));
  };

  const applyImportBulkPercent = (pct: number) => {
    const targetCount = activeRows.length;
    if (targetCount === 0) {
      return toast({ title: 'Kam se kam 1 item Add state me select rakhein.', tone: 'warning' });
    }
    setRows((prev) =>
      prev.map((r, i) => ((rowActions[i] || 'add') !== 'skip' ? applyPercentToRowObj(r, pct) : r))
    );
    toast({
      title: `${targetCount} item(s) ka Selling Rate ${pct > 0 ? '+' : ''}${pct}% adjust ho gaya!`,
      description: 'Live Bill Profit & Margin update ho gaya hai.',
      tone: 'success',
    });
  };

  const estimatedSubtotal = activeRows.reduce((s, r) => s + r.qty * r.purchasePrice, 0);
  const estimatedGst = activeRows.reduce((s, r) => s + r.qty * r.purchasePrice * ((r.gstRate || 0) / 100), 0);
  const estimatedTotal = estimatedSubtotal + estimatedGst;
  const estimatedSellTotal = activeRows.reduce((s, r) => s + r.qty * (r.sellingPrice || r.purchasePrice || 0), 0);
  const estimatedProfit = estimatedSellTotal - estimatedTotal;
  const profitMarginPct = estimatedTotal > 0 ? (estimatedProfit / estimatedTotal) * 100 : 0;
  const estimatedDue = Math.max(0, estimatedTotal - Math.max(0, paidRupees));

  return (
    <div className="space-y-5 pb-24">
      <PageHeader
        title="Smart Bill Upload (Purchase + Inventory)"
        subtitle="Browser me scan (0 MB cloud storage) -> Auto Supplier, Date, Purchase History & Stock update!"
        actions={
          <>
            <Link href="/purchases"><Button variant="outline" size="sm">Purchase History</Button></Link>
            <Link href="/inventory"><Button variant="outline" size="sm"><ArrowLeft className="h-3.5 w-3.5" /> Inventory</Button></Link>
          </>
        }
      />

      {/* Import Mode Switcher */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <Link href="/inventory/bulk" className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-[8px] border border-surface-border bg-surface-card hover:border-ink-subtle/50 transition-colors">
          <div>
            <div className="text-xs font-semibold text-ink">1. Bulk Stock &amp; % Rate Editor</div>
            <div className="text-[11px] text-ink-subtle">Edit stock, 5/10/20% rates &amp; photos in bulk</div>
          </div>
          <Badge tone="slate">Switch</Badge>
        </Link>
        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-[8px] border border-ink/25 bg-surface-card">
          <div>
            <div className="text-xs font-semibold text-ink">2. Smart Bill Upload (PDF / Photo)</div>
            <div className="text-[11px] text-ink-subtle">Supplier + Date + Purchase + Stock (No Cloud File)</div>
          </div>
          <Badge tone="blue">Active</Badge>
        </div>
      </div>

      {/* Source Tabs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-[8px] bg-surface-low border border-surface-border">
        {[
          { key: 'pdf', label: 'PDF Invoice / List', icon: <FileText className="h-3.5 w-3.5" /> },
          { key: 'photo', label: 'Photo / Camera (OCR)', icon: <Camera className="h-3.5 w-3.5" /> },
          { key: 'csv', label: 'CSV / Excel Sheet', icon: <FileSpreadsheet className="h-3.5 w-3.5" /> },
          { key: 'text', label: 'Paste List Text', icon: <ScanLine className="h-3.5 w-3.5" /> },
        ].map((item) => (
          <button
            key={item.key}
            onClick={() => { setTab(item.key as typeof tab); setNotice(''); }}
            className={`flex items-center justify-center gap-2 px-3 py-2 rounded-[6px] text-xs font-medium transition-colors ${
              tab === item.key
                ? 'bg-surface-card text-ink border border-surface-border shadow-card font-semibold'
                : 'text-ink-muted hover:text-ink border border-transparent'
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
              Shop: <strong className="text-ink">PRINT HUB – Barhi</strong> · Bill sirf browser me scan hota hai — cloud storage me koi PDF/photo upload nahi hoti (sirf clean text data DB me save hota hai).
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-ink-subtle">Mode:</span>
              <div className="inline-flex rounded-[6px] bg-surface-low border border-surface-border p-0.5">
                <button
                  type="button"
                  onClick={() => setInstantAutoSave(false)}
                  className={`px-2.5 py-1 rounded-[4px] text-[11px] font-medium transition-colors ${
                    !instantAutoSave ? 'bg-ink text-surface-card' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Review First
                </button>
                <button
                  type="button"
                  onClick={() => setInstantAutoSave(true)}
                  className={`px-2.5 py-1 rounded-[4px] text-[11px] font-medium transition-colors ${
                    instantAutoSave ? 'bg-emerald-green text-white' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Instant Auto-Save
                </button>
              </div>
            </div>
          </div>

          {tab === 'photo' && (
            <label className="h-9 px-3.5 rounded-[7px] accent-btn text-[13px] font-medium inline-flex items-center justify-center gap-2 cursor-pointer shrink-0">
              <Camera className="h-4 w-4" /> Upload Bill Photo
              <input type="file" accept="image/*" capture="environment" className="hidden" onChange={handlePhotoSelect} />
            </label>
          )}
          {tab === 'pdf' && (
            <label className="h-9 px-3.5 rounded-[7px] accent-btn text-[13px] font-medium inline-flex items-center justify-center gap-2 cursor-pointer shrink-0">
              <FileText className="h-4 w-4" /> Upload Supplier PDF
              <input type="file" accept=".pdf,application/pdf" className="hidden" onChange={handlePdfSelect} />
            </label>
          )}
          {tab === 'csv' && (
            <label className="h-9 px-3.5 rounded-[7px] accent-btn text-[13px] font-medium inline-flex items-center justify-center gap-2 cursor-pointer shrink-0">
              <FileSpreadsheet className="h-4 w-4" /> Upload CSV / Excel
              <input type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={handleCsvSelect} />
            </label>
          )}
        </div>

        {lastSaved && (
          <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-bold text-sm">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                {lastSaved.kind === 'purchase' ? (
                  <span>
                    Saved Bill <strong>{lastSaved.invoiceNumber}</strong> · {lastSaved.supplierName} · {formatINR(Math.round((lastSaved.totalRupees || 0) * 100))}
                  </span>
                ) : (
                  <span>Inventory Updated! New: {lastSaved.imported} · Stock Increased: {lastSaved.updated}</span>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <Link href="/purchases"><Button size="sm" variant="outline">Purchase History</Button></Link>
                <Link href="/inventory"><Button size="sm" variant="emerald">View Inventory</Button></Link>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {lastSaved.items.slice(0, 12).map((it, idx) => (
                <span key={idx} className="px-2.5 py-1 rounded-full bg-surface-card border border-surface-border text-[11px] font-medium text-ink">
                  {it.name} · <strong>{it.qty} {it.unit}</strong> @ ₹{it.purchasePrice}
                </span>
              ))}
              {lastSaved.items.length > 12 && (
                <span className="text-[11px] text-ink-subtle self-center">+{lastSaved.items.length - 12} more</span>
              )}
            </div>
            {(() => {
              const pTot = lastSaved.items.reduce((s, r) => s + r.qty * r.purchasePrice * (1 + (r.gstRate || 0) / 100), 0);
              const sTot = lastSaved.items.reduce((s, r) => s + r.qty * (r.sellingPrice || r.purchasePrice || 0), 0);
              const prof = sTot - pTot;
              return (
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-emerald-500/20 text-xs">
                  <div>
                    <div className="text-[10.5px] text-ink-subtle">Total Purchase</div>
                    <div className="font-mono font-bold text-ink">₹{pTot.toFixed(2)}</div>
                  </div>
                  <div>
                    <div className="text-[10.5px] text-ink-subtle">Total Selling</div>
                    <div className="font-mono font-bold text-electric-blue">₹{sTot.toFixed(2)}</div>
                  </div>
                  <div>
                    <div className="text-[10.5px] text-ink-subtle">Bill Profit (Est.)</div>
                    <div className={`font-mono font-bold ${prof >= 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-danger'}`}>
                      {prof >= 0 ? '+' : ''}₹{prof.toFixed(2)}
                    </div>
                  </div>
                </div>
              );
            })()}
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
              <Label>Scanned Photo Preview (Local Only)</Label>
              <img src={previewUrl} alt="Uploaded supplier bill preview" className="w-full max-h-64 object-contain rounded-xl border border-surface-border bg-white" />
              <p className="text-[11px] text-ink-subtle">Sirf preview ke liye — cloud storage me upload nahi hua.</p>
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
            <Label>Extracted / Editable Text (Format: <code className="font-mono">Item Name Price</code> or <code className="font-mono">Name | Qty | Purchase | Selling | Unit</code>)</Label>
            <Textarea
              rows={5}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={'Example:\nGanesh Paper Mart\nInvoice No: INV-42\nA4 Copier Paper | 20 | 210 | 265 | ream\nEpson Ink Black 420'}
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

      {/* Review Mode: Supplier & Bill Details + Items Table */}
      {rows.length > 0 && (
        <Card className="p-4 sm:p-5 space-y-5">
          {/* Supplier & Bill Meta Card */}
          <div className="rounded-2xl bg-surface-low border border-surface-border p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display font-bold text-sm text-ink">Supplier, Bill Date &amp; Payment Details</h3>
                <p className="text-[11px] text-ink-subtle">Ye details Purchase History aur Supplier Ledger me text data ke roop me save hongi (0 MB cloud file upload).</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <Label>Supplier</Label>
                <Select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                  <option value="">+ Auto-Create / New Supplier</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}{s.mobile ? ` (${s.mobile})` : ''}</option>
                  ))}
                </Select>
              </div>
              <div>
                <Label>Bill / Invoice No</Label>
                <Input value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} placeholder="PUR-001" />
              </div>
              <div>
                <Label>Bill Date</Label>
                <Input type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} />
              </div>
              <div>
                <Label>Paid Now (₹) / Mode</Label>
                <div className="flex gap-1.5">
                  <NumericInput min={0} max={estimatedTotal} value={paidRupees} onValueChange={setPaidRupees} placeholder="0" className="flex-1" />
                  <Select value={paymentMode} onChange={(e) => setPaymentMode(e.target.value)} className="w-24">
                    <option value="credit">Due</option>
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                    <option value="bank_transfer">Bank</option>
                  </Select>
                </div>
              </div>
            </div>

            {!supplierId && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-surface-border">
                <div>
                  <Label>New Supplier Name *</Label>
                  <Input
                    value={autoSupplier.name}
                    onChange={(e) => setAutoSupplier((p) => ({ ...p, name: e.target.value }))}
                    placeholder="e.g. Shree Ganesh Paper Mart"
                  />
                </div>
                <div>
                  <Label>Mobile (Optional)</Label>
                  <Input
                    value={autoSupplier.mobile}
                    onChange={(e) => setAutoSupplier((p) => ({ ...p, mobile: e.target.value }))}
                    placeholder="98XXXXXXXX"
                  />
                </div>
                <div>
                  <Label>GSTIN (Optional)</Label>
                  <Input
                    value={autoSupplier.gstin}
                    onChange={(e) => setAutoSupplier((p) => ({ ...p, gstin: e.target.value }))}
                    placeholder="20ABCDE1234F1Z5"
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-2 border-t border-surface-border">
              <span className="text-ink-subtle">
                Estimated Bill Total: <strong className="font-mono text-ink">₹{estimatedTotal.toFixed(2)}</strong>
              </span>
              <span className="text-ink-subtle">
                Supplier Due: <strong className={`font-mono ${estimatedDue > 0 ? 'text-amber-600' : 'text-emerald-green'}`}>₹{estimatedDue.toFixed(2)}</strong>
              </span>
            </div>
          </div>

          {/* Items Table */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display font-bold text-base text-ink">
                Review &amp; Edit Extracted Products ({activeRows.length}/{rows.length} selected)
              </h3>
              <p className="text-xs text-ink-subtle">
                Duplicate items par choose karein: <strong>Add Qty</strong> ya <strong>Skip</strong>.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {duplicateRowIndices.length > 0 && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-[11px] border-amber-500/40 text-amber-700 dark:text-amber-300"
                    onClick={() =>
                      setRowActions((prev) => {
                        const next = { ...prev };
                        duplicateRowIndices.forEach((i) => { next[i] = 'skip'; });
                        return next;
                      })
                    }
                  >
                    Skip All Duplicates ({duplicateRowIndices.length})
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-[11px] border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
                    onClick={() =>
                      setRowActions((prev) => {
                        const next = { ...prev };
                        duplicateRowIndices.forEach((i) => { next[i] = 'add'; });
                        return next;
                      })
                    }
                  >
                    Add All Duplicates
                  </Button>
                </>
              )}
              <Badge tone="green">Ready to Save</Badge>
            </div>
          </div>

          <BulkPercentRateBar
            targetLabel={`${activeRows.length} selected items`}
            mode={rateMode}
            onModeChange={setRateMode}
            canUseCostMode
            syncMrp={syncMrp}
            onSyncMrpChange={setSyncMrp}
            onApplyPercent={applyImportBulkPercent}
            onInvalidCustomPercent={() =>
              toast({ title: 'Enter a valid percentage like 10, 50, or -15', tone: 'warning' })
            }
          />

          <div className="hidden xl:block overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-surface-low border-b border-surface-border uppercase text-ink-subtle">
                <tr>
                  <th className="py-2.5 px-1.5 text-left">Action</th>
                  <th className="py-2.5 px-1.5 text-left">SKU</th>
                  <th className="py-2.5 px-1.5 text-left">Product Name *</th>
                  <th className="py-2.5 px-1.5 text-left">HSN</th>
                  <th className="py-2.5 px-1.5 text-right">Qty</th>
                  <th className="py-2.5 px-1.5 text-left">Unit</th>
                  <th className="py-2.5 px-1.5 text-right whitespace-nowrap">Purchase ₹</th>
                  <th className="py-2.5 px-1.5 text-center whitespace-nowrap">Rate % (5/10/20)</th>
                  <th className="py-2.5 px-1.5 text-right whitespace-nowrap">Selling ₹</th>
                  <th className="py-2.5 px-1.5 text-right whitespace-nowrap">MRP ₹</th>
                  <th className="py-2.5 px-1.5 text-center">GST%</th>
                  <th className="py-2.5 px-1"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-border">
                {rows.map((r, idx) => {
                  const existing = findExistingMatch(r);
                  const skipped = (rowActions[idx] || 'add') === 'skip';
                  return (
                    <tr key={idx} className={skipped ? 'opacity-45 bg-surface-low/40' : ''}>
                      <td className="py-2 px-1 whitespace-nowrap">
                        <div className="inline-flex rounded-full border border-surface-border bg-surface-low p-0.5">
                          <button
                            type="button"
                            onClick={() => setRowActions((p) => ({ ...p, [idx]: 'add' }))}
                            className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold ${!skipped ? 'bg-emerald-600 text-white' : 'text-ink-subtle'}`}
                          >
                            {existing ? 'Add Qty' : 'Add'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setRowActions((p) => ({ ...p, [idx]: 'skip' }))}
                            className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold ${skipped ? 'bg-slate-600 text-white' : 'text-ink-subtle'}`}
                          >
                            Skip
                          </button>
                        </div>
                      </td>
                      <td className="py-2 px-1"><Input className="h-8 text-[11px] font-mono w-20 px-1.5" value={r.sku} onChange={(e) => { const n = [...rows]; n[idx].sku = e.target.value; setRows(n); }} /></td>
                      <td className="py-2 px-1">
                        <Input className="h-8 text-xs min-w-[140px]" value={r.name} onChange={(e) => { const n = [...rows]; n[idx].name = e.target.value; setRows(n); }} />
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5 pl-1">
                          {existing ? (
                            <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300">
                              Already Exists (Stock: {existing.current_stock})
                            </span>
                          ) : (
                            <span className="text-[10px] font-semibold text-electric-blue">New Item</span>
                          )}
                          {r.category && <span className="text-[10px] text-ink-subtle">· {r.category}</span>}
                        </div>
                      </td>
                      <td className="py-2 px-1"><Input className="h-8 text-[11px] font-mono w-16 px-1.5" placeholder="HSN" value={r.hsnCode || ''} onChange={(e) => { const n = [...rows]; n[idx].hsnCode = e.target.value; setRows(n); }} /></td>
                      <td className="py-2 px-1"><NumericInput min={0} className="h-8 text-xs w-14 text-right px-1.5" value={r.qty} onValueChange={(v) => { const n = [...rows]; n[idx].qty = v; setRows(n); }} /></td>
                      <td className="py-2 px-1"><Input className="h-8 text-xs w-12 px-1.5" value={r.unit} onChange={(e) => { const n = [...rows]; n[idx].unit = e.target.value; setRows(n); }} /></td>
                      <td className="py-2 px-1"><NumericInput min={0} className="h-8 text-xs w-16 text-right px-1.5" value={r.purchasePrice} onValueChange={(v) => { const n = [...rows]; n[idx].purchasePrice = v; setRows(n); }} /></td>
                      <td className="py-2 px-1 text-center">
                        <RowPercentCell
                          costPrice={r.purchasePrice}
                          sellingPrice={r.sellingPrice}
                          useCostBase={rateMode === 'cost_markup'}
                          onSelectPercent={(pct) => applyImportRowPercent(idx, pct)}
                        />
                      </td>
                      <td className="py-2 px-1"><NumericInput min={0} className="h-8 text-xs w-16 text-right px-1.5 font-semibold" value={r.sellingPrice} onValueChange={(v) => { const n = [...rows]; n[idx].sellingPrice = v; setRows(n); }} /></td>
                      <td className="py-2 px-1"><NumericInput min={0} className="h-8 text-xs w-16 text-right px-1.5" value={r.mrp} onValueChange={(v) => { const n = [...rows]; n[idx].mrp = v; setRows(n); }} /></td>
                      <td className="py-2 px-1"><NumericInput min={0} className="h-8 text-xs w-11 text-center px-1" value={r.gstRate} onValueChange={(v) => { const n = [...rows]; n[idx].gstRate = v; setRows(n); }} /></td>
                      <td className="py-2 px-1 text-right"><Button size="icon" variant="ghost" onClick={() => removeRow(idx)}><Trash2 className="h-3.5 w-3.5 text-danger" /></Button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="xl:hidden space-y-3">
            {rows.map((r, idx) => {
              const existing = findExistingMatch(r);
              const skipped = (rowActions[idx] || 'add') === 'skip';
              return (
                <div key={idx} className={`p-3 rounded-xl bg-surface-low border border-surface-border space-y-2 ${skipped ? 'opacity-50' : ''}`}>
                  <div className="flex items-center justify-between gap-2">
                    {existing ? (
                      <span className="text-[10.5px] font-bold text-amber-700 dark:text-amber-300">
                        Already Exists (Stock: {existing.current_stock})
                      </span>
                    ) : (
                      <span className="text-[10.5px] font-semibold text-electric-blue">New Item</span>
                    )}
                    <div className="inline-flex rounded-full border border-surface-border bg-surface-card p-0.5">
                      <button
                        type="button"
                        onClick={() => setRowActions((p) => ({ ...p, [idx]: 'add' }))}
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${!skipped ? 'bg-emerald-600 text-white' : 'text-ink-subtle'}`}
                      >
                        {existing ? 'Add Qty' : 'Add'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setRowActions((p) => ({ ...p, [idx]: 'skip' }))}
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${skipped ? 'bg-slate-600 text-white' : 'text-ink-subtle'}`}
                      >
                        Skip
                      </button>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Input className="h-9 text-xs flex-1" placeholder="Product Name" value={r.name} onChange={(e) => { const n = [...rows]; n[idx].name = e.target.value; setRows(n); }} />
                    <Button size="icon" variant="ghost" onClick={() => removeRow(idx)}><Trash2 className="h-4 w-4 text-danger" /></Button>
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    <NumericInput min={0} className="h-9 text-xs" placeholder="Qty" value={r.qty} onValueChange={(v) => { const n = [...rows]; n[idx].qty = v; setRows(n); }} />
                    <NumericInput min={0} className="h-9 text-xs" placeholder="Cost ₹" value={r.purchasePrice} onValueChange={(v) => { const n = [...rows]; n[idx].purchasePrice = v; setRows(n); }} />
                    <NumericInput min={0} className="h-9 text-xs" placeholder="Sell ₹" value={r.sellingPrice} onValueChange={(v) => { const n = [...rows]; n[idx].sellingPrice = v; setRows(n); }} />
                    <NumericInput min={0} className="h-9 text-xs" placeholder="MRP ₹" value={r.mrp} onValueChange={(v) => { const n = [...rows]; n[idx].mrp = v; setRows(n); }} />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-surface-border">
                    <span className="text-[11px] text-ink-subtle font-medium">Rate %:</span>
                    <div className="flex flex-wrap gap-1">
                      {BULK_PRESET_PERCENTS.map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => applyImportRowPercent(idx, pct)}
                          className="px-2.5 py-1 rounded-lg border border-electric-blue/35 text-electric-blue font-mono font-bold text-[11px] hover:bg-electric-blue/10"
                        >
                          +{pct}%
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Live Total Purchase, Selling Value & Expected Profit Summary */}
          <div className="rounded-2xl bg-surface-low border border-surface-border p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-[7px] bg-surface-card border border-surface-border p-3">
                <div className="text-[11px] font-medium text-ink-subtle">
                  Total Purchase Bill ({activeRows.length} item{activeRows.length === 1 ? '' : 's'})
                </div>
                <div className="font-mono font-semibold text-xl text-ink mt-1 tabular-nums">
                  ₹{estimatedTotal.toFixed(2)}
                </div>
                {estimatedGst > 0 && (
                  <div className="text-[10.5px] text-ink-subtle mt-0.5 font-mono">
                    Base ₹{estimatedSubtotal.toFixed(2)} + GST ₹{estimatedGst.toFixed(2)}
                  </div>
                )}
              </div>
              <div className="rounded-[7px] bg-surface-card border border-surface-border p-3">
                <div className="text-[11px] font-medium text-ink-subtle">
                  Total Selling Value (Est.)
                </div>
                <div className="font-mono font-semibold text-xl text-ink mt-1 tabular-nums">
                  ₹{estimatedSellTotal.toFixed(2)}
                </div>
                <div className="text-[10.5px] text-ink-subtle mt-0.5">
                  Sab selected items bikne par total revenue
                </div>
              </div>
            </div>
            <div
              className={`rounded-[7px] border px-4 py-3 flex flex-wrap items-center justify-between gap-2 ${
                estimatedProfit >= 0
                  ? 'bg-emerald-50 border-emerald-200 dark:bg-emerald-500/10 dark:border-emerald-500/30'
                  : 'bg-red-50 border-red-200 dark:bg-red-500/10 dark:border-red-500/30'
              }`}
            >
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                  Total Bill Profit (Expected)
                </div>
                <div className="text-[11px] text-ink-subtle">
                  Selling Value − Total Purchase Cost{estimatedGst > 0 ? ' (incl. GST)' : ''}
                </div>
              </div>
              <div className="text-right">
                <div className={`font-mono font-semibold text-2xl tabular-nums ${estimatedProfit >= 0 ? 'text-emerald-800 dark:text-emerald-300' : 'text-danger'}`}>
                  {estimatedProfit >= 0 ? '+' : ''}₹{estimatedProfit.toFixed(2)}
                </div>
                <div className={`text-[11px] font-mono font-medium ${estimatedProfit >= 0 ? 'text-emerald-800 dark:text-emerald-300' : 'text-danger'}`}>
                  Margin: {profitMarginPct.toFixed(1)}%
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <Button
              variant="emerald"
              size="lg"
              className="sm:col-span-8 w-full"
              disabled={busy || activeRows.length === 0}
              onClick={async () => {
                setBusy(true);
                try {
                  await savePurchaseAndInventory(activeRows);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <CheckCircle2 className="h-5 w-5" /> {busy ? 'Saving...' : `Save Purchase & Update Inventory (${activeRows.length})`}
            </Button>
            <Button
              variant="outline"
              size="lg"
              className="sm:col-span-4 w-full"
              disabled={busy || activeRows.length === 0}
              onClick={async () => {
                setBusy(true);
                try {
                  await saveInventoryOnly(activeRows, `${tab}_import`);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Inventory Only ({activeRows.length})
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
