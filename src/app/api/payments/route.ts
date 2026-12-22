import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { recordPaymentWithAllocations } from '@/lib/db/transactions';
import { toPaise } from '@/lib/format';
import { getBackendStatus } from '@/lib/supabase/status';
import { getErrorMessage } from '@/lib/http';

export async function GET() {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const db = getAsyncDb(auth.user.workspaceMode);

  const [payments, bankAccounts, upiAccounts, unpaidSales] = await Promise.all([
    db
      .prepare(
        `SELECT p.*, COALESCE(c.name, s.name, p.party_type) AS party_name
         FROM payments p
         LEFT JOIN customers c ON p.party_type = 'customer' AND c.id = p.party_id
         LEFT JOIN suppliers s ON p.party_type = 'supplier' AND s.id = p.party_id
         WHERE p.business_id = ? ORDER BY p.payment_date DESC LIMIT 100`
      )
      .all(auth.user.businessId),
    db.prepare('SELECT * FROM bank_accounts WHERE business_id = ? ORDER BY is_default DESC, bank_name ASC').all(auth.user.businessId),
    db.prepare('SELECT * FROM upi_accounts WHERE business_id = ? ORDER BY is_default DESC').all(auth.user.businessId),
    db
      .prepare(
        `SELECT s.id, s.invoice_number, s.customer_id, c.name AS customer_name, s.grand_total_paise, s.due_paise, s.sale_date
         FROM sales s JOIN customers c ON c.id = s.customer_id
         WHERE s.business_id = ? AND s.status = 'completed' AND s.due_paise > 0 ORDER BY s.sale_date ASC`
      )
      .all(auth.user.businessId),
  ]);

  const status = getBackendStatus();
  return NextResponse.json({
    payments,
    bankAccounts,
    upiAccounts,
    unpaidSales,
    gateways: {
      razorpayConfigured: status.razorpayConfigured,
      cashfreeConfigured: status.cashfreeConfigured,
    },
  });
}

export async function POST(req: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  try {
    const body = await req.json();
    const db = getAsyncDb(auth.user.workspaceMode);

    if (body.kind === 'bank') {
      if (!auth.user.isOwner && !auth.user.permissions.has('change_settings')) {
        return NextResponse.json({ error: 'Permission denied' }, { status: 403 });
      }
      if (body.accountNumber !== body.confirmAccountNumber) {
        return NextResponse.json({ error: 'Account number and confirmation do not match.' }, { status: 400 });
      }
      const id = crypto.randomUUID();
      if (body.isDefault) await db.prepare('UPDATE bank_accounts SET is_default = 0 WHERE business_id = ?').run(auth.user.businessId);
      const openPaise = toPaise(Number(body.openingBalanceRupees || 0));
      await db
        .prepare(
          `INSERT INTO bank_accounts (id, business_id, branch_id, account_nickname, holder_name, bank_name, account_number, ifsc_code, bank_branch, account_type, opening_balance_paise, current_balance_paise, is_default)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(id, auth.user.businessId, body.branchId || auth.user.defaultBranchId, body.accountNickname, body.holderName, body.bankName, body.accountNumber, body.ifscCode, body.bankBranch || null, body.accountType || 'current', openPaise, openPaise, body.isDefault ? 1 : 0);
      return NextResponse.json({ ok: true, id }, { status: 201 });
    }

    if (body.kind === 'upi') {
      if (!auth.user.isOwner && !auth.user.permissions.has('change_settings')) {
        return NextResponse.json({ error: 'Permission denied' }, { status: 403 });
      }
      const id = crypto.randomUUID();
      if (body.isDefault) await db.prepare('UPDATE upi_accounts SET is_default = 0 WHERE business_id = ?').run(auth.user.businessId);
      await db
        .prepare(
          `INSERT INTO upi_accounts (id, business_id, branch_id, bank_account_id, upi_id, payee_name, is_default)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(id, auth.user.businessId, body.branchId || auth.user.defaultBranchId, body.bankAccountId || null, body.upiId, body.payeeName, body.isDefault ? 1 : 0);
      return NextResponse.json({ ok: true, id }, { status: 201 });
    }

    if (body.kind === 'upi_set_default' && body.id) {
      if (!auth.user.isOwner && !auth.user.permissions.has('change_settings')) {
        return NextResponse.json({ error: 'Permission denied' }, { status: 403 });
      }
      await db.transaction(async () => {
        await db.prepare('UPDATE upi_accounts SET is_default = 0 WHERE business_id = ?').run(auth.user.businessId);
        await db.prepare('UPDATE upi_accounts SET is_default = 1 WHERE business_id = ? AND id = ?').run(auth.user.businessId, String(body.id));
      });
      return NextResponse.json({ ok: true });
    }

    if (body.kind === 'bank_set_default' && body.id) {
      if (!auth.user.isOwner && !auth.user.permissions.has('change_settings')) {
        return NextResponse.json({ error: 'Permission denied' }, { status: 403 });
      }
      await db.transaction(async () => {
        await db.prepare('UPDATE bank_accounts SET is_default = 0 WHERE business_id = ?').run(auth.user.businessId);
        await db.prepare('UPDATE bank_accounts SET is_default = 1 WHERE business_id = ? AND id = ?').run(auth.user.businessId, String(body.id));
      });
      return NextResponse.json({ ok: true });
    }

    const br = body.branchId || auth.user.defaultBranchId || (await db.prepare('SELECT id FROM branches WHERE business_id = ? LIMIT 1').get<{ id: string }>(auth.user.businessId))?.id;
    if (!br) throw new Error('Branch not found');

    const result = await recordPaymentWithAllocations(db, {
      businessId: auth.user.businessId,
      branchId: br,
      partyType: body.partyType === 'supplier' ? 'supplier' : 'customer',
      partyId: body.partyId,
      method: body.method || 'cash',
      bankAccountId: body.bankAccountId || null,
      upiAccountId: body.upiAccountId || null,
      amountRupees: Number(body.amountRupees),
      referenceNumber: body.referenceNumber,
      notes: body.notes,
      allocations: Array.isArray(body.allocations) ? body.allocations : [],
      userId: auth.user.userId,
      userName: auth.user.name,
    });
    return NextResponse.json({ ok: true, ...result }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}

export async function PATCH(req: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  if (!auth.user.isOwner && !auth.user.permissions.has('change_settings')) {
    return NextResponse.json({ error: 'Permission denied' }, { status: 403 });
  }
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const kind = String(body.kind || '');
    const id = String(body.id || '');
    if (!id || (kind !== 'upi' && kind !== 'bank')) {
      return NextResponse.json({ error: 'Valid kind and id required.' }, { status: 400 });
    }
    const db = getAsyncDb(auth.user.workspaceMode);
    if (kind === 'upi') {
      await db
        .prepare('UPDATE upi_accounts SET upi_id = ?, payee_name = ? WHERE id = ? AND business_id = ?')
        .run(String(body.upiId || '').trim(), String(body.payeeName || '').trim(), id, auth.user.businessId);
      return NextResponse.json({ ok: true });
    }
    await db
      .prepare(
        `UPDATE bank_accounts
         SET account_nickname = ?, holder_name = ?, bank_name = ?, ifsc_code = ?, bank_branch = ?, account_type = ?
         WHERE id = ? AND business_id = ?`
      )
      .run(
        String(body.accountNickname || ''),
        String(body.holderName || ''),
        String(body.bankName || ''),
        String(body.ifscCode || ''),
        body.bankBranch ? String(body.bankBranch) : null,
        String(body.accountType || 'current'),
        id,
        auth.user.businessId
      );
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}

export async function DELETE(req: Request) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  if (!auth.user.isOwner && !auth.user.permissions.has('change_settings')) {
    return NextResponse.json({ error: 'Permission denied' }, { status: 403 });
  }

  try {
    const url = new URL(req.url);
    const kind = url.searchParams.get('kind');
    const id = url.searchParams.get('id');
    if (!id || (kind !== 'upi' && kind !== 'bank')) {
      return NextResponse.json({ error: 'Valid kind (upi/bank) and id required.' }, { status: 400 });
    }

    const db = getAsyncDb(auth.user.workspaceMode);
    if (kind === 'upi') {
      await db.transaction(async () => {
        await db.prepare('DELETE FROM upi_accounts WHERE id = ? AND business_id = ?').run(id, auth.user.businessId);
        const def = await db
          .prepare('SELECT id FROM upi_accounts WHERE business_id = ? AND is_default = 1 LIMIT 1')
          .get<{ id: string }>(auth.user.businessId);
        if (!def) {
          const next = await db
            .prepare('SELECT id FROM upi_accounts WHERE business_id = ? LIMIT 1')
            .get<{ id: string }>(auth.user.businessId);
          if (next) {
            await db.prepare('UPDATE upi_accounts SET is_default = 1 WHERE id = ?').run(next.id);
          }
        }
      });
      return NextResponse.json({ ok: true });
    }

    await db.transaction(async () => {
      await db.prepare('DELETE FROM bank_accounts WHERE id = ? AND business_id = ?').run(id, auth.user.businessId);
      const def = await db
        .prepare('SELECT id FROM bank_accounts WHERE business_id = ? AND is_default = 1 LIMIT 1')
        .get<{ id: string }>(auth.user.businessId);
      if (!def) {
        const next = await db
          .prepare('SELECT id FROM bank_accounts WHERE business_id = ? LIMIT 1')
          .get<{ id: string }>(auth.user.businessId);
        if (next) {
          await db.prepare('UPDATE bank_accounts SET is_default = 1 WHERE id = ?').run(next.id);
        }
      }
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}
