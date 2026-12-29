'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, Download, Eye, Image as ImageIcon, MessageCircle, Printer } from 'lucide-react';
import { PrintHubLogo } from '@/components/brand/PrintHubLogo';
import { PrintPreviewModal } from '@/components/invoice/PrintPreviewModal';
import { printElementCleanly } from '@/lib/bill-print';
import { BRAND } from '@/lib/constants';
import { amountInIndianWords, formatDateIST, formatINR } from '@/lib/format';
import { downloadElementAsPdf, downloadElementAsPng, renderElementToPdfBlob } from '@/lib/invoice-export';
import { sharePdfOnWhatsApp } from '@/lib/whatsapp-share';
import { useApp } from '@/components/providers/AppProvider';
import { Button, PageHeader } from '@/components/ui/primitives';

export default function QuotationPrintPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { toast } = useApp();
  const [quote, setQuote] = useState<Record<string, unknown> | null>(null);
  const [biz, setBiz] = useState<Record<string, unknown> | null>(null);
  const [format, setFormat] = useState<'a4' | 'a5'>('a4');
  const [notFound, setNotFound] = useState(false);
  const [converting, setConverting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const printedRef = useRef(false);
  const sheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch(`/api/quotations?id=${encodeURIComponent(params.id)}`, { cache: 'no-store' })
      .then(async (r) => {
        if (!r.ok) {
          setNotFound(true);
          return;
        }
        const d = await r.json();
        setQuote(d.quotation || null);
        setBiz(d.business || null);
      })
      .catch(() => setNotFound(true));
  }, [params.id]);

  // Auto-open print dialog once loaded when opened via ?print=1
  useEffect(() => {
    if (!quote || printedRef.current) return;
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('print') === '1') {
      printedRef.current = true;
      const timer = setTimeout(() => {
        void printElementCleanly(sheetRef.current, {
          title: `Quotation ${String(quote.quote_number || '')}`,
          format,
        });
      }, 350);
      return () => clearTimeout(timer);
    }
  }, [quote, format]);

  if (notFound) {
    return (
      <div className="py-12 text-center space-y-3">
        <p className="text-sm text-ink-subtle">Quotation not found.</p>
        <Link href="/quotations"><Button variant="outline" size="sm"><ArrowLeft className="h-3.5 w-3.5" /> Back to Quotations</Button></Link>
      </div>
    );
  }

  if (!quote) {
    return <div className="py-12 text-center text-sm text-ink-subtle">Loading quotation...</div>;
  }

  const items = (quote.items as Array<Record<string, unknown>>) || [];
  const shopName = String(biz?.name || BRAND.name);
  const shopTagline = String(biz?.tagline || BRAND.tagline);
  const shopMobile = String(biz?.mobile || BRAND.mobile);
  const shopEmail = String(biz?.email || BRAND.email);
  const shopAddress = String(biz?.address || BRAND.address);
  const shopGstin = biz?.gstin ? String(biz.gstin) : '';

  const subtotalPaise = Number(quote.subtotal_paise || 0);
  const discountPaise = Number(quote.discount_paise || 0);
  const taxPaise = Number(quote.tax_paise || 0);
  const grandTotalPaise = Number(quote.grand_total_paise || 0);
  const isConverted = String(quote.status || '').startsWith('converted');

  const waLines = items
    .map((it, i) => `${i + 1}. ${String(it.item_name)} (${Number(it.qty)} × ₹${Number(it.unit_price_paise || 0) / 100} = ${formatINR(Number(it.line_total_paise || 0), true)})`)
    .join('\n');
  const waMsg = `Namaste ${String(quote.customer_name)},\nQuotation ${String(quote.quote_number)} from ${shopName}:\n${waLines}\nEstimated Total: ${formatINR(grandTotalPaise, true)}\nValid till: ${formatDateIST(String(quote.valid_until || quote.quote_date))}\nContact: ${shopMobile}`;

  const handlePdf = async () => {
    if (!sheetRef.current) return;
    setExporting(true);
    try {
      await downloadElementAsPdf(
        sheetRef.current,
        `PRINT_HUB_QUOTATION_${String(quote.quote_number)}.pdf`,
        format
      );
      toast({ title: `Quotation PDF saved (${format.toUpperCase()})!`, description: 'Exact preview layout with crisp black PRINT HUB logo & ₹ symbol.', tone: 'success' });
    } catch {
      toast({ title: 'Could not generate PDF. Try Print → Save as PDF.', tone: 'error' });
    } finally {
      setExporting(false);
    }
  };

  const handlePhoto = async () => {
    if (!sheetRef.current) return;
    setExporting(true);
    try {
      await downloadElementAsPng(
        sheetRef.current,
        `PRINT_HUB_QUOTATION_${String(quote.quote_number)}.png`,
        format === 'a5' ? 560 : 794
      );
      toast({ title: 'Quotation Photo (PNG) saved!', description: 'Ready to send directly on WhatsApp.', tone: 'success' });
    } catch {
      toast({ title: 'Could not export image.', tone: 'error' });
    } finally {
      setExporting(false);
    }
  };

  const handleWhatsAppPdf = async () => {
    if (!sheetRef.current) return;
    setExporting(true);
    try {
      const pdfBlob = await renderElementToPdfBlob(sheetRef.current, format);
      const res = await sharePdfOnWhatsApp({
        pdfBlob,
        filename: `PRINT_HUB_QUOTATION_${String(quote.quote_number)}.pdf`,
        phone: String(quote.customer_mobile || ''),
        message: waMsg,
        title: `Quotation ${String(quote.quote_number)}`,
      });
      if (res.mode === 'shared') {
        toast({ title: 'Quotation PDF Ready!', description: 'WhatsApp select karke bhej dein.', tone: 'success' });
      } else if (res.mode === 'downloaded_and_opened') {
        toast({
          title: 'PDF Downloaded + WhatsApp Opened!',
          description: 'WhatsApp me Attach (paperclip) → Document se downloaded PDF bhej dein.',
          tone: 'success',
        });
      }
    } catch {
      toast({ title: 'Could not share quotation PDF.', tone: 'error' });
    } finally {
      setExporting(false);
    }
  };

  const handleConvert = async () => {
    setConverting(true);
    try {
      const res = await fetch('/api/quotations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'convert', quotationId: String(quote.id) }),
      });
      const d = await res.json();
      if (!res.ok) return toast({ title: d.error, tone: 'error' });
      toast({ title: `Converted to Invoice ${d.invoiceNumber}!`, tone: 'success' });
      router.push(`/invoices/${d.saleId}`);
    } finally {
      setConverting(false);
    }
  };

  const renderQuotationSheet = (withRef: boolean) => (
    <div
      ref={withRef ? sheetRef : undefined}
      className={`${withRef ? 'print-only-area ' : ''}mx-auto bg-white text-slate-900 border border-slate-300 rounded-2xl shadow-card overflow-hidden ${
        format === 'a5' ? 'max-w-[148mm] text-xs' : 'max-w-[210mm] text-sm'
      }`}
    >
      <div className="h-1.5 bg-gradient-to-r from-[#06B6D4] via-[#EC4899] to-[#FACC15]" />
      <div className={format === 'a5' ? 'p-5 space-y-4' : 'p-7 sm:p-9 space-y-6'}>
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b-2 border-slate-900 pb-4">
          <div className="space-y-1.5 min-w-0">
            <PrintHubLogo forceBlack showSubline />
            {shopTagline && shopTagline.toLowerCase() !== 'all types of printing solutions' && (
              <div className="text-[11px] text-slate-600">{shopTagline}</div>
            )}
            <div className="text-[11px] text-slate-700 leading-snug max-w-sm pt-0.5">
              {shopAddress}
            </div>
            <div className="text-[11px] font-medium text-slate-800">
              Mob: {shopMobile} · {shopEmail}
              {shopGstin ? ` · GSTIN: ${shopGstin}` : ''}
            </div>
          </div>
          <div className="text-right space-y-1.5 shrink-0 flex flex-col items-end">
            <div
              className="bg-slate-900 text-white font-bold uppercase text-[11px] tracking-wider inline-flex items-center justify-center rounded-md whitespace-nowrap"
              style={{ padding: '6px 14px', lineHeight: '1.2' }}
            >
              <span data-pdf-text-fix="1">QUOTATION / ESTIMATE</span>
            </div>
            <div className="font-mono font-extrabold text-lg leading-tight text-slate-900 pt-0.5">
              {String(quote.quote_number)}
            </div>
            <div className="text-xs leading-snug text-slate-600">
              Date: <strong className="text-slate-900">{formatDateIST(String(quote.quote_date))}</strong>
            </div>
            {Boolean(quote.valid_until) && (
              <div className="text-xs leading-snug text-slate-600">
                Valid Till: <strong className="text-slate-900">{formatDateIST(String(quote.valid_until))}</strong>
              </div>
            )}
          </div>
        </div>

        {/* Customer Block */}
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Quotation For</div>
            <div className="font-bold text-slate-900 text-base">{String(quote.customer_name)}</div>
            {Boolean(quote.customer_address) && (
              <div className="text-xs text-slate-600">{String(quote.customer_address)}</div>
            )}
          </div>
          <div className="sm:text-right text-xs text-slate-700 space-y-0.5">
            {Boolean(quote.customer_mobile) && (
              <div>Mobile: <strong className="font-mono">{String(quote.customer_mobile)}</strong></div>
            )}
            {Boolean(quote.customer_gstin) && (
              <div>GSTIN: <strong className="font-mono">{String(quote.customer_gstin)}</strong></div>
            )}
          </div>
        </div>

        {/* Line Items Table */}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className="bg-slate-900 text-white text-[11px] uppercase tracking-wider">
                <th className="py-2 px-3 text-left w-10">#</th>
                <th className="py-2 px-3 text-left">Item / Printing Service</th>
                <th className="py-2 px-3 text-right whitespace-nowrap">Qty / Sq.ft</th>
                <th className="py-2 px-3 text-right whitespace-nowrap">Rate (₹)</th>
                {taxPaise > 0 && <th className="py-2 px-3 text-right whitespace-nowrap">GST %</th>}
                <th className="py-2 px-3 text-right whitespace-nowrap">Amount (₹)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 border border-slate-200">
              {items.map((it, idx) => {
                const hasDim = Number(it.width_ft || 0) > 0 && Number(it.height_ft || 0) > 0;
                return (
                  <tr key={String(it.id || idx)} className="text-xs">
                    <td className="py-2.5 px-3 text-slate-500 font-mono">{idx + 1}</td>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-slate-900">{String(it.item_name)}</div>
                      {hasDim && (
                        <div className="text-[10.5px] text-slate-500 font-mono">
                          Size: {Number(it.width_ft)} × {Number(it.height_ft)} ft
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap">
                      {Number(it.qty)}{hasDim ? ' sq.ft' : ''}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap">
                      {(Number(it.unit_price_paise || 0) / 100).toFixed(2)}
                    </td>
                    {taxPaise > 0 && (
                      <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap">
                        {Number(it.tax_rate || 0)}%
                      </td>
                    )}
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                      {(Number(it.line_total_paise || 0) / 100).toFixed(2)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Totals & Amount in Words */}
        <div className="flex flex-col sm:flex-row justify-between gap-4 pt-1">
          <div className="sm:max-w-xs space-y-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Amount in Words</div>
            <div className="text-xs font-semibold text-slate-800 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
              {amountInIndianWords(grandTotalPaise)}
            </div>
          </div>
          <div className="w-full sm:w-64 space-y-1.5 text-xs tabular-nums">
            <div className="flex justify-between text-slate-600">
              <span>Subtotal</span>
              <span className="font-mono font-semibold text-slate-900">{formatINR(subtotalPaise, true)}</span>
            </div>
            {discountPaise > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Discount</span>
                <span className="font-mono font-semibold">− {formatINR(discountPaise, true)}</span>
              </div>
            )}
            {taxPaise > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>GST Tax</span>
                <span className="font-mono font-semibold text-slate-900">{formatINR(taxPaise, true)}</span>
              </div>
            )}
            <div className="flex justify-between items-center pt-2 border-t-2 border-slate-900 text-base font-extrabold text-slate-900">
              <span>Estimated Total</span>
              <span className="font-mono">{formatINR(grandTotalPaise, true)}</span>
            </div>
          </div>
        </div>

        {/* Terms & Signature */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-4 border-t border-slate-300 text-xs">
          <div className="space-y-1">
            <div className="font-bold uppercase tracking-wider text-[10px] text-slate-500">Terms &amp; Conditions</div>
            <p className="text-slate-700 whitespace-pre-line leading-relaxed">
              {String(quote.terms || '1. Valid for 15 days from quotation date.\n2. 50% advance required before printing.\n3. Final bill may vary if dimensions or material change.')}
            </p>
          </div>
          <div className="flex flex-col justify-end sm:items-end pt-2">
            <div className="relative h-[56px] w-48 flex items-center justify-center">
              <img
                src="/images/printhub-stamp.png"
                alt="PRINT HUB Stamp"
                className="h-[52px] w-[52px] object-contain opacity-90 -rotate-6 select-none pointer-events-none shrink-0"
              />
              <img
                src={String(biz?.signature_url || '/images/authorized-signature.png')}
                alt="Authorized Signature"
                className="h-[44px] w-auto max-w-[140px] object-contain relative z-10 -ml-3 select-none pointer-events-none"
              />
            </div>
            <div className="border-t border-slate-900 w-48 text-center pt-1.5 font-bold text-slate-900">
              For {shopName}
            </div>
            <div className="text-[10px] text-slate-500 w-48 text-center">Authorized Signatory</div>
          </div>
        </div>

        <div className="text-center text-[10.5px] text-slate-500 pt-2 border-t border-slate-200">
          This is an estimate/quotation and not a tax invoice. No stock is deducted until converted to a bill.
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Screen-only toolbar */}
      <div className="no-print space-y-3">
        <PageHeader
          title={`Quotation ${String(quote.quote_number)}`}
          subtitle="Print-ready estimate with crisp solid black PRINT HUB branding"
          actions={
            <>
              <Link href="/quotations">
                <Button variant="outline" size="sm"><ArrowLeft className="h-3.5 w-3.5" /> Back</Button>
              </Link>
              <div className="inline-flex rounded-xl border border-surface-border bg-surface-card p-0.5">
                {(['a4', 'a5'] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setFormat(sz)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold uppercase transition-colors ${
                      format === sz ? 'bg-electric-blue text-white' : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {sz}
                  </button>
                ))}
              </div>
              <Button variant="outline" size="sm" onClick={handlePhoto} disabled={exporting}>
                <ImageIcon className="h-3.5 w-3.5 text-magenta" /> {exporting ? 'Saving...' : 'Photo'}
              </Button>
              <Button variant="outline" size="sm" onClick={handlePdf} disabled={exporting}>
                <Download className="h-3.5 w-3.5 text-electric-blue" /> {exporting ? 'Saving...' : 'PDF'}
              </Button>
              <Button variant="outline" size="sm" onClick={handleWhatsAppPdf} disabled={exporting}>
                <MessageCircle className="h-3.5 w-3.5 text-emerald-green" /> {exporting ? 'Preparing...' : 'WhatsApp + PDF'}
              </Button>
              {!isConverted && (
                <Button variant="emerald" size="sm" onClick={handleConvert} disabled={converting}>
                  {converting ? 'Converting...' : 'Convert to Bill'} <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => setPreviewOpen(true)}>
                <Eye className="h-3.5 w-3.5" /> Print Preview
              </Button>
              <Button
                size="sm"
                onClick={() =>
                  void printElementCleanly(sheetRef.current, {
                    title: `Quotation ${String(quote.quote_number)}`,
                    format,
                  })
                }
              >
                <Printer className="h-4 w-4" /> Print Quotation
              </Button>
            </>
          }
        />
      </div>

      {/* Printable Quotation Sheet */}
      <div className="rounded-2xl bg-slate-100 dark:bg-slate-200/95 p-3 sm:p-6 print:bg-white print:p-0 print:rounded-none">
        {renderQuotationSheet(true)}
      </div>

      <PrintPreviewModal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title={`Print Preview — Quotation ${String(quote.quote_number)}`}
        format={format}
        availableFormats={['a4', 'a5']}
        onFormatChange={(next) => {
          if (next === 'a4' || next === 'a5') setFormat(next);
        }}
        onPrint={() =>
          void printElementCleanly(sheetRef.current, {
            title: `Quotation ${String(quote.quote_number)}`,
            format,
          })
        }
      >
        {renderQuotationSheet(false)}
      </PrintPreviewModal>
    </div>
  );
}
