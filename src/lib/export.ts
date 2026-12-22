'use client';

import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { sanitizeCsvCell } from './format';

export function downloadCsv(filename: string, headers: string[], rows: Array<Array<unknown>>) {
  const lines = [
    headers.map(sanitizeCsvCell).join(','),
    ...rows.map((r) => r.map(sanitizeCsvCell).join(',')),
  ];
  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, filename.endsWith('.csv') ? filename : `${filename}.csv`);
}

export function downloadExcel(filename: string, sheetName: string, headers: string[], rows: Array<Array<unknown>>) {
  const data = [headers, ...rows];
  const ws = XLSX.utils.aoa_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerDownload(blob, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

function pdfSafeText(val: unknown): string {
  return String(val ?? '')
    .replace(/₹/g, 'Rs. ')
    .replace(/×/g, 'x')
    .replace(/—/g, '-');
}

export function downloadPdfTable(
  filename: string,
  title: string,
  subtitle: string,
  headers: string[],
  rows: Array<Array<string | number>>
) {
  const doc = new jsPDF({ orientation: headers.length > 6 ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const safeSub = pdfSafeText(subtitle || 'All Types of Printing Solutions | Barhi, Jharkhand | +91 7250016902');
  const subLines = doc.splitTextToSize(safeSub, pageW - 72);
  const headerH = Math.max(70, 52 + subLines.length * 13);

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageW, headerH, 'F');

  // CMYK accent stripe
  doc.setFillColor(6, 182, 212);
  doc.rect(0, headerH, pageW / 4, 4, 'F');
  doc.setFillColor(236, 72, 153);
  doc.rect(pageW / 4, headerH, pageW / 4, 4, 'F');
  doc.setFillColor(250, 204, 21);
  doc.rect((pageW / 4) * 2, headerH, pageW / 4, 4, 'F');
  doc.setFillColor(37, 99, 235);
  doc.rect((pageW / 4) * 3, headerH, pageW / 4, 4, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(17);
  doc.text('PRINT HUB - ' + pdfSafeText(title), 36, 32);
  doc.setFontSize(9.5);
  doc.setTextColor(203, 213, 225);
  doc.text(subLines, 36, 50);

  autoTable(doc, {
    startY: headerH + 22,
    margin: { left: 36, right: 36 },
    head: [headers.map((h) => pdfSafeText(h))],
    body: rows.map((r) => r.map((c) => pdfSafeText(c))),
    styles: { fontSize: 8.5, cellPadding: 6 },
    headStyles: { fillColor: [37, 99, 235], textColor: 255 },
    alternateRowStyles: { fillColor: [245, 247, 252] },
  });

  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
