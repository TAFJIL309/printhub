'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Download, Image as ImageIcon, MessageCircle, Printer } from 'lucide-react';
import {
  InvoiceTemplate,
  type InvoiceTemplateFormat,
} from '@/components/invoice/InvoiceTemplate';
import { downloadElementAsPdf, downloadElementAsPng, renderElementToPdfBlob } from '@/lib/invoice-export';
import { formatINR } from '@/lib/format';
import { sharePdfOnWhatsApp } from '@/lib/whatsapp-share';
import { useApp } from '@/components/providers/AppProvider';
import { Button, Card, PageHeader } from '@/components/ui/primitives';

export default function InvoiceDetailPage() {
  const params = useParams<{ id: string }>();
  const { toast } = useApp();
  const sheetRef = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [format, setFormat] = useState<InvoiceTemplateFormat>('a4');
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    fetch(`/api/invoices/${params.id}`)
      .then((r) => r.json())
      .then((d) => {
        setData(d);
      });
  }, [params.id]);

  if (!data || !data.sale) {
    return <div className="py-12 text-center text-sm text-ink-subtle">Loading invoice...</div>;
  }

  const sale = data.sale as Record<string, unknown>;
  const waMsg = `Namaste ${sale.customer_name}, thank you for choosing PRINT HUB Barhi! Invoice ${sale.invoice_number} Total: ${formatINR(Number(sale.grand_total_paise), true)}, Paid: ${formatINR(Number(sale.paid_paise), true)}, Due: ${formatINR(Number(sale.due_paise), true)}. Contact: +91 7250016902.`;

  const exportPayload = data as {
    sale: Record<string, unknown>;
    items: Array<Record<string, unknown>>;
    business?: Record<string, unknown>;
    bank?: Record<string, unknown>;
    upi?: Record<string, unknown>;
    preferences?: Record<string, unknown>;
  };

  const getCaptureElement = () =>
    (sheetRef.current?.querySelector('.print-only-area') as HTMLElement | null) || sheetRef.current;

  const getExportWidth = () =>
    format === 'thermal_58' ? 228 : format === 'thermal_80' ? 308 : format === 'a5' ? 590 : 840;

  const handlePhoto = async () => {
    const el = getCaptureElement();
    if (!el) return;
    setExporting(true);
    try {
      await downloadElementAsPng(el, `PRINT_HUB_${String(sale.invoice_number)}`, getExportWidth());
      toast({ title: 'Bill Photo (PNG) Saved!', description: 'Screen jaisa exact Ivory & CMYK photo saved.', tone: 'success' });
    } catch {
      toast({ title: 'Photo export failed', description: 'Please retry once.', tone: 'error' });
    } finally {
      setExporting(false);
    }
  };

  const handlePdf = async () => {
    const el = getCaptureElement();
    if (!el) return;
    setExporting(true);
    try {
      await downloadElementAsPdf(el, `PRINT_HUB_${String(sale.invoice_number)}`, format);
      toast({ title: 'Bill PDF Downloaded!', description: 'Bilkul screen jaisa exact Ivory & CMYK PDF.', tone: 'success' });
    } catch {
      toast({ title: 'PDF export failed', description: 'Please retry once.', tone: 'error' });
    } finally {
      setExporting(false);
    }
  };

  const handleWhatsAppPdf = async () => {
    const el = getCaptureElement();
    if (!el) return;
    setExporting(true);
    try {
      const pdfBlob = await renderElementToPdfBlob(el, format);
      const res = await sharePdfOnWhatsApp({
        pdfBlob,
        filename: `PRINT_HUB_${String(sale.invoice_number)}.pdf`,
        phone: String(sale.customer_mobile || ''),
        message: waMsg,
        title: `Invoice ${String(sale.invoice_number)}`,
      });
      if (res.mode === 'shared') {
        toast({ title: 'Invoice PDF Ready to Send!', description: 'WhatsApp select karke bhej dein.', tone: 'success' });
      } else if (res.mode === 'downloaded_and_opened') {
        toast({
          title: 'PDF Downloaded + WhatsApp Opened!',
          description: 'WhatsApp chat me Attach (paperclip) → Document se downloaded PDF bhej dein.',
          tone: 'success',
        });
      }
    } catch {
      toast({ title: 'WhatsApp PDF share failed', description: 'Please retry once.', tone: 'error' });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="no-print space-y-3">
        <PageHeader
          title={`Invoice ${sale.invoice_number}`}
          subtitle="Classic Corporate invoice in White Ivory & CMYK — Photo PNG, PDF & WhatsApp ready"
          actions={
            <>
              <Link href="/invoices">
                <Button variant="outline" size="sm"><ArrowLeft className="h-3.5 w-3.5" /> Back</Button>
              </Link>
              <Button variant="outline" size="sm" onClick={handlePhoto} disabled={exporting}>
                <ImageIcon className="h-3.5 w-3.5 text-magenta" /> Photo (PNG)
              </Button>
              <Button variant="outline" size="sm" onClick={handlePdf} disabled={exporting}>
                <Download className="h-3.5 w-3.5 text-electric-blue" /> PDF
              </Button>
              <Button variant="emerald" size="sm" onClick={handleWhatsAppPdf} disabled={exporting}>
                <MessageCircle className="h-3.5 w-3.5" /> {exporting ? 'Preparing...' : 'WhatsApp + PDF'}
              </Button>
              <Button size="sm" onClick={() => window.print()}>
                <Printer className="h-3.5 w-3.5" /> Print
              </Button>
            </>
          }
        />

        {/* Compact Paper Size Selector */}
        <Card className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-ink">
            <span className="inline-flex items-center gap-0.5">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: '#06B6D4' }} />
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: '#EC4899' }} />
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: '#EAB308' }} />
              <span className="h-2 w-2 rounded-full bg-deep-navy dark:bg-slate-200" />
            </span>
            Classic Corporate · White Ivory &amp; CMYK
          </div>
          <div className="flex rounded-xl bg-surface-high p-1 w-fit">
            {(['a4', 'a5', 'thermal_80', 'thermal_58'] as const).map((f) => (
              <button
                key={f}
                onClick={() => setFormat(f)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all ${format === f ? 'bg-surface-card text-electric-blue shadow-sm' : 'text-ink-subtle'}`}
              >
                {f === 'thermal_80' ? '80mm' : f === 'thermal_58' ? '58mm' : f.toUpperCase()}
              </button>
            ))}
          </div>
        </Card>
      </div>

      {/* Scroll-safe preview container for mobile */}
      <div ref={sheetRef} className="overflow-x-auto pb-4">
        <InvoiceTemplate data={exportPayload} format={format} design="classic" />
      </div>
    </div>
  );
}
