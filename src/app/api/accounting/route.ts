import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { getBalanceSheet, getProfitAndLoss, getTrialBalance, postJournalEntry } from '@/lib/db/accounting';
import { toPaise } from '@/lib/format';
import { getErrorMessage } from '@/lib/http';

export async function GET(req: Request) {
  const auth = await requirePermission('view_profit');
  if (auth.error) return auth.error;
  const db = getAsyncDb(auth.user.workspaceMode);
  const url = new URL(req.url);
  const fromDate = url.searchParams.get('from') || undefined;
  const toDate = url.searchParams.get('to') || undefined;

  const [trialBalance, profitAndLoss, balanceSheet, accounts, journalEntries, cashBook] = await Promise.all([
    getTrialBalance(db, auth.user.businessId, fromDate, toDate),
    getProfitAndLoss(db, auth.user.businessId, fromDate, toDate),
    getBalanceSheet(db, auth.user.businessId),
    db.prepare('SELECT * FROM accounts WHERE business_id = ? ORDER BY code ASC').all(auth.user.businessId),
    db.prepare('SELECT * FROM journal_entries WHERE business_id = ? ORDER BY entry_date DESC, created_at DESC LIMIT 80').all<Record<string, unknown>>(auth.user.businessId),
    db
      .prepare(
        `SELECT je.entry_date, je.entry_number, je.narration, jl.debit_paise, jl.credit_paise
         FROM journal_lines jl
         JOIN journal_entries je ON je.id = jl.journal_entry_id
         JOIN accounts a ON a.id = jl.account_id
         WHERE a.business_id = ? AND a.code = '1000'
         ORDER BY je.entry_date DESC LIMIT 100`
      )
      .all(auth.user.businessId),
  ]);

  const enrichedJournal = await Promise.all(
    journalEntries.map(async (je) => ({
      ...je,
      lines: await db
        .prepare(
          `SELECT jl.*, a.code AS account_code, a.name AS account_name
           FROM journal_lines jl JOIN accounts a ON a.id = jl.account_id WHERE jl.journal_entry_id = ?`
        )
        .all(String(je.id)),
    }))
  );

  return NextResponse.json({
    trialBalance,
    profitAndLoss,
    balanceSheet,
    accounts,
    journalEntries: enrichedJournal,
    cashBook,
  });
}

export async function POST(req: Request) {
  const auth = await requirePermission('change_settings');
  if (auth.error) return auth.error;
  try {
    const body = (await req.json()) as {
      branchId?: string;
      narration: string;
      entryDate?: string;
      lines: Array<{ accountCode: string; debitRupees?: number; creditRupees?: number; description?: string }>;
    };
    const db = getAsyncDb(auth.user.workspaceMode);
    const id = await db.transaction(() =>
      postJournalEntry(db, {
        businessId: auth.user.businessId,
        branchId: body.branchId || auth.user.defaultBranchId,
        entryDate: body.entryDate,
        referenceType: 'manual_journal',
        narration: body.narration,
        createdBy: auth.user.userId,
        lines: body.lines.map((l) => ({
          accountCode: l.accountCode,
          debitPaise: toPaise(l.debitRupees || 0),
          creditPaise: toPaise(l.creditRupees || 0),
          description: l.description,
        })),
      })
    );
    return NextResponse.json({ ok: true, id }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}
