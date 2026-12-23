'use client';

import React, { useRef, useState } from 'react';
import { CheckCircle2, Download, Image as ImageIcon, MessageCircle, Printer, WifiOff, X } from 'lucide-react';
import { InvoiceTemplate, type InvoiceTemplateFormat } from '@/components/invoice/InvoiceTemplate';
import { downloadElementAsPdf, downloadElementAsPng } from '@/lib/invoice-export';
import { buildWhatsAppLink, formatINR } from '@/lib/format';
import type { OfflineReceiptData } from '@/lib/offline-queue';
import { useApp } from '@/components/providers/AppProvider';
import { Badge, Button } from '@/components/ui/primitives';

/**
 * Full-screen printable receipt view for bills saved while offline.
 * Rendered outside <Modal> so window.print() captures the invoice cleanly (not a blank page!).
 */
export function OfflineReceiptOverlay({
  receipt,
  onClose,
}: {
  receipt: OfflineReceiptData;
  onClose: () => void;
}) {
  const { toast } = useApp();
  const sheetRef = useRef<HTMLDivElement>(null);
  const [format, setFormat] = useState<InvoiceTemplateFormat>('a4');
  const [exporting, setExporting] = useState(false);

  const sale = receipt.sale;
  const invNo = String(sale.invoice_number || 'OFFLINE-BILL');
  const waMsg = `Namaste ${sale.customer_name}, thank you for choosing PRINT HUB Barhi! Bill ${invNo} Total: ${formatINR(Number(sale.grand_total_paise || 0), true)}, Paid: ${formatINR(Number(sale.paid_paise || 0), true)}, Due: ${formatINR(Number(sale.due_paise || 0), true)}. Contact: +91 7250016902.`;

  const getCaptureElement = () =>
    (sheetRef.current?.querySelector('.print-only-area') as HTMLElement | null) || sheetRef.current;

  const getExportWidth = () =>
    format === 'thermal_58' ? 228 : format === 'thermal_80' ? 308 : format === 'a5' ? 590 : 840;

  const handlePhoto = async () => {
    const el = getCaptureElement();
    if (!el) return;
    setExporting(true);
    try {
      await downloadElementAsPng(el, `PRINT_HUB_${invNo}`, getExportWidth());
      toast({ title: 'Bill Photo (PNG) Saved!', description: 'Offline bill photo ready for WhatsApp.', tone: 'success' });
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
      await downloadElementAsPdf(el, `PRINT_HUB_${invNo}`, format);
      toast({ title: 'Bill PDF Saved!', description: 'Exact Ivory & CMYK PDF saved offline.', tone: 'success' });
    } catch {
      toast({ title: 'PDF export failed', description: 'Please retry once.', tone: 'error' });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-surface/95 backdrop-blur-sm overflow-y-auto print:static print:bg-white print:overflow-visible">
      {/* Toolbar (hidden during printing) */}
      <div className="no-print sticky top-0 z-10 bg-surface-card/95 backdrop-blur-md border-b border-surface-border px-4 py-3 shadow-sm">
        <div className="max-w-5xl mx-auto flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="h-9 w-9 rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
              <CheckCircle2 className="h-5 w-5" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-display font-bold text-sm text-ink">Bill Ready: {invNo}</span>
                <Badge tone="yellow">
                  <WifiOff className="h-3 w-3" /> Saved Offline · Auto-Sync Pending
                </Badge>
              </div>
              <div className="text-[11px] text-ink-subtle">
                Print, PDF &amp; Photo PNG abhi use karein — internet aate hi database me automatic sync ho jayega.
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-xl bg-surface-high p-1">
              {(['a4', 'a5', 'thermal_80', 'thermal_58'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFormat(f)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all ${
                    format === f ? 'bg-surface-card text-electric-blue shadow-sm' : 'text-ink-subtle'
                  }`}
                >
                  {f === 'thermal_80' ? '80mm' : f === 'thermal_58' ? '58mm' : f.toUpperCase()}
                </button>
              ))}
            </div>
            <Button variant="outline" size="sm" onClick={handlePhoto} disabled={exporting}>
              <ImageIcon className="h-3.5 w-3.5 text-magenta" /> PNG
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
            <Button variant="secondary" size="sm" onClick={onClose}>
              <X className="h-3.5 w-3.5" /> New Bill
            </Button>
          </div>
        </div>
      </div>

      {/* Printable Invoice Sheet */}
      <div ref={sheetRef} className="max-w-5xl mx-auto p-4 sm:p-6 overflow-x-auto print:p-0 print:max-w-none print:m-0">
        <InvoiceTemplate data={receipt} format={format} design="classic" />
      </div>
    </div>
  );
}
