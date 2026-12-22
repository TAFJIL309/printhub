export interface ExtractedProductRow {
  sku: string;
  name: string;
  qty: number;
  purchasePrice: number;
  mrp: number;
  sellingPrice: number;
  unit: string;
  gstRate: number;
  sourceLine?: string;
}

const UNITS = ['pcs', 'pc', 'ream', 'reams', 'pack', 'packs', 'box', 'boxes', 'set', 'sets', 'roll', 'rolls', 'sheet', 'sheets', 'bottle', 'ltr', 'kg'];

function normalizeUnit(raw: string | undefined): string {
  const u = String(raw || '').toLowerCase().trim();
  if (u === 'pc') return 'pcs';
  if (u === 'reams') return 'ream';
  if (u === 'packs') return 'pack';
  if (u === 'boxes') return 'box';
  if (u === 'sets') return 'set';
  if (u === 'rolls') return 'roll';
  if (u === 'sheets') return 'sheet';
  return UNITS.includes(u) ? u : 'pcs';
}

function makeSku(name: string, idx: number): string {
  const clean = name.toUpperCase().replace(/[^A-Z0-9]+/g, '').slice(0, 6) || 'ITEM';
  return `IMP-${clean}-${String(idx + 1).padStart(2, '0')}`;
}

/**
 * Parses real extracted text lines from a PDF invoice, OCR photo, or pasted WhatsApp/supplier list
 * into editable product rows. Never invents fake items if input text is empty or unrecognized.
 */
export function parseProductsFromText(rawText: string): ExtractedProductRow[] {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 3);

  const skipPattern = /^(invoice|tax invoice|gstin|date|total|grand total|subtotal|cgst|sgst|igst|phone|mobile|email|address|bill to|ship to|bank|ifsc|terms|thank|powered|page \d|sr\.?\s*no|item\s*name|description|particulars|hsn|sac)/i;

  const out: ExtractedProductRow[] = [];

  for (const line of lines) {
    if (skipPattern.test(line)) continue;

    // 1. Delimited format: "Name | Qty | Purchase | Selling | Unit | GST" (or comma/tab)
    if (line.includes('|') || line.includes('\t')) {
      const parts = line.split(/[|\t]/).map((s) => s.trim()).filter(Boolean);
      if (parts.length >= 2 && /[a-zA-Z]/.test(parts[0])) {
        const name = parts[0].replace(/^\d+[.)]\s*/, '');
        const nums = parts.slice(1).map((p) => parseFloat(p.replace(/[₹,rs.\s]/gi, ''))).filter((n) => Number.isFinite(n));
        const unitCandidate = parts.find((p) => UNITS.includes(p.toLowerCase()));
        const qty = nums[0] ?? 1;
        const purchase = nums[1] ?? 0;
        const selling = nums[2] ?? (purchase > 0 ? Math.round(purchase * 1.2) : 0);
        const mrp = nums[3] ?? selling;
        out.push({
          sku: makeSku(name, out.length),
          name,
          qty: Math.max(0, qty),
          purchasePrice: Math.max(0, purchase),
          sellingPrice: Math.max(0, selling),
          mrp: Math.max(selling, mrp),
          unit: normalizeUnit(unitCandidate),
          gstRate: 0,
          sourceLine: line,
        });
        continue;
      }
    }

    // 2. Invoice/WhatsApp style: "A4 Paper 20 ream @ 210" or "Blue Pen - 50 pcs Rs 15"
    const atMatch = line.match(/^(?:\d+[.)]\s*)?([A-Za-z0-9\s\-&/().×]+?)\s*[-:,]?\s*(\d+(?:\.\d+)?)\s*(pcs?|reams?|packs?|box(?:es)?|sets?|rolls?|sheets?|bottles?|ltr|kg)?\s*(?:@|rs\.?|₹|rate|x)\s*(\d+(?:\.\d+)?)/i);
    if (atMatch) {
      const name = atMatch[1].trim();
      if (name.length >= 2 && /[a-zA-Z]/.test(name)) {
        const qty = Number(atMatch[2]);
        const rate = Number(atMatch[4]);
        const selling = Math.round(rate * 1.2);
        out.push({
          sku: makeSku(name, out.length),
          name,
          qty: Math.max(1, qty),
          purchasePrice: rate,
          sellingPrice: selling,
          mrp: selling,
          unit: normalizeUnit(atMatch[3]),
          gstRate: 0,
          sourceLine: line,
        });
        continue;
      }
    }

    // 3. Generic trailing numbers line from PDF table: "JK Copier A4 75 GSM   10   210.00   2100.00"
    const trailMatch = line.match(/^(?:\d+[.)]?\s+)?([A-Za-z][A-Za-z0-9\s\-&/().×]{2,55}?)\s+(\d+(?:\.\d+)?)\s+(?:(pcs?|reams?|packs?|box(?:es)?|sets?|rolls?|sheets?)\s+)?(?:₹|rs\.?\s*)?(\d+(?:\.\d+)?)(?:\s+(?:₹|rs\.?\s*)?(\d+(?:\.\d+)?))?$/i);
    if (trailMatch) {
      const name = trailMatch[1].trim();
      const qty = Number(trailMatch[2]);
      const rate = Number(trailMatch[4]);
      const selling = rate > 0 ? Math.round(rate * 1.2) : 0;
      if (qty > 0 && qty < 100000 && rate < 500000) {
        out.push({
          sku: makeSku(name, out.length),
          name,
          qty,
          purchasePrice: rate,
          sellingPrice: selling,
          mrp: selling,
          unit: normalizeUnit(trailMatch[3]),
          gstRate: 0,
          sourceLine: line,
        });
      }
    }
  }

  return out;
}

export interface ParsedPurchaseBill {
  supplierName: string;
  supplierMobile: string;
  supplierGstin: string;
  supplierAddress: string;
  invoiceNumber: string;
  invoiceDate: string;
  items: ExtractedProductRow[];
}

/**
 * Extracts supplier details (name, mobile, GSTIN, address), invoice #/date,
 * and line items from real PDF / photo OCR / invoice text.
 */
export function parsePurchaseBillFromText(rawText: string): ParsedPurchaseBill {
  const cleanText = String(rawText || '');
  const lines = cleanText
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  // Indian GSTIN (15 chars)
  const gstMatch = cleanText.match(/\b([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z])\b/i);
  const supplierGstin = gstMatch ? gstMatch[1].toUpperCase() : '';

  // Indian 10-digit mobile number (prefer labeled Phone/Mob/Tel lines first)
  let supplierMobile = '';
  const phoneLine = lines.find((l) => /(mob|mobile|phone|ph|tel|call|contact|whatsapp)/i.test(l));
  const phoneSearch = (phoneLine || cleanText).match(/(?:\+?91[\s-]?)?([6-9]\d{4}[\s-]?\d{5})/);
  if (phoneSearch) {
    supplierMobile = phoneSearch[1].replace(/\D/g, '').slice(-10);
  }

  // Invoice / Bill number
  let invoiceNumber = '';
  const invMatch = cleanText.match(/(?:invoice|inv|bill|challan|memo)\s*(?:no|number|#|\.)?\s*[:\-]?\s*([A-Z0-9][A-Z0-9/\-_]{1,22})/i);
  if (invMatch && !/^(date|to|from|tax|gst)$/i.test(invMatch[1])) {
    invoiceNumber = invMatch[1].trim();
  }

  // Date (DD-MM-YYYY, DD/MM/YYYY, or YYYY-MM-DD)
  let invoiceDate = '';
  const isoDate = cleanText.match(/\b(20\d{2})[-/](0?[1-9]|1[0-2])[-/](0?[1-9]|[12]\d|3[01])\b/);
  const inDate = cleanText.match(/\b(0?[1-9]|[12]\d|3[01])[-/](0?[1-9]|1[0-2])[-/](20\d{2})\b/);
  if (isoDate) {
    invoiceDate = `${isoDate[1]}-${isoDate[2].padStart(2, '0')}-${isoDate[3].padStart(2, '0')}`;
  } else if (inDate) {
    invoiceDate = `${inDate[3]}-${inDate[2].padStart(2, '0')}-${inDate[1].padStart(2, '0')}`;
  }

  // Supplier Name (look for explicit labels first, otherwise top business line)
  let supplierName = '';
  const supLabel = lines.find((l) => /^(?:from|supplier|vendor|sold\s*by|m\/s|seller|company)\s*[:\-]\s*(.+)/i.test(l));
  if (supLabel) {
    supplierName = supLabel.replace(/^(?:from|supplier|vendor|sold\s*by|m\/s|seller|company)\s*[:\-]\s*/i, '').trim();
  } else {
    const headerSkip = /^(tax\s*invoice|invoice|bill\s*of\s*supply|cash\s*memo|estimate|quotation|original|duplicate|gstin|date|sr\.?|page\s*\d|bill\s*to|ship\s*to)/i;
    const candidate = lines.slice(0, 8).find((l) => !headerSkip.test(l) && /[A-Za-z]{3,}/.test(l) && l.length <= 70);
    if (candidate) supplierName = candidate.replace(/^M\/s\.?\s*/i, '').trim();
  }

  // Address (line with Road/Marg/Chowk/Dist/PIN)
  const addrLine = lines.slice(0, 14).find((l) =>
    /(road|rd\.?|marg|chowk|bazar|bazaar|market|street|nagar|colony|dist|jharkhand|bihar|delhi|kolkata|ranchi|dhanbad|hazaribagh|\b\d{6}\b)/i.test(l) &&
    !/^(bill\s*to|ship\s*to)/i.test(l)
  );
  const supplierAddress = addrLine ? addrLine.replace(/^(?:address|addr)\s*[:\-]\s*/i, '').trim() : '';

  const items = parseProductsFromText(cleanText);
  return {
    supplierName,
    supplierMobile,
    supplierGstin,
    supplierAddress,
    invoiceNumber,
    invoiceDate,
    items,
  };
}
