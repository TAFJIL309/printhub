'use client';

import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import QRCode from 'qrcode';
import { BRAND } from './constants';
import { amountInIndianWords, buildUpiUri, formatDateTimeIST, formatINR } from './format';

export interface InvoiceExportData {
  sale: Record<string, unknown>;
  items: Array<Record<string, unknown>>;
  business?: Record<string, unknown> | null;
  bank?: Record<string, unknown> | null;
  upi?: Record<string, unknown> | null;
  preferences?: Record<string, unknown>;
}

/**
 * Generates an ultra-crisp vector PDF invoice (black PRINT HUB text on white page,
 * guaranteed legible on every device, viewer & printer).
 */
export async function downloadInvoicePdf(data: InvoiceExportData, designLabel = 'Classic') {
  const { sale, items, business, bank, upi, preferences } = data;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();

  // Solid CMYK top stripe
  const seg = pageW / 4;
  doc.setFillColor(6, 182, 212); doc.rect(0, 0, seg, 6, 'F');
  doc.setFillColor(236, 72, 153); doc.rect(seg, 0, seg, 6, 'F');
  doc.setFillColor(250, 204, 21); doc.rect(seg * 2, 0, seg, 6, 'F');
  doc.setFillColor(0, 0, 0); doc.rect(seg * 3, 0, seg, 6, 'F');

  // Black PRINT HUB wordmark (always visible!)
  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.text(String(business?.name || BRAND.name), 36, 44);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(51, 65, 85);
  doc.text(String(business?.tagline || BRAND.tagline), 36, 59);
  doc.text(String(business?.address || BRAND.address), 36, 73, { maxWidth: 300 });
  doc.text(`Mob: ${String(business?.mobile || BRAND.mobile)}  |  ${String(business?.email || BRAND.email)}`, 36, 95);
  if (business?.gstin) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(0, 0, 0);
    doc.text(`GSTIN: ${String(business.gstin)}`, 36, 108);
  }

  // Invoice Meta box (right)
  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(Number(sale.is_gst_invoice) ? 'TAX INVOICE (GST)' : `INVOICE · ${designLabel.toUpperCase()}`, pageW - 36, 40, { align: 'right' });
  doc.setFontSize(16);
  doc.text(String(sale.invoice_number), pageW - 36, 62, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(51, 65, 85);
  doc.text(`Date: ${formatDateTimeIST(String(sale.sale_date))}`, pageW - 36, 78, { align: 'right' });
  doc.text(`Branch: ${String(sale.branch_name || 'Barhi HO')}`, pageW - 36, 92, { align: 'right' });
  doc.text(`Status: ${String(sale.payment_status).toUpperCase()}`, pageW - 36, 106, { align: 'right' });

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(1.2);
  doc.line(36, 120, pageW - 36, 120);

  // Customer Details
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text('BILL TO', 36, 138);
  doc.setFontSize(12);
  doc.setTextColor(0, 0, 0);
  doc.text(String(sale.customer_name), 36, 154);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(51, 65, 85);
  const custLine = [sale.customer_mobile ? `Mob: ${sale.customer_mobile}` : '', sale.customer_address || ''].filter(Boolean).join(' · ');
  if (custLine) doc.text(custLine, 36, 168);

  const pdfAmt = (paise: number) => `Rs. ${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  autoTable(doc, {
    startY: 184,
    margin: { left: 36, right: 36 },
    head: [['#', 'Item / Service Description', 'Size / Qty', 'Rate', 'Amount']],
    body: items.map((it, idx) => [
      idx + 1,
      String(it.item_name),
      it.area_sqft ? `${it.area_sqft} sq.ft` : `${it.qty} ${it.pricing_unit || ''}`.trim(),
      pdfAmt(Number(it.unit_price_paise)),
      pdfAmt(Number(it.line_total_paise)),
    ]),
    styles: { fontSize: 9.5, cellPadding: 7, textColor: [15, 23, 42] },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right', fontStyle: 'bold' },
    },
  });

  const finalY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || 320) + 22;
  const grandTotalPaise = Number(sale.grand_total_paise || 0);
  const duePaise = Number(sale.due_paise || 0);

  // Totals (right side)
  const tx = pageW - 220;
  doc.setFontSize(10);
  doc.setTextColor(51, 65, 85);
  doc.text('Subtotal:', tx, finalY); doc.text(pdfAmt(Number(sale.subtotal_paise || 0)), pageW - 36, finalY, { align: 'right' });
  let curY = finalY + 16;
  const disc = Number(sale.item_discount_paise || 0) + Number(sale.overall_discount_paise || 0);
  if (disc > 0) {
    doc.text('Discount:', tx, curY); doc.text(`- ${pdfAmt(disc)}`, pageW - 36, curY, { align: 'right' }); curY += 16;
  }
  if (Number(sale.tax_paise || 0) > 0) {
    doc.text('GST (CGST+SGST):', tx, curY); doc.text(pdfAmt(Number(sale.tax_paise)), pageW - 36, curY, { align: 'right' }); curY += 16;
  }
  doc.setDrawColor(0, 0, 0); doc.line(tx, curY - 4, pageW - 36, curY - 4);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.setTextColor(0, 0, 0);
  doc.text('GRAND TOTAL:', tx, curY + 12); doc.text(pdfAmt(grandTotalPaise), pageW - 36, curY + 12, { align: 'right' });
  doc.setFontSize(9.5); doc.setTextColor(5, 150, 105);
  doc.text('Paid:', tx, curY + 28); doc.text(pdfAmt(Number(sale.paid_paise || 0)), pageW - 36, curY + 28, { align: 'right' });
  if (duePaise > 0) {
    doc.setTextColor(220, 38, 38);
    doc.text('Balance Due:', tx, curY + 44); doc.text(pdfAmt(duePaise), pageW - 36, curY + 44, { align: 'right' });
  }

  // Amount in words + UPI QR + Bank details (left side)
  doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.setTextColor(100, 116, 139);
  doc.text('AMOUNT IN WORDS', 36, finalY);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(0, 0, 0);
  doc.text(amountInIndianWords(grandTotalPaise), 36, finalY + 14, { maxWidth: 280 });

  if (upi && preferences?.showUpiQr !== false) {
    try {
      const qrData = await QRCode.toDataURL(
        buildUpiUri({
          upiId: String(upi.upi_id),
          payeeName: String(upi.payee_name || BRAND.name),
          amountPaise: duePaise > 0 ? duePaise : grandTotalPaise,
          note: `Invoice ${sale.invoice_number}`,
        }),
        { width: 140, margin: 1 }
      );
      doc.addImage(qrData, 'PNG', 36, finalY + 34, 72, 72);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(0, 0, 0);
      doc.text('UPI Scan & Pay', 118, finalY + 54);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
      doc.text(String(upi.upi_id), 118, finalY + 68);
      if (bank && preferences?.showBankDetails !== false) {
        doc.text(`${String(bank.bank_name)} | A/C: ${String(bank.account_number)}`, 118, finalY + 84);
        doc.text(`IFSC: ${String(bank.ifsc_code)}`, 118, finalY + 96);
      }
    } catch { /* ignore QR failure */ }
  }

  // Signature & footer
  doc.setTextColor(100, 116, 139);
  doc.setFontSize(8.5);
  doc.text(`Terms: ${String(preferences?.terms || 'Goods/prints once prepared as per approved design cannot be returned.').replace(/\n/g, ' ')}`, 36, 780, { maxWidth: 360 });
  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'bold');
  doc.text(`Authorized Signatory · ${BRAND.name}`, pageW - 36, 785, { align: 'right' });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(100, 116, 139);
  doc.text(`Powered by ${BRAND.poweredBy}`, pageW - 36, 800, { align: 'right' });

  doc.save(`PRINT_HUB_${String(sale.invoice_number)}.pdf`);
}

/**
 * Generates a high-DPI PNG bill photo ready for direct WhatsApp / mobile sharing.
 * Rendered directly on Canvas 2D with solid pure BLACK PRINT HUB text on crisp white background.
 */
export async function downloadInvoicePhotoPng(data: InvoiceExportData, designLabel = 'Classic') {
  const { sale, items, business, upi, preferences } = data;
  const W = 1080;
  const rowH = 54;
  const baseH = 680 + items.length * rowH;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = baseH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // White background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, baseH);

  // CMYK top bar
  const seg = W / 4;
  ctx.fillStyle = '#06B6D4'; ctx.fillRect(0, 0, seg, 14);
  ctx.fillStyle = '#EC4899'; ctx.fillRect(seg, 0, seg, 14);
  ctx.fillStyle = '#FACC15'; ctx.fillRect(seg * 2, 0, seg, 14);
  ctx.fillStyle = '#000000'; ctx.fillRect(seg * 3, 0, seg, 14);

  // Solid BLACK PRINT HUB brand header
  ctx.fillStyle = '#000000';
  ctx.font = 'bold 46px system-ui, sans-serif';
  ctx.fillText(String(business?.name || BRAND.name), 56, 86);
  ctx.fillStyle = '#334155';
  ctx.font = '600 20px system-ui, sans-serif';
  ctx.fillText(String(business?.tagline || BRAND.tagline), 56, 118);
  ctx.font = '18px system-ui, sans-serif';
  ctx.fillText(String(business?.address || BRAND.address).slice(0, 62), 56, 148);
  ctx.fillText(`Mob: ${String(business?.mobile || BRAND.mobile)}`, 56, 174);

  // Invoice Meta right
  ctx.textAlign = 'right';
  ctx.fillStyle = '#000000';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillText(Number(sale.is_gst_invoice) ? 'TAX INVOICE' : `INVOICE · ${designLabel.toUpperCase()}`, W - 56, 72);
  ctx.font = 'bold 34px monospace';
  ctx.fillText(String(sale.invoice_number), W - 56, 114);
  ctx.fillStyle = '#475569';
  ctx.font = '18px system-ui, sans-serif';
  ctx.fillText(formatDateTimeIST(String(sale.sale_date)), W - 56, 148);
  ctx.fillStyle = Number(sale.due_paise) > 0 ? '#DC2626' : '#059669';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillText(String(sale.payment_status).toUpperCase(), W - 56, 178);
  ctx.textAlign = 'left';

  // Divider
  ctx.fillStyle = '#000000';
  ctx.fillRect(56, 204, W - 112, 3);

  // Customer info
  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(56, 224, W - 112, 86);
  ctx.fillStyle = '#64748B';
  ctx.font = 'bold 16px system-ui, sans-serif';
  ctx.fillText('BILL TO', 78, 254);
  ctx.fillStyle = '#000000';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.fillText(String(sale.customer_name), 78, 288);
  ctx.fillStyle = '#334155';
  ctx.font = '18px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(String(sale.customer_mobile || ''), W - 78, 286);
  ctx.textAlign = 'left';

  // Table Header
  let y = 338;
  ctx.fillStyle = '#000000';
  ctx.fillRect(56, y, W - 112, 48);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 18px system-ui, sans-serif';
  ctx.fillText('#', 76, y + 31);
  ctx.fillText('ITEM / SERVICE', 120, y + 31);
  ctx.textAlign = 'right';
  ctx.fillText('QTY / SIZE', 740, y + 31);
  ctx.fillText('RATE', 870, y + 31);
  ctx.fillText('AMOUNT', W - 74, y + 31);
  ctx.textAlign = 'left';

  y += 48;
  items.forEach((it, idx) => {
    ctx.fillStyle = idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
    ctx.fillRect(56, y, W - 112, rowH);
    ctx.fillStyle = '#0F172A';
    ctx.font = '19px system-ui, sans-serif';
    ctx.fillText(String(idx + 1), 76, y + 34);
    ctx.font = 'bold 19px system-ui, sans-serif';
    ctx.fillText(String(it.item_name).slice(0, 38), 120, y + 34);
    ctx.textAlign = 'right';
    ctx.font = '18px monospace';
    ctx.fillText(it.area_sqft ? `${it.area_sqft} sq.ft` : String(it.qty), 740, y + 34);
    ctx.fillText(formatINR(Number(it.unit_price_paise), false), 870, y + 34);
    ctx.font = 'bold 19px monospace';
    ctx.fillText(formatINR(Number(it.line_total_paise), true), W - 74, y + 34);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(56, y + rowH - 1, W - 112, 1);
    y += rowH;
  });

  // Totals
  y += 30;
  const grandTotalPaise = Number(sale.grand_total_paise || 0);
  const duePaise = Number(sale.due_paise || 0);
  ctx.fillStyle = '#000000';
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.fillText('GRAND TOTAL', 600, y + 36);
  ctx.textAlign = 'right';
  ctx.fillText(formatINR(grandTotalPaise, true), W - 56, y + 36);
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillStyle = '#059669';
  ctx.fillText(`Paid: ${formatINR(Number(sale.paid_paise || 0), true)}`, W - 56, y + 70);
  if (duePaise > 0) {
    ctx.fillStyle = '#DC2626';
    ctx.fillText(`Balance Due: ${formatINR(duePaise, true)}`, W - 56, y + 98);
  }
  ctx.textAlign = 'left';

  // UPI QR on left
  if (upi && preferences?.showUpiQr !== false) {
    try {
      const qrData = await QRCode.toDataURL(
        buildUpiUri({
          upiId: String(upi.upi_id),
          payeeName: String(upi.payee_name || BRAND.name),
          amountPaise: duePaise > 0 ? duePaise : grandTotalPaise,
          note: `Invoice ${sale.invoice_number}`,
        }),
        { width: 140, margin: 1 }
      );
      const qrImg = await new Promise<HTMLImageElement>((res, rej) => {
        const im = new Image();
        im.onload = () => res(im);
        im.onerror = rej;
        im.src = qrData;
      });
      ctx.drawImage(qrImg, 56, y, 128, 128);
      ctx.fillStyle = '#000000';
      ctx.font = 'bold 18px system-ui, sans-serif';
      ctx.fillText('Scan & Pay (UPI)', 200, y + 54);
      ctx.font = '16px monospace';
      ctx.fillStyle = '#334155';
      ctx.fillText(String(upi.upi_id), 200, y + 80);
    } catch { /* ignore */ }
  }

  // Footer
  ctx.fillStyle = '#64748B';
  ctx.font = '17px system-ui, sans-serif';
  ctx.fillText(amountInIndianWords(grandTotalPaise), 56, baseH - 76);
  ctx.fillStyle = '#000000';
  ctx.font = 'bold 18px system-ui, sans-serif';
  ctx.fillText(`Thank you for printing with PRINT HUB! · Powered by ${BRAND.poweredBy}`, 56, baseH - 36);

  const link = document.createElement('a');
  link.download = `PRINT_HUB_${String(sale.invoice_number)}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

/**
 * Captures any rendered white print sheet (e.g. Quotation / Invoice / Job Card)
 * pixel-for-pixel as a crisp high-DPI A4/A5 PDF — preserves exact layout, ₹ symbol,
 * Hindi text, PRINT HUB logo, colors, borders, terms, and signature.
 */
export async function downloadElementAsPdf(
  element: HTMLElement,
  filename: string,
  format: 'a4' | 'a5' = 'a4'
) {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }
  const html2canvas = (await import('html2canvas')).default;
  const targetWidthPx = format === 'a5' ? 560 : 794; // ~96dpi A5 / A4 width

  const canvas = await html2canvas(element, {
    scale: 2.5,
    useCORS: true,
    backgroundColor: '#FFFFFF',
    logging: false,
    windowWidth: Math.max(targetWidthPx + 80, document.documentElement.clientWidth),
    onclone: (_doc, cloned) => {
      cloned.style.boxSizing = 'border-box';
      cloned.style.width = `${targetWidthPx}px`;
      cloned.style.maxWidth = `${targetWidthPx}px`;
      cloned.style.margin = '0';
      cloned.style.borderRadius = '0';
      cloned.style.boxShadow = 'none';
      cloned.style.border = 'none';
      cloned.style.overflow = 'visible';
      cloned.style.backgroundColor = '#FFFFFF';
      // Compensate html2canvas baseline shift so badge & logo align dead-center
      cloned.querySelectorAll<HTMLElement>('[data-pdf-text-fix]').forEach((el) => {
        el.style.display = 'inline-block';
        el.style.transform = 'translateY(-4px)';
      });
      cloned.querySelectorAll<HTMLElement>('[data-pdf-logo-bar]').forEach((el) => {
        el.style.marginTop = '9px';
      });
    },
  });

  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const margin = 8;
  const usableW = pageW - margin * 2;
  const usableH = pageH - margin * 2;

  const imgData = canvas.toDataURL('image/png');
  const imgH = (canvas.height * usableW) / canvas.width;

  let heightLeft = imgH;
  let positionY = margin;
  pdf.addImage(imgData, 'PNG', margin, positionY, usableW, imgH, undefined, 'FAST');
  heightLeft -= usableH;

  while (heightLeft > 1) {
    positionY = margin - (imgH - heightLeft);
    pdf.addPage();
    pdf.addImage(imgData, 'PNG', margin, positionY, usableW, imgH, undefined, 'FAST');
    heightLeft -= usableH;
  }

  pdf.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}

/**
 * Saves any rendered print sheet element as a crisp WhatsApp-ready PNG photo.
 */
export async function downloadElementAsPng(
  element: HTMLElement,
  filename: string,
  widthPx = 794
) {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }
  const html2canvas = (await import('html2canvas')).default;
  const canvas = await html2canvas(element, {
    scale: 2.5,
    useCORS: true,
    backgroundColor: '#FFFFFF',
    logging: false,
    windowWidth: Math.max(widthPx + 80, document.documentElement.clientWidth),
    onclone: (_doc, cloned) => {
      cloned.style.boxSizing = 'border-box';
      cloned.style.width = `${widthPx}px`;
      cloned.style.maxWidth = `${widthPx}px`;
      cloned.style.margin = '0';
      cloned.style.borderRadius = '0';
      cloned.style.boxShadow = 'none';
      cloned.style.border = 'none';
      cloned.style.overflow = 'visible';
      cloned.style.backgroundColor = '#FFFFFF';
      cloned.querySelectorAll<HTMLElement>('[data-pdf-text-fix]').forEach((el) => {
        el.style.display = 'inline-block';
        el.style.transform = 'translateY(-4px)';
      });
      cloned.querySelectorAll<HTMLElement>('[data-pdf-logo-bar]').forEach((el) => {
        el.style.marginTop = '9px';
      });
    },
  });
  const link = document.createElement('a');
  link.download = filename.endsWith('.png') ? filename : `${filename}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}
