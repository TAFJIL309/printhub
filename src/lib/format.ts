/**
 * Currency, Date, Dimension & Indian Numbering Utilities
 * Uses integer paise (1 ₹ = 100 paise) everywhere for ZERO floating-point errors.
 */

export function toPaise(rupees: number | string | null | undefined): number {
  const n = typeof rupees === 'string' ? parseFloat(rupees) : Number(rupees ?? 0);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

export function fromPaise(paise: number | null | undefined): number {
  const n = Number(paise ?? 0);
  if (!Number.isFinite(n)) return 0;
  return n / 100;
}

export function formatINR(paise: number | null | undefined, showDecimals = false): string {
  const value = fromPaise(paise);
  const abs = Math.abs(value);
  const formatted = abs.toLocaleString('en-IN', {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 2,
  });
  return `${value < 0 ? '-' : ''}₹${formatted}`;
}

export function formatRupees(rupees: number | null | undefined, showDecimals = false): string {
  return formatINR(toPaise(rupees), showDecimals);
}

export function formatDateIST(input: string | Date | null | undefined): string {
  if (!input) return '-';
  const d = typeof input === 'string' ? new Date(input.length === 10 ? `${input}T00:00:00+05:30` : input) : input;
  if (Number.isNaN(d.getTime())) return String(input);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(d);
  const map: Record<string, string> = {};
  for (const p of parts) map[p.type] = p.value;
  return `${map.day}-${map.month}-${map.year}`;
}

export function formatDateTimeIST(input: string | Date | null | undefined): string {
  if (!input) return '-';
  const d = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return String(input);
  const datePart = formatDateIST(d);
  const timePart = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
  return `${datePart}, ${timePart}`;
}

export function todayISOIST(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const map: Record<string, string> = {};
  for (const p of parts) map[p.type] = p.value;
  return `${map.year}-${map.month}-${map.day}`;
}

export function getGreetingIST(): { en: string; hi: string; hinglish: string } {
  const hourStr = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    hour12: false,
  }).format(new Date());
  const h = parseInt(hourStr, 10);
  if (h < 12) return { en: 'Good Morning', hi: 'सुप्रभात', hinglish: 'Good Morning' };
  if (h < 17) return { en: 'Good Afternoon', hi: 'नमस्कार', hinglish: 'Good Afternoon' };
  return { en: 'Good Evening', hi: 'शुभ संध्या', hinglish: 'Good Evening' };
}

export type DimensionUnit = 'ft' | 'in' | 'cm' | 'm';

export function toFeet(value: number, unit: DimensionUnit): number {
  const v = Number(value) || 0;
  switch (unit) {
    case 'ft':
      return v;
    case 'in':
      return v / 12;
    case 'cm':
      return v / 30.48;
    case 'm':
      return v * 3.28084;
  }
}

export interface FlexCalcInput {
  width: number;
  height: number;
  unit: DimensionUnit;
  qty: number;
  ratePerSqFtRupees: number;
  designChargesRupees?: number;
  eyeletChargesRupees?: number;
  pastingChargesRupees?: number;
  installationChargesRupees?: number;
  frameChargesRupees?: number;
  transportChargesRupees?: number;
  discountRupees?: number;
  gstPercent?: number;
  taxInclusive?: boolean;
}

export interface FlexCalcResult {
  widthFt: number;
  heightFt: number;
  singleAreaSqFt: number;
  totalAreaSqFt: number;
  printingAmountPaise: number;
  additionalChargesPaise: number;
  discountPaise: number;
  beforeTaxPaise: number;
  taxablePaise: number;
  taxPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  finalAmountPaise: number;
}

export function calculateFlexQuote(input: FlexCalcInput): FlexCalcResult {
  const widthFt = Math.max(0, Number(toFeet(input.width, input.unit).toFixed(4)));
  const heightFt = Math.max(0, Number(toFeet(input.height, input.unit).toFixed(4)));
  const qty = Math.max(1, Number(input.qty) || 1);
  const singleAreaSqFt = Number((widthFt * heightFt).toFixed(4));
  const totalAreaSqFt = Number((singleAreaSqFt * qty).toFixed(4));

  const printingAmountPaise = Math.round(totalAreaSqFt * toPaise(input.ratePerSqFtRupees));
  const additionalChargesPaise =
    toPaise(input.designChargesRupees) +
    toPaise(input.eyeletChargesRupees) +
    toPaise(input.pastingChargesRupees) +
    toPaise(input.installationChargesRupees) +
    toPaise(input.frameChargesRupees) +
    toPaise(input.transportChargesRupees);

  const grossBeforeDiscount = printingAmountPaise + additionalChargesPaise;
  const discountPaise = Math.min(grossBeforeDiscount, Math.max(0, toPaise(input.discountRupees)));
  const beforeTaxPaise = grossBeforeDiscount - discountPaise;

  const gst = Math.max(0, Number(input.gstPercent) || 0);
  let taxablePaise = beforeTaxPaise;
  let taxPaise = 0;
  let finalAmountPaise = beforeTaxPaise;

  if (gst > 0) {
    if (input.taxInclusive) {
      taxablePaise = Math.round(beforeTaxPaise / (1 + gst / 100));
      taxPaise = beforeTaxPaise - taxablePaise;
      finalAmountPaise = beforeTaxPaise;
    } else {
      taxablePaise = beforeTaxPaise;
      taxPaise = Math.round((beforeTaxPaise * gst) / 100);
      finalAmountPaise = beforeTaxPaise + taxPaise;
    }
  }

  const cgstPaise = Math.floor(taxPaise / 2);
  const sgstPaise = taxPaise - cgstPaise;

  return {
    widthFt,
    heightFt,
    singleAreaSqFt,
    totalAreaSqFt,
    printingAmountPaise,
    additionalChargesPaise,
    discountPaise,
    beforeTaxPaise,
    taxablePaise,
    taxPaise,
    cgstPaise,
    sgstPaise,
    finalAmountPaise,
  };
}

const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
  'Seventeen', 'Eighteen', 'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function wordsBelowThousand(num: number): string {
  let str = '';
  if (num >= 100) {
    str += `${ONES[Math.floor(num / 100)]} Hundred `;
    num %= 100;
  }
  if (num >= 20) {
    str += `${TENS[Math.floor(num / 10)]} `;
    num %= 10;
  }
  if (num > 0) {
    str += `${ONES[num]} `;
  }
  return str.trim();
}

export function amountInIndianWords(paise: number): string {
  const rupees = Math.floor(Math.abs(paise) / 100);
  const remPaise = Math.abs(paise) % 100;
  if (rupees === 0 && remPaise === 0) return 'Rupees Zero Only';

  let n = rupees;
  const parts: string[] = [];
  const crore = Math.floor(n / 10000000);
  if (crore > 0) { parts.push(`${wordsBelowThousand(crore)} Crore`); n %= 10000000; }
  const lakh = Math.floor(n / 100000);
  if (lakh > 0) { parts.push(`${wordsBelowThousand(lakh)} Lakh`); n %= 100000; }
  const thousand = Math.floor(n / 1000);
  if (thousand > 0) { parts.push(`${wordsBelowThousand(thousand)} Thousand`); n %= 1000; }
  if (n > 0) { parts.push(wordsBelowThousand(n)); }

  let result = `Rupees ${parts.join(' ') || 'Zero'}`;
  if (remPaise > 0) {
    result += ` and ${wordsBelowThousand(remPaise)} Paise`;
  }
  return `${result} Only`;
}

export function buildWhatsAppLink(phone: string | null | undefined, message: string): string {
  const digits = String(phone ?? '').replace(/\D/g, '');
  const normalized = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

export function buildUpiUri(params: {
  upiId: string;
  payeeName: string;
  amountPaise: number;
  note?: string;
  txnRef?: string;
}): string {
  const q = new URLSearchParams({
    pa: params.upiId,
    pn: params.payeeName,
    am: fromPaise(params.amountPaise).toFixed(2),
    cu: 'INR',
  });
  if (params.note) q.set('tn', params.note.slice(0, 50));
  if (params.txnRef) q.set('tr', params.txnRef.slice(0, 35));
  return `upi://pay?${q.toString()}`;
}

export function sanitizeCsvCell(val: unknown): string {
  const s = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}
