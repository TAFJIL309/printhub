'use client';

import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { BRAND } from './constants';
import { amountInIndianWords, buildWhatsAppLink, formatDateIST, formatDateTimeIST } from './format';
import { formatPrintOrderItemDims, parseOrderItemsFromRecord } from './print-order-items';

export type WhatsAppShareResult =
  | { mode: 'shared' }
  | { mode: 'downloaded_and_opened' }
  | { mode: 'cancelled' };

function ensurePdfName(filename: string): string {
  const cleaned = filename.replace(/[^a-zA-Z0-9._-]+/g, '_');
  return cleaned.toLowerCase().endsWith('.pdf') ? cleaned : `${cleaned}.pdf`;
}

function pdfRupees(paise: number | null | undefined): string {
  const val = Number(paise || 0) / 100;
  return `Rs. ${val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Shares a generated PDF directly alongside a WhatsApp message (0 MB cloud storage):
 *  - Mobile / Android APK / Web Share Level 2 browsers: opens native share sheet with the PDF attached.
 *  - Desktop / Windows EXE fallback: auto-downloads the PDF + opens wa.me chat with pre-filled message.
 */
export async function sharePdfOnWhatsApp(params: {
  pdfBlob: Blob;
  filename: string;
  phone?: string | null;
  message: string;
  title?: string;
}): Promise<WhatsAppShareResult> {
  const safeName = ensurePdfName(params.filename);
  const file = new File([params.pdfBlob], safeName, { type: 'application/pdf' });

  // Try native file share (attaches PDF directly into WhatsApp on Android / iOS / supported browsers)
  try {
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [file] })
    ) {
      await navigator.share({
        title: params.title || safeName,
        text: params.message,
        files: [file],
      });
      return { mode: 'shared' };
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { mode: 'cancelled' };
    }
    // Fall through to download + wa.me on desktop/unsupported webviews
  }

  // Fallback for Desktop Chrome / Windows EXE (wa.me protocol cannot attach local files directly)
  triggerBlobDownload(params.pdfBlob, safeName);
  const waUrl = buildWhatsAppLink(params.phone, params.message);
  window.open(waUrl, '_blank', 'noopener,noreferrer');
  return { mode: 'downloaded_and_opened' };
}

function drawPrintHubHeader(
  doc: jsPDF,
  docLabel: string,
  docNo: string,
  dateLine: string,
  biz?: Record<string, unknown> | null
) {
  const pageW = doc.internal.pageSize.getWidth();
  const seg = pageW / 4;

  // CMYK hairline registration top stripe
  doc.setFillColor(6, 182, 212); doc.rect(0, 0, seg, 5, 'F');
  doc.setFillColor(236, 72, 153); doc.rect(seg, 0, seg, 5, 'F');
  doc.setFillColor(234, 179, 8); doc.rect(seg * 2, 0, seg, 5, 'F');
  doc.setFillColor(24, 24, 27); doc.rect(seg * 3, 0, seg, 5, 'F');

  doc.setFillColor(249, 248, 245);
  doc.rect(0, 5, pageW, 92, 'F');
  doc.setDrawColor(221, 218, 210);
  doc.line(0, 97, pageW, 97);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(24, 24, 27);
  doc.text(String(biz?.name || BRAND.name), 36, 36);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(82, 82, 91);
  doc.text(String(biz?.tagline || BRAND.tagline), 36, 51);
  doc.text(String(biz?.address || BRAND.address), 36, 65, { maxWidth: 290 });
  doc.text(`Mob: ${String(biz?.mobile || BRAND.mobile)}`, 36, 84);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(29, 78, 216);
  doc.text(docLabel.toUpperCase(), pageW - 36, 36, { align: 'right' });

  doc.setFontSize(14);
  doc.setTextColor(24, 24, 27);
  doc.text(docNo, pageW - 36, 56, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(82, 82, 91);
  doc.text(dateLine, pageW - 36, 74, { align: 'right' });
}

export function buildQuotationPdfBlob(
  quote: Record<string, unknown>,
  biz?: Record<string, unknown> | null
): Blob {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const items = (quote.items as Array<Record<string, unknown>>) || [];

  drawPrintHubHeader(
    doc,
    'Quotation / Estimate',
    String(quote.quote_number || ''),
    `Date: ${formatDateIST(String(quote.quote_date || ''))}${quote.valid_until ? `  |  Valid: ${formatDateIST(String(quote.valid_until))}` : ''}`,
    biz
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(113, 113, 122);
  doc.text('QUOTATION FOR', 36, 120);
  doc.setFontSize(12);
  doc.setTextColor(24, 24, 27);
  doc.text(String(quote.customer_name || 'Customer'), 36, 136);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(82, 82, 91);
  const custMeta = [quote.customer_mobile ? `Mob: ${quote.customer_mobile}` : '', quote.customer_address || ''].filter(Boolean).join('  |  ');
  if (custMeta) doc.text(custMeta, 36, 150, { maxWidth: pageW - 72 });

  autoTable(doc, {
    startY: 168,
    margin: { left: 36, right: 36 },
    head: [['#', 'Item / Service', 'Size / Qty', 'Rate', 'Amount']],
    body: items.length > 0
      ? items.map((it, idx) => [
          idx + 1,
          String(it.item_name || ''),
          it.width_ft && it.height_ft ? `${it.width_ft}x${it.height_ft} ft (${it.qty})` : String(it.qty || 1),
          pdfRupees(Number(it.unit_price_paise || 0)),
          pdfRupees(Number(it.line_total_paise || 0)),
        ])
      : [['—', 'Estimated order total', '1', pdfRupees(Number(quote.grand_total_paise || 0)), pdfRupees(Number(quote.grand_total_paise || 0))]],
    styles: { fontSize: 9, cellPadding: 6, textColor: [24, 24, 27], lineColor: [221, 218, 210], lineWidth: 0.5 },
    headStyles: { fillColor: [24, 24, 27], textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [249, 248, 245] },
    columnStyles: { 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right', fontStyle: 'bold' } },
  });

  const y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || 280) + 22;
  const totalPaise = Number(quote.grand_total_paise || 0);
  const tx = pageW - 210;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(24, 24, 27);
  doc.text('ESTIMATED TOTAL:', tx, y);
  doc.text(pdfRupees(totalPaise), pageW - 36, y, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(82, 82, 91);
  doc.text(amountInIndianWords(totalPaise), 36, y, { maxWidth: 300 });
  if (quote.terms) {
    doc.text(`Terms: ${String(quote.terms).replace(/\n/g, ' ')}`, 36, y + 36, { maxWidth: pageW - 72 });
  }

  return doc.output('blob');
}

export function buildOrderPdfBlob(
  order: Record<string, unknown>,
  biz?: Record<string, unknown> | null
): Blob {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a5' });
  const pageW = doc.internal.pageSize.getWidth();

  drawPrintHubHeader(
    doc,
    'Print Order Slip',
    String(order.order_number || ''),
    `Status: ${String(order.status || '').replace(/_/g, ' ').toUpperCase()}`,
    biz
  );

  const orderItems = parseOrderItemsFromRecord(order);
  const itemsSummary = orderItems.length > 1
    ? orderItems
        .map(
          (it, idx) =>
            `${idx + 1}. ${it.serviceType} (${it.dimensions || formatPrintOrderItemDims(it)}) x${it.qty} = Rs. ${Number(it.lineTotalRupees || 0).toFixed(2)}`
        )
        .join('\n')
    : `${String(order.service_type || '')} (${String(order.dimensions || 'Standard')}) | Qty: ${String(order.qty || 1)}`;

  autoTable(doc, {
    startY: 118,
    margin: { left: 28, right: 28 },
    theme: 'grid',
    head: [['Detail', 'Value']],
    body: [
      ['Customer', `${String(order.customer_name || '')}${order.customer_mobile ? ` (${order.customer_mobile})` : ''}`],
      [orderItems.length > 1 ? `Items (${orderItems.length})` : 'Service / Job', itemsSummary],
      ['Material', String(order.material || '-')],
      ['Delivery Date', `${formatDateIST(String(order.delivery_date || ''))} ${String(order.delivery_time || '')}`.trim()],
      ['Total Amount', pdfRupees(Number(order.order_amount_paise || 0))],
      ['Advance Paid', pdfRupees(Number(order.advance_paise || 0))],
      ['Balance Due', pdfRupees(Number(order.remaining_paise || 0))],
      ['Notes', String(order.instructions || '-')],
    ],
    styles: { fontSize: 9, cellPadding: 6, textColor: [24, 24, 27], lineColor: [221, 218, 210] },
    headStyles: { fillColor: [24, 24, 27], textColor: 255 },
    columnStyles: { 0: { cellWidth: 110, fontStyle: 'bold' } },
  });

  doc.setFontSize(8.5);
  doc.setTextColor(113, 113, 122);
  doc.text(`Thank you for choosing ${String(biz?.name || BRAND.name)}!`, pageW / 2, doc.internal.pageSize.getHeight() - 22, { align: 'center' });

  return doc.output('blob');
}

export function buildStatementPdfBlob(
  customer: Record<string, unknown>,
  ledger: Array<Record<string, unknown>>,
  biz?: Record<string, unknown> | null
): Blob {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();

  drawPrintHubHeader(
    doc,
    'Account Statement',
    String(customer.customer_code || ''),
    `Generated: ${formatDateIST(new Date())}`,
    biz
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(24, 24, 27);
  doc.text(String(customer.name || 'Customer'), 36, 124);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(82, 82, 91);
  if (customer.mobile) doc.text(`Mobile: ${String(customer.mobile)}`, 36, 139);
  if (customer.address) doc.text(String(customer.address), 36, 152, { maxWidth: 320 });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  const duePaise = Number(customer.outstanding_paise || 0);
  doc.setTextColor(duePaise > 0 ? 185 : 4, duePaise > 0 ? 28 : 120, duePaise > 0 ? 28 : 87);
  doc.text(`Balance Due: ${pdfRupees(duePaise)}`, pageW - 36, 134, { align: 'right' });

  autoTable(doc, {
    startY: 168,
    margin: { left: 36, right: 36 },
    head: [['Date', 'Type', 'Description', 'Debit', 'Credit', 'Balance']],
    body: ledger.length > 0
      ? ledger.map((l) => [
          formatDateTimeIST(String(l.entry_date || '')),
          String(l.entry_type || '').toUpperCase(),
          String(l.description || ''),
          Number(l.debit_paise || 0) > 0 ? pdfRupees(Number(l.debit_paise)) : '-',
          Number(l.credit_paise || 0) > 0 ? pdfRupees(Number(l.credit_paise)) : '-',
          pdfRupees(Number(l.balance_after_paise || 0)),
        ])
      : [['—', 'BALANCE', 'Current Pending Balance', duePaise > 0 ? pdfRupees(duePaise) : '-', '-', pdfRupees(duePaise)]],
    styles: { fontSize: 8.5, cellPadding: 5, textColor: [24, 24, 27], lineColor: [221, 218, 210], lineWidth: 0.5 },
    headStyles: { fillColor: [24, 24, 27], textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [249, 248, 245] },
    columnStyles: { 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right', fontStyle: 'bold' } },
  });

  return doc.output('blob');
}
