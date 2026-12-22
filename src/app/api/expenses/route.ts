import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireAuth, requirePermission } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { expenseSchema } from '@/lib/validation';
import { toPaise } from '@/lib/format';
import { postJournalEntry } from '@/lib/db/accounting';
import { logAudit } from '@/lib/db/transactions';
import { getErrorMessage } from '@/lib/http';

export async function GET() {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const db = getAsyncDb(auth.user.workspaceMode);
  const [expenses, categories, byCategory] = await Promise.all([
    db
      .prepare(
        `SELECT e.*, b.name AS branch_name FROM expenses e JOIN branches b ON b.id = e.branch_id
         WHERE e.business_id = ? ORDER BY e.expense_date DESC, e.created_at DESC LIMIT 150`
      )
      .all(auth.user.businessId),
    db.prepare('SELECT * FROM expense_categories WHERE business_id = ? ORDER BY name ASC').all(auth.user.businessId),
    db
      .prepare('SELECT category_name, SUM(amount_paise) AS total_paise FROM expenses WHERE business_id = ? GROUP BY category_name ORDER BY total_paise DESC')
      .all(auth.user.businessId),
  ]);
  return NextResponse.json({ expenses, categories, byCategory });
}

export async function POST(req: Request) {
  const auth = await requirePermission('add_expenses');
  if (auth.error) return auth.error;
  try {
    const body = await req.json();
    const parsed = expenseSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid expense' }, { status: 400 });
    const d = parsed.data;
    const db = getAsyncDb(auth.user.workspaceMode);
    const id = crypto.randomUUID();
    const amtPaise = toPaise(d.amountRupees);

    await db.transaction(async () => {
      await db
        .prepare(
          `INSERT INTO expenses (id, business_id, branch_id, category_name, expense_date, amount_paise, payment_mode, bank_account_id, paid_by, description, is_recurring, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(id, auth.user.businessId, d.branchId, d.categoryName, d.expenseDate, amtPaise, d.paymentMode, d.bankAccountId || null, d.paidBy || auth.user.name, d.description || null, d.isRecurring ? 1 : 0, auth.user.userId);

      const creditCode = ['bank_transfer', 'cheque', 'debit_card', 'credit_card'].includes(d.paymentMode)
        ? '1010'
        : ['upi', 'qr'].includes(d.paymentMode)
        ? '1020'
        : '1000';
      if (d.bankAccountId && creditCode === '1010') {
        await db.prepare('UPDATE bank_accounts SET current_balance_paise = current_balance_paise - ? WHERE id = ?').run(amtPaise, d.bankAccountId);
      }
      await postJournalEntry(db, {
        businessId: auth.user.businessId,
        branchId: d.branchId,
        entryDate: `${d.expenseDate}T12:00:00.000Z`,
        referenceType: 'expense',
        referenceId: id,
        narration: `Expense: ${d.categoryName}${d.description ? ' - ' + d.description : ''}`,
        createdBy: auth.user.userId,
        lines: [
          { accountCode: '5100', debitPaise: amtPaise },
          { accountCode: creditCode, creditPaise: amtPaise },
        ],
      });
      await logAudit(db, { businessId: auth.user.businessId, userId: auth.user.userId, userName: auth.user.name, action: 'ADD_EXPENSE', entityType: 'expense', entityId: id, details: { category: d.categoryName, amtPaise } });
    });
    return NextResponse.json({ ok: true, id }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}

export async function PATCH(req: Request) {
  const auth = await requirePermission('add_expenses');
  if (auth.error) return auth.error;
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const id = String(body.id || '');
    if (!id) return NextResponse.json({ error: 'Expense ID required' }, { status: 400 });
    const db = getAsyncDb(auth.user.workspaceMode);
    const old = await db
      .prepare('SELECT * FROM expenses WHERE id = ? AND business_id = ? LIMIT 1')
      .get<Record<string, unknown>>(id, auth.user.businessId);
    if (!old) return NextResponse.json({ error: 'Expense not found' }, { status: 404 });

    const newCat = String(body.categoryName || old.category_name);
    const newDate = String(body.expenseDate || old.expense_date);
    const newMode = String(body.paymentMode || old.payment_mode);
    const newDesc = body.description !== undefined ? String(body.description || '') : String(old.description || '');
    const newAmtPaise = body.amountRupees !== undefined ? toPaise(Number(body.amountRupees)) : Number(old.amount_paise);
    const oldAmtPaise = Number(old.amount_paise);
    const oldMode = String(old.payment_mode);

    await db.transaction(async () => {
      // Reverse previous bank balance if bank mode was used
      if (old.bank_account_id && ['bank_transfer', 'cheque', 'debit_card', 'credit_card'].includes(oldMode)) {
        await db.prepare('UPDATE bank_accounts SET current_balance_paise = current_balance_paise + ? WHERE id = ?').run(oldAmtPaise, String(old.bank_account_id));
      }
      // Update expense row
      await db
        .prepare(
          `UPDATE expenses SET category_name = ?, expense_date = ?, amount_paise = ?, payment_mode = ?, description = ?
           WHERE id = ? AND business_id = ?`
        )
        .run(newCat, newDate, newAmtPaise, newMode, newDesc || null, id, auth.user.businessId);
      // Apply new bank balance deduction if still bank mode
      if (old.bank_account_id && ['bank_transfer', 'cheque', 'debit_card', 'credit_card'].includes(newMode)) {
        await db.prepare('UPDATE bank_accounts SET current_balance_paise = current_balance_paise - ? WHERE id = ?').run(newAmtPaise, String(old.bank_account_id));
      }
      // Replace linked journal entry lines cleanly by reversing old entry and posting updated one
      const oldCreditCode = ['bank_transfer', 'cheque', 'debit_card', 'credit_card'].includes(oldMode) ? '1010' : ['upi', 'qr'].includes(oldMode) ? '1020' : '1000';
      const newCreditCode = ['bank_transfer', 'cheque', 'debit_card', 'credit_card'].includes(newMode) ? '1010' : ['upi', 'qr'].includes(newMode) ? '1020' : '1000';
      if (oldAmtPaise !== newAmtPaise || oldCreditCode !== newCreditCode) {
        await postJournalEntry(db, {
          businessId: auth.user.businessId,
          branchId: String(old.branch_id),
          entryDate: `${newDate}T12:00:00.000Z`,
          referenceType: 'expense_reversal',
          referenceId: id,
          narration: `Expense Edited (Reverse): ${String(old.category_name)}`,
          createdBy: auth.user.userId,
          isReversal: true,
          lines: [
            { accountCode: oldCreditCode, debitPaise: oldAmtPaise },
            { accountCode: '5100', creditPaise: oldAmtPaise },
          ],
        });
        await postJournalEntry(db, {
          businessId: auth.user.businessId,
          branchId: String(old.branch_id),
          entryDate: `${newDate}T12:00:00.000Z`,
          referenceType: 'expense',
          referenceId: id,
          narration: `Expense Edited: ${newCat}${newDesc ? ' - ' + newDesc : ''}`,
          createdBy: auth.user.userId,
          lines: [
            { accountCode: '5100', debitPaise: newAmtPaise },
            { accountCode: newCreditCode, creditPaise: newAmtPaise },
          ],
        });
      }
      await logAudit(db, { businessId: auth.user.businessId, userId: auth.user.userId, userName: auth.user.name, action: 'UPDATE_EXPENSE', entityType: 'expense', entityId: id, details: { newCat, newAmtPaise } });
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}

export async function DELETE(req: Request) {
  const auth = await requirePermission('add_expenses');
  if (auth.error) return auth.error;
  try {
    const id = new URL(req.url).searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'Expense ID required' }, { status: 400 });
    const db = getAsyncDb(auth.user.workspaceMode);
    const old = await db
      .prepare('SELECT * FROM expenses WHERE id = ? AND business_id = ? LIMIT 1')
      .get<Record<string, unknown>>(id, auth.user.businessId);
    if (!old) return NextResponse.json({ error: 'Expense not found' }, { status: 404 });

    const amtPaise = Number(old.amount_paise);
    const mode = String(old.payment_mode);
    const creditCode = ['bank_transfer', 'cheque', 'debit_card', 'credit_card'].includes(mode) ? '1010' : ['upi', 'qr'].includes(mode) ? '1020' : '1000';

    await db.transaction(async () => {
      if (old.bank_account_id && creditCode === '1010') {
        await db.prepare('UPDATE bank_accounts SET current_balance_paise = current_balance_paise + ? WHERE id = ?').run(amtPaise, String(old.bank_account_id));
      }
      await postJournalEntry(db, {
        businessId: auth.user.businessId,
        branchId: String(old.branch_id),
        referenceType: 'expense_reversal',
        referenceId: id,
        narration: `Expense Deleted (Reverse): ${String(old.category_name)}`,
        createdBy: auth.user.userId,
        isReversal: true,
        lines: [
          { accountCode: creditCode, debitPaise: amtPaise },
          { accountCode: '5100', creditPaise: amtPaise },
        ],
      });
      await db.prepare('DELETE FROM expenses WHERE id = ? AND business_id = ?').run(id, auth.user.businessId);
      await logAudit(db, { businessId: auth.user.businessId, userId: auth.user.userId, userName: auth.user.name, action: 'DELETE_EXPENSE', entityType: 'expense', entityId: id, details: { category: old.category_name, amtPaise } });
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}
