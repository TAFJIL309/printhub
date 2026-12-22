'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Download, Image as ImageIcon, MessageCircle, Printer } from 'lucide-react';
import {
  INVOICE_DESIGNS,
  InvoiceTemplate,
  type InvoiceDesignKey,
  type InvoiceTemplateFormat,
} from '@/components/invoice/InvoiceTemplate';
import { downloadInvoicePdf, downloadInvoicePhotoPng } from '@/lib/invoice-export';
import { buildWhatsAppLink, formatINR } from '@/lib/format';
import { useApp } from '@/components/providers/AppProvider';
import { Button, Card, PageHeader } from '@/components/ui/primitives';

export default function InvoiceDetailPage() {
  const params = useParams<{ id: string }>();
  const { toast } = useApp();
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [format, setFormat] = useState<InvoiceTemplateFormat>('a4');
  const [design, setDesign] = useState<InvoiceDesignKey>('classic');
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    fetch(`/api/invoices/${params.id}`)
      .then((r) => r.json())
      .then((d) => {
        setData(d);
        const prefDesign = d.preferences?.defaultDesign as InvoiceDesignKey | undefined;
        if (prefDesign && INVOICE_DESIGNS.some((x) => x.key === prefDesign)) {
          setDesign(prefDesign);
        }
      });
  }, [params.id]);

  if (!data || !data.sale) {
    return <div className="py-12 text-center text-sm text-ink-subtle">Loading invoice...</div>;
  }

  const sale = data.sale as Record<string, unknown>;
  const designMeta = INVOICE_DESIGNS.find((d) => d.key === design) || INVOICE_DESIGNS[0];
  const waMsg = `Namaste ${sale.customer_name}, thank you for choosing PRINT HUB Barhi! Invoice ${sale.invoice_number} Total: ${formatINR(Number(sale.grand_total_paise), true)}, Paid: ${formatINR(Number(sale.paid_paise), true)}, Due: ${formatINR(Number(sale.due_paise), true)}. Contact: +91 7250016902.`;

  const exportPayload = data as {
    sale: Record<string, unknown>;
    items: Array<Record<string, unknown>>;
    business?: Record<string, unknown>;
    bank?: Record<string, unknown>;
    upi?: Record<string, unknown>;
    preferences?: Record<string, unknown>;
  };

  const handlePhoto = async () => {
    setExporting(true);
    try {
      await downloadInvoicePhotoPng(exportPayload, designMeta.name);
      toast({ title: 'Bill Photo (PNG) Saved!', description: 'Ready to send directly on WhatsApp.', tone: 'success' });
    } finally {
      setExporting(false);
    }
  };

  const handlePdf = async () => {
    setExporting(true);
    try {
      await downloadInvoicePdf(exportPayload, designMeta.name);
      toast({ title: 'Bill PDF Downloaded!', description: 'Crisp black PRINT HUB print-ready A4 PDF.', tone: 'success' });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="no-print space-y-3">
        <PageHeader
          title={`Invoice ${sale.invoice_number}`}
          subtitle="5 print-ready bill designs with crisp black PRINT HUB logo, Photo PNG & PDF download"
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
              <a href={buildWhatsAppLink(String(sale.customer_mobile || ''), waMsg)} target="_blank" rel="noreferrer">
                <Button variant="emerald" size="sm"><MessageCircle className="h-3.5 w-3.5" /> WhatsApp</Button>
              </a>
              <Button size="sm" onClick={() => window.print()}>
                <Printer className="h-3.5 w-3.5" /> Print
              </Button>
            </>
          }
        />

        {/* 5 Bill Design Switcher + Paper Size */}
        <Card className="p-3.5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span className="text-xs font-bold text-ink">Choose Bill Design (5 Styles)</span>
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
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
            {INVOICE_DESIGNS.map((d) => (
              <button
                key={d.key}
                onClick={() => {
                  setDesign(d.key);
                  if (format === 'thermal_58' || format === 'thermal_80') setFormat('a4');
                }}
                className={`text-left p-2.5 rounded-xl border transition-all ${
                  design === d.key
                    ? 'border-electric-blue bg-blue-500/10 ring-1 ring-electric-blue/30'
                    : 'border-surface-border bg-surface-low hover:bg-surface-high'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-bold text-ink truncate">{d.name}</span>
                </div>
                <div className="text-[10px] text-ink-subtle line-clamp-1 mt-0.5">{d.desc}</div>
              </button>
            ))}
          </div>
        </Card>
      </div>

      {/* Scroll-safe preview container for mobile */}
      <div className="overflow-x-auto pb-4">
        <InvoiceTemplate data={exportPayload} format={format} design={design} />
      </div>
    </div>
  );
}
