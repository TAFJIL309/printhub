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
