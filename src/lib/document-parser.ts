export interface ExtractedProductRow {
  sku: string;
  name: string;
  qty: number;
  purchasePrice: number;
  mrp: number;
  sellingPrice: number;
  unit: string;
  gstRate: number;
  hsnCode?: string;
  category?: string;
  amount?: number;
  sourceLine?: string;
}

const UNITS = [
  'pcs', 'pc', 'piece', 'pieces', 'nos', 'no', 'ea', 'each',
  'ream', 'reams', 'rm', 'pack', 'packs', 'pkt', 'pkts', 'packet',
  'box', 'boxes', 'bx', 'set', 'sets', 'roll', 'rolls', 'rl',
  'sheet', 'sheets', 'sht', 'bottle', 'btl', 'ltr', 'litre', 'ml',
  'kg', 'kgs', 'gm', 'g', 'mtr', 'm', 'ft', 'sqft', 'dozen', 'dz', 'bundle', 'pad', 'book', 'bag', 'carton', 'ctn', 'unit', 'units',
];

const UNIT_SET = new Set(UNITS);

function normalizeUnit(raw: string | undefined): string {
  const u = String(raw || '').toLowerCase().replace(/\./g, '').trim();
  if (['pc', 'piece', 'pieces', 'nos', 'no', 'ea', 'each', 'unit', 'units'].includes(u)) return 'pcs';
  if (['reams', 'rm'].includes(u)) return 'ream';
  if (['packs', 'pkt', 'pkts', 'packet'].includes(u)) return 'pack';
  if (['boxes', 'bx'].includes(u)) return 'box';
  if (['sets'].includes(u)) return 'set';
  if (['rolls', 'rl'].includes(u)) return 'roll';
  if (['sheets', 'sht'].includes(u)) return 'sheet';
  if (['btl'].includes(u)) return 'bottle';
  if (['litre'].includes(u)) return 'ltr';
  if (['kgs'].includes(u)) return 'kg';
  if (['dz'].includes(u)) return 'dozen';
  if (['ctn'].includes(u)) return 'carton';
  return UNIT_SET.has(u) ? u : 'pcs';
}

function makeSku(name: string, idx: number): string {
  const clean = name.toUpperCase().replace(/[^A-Z0-9]+/g, '').slice(0, 6) || 'ITEM';
  return `IMP-${clean}-${String(idx + 1).padStart(2, '0')}`;
}

export function guessProductCategory(name: string): string {
  const n = name.toLowerCase();
  if (/(a4|a3|paper|copier|bond|sheet|art card|jk|century|bindal|gsm)/i.test(n)) return 'Paper & Sheets';
  if (/(ink|toner|cartridge|refill|ribbon|cmyk|drum|powder)/i.test(n)) return 'Ink & Toner';
  if (/(flex|vinyl|banner|star|sunboard|acrylic|one way|roll)/i.test(n)) return 'Flex & Media';
  if (/(frame|glass|lamination|pouch|spiral|comb|binding|mug|t-shirt|id card|lanyard)/i.test(n)) return 'Photo & Finishing';
  if (/(pen|marker|tape|glue|staple|scissor|cutter|folder|file|register|envelope)/i.test(n)) return 'Stationery';
  return 'Retail';
}

function cleanNumToken(token: string): number | null {
  let s = String(token || '').trim();
  if (!s) return null;
  // Remove currency symbols, slashes, trailing hyphens from Indian amounts like "1,250.00/-"
  s = s.replace(/[₹$€£]|rs\.?|inr|\/-/gi, '').replace(/\s+/g, '');
  // Remove thousands commas
  s = s.replace(/,/g, '');
  // Guard against OCR confusing lone letters, only fix obvious O/l inside numeric tokens
  if (!/\d/.test(s)) return null;
  s = s.replace(/[Oo]/g, '0').replace(/^[Il]/, '1').replace(/[Il]$/, '1');
  if (!/^\d+(?:\.\d{1,3})?$/.test(s)) return null;
  const val = Number(s);
  return Number.isFinite(val) ? val : null;
}

function isNoiseLine(line: string): boolean {
  const l = line.trim();
  if (l.length < 3) return true;
  if (/^[\d\s\-_/.,:|()#*+=]+$/.test(l)) return true; // pure numbers/punctuation
  if (
    /^(tax\s*invoice|invoice|bill\s*of\s*supply|cash\s*memo|credit\s*memo|debit\s*note|estimate|quotation|challan|original\s*for|duplicate\s*for|triplicate|buyer'?s?\s*(?:order|ref)|other\s*ref|supplier'?s?\s*ref|reference\s*no|ref\.?\s*no|order\s*(?:no|date)|challan\s*(?:no|date)|dispatch(?:ed)?\s*(?:doc|through|via|by)?|destination|motor\s*vehicle|bill\s*of\s*lading|lr[\s/-]*rr|mode\s*\/\s*terms|terms\s*of\s*(?:delivery|payment)|delivery\s*(?:note|date|terms|address)|due\s*(?:on|date|by|days|amt|amount|balance)?\b|payment\s*(?:due|terms|mode|details|method)|balance\s*(?:due|amt|amount|payable|b\/f|c\/f)?|opening\s*bal|closing\s*bal|previous\s*bal|current\s*bal|net\s*payable|amount\s*payable|amount\s*paid|cash\s*received|change\s*return|advance\s*paid|discount|freight|shipping|packing|forwarding|loading|unloading|tcs|tds|supplier|vendor|sold\s*by|bill\s*to|ship\s*to|consignee|date\b|dated\b|gstin|pan\s*no|cin\s*no|state\s*code|place\s*of\s*supply|reverse\s*charge|vehicle|transport|e-?way|irn|ack\s*no|terms|declaration|jurisdiction|subject\s*to|bank\s*name|a\/c|account|branch|ifsc|swift|upi|authorized|authorised|signatory|signature|for\s+[a-z\s]+$|thank\s*you|visit\s*again|powered\s*by|computer\s*generated|page\s*\d|sub\s*total|subtotal|grand\s*total|net\s*total|gross\s*total|bill\s*total|total\s*(?:amount|tax|gst|qty|value|payable|inr|rs|:|\|)|tax\s*amount|total\s*tax|gst\s*amount|cgst|sgst|igst|utgst|vat\b|cess|round\s*off|rounding|taxable\s*(?:value|amt)|amount\s*(?:in\s*words|chargeable)|rupees\s+|phone|mob|mobile|tel|email|web|www\.|http|hsn\/?sac\s*summary)/i.test(
      l
    )
  ) {
    return true;
  }
  if (/^(sr\.?\s*no|sl\.?\s*no|s\.?\s*no|item\s*(?:name|code|desc)|description|particulars|product\s*name|goods|hsn|sac)\b/i.test(l) && /(qty|rate|price|amount|amt|unit|tax|gst)/i.test(l)) {
    return true;
  }
  // Skip standalone invoice metadata phrases anywhere on the line (e.g. "Inv No: 12 Due On: 24-12-2026")
  if (/\b(due\s*on|due\s*date|terms\s*of\s*delivery|terms\s*of\s*payment|mode\/terms|buyer'?s?\s*order|other\s*references?|dispatched\s*through|bill\s*of\s*lading|motor\s*vehicle\s*no|gstin\/uin|e\.?\s*&\s*o\.?\s*e)\b/i.test(l)) {
    return true;
  }
  // Skip standalone GSTIN / email / phone lines
  if (/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/i.test(l)) return true;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(l)) return true;
  return false;
}

/**
 * Given extracted numeric columns on a row, intelligently resolves:
 * HSN code, GST %, Quantity, Purchase Rate, Line Amount, and Selling/MRP price.
 */
function inferItemNumbers(rawTokens: string[], fallbackUnit?: string): {
  qty: number;
  purchasePrice: number;
  amount: number;
  mrp: number;
  sellingPrice: number;
  gstRate: number;
  hsnCode: string;
  unit: string;
} | null {
  let gstRate = 0;
  let hsnCode = '';
  let unit = normalizeUnit(fallbackUnit);
  const nums: number[] = [];

  for (const tok of rawTokens) {
    const trimmed = tok.trim();
    if (!trimmed) continue;

    // GST percentage token like "18%" or "12 %"
    const pctMatch = trimmed.match(/^(\d{1,2}(?:\.\d)?)\s*%$/);
    if (pctMatch) {
      const p = Number(pctMatch[1]);
      if ([0, 5, 12, 18, 28].includes(p)) {
        gstRate = p;
        continue;
      }
    }

    // Check pure unit token
    const unitClean = trimmed.toLowerCase().replace(/[.,]/g, '');
    if (UNIT_SET.has(unitClean)) {
      unit = normalizeUnit(unitClean);
      continue;
    }

    // Qty + unit fused like "10pcs" or "20ream"
    const fused = trimmed.match(/^(\d+(?:\.\d+)?)\s*([a-zA-Z]{2,8})\.?$/);
    if (fused && UNIT_SET.has(fused[2].toLowerCase())) {
      nums.push(Number(fused[1]));
      unit = normalizeUnit(fused[2]);
      continue;
    }

    // HSN/SAC code (4, 6, or 8 digits integer with no decimal or currency symbol)
    if (/^\d{4}(\d{2})?(\d{2})?$/.test(trimmed) && !hsnCode && Number(trimmed) >= 1000 && !trimmed.startsWith('202')) {
      // Only treat as HSN if there are at least 2 other numbers on the line or length >= 6
      if (trimmed.length >= 6 || rawTokens.length >= 4) {
        hsnCode = trimmed;
        continue;
      }
    }

    const n = cleanNumToken(trimmed);
    if (n !== null) nums.push(n);
  }

  if (nums.length === 0) return null;

  let qty = 1;
  let purchasePrice = 0;
  let amount = 0;
  let mrp = 0;

  if (nums.length === 1) {
    purchasePrice = nums[0];
    amount = nums[0];
  } else if (nums.length === 2) {
    const [a, b] = nums;
    if (a > 0 && a <= 5000 && b >= a) {
      qty = a;
      purchasePrice = b;
      amount = Math.round(a * b * 100) / 100;
    } else {
      purchasePrice = a;
      amount = b;
      qty = a > 0 ? Math.max(1, Math.round(b / a)) : 1;
    }
  } else {
    // Try to detect exact triplet Qty * Rate ≈ Amount from right-hand side!
    let matchedTriplet = false;
    for (let i = nums.length - 1; i >= 2; i--) {
      const amt = nums[i];
      for (let rIdx = i - 1; rIdx >= 1; rIdx--) {
        const rate = nums[rIdx];
        for (let qIdx = 0; qIdx < rIdx; qIdx++) {
          const q = nums[qIdx];
          if (q > 0 && q < 100000 && rate > 0 && amt > 0) {
            const expected = q * rate;
            const tol = Math.max(1, amt * 0.04); // 4% tolerance for rounding/minor discount
            if (Math.abs(expected - amt) <= tol) {
              qty = q;
              purchasePrice = rate;
              amount = amt;
              // Check if an extra column is GST% (5/12/18/28) or MRP
              for (let k = 0; k < nums.length; k++) {
                if (k === qIdx || k === rIdx || k === i) continue;
                const extra = nums[k];
                if (!gstRate && [5, 12, 18, 28].includes(extra) && k > rIdx) {
                  gstRate = extra;
                } else if (extra > rate && extra <= rate * 3.5 && mrp === 0) {
                  mrp = extra;
                }
              }
              matchedTriplet = true;
              break;
            }
            // Check tax-inclusive line amount: q * rate * (1 + gst/100) ≈ amt
            if (gstRate > 0 && Math.abs(expected * (1 + gstRate / 100) - amt) <= Math.max(1.5, amt * 0.05)) {
              qty = q;
              purchasePrice = rate;
              amount = amt;
              matchedTriplet = true;
              break;
            }
          }
        }
        if (matchedTriplet) break;
      }
      if (matchedTriplet) break;
    }

    if (!matchedTriplet) {
      // Fallback: typical Indian invoice order [Qty, Rate, Amount] or [MRP, Qty, Rate, Amount]
      qty = nums[0] > 0 && nums[0] < 50000 ? nums[0] : 1;
      purchasePrice = nums[1];
      amount = nums[nums.length - 1];
      if (nums.length >= 4 && [5, 12, 18, 28].includes(nums[nums.length - 2])) {
        gstRate = gstRate || nums[nums.length - 2];
      }
      // If Rate looks missing or swapped, derive rate from Amount / Qty
      if (qty > 0 && amount > 0 && purchasePrice > 0 && Math.abs(qty * purchasePrice - amount) > Math.max(2, amount * 0.25)) {
        const derived = Math.round((amount / qty) * 100) / 100;
        if (derived > 0 && derived < 500000) purchasePrice = derived;
      }
    }
  }

  if (qty <= 0 || qty > 100000 || purchasePrice > 1000000) return null;
  // Auto-suggest selling price (+20% margin) when invoice only shows purchase cost
  const sellingPrice = mrp > purchasePrice ? mrp : purchasePrice > 0 ? Math.round(purchasePrice * 1.2) : 0;
  const finalMrp = Math.max(sellingPrice, mrp);

  return {
    qty: Math.round(qty * 100) / 100,
    purchasePrice: Math.round(purchasePrice * 100) / 100,
    amount: Math.round(amount * 100) / 100,
    mrp: Math.round(finalMrp * 100) / 100,
    sellingPrice: Math.round(sellingPrice * 100) / 100,
    gstRate,
    hsnCode,
    unit,
  };
}

const MONTH_MAP: Record<string, string> = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', sept: '09', oct: '10', nov: '11', dec: '12',
};

// Matches Tally "Due on" & Indian bill dates: 8-Jul-24, 08-Jul-2024, 12/Aug/25, 08/07/2024, 2024-07-08, 24.12.2026
const INLINE_DATE_RE = /\b(?:\d{1,2}[\s\-/.](?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[\s\-/.]\d{2,4}|\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}|20\d{2}[/\-.]\d{1,2}[/\-.]\d{1,2})\b/gi;

function stripDatesFromLine(s: string): string {
  return s
    .replace(INLINE_DATE_RE, ' ')
    .replace(/\|\s*\|/g, '|')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[-:|,.\s]+|[-:|,.\s]+$/g, '')
    .trim();
}

/**
 * Deeply parses extracted text lines from PDF invoices, OCR photos, or pasted
 * supplier lists into structured inventory rows with HSN, GST%, Purchase/Selling/MRP,
 * Unit, Qty, and auto-guessed Category.
 */
export function parseProductsFromText(rawText: string): ExtractedProductRow[] {
  const rawLines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/[\u2013\u2014]/g, '-').replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 2);

  // Detect default header-level GST rate hint if invoice mentions e.g. "GST @ 18%"
  const out: ExtractedProductRow[] = [];
  let pendingNamePrefix = '';

  for (const rawLine of rawLines) {
    if (isNoiseLine(rawLine)) {
      pendingNamePrefix = '';
      continue;
    }
    // Strip Tally "Due On" dates (e.g. "8-Jul-24", "24/12/2026") so they never stick to product names
    const line = stripDatesFromLine(rawLine);
    if (!line || line.length < 2 || isNoiseLine(line)) {
      continue;
    }

    // 1. Delimited table row (from PDF Y/X extraction, tab copy, or user manual "Name | Qty | Cost | Sell | Unit")
    if (line.includes('|') || line.includes('\t')) {
      const cols = line
        .split(/[|\t]/)
        .map((c) => c.trim())
        .filter(Boolean);

      if (cols.length >= 2) {
        // Strip leading serial number column ("1", "2.", "01)")
        let startIdx = 0;
        if (/^\d{1,3}[.)]?$/.test(cols[0]) && cols.length >= 3) {
          startIdx = 1;
        }
        const rest = cols.slice(startIdx);
        // Find the first text column that contains letters (item name)
        const nameIdx = rest.findIndex((c) => /[A-Za-z]{2,}/.test(c) && !UNIT_SET.has(c.toLowerCase()));
        if (nameIdx >= 0) {
          const name = rest[nameIdx].replace(/^\d{1,3}[.)]\s*/, '').trim();
          const afterCols = rest.slice(nameIdx + 1);
          const inferred = inferItemNumbers(afterCols.flatMap((c) => c.split(/\s+/)));
          if (inferred && name.length >= 2) {
            const fullName = pendingNamePrefix ? `${pendingNamePrefix} ${name}` : name;
            pendingNamePrefix = '';
            // If user explicitly gave pipe format "Name | Qty | Cost | Sell | Unit"
            const isExplicit5 =
              line.includes('|') &&
              afterCols.length >= 3 &&
              afterCols.length <= 5 &&
              afterCols.slice(0, 3).every((c) => cleanNumToken(c) !== null);
            const explicitPurchase = isExplicit5 ? (cleanNumToken(afterCols[1]) ?? inferred.purchasePrice) : inferred.purchasePrice;
            const explicitSell = isExplicit5 ? (cleanNumToken(afterCols[2]) ?? inferred.sellingPrice) : inferred.sellingPrice;
            const explicitQty = isExplicit5 ? (cleanNumToken(afterCols[0]) ?? inferred.qty) : inferred.qty;
            const explicitUnit = isExplicit5 && afterCols[3] ? normalizeUnit(afterCols[3]) : inferred.unit;
            const finalSell = isExplicit5 ? explicitSell : inferred.sellingPrice;
            const finalMrp = Math.max(finalSell, inferred.mrp);

            out.push({
              sku: makeSku(fullName, out.length),
              name: fullName.slice(0, 140),
              qty: Math.max(0, explicitQty),
              purchasePrice: Math.max(0, explicitPurchase),
              sellingPrice: Math.max(0, finalSell),
              mrp: Math.max(0, finalMrp),
              unit: explicitUnit,
              gstRate: inferred.gstRate,
              hsnCode: inferred.hsnCode,
              category: guessProductCategory(fullName),
              amount: isExplicit5 ? Math.round(explicitQty * explicitPurchase * 100) / 100 : inferred.amount,
              sourceLine: line,
            });
            continue;
          }
        }
      }
    }

    // 2. Explicit WhatsApp / manual shorthand: "A4 Paper 20 ream @ 210" or "Blue Pen - 50 pcs Rs 15"
    const atMatch = line.match(
      /^(?:\d{1,3}[.)]\s*)?([A-Za-z0-9\s\-&/().×]+?)\s*[-:,]?\s*(\d+(?:\.\d+)?)\s*(pcs?|piece|nos|reams?|packs?|pkt|box(?:es)?|sets?|rolls?|sheets?|bottles?|ltr|kg)?\s*(?:@|rs\.?|₹|rate|x)\s*(\d+(?:\.\d+)?)(?:\s*(?:mrp|sell|sp)\s*[:₹]?\s*(\d+(?:\.\d+)?))?/i
    );
    if (atMatch) {
      const name = (pendingNamePrefix ? `${pendingNamePrefix} ` : '') + atMatch[1].trim();
      pendingNamePrefix = '';
      if (name.length >= 2 && /[a-zA-Z]/.test(name)) {
        const qty = Math.max(1, Number(atMatch[2]));
        const rate = Math.max(0, Number(atMatch[4]));
        const explicitSell = atMatch[5] ? Number(atMatch[5]) : 0;
        const selling = explicitSell > 0 ? explicitSell : Math.round(rate * 1.2);
        out.push({
          sku: makeSku(name, out.length),
          name: name.slice(0, 140),
          qty,
          purchasePrice: rate,
          sellingPrice: selling,
          mrp: selling,
          unit: normalizeUnit(atMatch[3]),
          gstRate: 0,
          category: guessProductCategory(name),
          amount: Math.round(qty * rate * 100) / 100,
          sourceLine: line,
        });
        continue;
      }
    }

    // 3. Space-separated OCR invoice table row:
    //    e.g. "1 JK Copier A4 75 GSM 4802 10 ream 210.00 12% 2352.00"
    //    AND simple "Item Name + Price" lines: "Epson Ink Black 420", "JK Copier Paper Rs. 220"
    const stripped = line.replace(/^\d{1,3}[.)]?\s+/, '').replace(/[|\]!]+$/g, '').trim();
    const tokens = stripped.split(/\s+/);
    // Find where numeric tail starts (scan from right while tokens are numbers/units/percent/currency)
    let splitAt = tokens.length;
    for (let i = tokens.length - 1; i >= 1; i--) {
      const tk = tokens[i];
      const lower = tk.toLowerCase().replace(/[.,]/g, '');
      const combinedUnit = tk.match(/^(\d+(?:\.\d+)?)([a-z]{2,8})\.?$/i);
      const isCombinedQtyUnit = Boolean(combinedUnit && UNIT_SET.has(combinedUnit[2].toLowerCase()));
      const isTailToken =
        cleanNumToken(tk) !== null ||
        /^\d{1,2}(?:\.\d)?%$/.test(tk) ||
        UNIT_SET.has(lower) ||
        isCombinedQtyUnit ||
        /^(rs\.?|inr|₹|\/-)$/i.test(tk);
      if (isTailToken) {
        splitAt = i;
      } else {
        break;
      }
    }

    const namePart = tokens.slice(0, splitAt).join(' ').replace(/[-:.,|]+$/, '').trim();
    const numTokens = tokens.slice(splitAt);
    const isLikelySinglePriceLine = (() => {
      if (numTokens.length !== 1) return false;
      const rawTok = numTokens[0];
      const n = cleanNumToken(rawTok);
      if (n === null || n <= 0 || n > 100000) return false;
      // Avoid grabbing invoice dates/years, pincodes, or phone fragments unless marked with decimal/currency
      const hasCurrencyOrDecimal = /[₹.]|rs\.?|\/-/i.test(rawTok);
      if (!hasCurrencyOrDecimal && n >= 2020 && n <= 2035 && Number.isInteger(n)) return false;
      if (!hasCurrencyOrDecimal && rawTok.replace(/,/g, '').length >= 6 && Number.isInteger(n)) return false;
      // Must not be an invoice header/footer word like "Due On", "Dated", "Invoice", "Balance"
      if (/\b(due|dated|terms|balance|payable|invoice|order|ref|delivery|gst|cgst|sgst|igst|tax|total|subtotal|round\s*off|advance|paid|discount|amount|rupees|cash|upi|bank|neft|rtgs|cheque|challan|lading|vehicle|destination|dispatch|address|state|code|pin|mobile|phone|email|branch|ifsc|account|on)\b/i.test(namePart)) {
        return false;
      }
      return namePart.split(/\s+/).length >= 1 && /[A-Za-z]{3,}/.test(namePart);
    })();

    if (namePart.length >= 2 && /[A-Za-z]{2,}/.test(namePart) && (numTokens.length >= 2 || isLikelySinglePriceLine)) {
      const inferred = inferItemNumbers(numTokens);
      if (inferred) {
        const fullName = (pendingNamePrefix ? `${pendingNamePrefix} ` : '') + namePart;
        pendingNamePrefix = '';
        out.push({
          sku: makeSku(fullName, out.length),
          name: fullName.slice(0, 140),
          qty: inferred.qty,
          purchasePrice: inferred.purchasePrice,
          sellingPrice: inferred.sellingPrice,
          mrp: inferred.mrp,
          unit: inferred.unit,
          gstRate: inferred.gstRate,
          hsnCode: inferred.hsnCode,
          category: guessProductCategory(fullName),
          amount: inferred.amount,
          sourceLine: line,
        });
        continue;
      }
    }

    // 4. Multi-line item support: short product description line right before a numeric line
    if (numTokens.length === 0 && line.length >= 4 && line.length <= 55 && /[A-Za-z]{3,}/.test(line) && !/:/.test(line)) {
      pendingNamePrefix = line;
    } else if (pendingNamePrefix && numTokens.length >= 2 && namePart.length <= 2) {
      const inferred = inferItemNumbers(tokens);
      if (inferred) {
        out.push({
          sku: makeSku(pendingNamePrefix, out.length),
          name: pendingNamePrefix.slice(0, 140),
          qty: inferred.qty,
          purchasePrice: inferred.purchasePrice,
          sellingPrice: inferred.sellingPrice,
          mrp: inferred.mrp,
          unit: inferred.unit,
          gstRate: inferred.gstRate,
          hsnCode: inferred.hsnCode,
          category: guessProductCategory(pendingNamePrefix),
          amount: inferred.amount,
          sourceLine: `${pendingNamePrefix} ${line}`,
        });
        pendingNamePrefix = '';
      }
    } else {
      pendingNamePrefix = '';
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
 * and deeply parsed line items from real PDF / photo OCR / invoice text.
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

  // Date (YYYY-MM-DD, DD-MM-YYYY, DD/MM/YYYY, or Tally DD-MMM-YY like "8-Jul-24")
  let invoiceDate = '';
  const isoDate = cleanText.match(/\b(20\d{2})[-/](0?[1-9]|1[0-2])[-/](0?[1-9]|[12]\d|3[01])\b/);
  const inDate = cleanText.match(/\b(0?[1-9]|[12]\d|3[01])[-/](0?[1-9]|1[0-2])[-/](20\d{2})\b/);
  const monDate = cleanText.match(/\b(0?[1-9]|[12]\d|3[01])[\s\-/.](jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[\s\-/.](\d{2,4})\b/i);
  if (isoDate) {
    invoiceDate = `${isoDate[1]}-${isoDate[2].padStart(2, '0')}-${isoDate[3].padStart(2, '0')}`;
  } else if (inDate) {
    invoiceDate = `${inDate[3]}-${inDate[2].padStart(2, '0')}-${inDate[1].padStart(2, '0')}`;
  } else if (monDate) {
    const yr = monDate[3].length === 2 ? `20${monDate[3]}` : monDate[3];
    const mo = MONTH_MAP[monDate[2].toLowerCase()] || '01';
    invoiceDate = `${yr}-${mo}-${monDate[1].padStart(2, '0')}`;
  }

  // Supplier Name (explicit label first, otherwise top business line)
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
