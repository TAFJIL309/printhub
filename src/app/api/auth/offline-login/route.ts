import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getAsyncDb, parseJsonValue } from '@/lib/db/adapter';

// Simple in-memory IP rate limiter (15 attempts / 10 min)
const attempts = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = attempts.get(ip);
  if (!entry || entry.resetAt <= now) {
    attempts.set(ip, { count: 1, resetAt: now + 10 * 60 * 1000 });
    return true;
  }
  if (entry.count >= 15) return false;
  entry.count += 1;
  return true;
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

/**
 * Verifies the Owner-configured Offline Counter Login ID & Password (PBKDF2-SHA256)
 * so a fresh browser/EXE can bootstrap its encrypted offline verifier + POS catalog cache.
 * Does NOT grant Owner/Admin cookies or expose customer phonebooks/khata dues.
 */
export async function POST(req: Request) {
  const ip =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    'unknown';
  if (!checkRateLimit(ip)) {
    return NextResponse.json(
      { error: 'Bahut zyada galat attempts. 10 minute baad dubara try karein.' },
      { status: 429, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }

  const loginId = String(body.loginId || '').trim().toLowerCase();
  const password = String(body.password || '');
  if (!loginId || !password) {
    return NextResponse.json({ error: 'Offline Login ID aur Password dono daalein.' }, { status: 400 });
  }

  const db = getAsyncDb('production');
  const rows = await db
    .prepare("SELECT business_id, value_json FROM business_settings WHERE key = 'offline_counter_login'")
    .all<{ business_id: string; value_json: unknown }>();

  let matchedBusinessId: string | null = null;
  let matchedVerifier: Record<string, unknown> | null = null;

  for (const row of rows) {
    const parsed = parseJsonValue<Record<string, unknown> | null>(row.value_json, null);
    if (!parsed || !parsed.loginId || !parsed.saltHex || !parsed.hashHex) continue;
    if (String(parsed.loginId).toLowerCase() !== loginId) continue;

    const iterations = Math.min(250000, Math.max(50000, Number(parsed.iterations) || 100000));
    const derived = crypto
      .pbkdf2Sync(password, Buffer.from(String(parsed.saltHex), 'hex'), iterations, 32, 'sha256')
      .toString('hex');

    if (timingSafeHexEqual(derived, String(parsed.hashHex).toLowerCase())) {
      matchedBusinessId = row.business_id;
      matchedVerifier = {
        loginId: String(parsed.loginId),
        displayId: String(parsed.displayId || parsed.loginId),
        saltHex: String(parsed.saltHex),
        hashHex: String(parsed.hashHex),
        iterations,
        updatedAt: String(parsed.updatedAt || ''),
      };
      break;
    }
  }

  if (!matchedBusinessId || !matchedVerifier) {
    await new Promise((r) => setTimeout(r, 150));
    return NextResponse.json(
      { error: 'Galat Offline Login ID ya Password.' },
      { status: 401, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const business = await db
    .prepare('SELECT id, name FROM businesses WHERE id = ? LIMIT 1')
    .get<{ id: string; name: string }>(matchedBusinessId);
  const branches = await db
    .prepare('SELECT id, code, name, city, invoice_prefix, is_head_office, is_active FROM branches WHERE business_id = ? AND is_active = 1 ORDER BY is_head_office DESC, name ASC')
    .all<Record<string, unknown>>(matchedBusinessId);
  const products = await db
    .prepare(
      `SELECT p.id, p.name, p.sku, p.barcode, p.unit, p.hsn_code, p.gst_rate, p.min_stock, p.image_url,
              COALESCE(p.selling_price_paise, 0) AS selling_price_paise,
              COALESCE(p.mrp_paise, 0) AS mrp_paise,
              COALESCE(p.wholesale_price_paise, 0) AS wholesale_price_paise,
              COALESCE((SELECT SUM(qty_on_hand) FROM inventory WHERE item_id = p.id AND item_type = 'product'), 0) AS current_stock
       FROM products p
       WHERE p.business_id = ? AND p.deleted_at IS NULL AND p.is_active = 1
       ORDER BY p.name ASC`
    )
    .all<Record<string, unknown>>(matchedBusinessId)
    .catch(() => []);
  const services = await db
    .prepare(
      `SELECT s.id, s.name, s.category, s.sac_code, s.pricing_unit, s.gst_rate, s.is_area_based, s.image_url,
              COALESCE(s.selling_price_paise, 0) AS selling_price_paise
       FROM services s
       WHERE s.business_id = ? AND s.is_active = 1
       ORDER BY s.category ASC, s.name ASC`
    )
    .all<Record<string, unknown>>(matchedBusinessId)
    .catch(() => []);
  const walkin = await db
    .prepare('SELECT id, name, mobile, is_walkin, outstanding_paise FROM customers WHERE business_id = ? AND is_walkin = 1 AND deleted_at IS NULL LIMIT 1')
    .get<Record<string, unknown>>(matchedBusinessId)
    .catch(() => null);
  const upiAccounts = await db
    .prepare('SELECT id, upi_id, payee_name, is_default FROM upi_accounts WHERE business_id = ? AND is_active = 1 ORDER BY is_default DESC')
    .all<Record<string, unknown>>(matchedBusinessId)
    .catch(() => []);

  return NextResponse.json(
    {
      ok: true,
      verifier: matchedVerifier,
      meta: {
        businessId: matchedBusinessId,
        businessName: business?.name || 'PRINT HUB',
        defaultBranchId: (branches[0]?.id as string) || null,
        branches,
      },
      catalog: {
        products,
        services,
        customers: walkin ? [walkin] : [],
        bankAccounts: [],
        upiAccounts,
        savedAt: new Date().toISOString(),
      },
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
