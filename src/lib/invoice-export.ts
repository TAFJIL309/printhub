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

async function loadImageAssetForExport(src: string): Promise<{ dataUrl: string; width: number; height: number } | null> {
  try {
    if (typeof window === 'undefined') return null;
    const res = await fetch(src, { cache: 'force-cache' });
    if (!res.ok) return null;
    const blob = await res.blob();
    const dataUrl = await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
    if (!dataUrl) return null;
    return await new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ dataUrl, width: img.naturalWidth || 1, height: img.naturalHeight || 1 });
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    });
  } catch {
    return null;
  }
}

/**
 * Generates an ultra-crisp vector PDF invoice (black PRINT HUB text on white page,
 * guaranteed legible on every device, viewer & printer).
 */
export async function buildInvoicePdfBlob(data: InvoiceExportData, designLabel = 'Classic Corporate'): Promise<Blob> {
  const { sale, items, business, bank, upi, preferences } = data;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();

  // Warm White / Ivory canvas
  doc.setFillColor(255, 254, 250);
  doc.rect(0, 0, pageW, pageH, 'F');

  // Warm Ivory Masthead Band (drawn BEFORE header text!)
  doc.setFillColor(253, 249, 238);
  doc.rect(0, 7, pageW, 118, 'F');
  doc.setDrawColor(232, 223, 202);
  doc.setLineWidth(1);
  doc.line(0, 125, pageW, 125);

  // Solid CMYK top stripe
  const seg = pageW / 4;
  doc.setFillColor(6, 182, 212); doc.rect(0, 0, seg, 7, 'F');
  doc.setFillColor(236, 72, 153); doc.rect(seg, 0, seg, 7, 'F');
  doc.setFillColor(234, 179, 8); doc.rect(seg * 2, 0, seg, 7, 'F');
  doc.setFillColor(15, 23, 42); doc.rect(seg * 3, 0, seg, 7, 'F');

  // Deep Navy + Cyan PRINT HUB wordmark (always crisp on ivory!)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.setTextColor(15, 23, 42);
  doc.text('PRINT', 36, 44);
  const printW = doc.getTextWidth('PRINT ');
  doc.setTextColor(14, 116, 144);
  doc.text(String(business?.name || BRAND.name).replace(/^PRINT\s*/i, '') || 'HUB', 36 + printW, 44);
  // Thin CMYK underline beneath wordmark
  doc.setFillColor(6, 182, 212); doc.rect(36, 50, 28, 2.5, 'F');
  doc.setFillColor(236, 72, 153); doc.rect(64, 50, 28, 2.5, 'F');
  doc.setFillColor(234, 179, 8); doc.rect(92, 50, 28, 2.5, 'F');
  doc.setFillColor(15, 23, 42); doc.rect(120, 50, 28, 2.5, 'F');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(String(business?.tagline || BRAND.tagline), 36, 65);
  doc.text(String(business?.address || BRAND.address), 36, 79, { maxWidth: 300 });
  doc.text(`Mob: ${String(business?.mobile || BRAND.mobile)}  |  ${String(business?.email || BRAND.email)}`, 36, 99);
  if (business?.gstin) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(14, 116, 144);
    doc.text(`GSTIN: ${String(business.gstin)}`, 36, 112);
  }

  // Invoice Meta box (right) — soft ivory badge with cyan border
  doc.setFillColor(250, 246, 238);
  doc.setDrawColor(6, 182, 212);
  doc.setLineWidth(0.9);
  doc.roundedRect(pageW - 196, 26, 160, 22, 10, 10, 'FD');
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(Number(sale.is_gst_invoice) ? 'TAX INVOICE (GST)' : designLabel.toUpperCase(), pageW - 116, 40.5, { align: 'center' });
  doc.setFontSize(16);
  doc.text(String(sale.invoice_number), pageW - 36, 68, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Date: ${formatDateTimeIST(String(sale.sale_date))}`, pageW - 36, 83, { align: 'right' });
  doc.text(`Branch: ${String(sale.branch_name || 'Barhi HO')}`, pageW - 36, 96, { align: 'right' });
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(Number(sale.due_paise || 0) > 0 ? 190 : 4, Number(sale.due_paise || 0) > 0 ? 18 : 120, Number(sale.due_paise || 0) > 0 ? 60 : 87);
  doc.text(`Status: ${String(sale.payment_status).toUpperCase()}`, pageW - 36, 110, { align: 'right' });

  // Customer Details — warm ivory card with cyan left accent bar
  doc.setFillColor(250, 246, 236);
  doc.setDrawColor(234, 225, 204);
  doc.roundedRect(36, 136, pageW - 72, 48, 8, 8, 'FD');
  doc.setFillColor(6, 182, 212);
  doc.rect(36, 136, 4.5, 48, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(14, 116, 144);
  doc.text('BILL TO', 49, 152);
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text(String(sale.customer_name), 49, 168);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  const custLine = [sale.customer_mobile ? `Mob: ${sale.customer_mobile}` : '', sale.customer_address || ''].filter(Boolean).join(' · ');
  if (custLine) doc.text(custLine, pageW - 48, 166, { align: 'right' });

  const pdfAmt = (paise: number) => `Rs. ${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  autoTable(doc, {
    startY: 192,
    margin: { left: 36, right: 36 },
    head: [['#', 'Item / Service Description', 'Size / Qty', 'Rate', 'Amount']],
    body: items.map((it, idx) => [
      idx + 1,
      String(it.item_name),
      it.area_sqft ? `${it.area_sqft} sq.ft` : `${it.qty} ${it.pricing_unit || ''}`.trim(),
      pdfAmt(Number(it.unit_price_paise)),
      pdfAmt(Number(it.line_total_paise)),
    ]),
    styles: { fontSize: 9.5, cellPadding: 7, textColor: [15, 23, 42], lineColor: [239, 233, 220], lineWidth: 0.5 },
    headStyles: { fillColor: [245, 239, 226], textColor: [15, 23, 42], fontStyle: 'bold', lineColor: [6, 182, 212], lineWidth: 1.1 },
    alternateRowStyles: { fillColor: [253, 251, 245] },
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

  // Signature, Stamp & footer
  doc.setTextColor(100, 116, 139);
  doc.setFontSize(8.5);
  doc.text(`Terms: ${String(preferences?.terms || 'Goods/prints once prepared as per approved design cannot be returned.').replace(/\n/g, ' ')}`, 36, 780, { maxWidth: 340 });
  if (preferences?.showSignature !== false) {
    const [stampAsset, sigAsset] = await Promise.all([
      loadImageAssetForExport('/images/printhub-stamp.png'),
      loadImageAssetForExport(String(business?.signature_url || '/images/authorized-signature.png')),
    ]);
    if (stampAsset) {
      doc.addImage(stampAsset.dataUrl, 'PNG', pageW - 190, 718, 52, 52);
    }
    if (sigAsset) {
      const sigH = 38;
      const sigW = Math.min(125, Math.round(sigH * (sigAsset.width / Math.max(1, sigAsset.height))));
      doc.addImage(sigAsset.dataUrl, 'PNG', pageW - 36 - sigW, 732, sigW, sigH);
    }
  }
  doc.setDrawColor(71, 85, 105);
  doc.setLineWidth(0.7);
  doc.line(pageW - 195, 773, pageW - 36, 773);
  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'bold');
  doc.text(`Authorized Signatory · ${BRAND.name}`, pageW - 36, 785, { align: 'right' });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(100, 116, 139);
  doc.text(`Powered by ${BRAND.poweredBy}`, pageW - 36, 800, { align: 'right' });

  // Bottom CMYK edge stripe
  doc.setFillColor(6, 182, 212); doc.rect(0, pageH - 5, seg, 5, 'F');
  doc.setFillColor(236, 72, 153); doc.rect(seg, pageH - 5, seg, 5, 'F');
  doc.setFillColor(234, 179, 8); doc.rect(seg * 2, pageH - 5, seg, 5, 'F');
  doc.setFillColor(15, 23, 42); doc.rect(seg * 3, pageH - 5, seg, 5, 'F');

  return doc.output('blob');
}

export async function downloadInvoicePdf(data: InvoiceExportData, designLabel = 'Classic Corporate') {
  const blob = await buildInvoicePdfBlob(data, designLabel);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `PRINT_HUB_${String(data.sale.invoice_number)}.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Generates a high-DPI PNG bill photo ready for direct WhatsApp / mobile sharing.
 * Rendered directly on Canvas 2D in White Ivory & CMYK Classic Corporate palette.
 */
export async function downloadInvoicePhotoPng(data: InvoiceExportData, designLabel = 'Classic Corporate') {
  const { sale, items, business, upi, preferences } = data;
  const W = 1080;
  const rowH = 54;
  const baseH = 690 + items.length * rowH;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = baseH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Warm Ivory White background
  ctx.fillStyle = '#FFFEFA';
  ctx.fillRect(0, 0, W, baseH);

  // CMYK top bar
  const seg = W / 4;
  ctx.fillStyle = '#06B6D4'; ctx.fillRect(0, 0, seg, 14);
  ctx.fillStyle = '#EC4899'; ctx.fillRect(seg, 0, seg, 14);
  ctx.fillStyle = '#EAB308'; ctx.fillRect(seg * 2, 0, seg, 14);
  ctx.fillStyle = '#0F172A'; ctx.fillRect(seg * 3, 0, seg, 14);

  // Deep Navy + Cyan PRINT HUB brand header
  const bizTitle = String(business?.name || BRAND.name);
  ctx.font = 'bold 46px system-ui, sans-serif';
  if (/^PRINT\s+HUB$/i.test(bizTitle)) {
    ctx.fillStyle = '#0F172A';
    ctx.fillText('PRINT', 56, 86);
    const pw = ctx.measureText('PRINT ').width;
    ctx.fillStyle = '#0E7490';
    ctx.fillText('HUB', 56 + pw, 86);
  } else {
    ctx.fillStyle = '#0F172A';
    ctx.fillText(bizTitle, 56, 86);
  }
  // Thin CMYK underline
  ctx.fillStyle = '#06B6D4'; ctx.fillRect(56, 98, 56, 5);
  ctx.fillStyle = '#EC4899'; ctx.fillRect(112, 98, 56, 5);
  ctx.fillStyle = '#EAB308'; ctx.fillRect(168, 98, 56, 5);
  ctx.fillStyle = '#0F172A'; ctx.fillRect(224, 98, 56, 5);

  ctx.fillStyle = '#475569';
  ctx.font = '600 19px system-ui, sans-serif';
  ctx.fillText(String(business?.tagline || BRAND.tagline), 56, 128);
  ctx.font = '18px system-ui, sans-serif';
  ctx.fillText(String(business?.address || BRAND.address).slice(0, 62), 56, 156);
  ctx.fillText(`Mob: ${String(business?.mobile || BRAND.mobile)}`, 56, 182);

  // Invoice Meta right
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0E7490';
  ctx.font = 'bold 18px system-ui, sans-serif';
  ctx.fillText(Number(sale.is_gst_invoice) ? 'TAX INVOICE (GST)' : designLabel.toUpperCase(), W - 56, 72);
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 34px monospace';
  ctx.fillText(String(sale.invoice_number), W - 56, 114);
  ctx.fillStyle = '#475569';
  ctx.font = '18px system-ui, sans-serif';
  ctx.fillText(formatDateTimeIST(String(sale.sale_date)), W - 56, 148);
  ctx.fillStyle = Number(sale.due_paise) > 0 ? '#BE123C' : '#047857';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillText(String(sale.payment_status).toUpperCase(), W - 56, 178);
  ctx.textAlign = 'left';

  // Divider
  ctx.fillStyle = '#E5DEC9';
  ctx.fillRect(56, 206, W - 112, 2);

  // Customer info — soft ivory card
  ctx.fillStyle = '#FAF6EE';
  ctx.fillRect(56, 224, W - 112, 86);
  ctx.strokeStyle = '#E8E0CE';
  ctx.lineWidth = 2;
  ctx.strokeRect(56, 224, W - 112, 86);
  ctx.fillStyle = '#0E7490';
  ctx.font = 'bold 16px system-ui, sans-serif';
  ctx.fillText('BILL TO', 78, 254);
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.fillText(String(sale.customer_name), 78, 288);
  ctx.fillStyle = '#334155';
  ctx.font = '18px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(String(sale.customer_mobile || ''), W - 78, 286);
  ctx.textAlign = 'left';

  // Table Header — Ivory tint + cyan bottom accent
  let y = 338;
  ctx.fillStyle = '#F5EFE2';
  ctx.fillRect(56, y, W - 112, 48);
  ctx.fillStyle = '#06B6D4';
  ctx.fillRect(56, y + 45, W - 112, 3);
  ctx.fillStyle = '#0F172A';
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
    ctx.fillStyle = idx % 2 === 0 ? '#FFFFFF' : '#FDFBF5';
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
    ctx.fillStyle = '#EFE9DC';
    ctx.fillRect(56, y + rowH - 1, W - 112, 1);
    y += rowH;
  });

  // Totals
  y += 30;
  const grandTotalPaise = Number(sale.grand_total_paise || 0);
  const duePaise = Number(sale.due_paise || 0);
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 32px system-ui, sans-serif';
  ctx.fillText('GRAND TOTAL', 560, y + 36);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0E7490';
  ctx.fillText(formatINR(grandTotalPaise, true), W - 56, y + 36);
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillStyle = '#047857';
  ctx.fillText(`Paid: ${formatINR(Number(sale.paid_paise || 0), true)}`, W - 56, y + 70);
  if (duePaise > 0) {
    ctx.fillStyle = '#BE123C';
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
      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 18px system-ui, sans-serif';
      ctx.fillText('Scan & Pay (UPI)', 200, y + 54);
      ctx.font = '16px monospace';
      ctx.fillStyle = '#475569';
      ctx.fillText(String(upi.upi_id), 200, y + 80);
    } catch { /* ignore */ }
  }

  // Stamp & Signature above footer (right side)
  if (preferences?.showSignature !== false) {
    const [stampAsset, sigAsset] = await Promise.all([
      loadImageAssetForExport('/images/printhub-stamp.png'),
      loadImageAssetForExport(String(business?.signature_url || '/images/authorized-signature.png')),
    ]);
    const drawFromData = (dataUrl: string) =>
      new Promise<HTMLImageElement>((res, rej) => {
        const im = new Image();
        im.onload = () => res(im);
        im.onerror = rej;
        im.src = dataUrl;
      });
    try {
      if (stampAsset) {
        const stampImg = await drawFromData(stampAsset.dataUrl);
        ctx.drawImage(stampImg, W - 340, baseH - 185, 86, 86);
      }
      if (sigAsset) {
        const sigImg = await drawFromData(sigAsset.dataUrl);
        const sigH = 68;
        const sigW = Math.min(210, Math.round(sigH * (sigAsset.width / Math.max(1, sigAsset.height))));
        ctx.drawImage(sigImg, W - 56 - sigW, baseH - 168, sigW, sigH);
      }
    } catch { /* ignore */ }
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(W - 310, baseH - 94);
    ctx.lineTo(W - 56, baseH - 94);
    ctx.stroke();
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 16px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('Authorized Signatory', W - 56, baseH - 72);
    ctx.textAlign = 'left';
  }

  // Footer
  ctx.fillStyle = '#64748B';
  ctx.font = '17px system-ui, sans-serif';
  ctx.fillText(amountInIndianWords(grandTotalPaise), 56, baseH - 80);
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 18px system-ui, sans-serif';
  ctx.fillText(`Thank you for printing with PRINT HUB! · Powered by ${BRAND.poweredBy}`, 56, baseH - 42);

  // Bottom CMYK bar
  ctx.fillStyle = '#06B6D4'; ctx.fillRect(0, baseH - 10, seg, 10);
  ctx.fillStyle = '#EC4899'; ctx.fillRect(seg, baseH - 10, seg, 10);
  ctx.fillStyle = '#EAB308'; ctx.fillRect(seg * 2, baseH - 10, seg, 10);
  ctx.fillStyle = '#0F172A'; ctx.fillRect(seg * 3, baseH - 10, seg, 10);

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
export async function renderElementToPdfBlob(
  element: HTMLElement,
  format: 'a4' | 'a5' | 'thermal_80' | 'thermal_58' = 'a4'
): Promise<Blob> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }
  const html2canvas = (await import('html2canvas')).default;
  const isThermal = format === 'thermal_58' || format === 'thermal_80';
  const targetWidthPx =
    format === 'thermal_58' ? 228 : format === 'thermal_80' ? 308 : format === 'a5' ? 590 : 840;
  const preservedBg = element.style.backgroundColor || '#FFFFFF';
  const preservedBorder = element.style.border || 'none';

  const canvas = await html2canvas(element, {
    scale: 2.5,
    useCORS: true,
    backgroundColor: preservedBg,
    logging: false,
    windowWidth: Math.max(targetWidthPx + 80, document.documentElement.clientWidth),
    onclone: (_doc, cloned) => {
      cloned.style.boxSizing = 'border-box';
      cloned.style.width = `${targetWidthPx}px`;
      cloned.style.maxWidth = `${targetWidthPx}px`;
      cloned.style.margin = '0';
      cloned.style.borderRadius = '0';
      cloned.style.boxShadow = 'none';
      cloned.style.border = preservedBorder;
      cloned.style.overflow = 'hidden';
      cloned.style.backgroundColor = preservedBg;
      // Compensate html2canvas baseline shift so badges & logo bar align dead-center
      cloned.querySelectorAll<HTMLElement>('[data-pdf-text-fix]').forEach((el) => {
        el.style.display = 'inline-block';
        el.style.transform = 'translateY(-3px)';
      });
      cloned.querySelectorAll<HTMLElement>('[data-pdf-logo-bar]').forEach((el) => {
        el.style.marginTop = '9px';
      });
    },
  });

  const imgData = canvas.toDataURL('image/png');
  if (isThermal) {
    const pageW = format === 'thermal_58' ? 58 : 80;
    const margin = 2;
    const usableW = pageW - margin * 2;
    const imgH = (canvas.height * usableW) / canvas.width;
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [pageW, Math.max(80, imgH + margin * 2)] });
    pdf.addImage(imgData, 'PNG', margin, margin, usableW, imgH, undefined, 'FAST');
    return pdf.output('blob');
  }

  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const margin = 6;
  const usableW = pageW - margin * 2;
  const usableH = pageH - margin * 2;

  const imgH = (canvas.height * usableW) / canvas.width;

  // Slightly scale down single-page near-fit invoices so footer never orphans onto page 2
  if (imgH <= usableH * 1.12) {
    const fitScale = imgH > usableH ? usableH / imgH : 1;
    const renderW = usableW * fitScale;
    const renderH = imgH * fitScale;
    const offsetX = (pageW - renderW) / 2;
    pdf.addImage(imgData, 'PNG', offsetX, margin, renderW, renderH, undefined, 'FAST');
  } else {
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
  }

  return pdf.output('blob');
}

export async function downloadElementAsPdf(
  element: HTMLElement,
  filename: string,
  format: 'a4' | 'a5' | 'thermal_80' | 'thermal_58' = 'a4'
) {
  const blob = await renderElementToPdfBlob(element, format);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.pdf') ? filename : `${filename}.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Saves any rendered print sheet element as a crisp WhatsApp-ready PNG photo.
 */
export async function downloadElementAsPng(
  element: HTMLElement,
  filename: string,
  widthPx = 840
) {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }
  const html2canvas = (await import('html2canvas')).default;
  const preservedBg = element.style.backgroundColor || '#FFFFFF';
  const preservedBorder = element.style.border || 'none';
  const canvas = await html2canvas(element, {
    scale: 2.5,
    useCORS: true,
    backgroundColor: preservedBg,
    logging: false,
    windowWidth: Math.max(widthPx + 80, document.documentElement.clientWidth),
    onclone: (_doc, cloned) => {
      cloned.style.boxSizing = 'border-box';
      cloned.style.width = `${widthPx}px`;
      cloned.style.maxWidth = `${widthPx}px`;
      cloned.style.margin = '0';
      cloned.style.borderRadius = '0';
      cloned.style.boxShadow = 'none';
      cloned.style.border = preservedBorder;
      cloned.style.overflow = 'hidden';
      cloned.style.backgroundColor = preservedBg;
      cloned.querySelectorAll<HTMLElement>('[data-pdf-text-fix]').forEach((el) => {
        el.style.display = 'inline-block';
        el.style.transform = 'translateY(-3px)';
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
