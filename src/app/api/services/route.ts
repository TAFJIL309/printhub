import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireAuth, requirePermission } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { DEFAULT_PRINTING_SERVICES } from '@/lib/constants';
import { nextTableCode } from '@/lib/db/sequences';
import { serviceSchema } from '@/lib/validation';
import { toPaise } from '@/lib/format';
import { getErrorMessage } from '@/lib/http';

export async function GET(req: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const db = getAsyncDb(auth.user.workspaceMode);
  const q = (new URL(req.url).searchParams.get('q') || '').trim().toLowerCase();
  const rows = q
    ? await db
        .prepare(
          `SELECT * FROM services WHERE business_id = ? AND is_active = 1
           AND (lower(name) LIKE ? OR lower(category) LIKE ? OR lower(code) LIKE ? OR lower(COALESCE(material_type,'')) LIKE ?)
           ORDER BY category ASC, name ASC`
        )
        .all(auth.user.businessId, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`)
    : await db
        .prepare('SELECT * FROM services WHERE business_id = ? AND is_active = 1 ORDER BY category ASC, name ASC')
        .all(auth.user.businessId);
  return NextResponse.json({ services: rows });
}

export async function POST(req: Request) {
  const auth = await requirePermission('change_settings');
  if (auth.error) return auth.error;
  try {
    const body = await req.json();
    const db = getAsyncDb(auth.user.workspaceMode);

    // #10 — One-click idempotent seeding of standard printing rate catalog (ZERO demo sales/customers!)
    if (body?.action === 'seed_defaults') {
      let inserted = 0;
      await db.transaction(async () => {
        for (const s of DEFAULT_PRINTING_SERVICES) {
          const exists = await db
            .prepare('SELECT id FROM services WHERE business_id = ? AND (code = ? OR lower(name) = lower(?)) LIMIT 1')
            .get<{ id: string }>(auth.user.businessId, s.code, s.name);
          if (exists) continue;
          const sid = crypto.randomUUID();
          await db
            .prepare(
              `INSERT INTO services (
                id, business_id, code, name, category, material_type, print_quality, image_url,
                pricing_unit, cost_price_paise, selling_price_paise, min_charge_paise,
                gst_rate, wastage_percent, is_area_based, is_active
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 5, ?, 1)`
            )
            .run(
              sid,
              auth.user.businessId,
              s.code,
              s.name,
              s.category,
              s.material ?? null,
              s.quality ?? null,
              s.image ?? null,
              s.unit,
              toPaise(s.cost),
              toPaise(s.price),
              toPaise(s.minCharge),
              s.isArea ? 1 : 0
            );
          await db
            .prepare(
              `INSERT INTO service_rates (id, service_id, label, rate_paise, min_qty, is_default)
               VALUES (?, ?, 'Standard Rate', ?, 1, 1)`
            )
            .run(crypto.randomUUID(), sid, toPaise(s.price));
          inserted++;
        }
      });
      return NextResponse.json({ ok: true, inserted, totalCatalog: DEFAULT_PRINTING_SERVICES.length });
    }

    const parsed = serviceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid service' }, { status: 400 });
    }
    const d = parsed.data;
    const id = crypto.randomUUID();
    const code =
      d.code ||
      (await nextTableCode(db, {
        table: 'services',
        column: 'code',
        businessId: auth.user.businessId,
        prefix: 'SRV-',
        startAt: 1,
        pad: 3,
      }));

    await db.transaction(async () => {
      await db
        .prepare(
          `INSERT INTO services (
            id, business_id, code, name, category, material_type, print_quality, image_url,
            sac_code, pricing_unit, cost_price_paise, selling_price_paise, min_charge_paise,
            gst_rate, est_production_mins, design_charge_paise, labour_charge_paise,
            wastage_percent, raw_material_id, raw_material_per_unit, is_area_based
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id, auth.user.businessId, code, d.name, d.category, d.materialType ?? null, d.printQuality ?? null,
          d.imageUrl ?? null, d.sacCode ?? null, d.pricingUnit, toPaise(d.costPriceRupees),
          toPaise(d.sellingPriceRupees), toPaise(d.minChargeRupees), d.gstRate, d.estProductionMins,
          toPaise(d.designChargeRupees), toPaise(d.labourChargeRupees), d.wastagePercent,
          d.rawMaterialId ?? null, d.rawMaterialPerUnit, d.isAreaBased ? 1 : 0
        );
      await db
        .prepare(
          `INSERT INTO service_rates (id, service_id, label, rate_paise, min_qty, is_default)
           VALUES (?, ?, 'Standard Rate', ?, 1, 1)`
        )
        .run(crypto.randomUUID(), id, toPaise(d.sellingPriceRupees));
    });
    return NextResponse.json({ ok: true, id, code }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}

/**
 * Update a master service/material rate in DB — atomically deletes old service_rates rows
 * and inserts the fresh rate so every calculator, Print Order & POS screen uses the new rate.
 */
export async function PATCH(req: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  if (!auth.user.isOwner && !auth.user.permissions.has('change_settings') && !auth.user.permissions.has('create_bills')) {
    return NextResponse.json({ error: 'Permission denied to update rates.' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as {
      id?: string;
      name?: string;
      materialType?: string;
      category?: string;
      pricingUnit?: string;
      sellingPriceRupees?: number;
      costPriceRupees?: number;
      minChargeRupees?: number;
      gstRate?: number;
      isAreaBased?: boolean;
    };

    const newPrice = Number(body.sellingPriceRupees);
    if (!Number.isFinite(newPrice) || newPrice < 0) {
      return NextResponse.json({ error: 'Enter a valid non-negative rate.' }, { status: 400 });
    }
    const pricePaise = toPaise(newPrice);
    const db = getAsyncDb(auth.user.workspaceMode);

    const updated = await db.transaction(async () => {
      let existing: Record<string, unknown> | undefined;
      if (body.id) {
        existing = await db
          .prepare('SELECT * FROM services WHERE id = ? AND business_id = ?')
          .get<Record<string, unknown>>(body.id, auth.user.businessId);
      } else if (body.name) {
        existing = await db
          .prepare('SELECT * FROM services WHERE business_id = ? AND (lower(name) = lower(?) OR lower(COALESCE(material_type,\'\')) = lower(?)) LIMIT 1')
          .get<Record<string, unknown>>(auth.user.businessId, body.name.trim(), body.name.trim());
      }

      if (existing) {
        const sid = String(existing.id);
        await db
          .prepare(
            `UPDATE services SET
               name = ?,
               material_type = ?,
               category = ?,
               selling_price_paise = ?,
               cost_price_paise = ?,
               min_charge_paise = ?,
               gst_rate = ?,
               updated_at = datetime('now')
             WHERE id = ? AND business_id = ?`
          )
          .run(
            body.name?.trim() || String(existing.name),
            body.materialType !== undefined ? body.materialType : (existing.material_type ?? null),
            body.category?.trim() || String(existing.category),
            pricePaise,
            body.costPriceRupees !== undefined ? toPaise(body.costPriceRupees) : Number(existing.cost_price_paise || 0),
            body.minChargeRupees !== undefined ? toPaise(body.minChargeRupees) : Number(existing.min_charge_paise || 0),
            body.gstRate !== undefined ? Number(body.gstRate) : Number(existing.gst_rate || 0),
            sid,
            auth.user.businessId
          );

        // Delete old rate rows & insert clean replacement rate row (tenant-scoped via parent service)
        await db
          .prepare('DELETE FROM service_rates WHERE service_id = ? AND service_id IN (SELECT id FROM services WHERE id = ? AND business_id = ?)')
          .run(sid, sid, auth.user.businessId);
        await db
          .prepare(
            `INSERT INTO service_rates (id, service_id, label, rate_paise, min_qty, is_default)
             VALUES (?, ?, 'Standard Rate', ?, 1, 1)`
          )
          .run(crypto.randomUUID(), sid, pricePaise);

        return { id: sid, name: body.name?.trim() || String(existing.name), sellingPricePaise: pricePaise, replaced: true };
      }

      // Create new master service/material rate when edited from Flex Calculator for a brand-new item
      if (!body.name?.trim()) throw new Error('Service name is required.');
      const sid = crypto.randomUUID();
      const code = await nextTableCode(db, {
        table: 'services',
        column: 'code',
        businessId: auth.user.businessId,
        prefix: 'SRV-',
        startAt: 1,
        pad: 3,
      });
      await db
        .prepare(
          `INSERT INTO services (
            id, business_id, code, name, category, material_type, pricing_unit,
            cost_price_paise, selling_price_paise, min_charge_paise, gst_rate, is_area_based, is_active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
        )
        .run(
          sid,
          auth.user.businessId,
          code,
          body.name.trim(),
          body.category?.trim() || 'Large Format',
          body.materialType || body.name.trim(),
          body.pricingUnit || 'sq_ft',
          body.costPriceRupees !== undefined ? toPaise(body.costPriceRupees) : 0,
          pricePaise,
          body.minChargeRupees !== undefined ? toPaise(body.minChargeRupees) : 0,
          body.gstRate !== undefined ? Number(body.gstRate) : 0,
          body.isAreaBased !== undefined ? (body.isAreaBased ? 1 : 0) : 1
        );
      await db
        .prepare(
          `INSERT INTO service_rates (id, service_id, label, rate_paise, min_qty, is_default)
           VALUES (?, ?, 'Standard Rate', ?, 1, 1)`
        )
        .run(crypto.randomUUID(), sid, pricePaise);
      return { id: sid, name: body.name.trim(), sellingPricePaise: pricePaise, replaced: false };
    });

    return NextResponse.json({ ok: true, ...updated });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}

export async function DELETE(req: Request) {
  const auth = await requirePermission('change_settings');
  if (auth.error) return auth.error;
  const id = new URL(req.url).searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'Service id required.' }, { status: 400 });
  const db = getAsyncDb(auth.user.workspaceMode);
  await db.transaction(async () => {
    await db
      .prepare('DELETE FROM service_rates WHERE service_id IN (SELECT id FROM services WHERE id = ? AND business_id = ?)')
      .run(id, auth.user.businessId);
    await db.prepare('DELETE FROM services WHERE business_id = ? AND id = ?').run(auth.user.businessId, id);
  });
  return NextResponse.json({ ok: true });
}
