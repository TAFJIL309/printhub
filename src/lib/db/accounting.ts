import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { AsyncDb } from './adapter';

export interface JournalLineInput {
  accountCode: string;
  debitPaise?: number;
  creditPaise?: number;
  description?: string;
}

export async function postJournalEntry(
  db: AsyncDb,
  params: {
    businessId: string;
    branchId?: string | null;
    entryDate?: string;
    referenceType?: string;
    referenceId?: string;
    narration: string;
    createdBy?: string | null;
    isReversal?: boolean;
    reversedEntryId?: string | null;
    lines: JournalLineInput[];
  }
): Promise<string> {
  const validLines = params.lines.filter(
    (l) => (l.debitPaise ?? 0) > 0 || (l.creditPaise ?? 0) > 0
  );
  const totalDr = validLines.reduce((s, l) => s + Math.round(l.debitPaise ?? 0), 0);
  const totalCr = validLines.reduce((s, l) => s + Math.round(l.creditPaise ?? 0), 0);

  if (validLines.length === 0) return '';
  if (totalDr !== totalCr) {
    throw new Error(`Unbalanced journal entry (${params.narration}): debit=${totalDr} credit=${totalCr}`);
  }

  const seqRow = await db
    .prepare('SELECT COUNT(*) AS cnt FROM journal_entries WHERE business_id = ?')
    .get<{ cnt: number }>(params.businessId);
  const entryNumber = `JE-${String(Number(seqRow?.cnt || 0) + 1).padStart(5, '0')}`;
  const entryId = crypto.randomUUID();

  await db
    .prepare(
      `INSERT INTO journal_entries (
        id, business_id, branch_id, entry_number, entry_date, reference_type, reference_id,
        narration, is_reversal, reversed_entry_id, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      entryId,
      params.businessId,
      params.branchId ?? null,
      entryNumber,
      params.entryDate ?? new Date().toISOString(),
      params.referenceType ?? null,
      params.referenceId ?? null,
      params.narration,
      params.isReversal ? 1 : 0,
      params.reversedEntryId ?? null,
      params.createdBy ?? null
    );

  for (const line of validLines) {
    const acc = await db
      .prepare('SELECT id FROM accounts WHERE business_id = ? AND code = ?')
      .get<{ id: string }>(params.businessId, line.accountCode);
    if (!acc) {
      throw new Error(`Chart of account code not found: ${line.accountCode}`);
    }
    await db
      .prepare(
        `INSERT INTO journal_lines (id, journal_entry_id, account_id, debit_paise, credit_paise, description)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        crypto.randomUUID(),
        entryId,
        acc.id,
        Math.round(line.debitPaise ?? 0),
        Math.round(line.creditPaise ?? 0),
        line.description ?? params.narration
      );
  }

  return entryId;
}

/**
 * Synchronous variant for local SQLite demo seeding (node:sqlite DatabaseSync).
 */
export function postJournalEntrySync(
  db: DatabaseSync,
  params: {
    businessId: string;
    branchId?: string | null;
    entryDate?: string;
    referenceType?: string;
    referenceId?: string;
    narration: string;
    createdBy?: string | null;
    isReversal?: boolean;
    reversedEntryId?: string | null;
    lines: JournalLineInput[];
  }
): string {
  const validLines = params.lines.filter(
    (l) => (l.debitPaise ?? 0) > 0 || (l.creditPaise ?? 0) > 0
  );
  const totalDr = validLines.reduce((s, l) => s + Math.round(l.debitPaise ?? 0), 0);
  const totalCr = validLines.reduce((s, l) => s + Math.round(l.creditPaise ?? 0), 0);

  if (validLines.length === 0) return '';
  if (totalDr !== totalCr) {
    throw new Error(`Unbalanced journal entry (${params.narration}): debit=${totalDr} credit=${totalCr}`);
  }

  const seqRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM journal_entries WHERE business_id = ?')
    .get(params.businessId) as { cnt: number } | undefined;
  const entryNumber = `JE-${String(Number(seqRow?.cnt || 0) + 1).padStart(5, '0')}`;
  const entryId = crypto.randomUUID();

  db.prepare(
    `INSERT INTO journal_entries (
      id, business_id, branch_id, entry_number, entry_date, reference_type, reference_id,
      narration, is_reversal, reversed_entry_id, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    entryId,
    params.businessId,
    params.branchId ?? null,
    entryNumber,
    params.entryDate ?? new Date().toISOString(),
    params.referenceType ?? null,
    params.referenceId ?? null,
    params.narration,
    params.isReversal ? 1 : 0,
    params.reversedEntryId ?? null,
    params.createdBy ?? null
  );

  for (const line of validLines) {
    const acc = db
      .prepare('SELECT id FROM accounts WHERE business_id = ? AND code = ?')
      .get(params.businessId, line.accountCode) as { id: string } | undefined;
    if (!acc) {
      throw new Error(`Chart of account code not found: ${line.accountCode}`);
    }
    db.prepare(
      `INSERT INTO journal_lines (id, journal_entry_id, account_id, debit_paise, credit_paise, description)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      entryId,
      acc.id,
      Math.round(line.debitPaise ?? 0),
      Math.round(line.creditPaise ?? 0),
      line.description ?? params.narration
    );
  }

  return entryId;
}

export async function getTrialBalance(db: AsyncDb, businessId: string, fromDate?: string, toDate?: string) {
  const filters: string[] = ['je.business_id = ?'];
  const args: (string | number)[] = [businessId];
  if (fromDate) {
    filters.push('date(je.entry_date) >= date(?)');
    args.push(fromDate);
  }
  if (toDate) {
    filters.push('date(je.entry_date) <= date(?)');
    args.push(toDate);
  }

  const rows = await db
    .prepare(
      `SELECT a.code, a.name, a.type,
              COALESCE(SUM(jl.debit_paise), 0) AS debit_paise,
              COALESCE(SUM(jl.credit_paise), 0) AS credit_paise
       FROM accounts a
       LEFT JOIN journal_lines jl ON jl.account_id = a.id
       LEFT JOIN journal_entries je ON je.id = jl.journal_entry_id AND ${filters.join(' AND ')}
       WHERE a.business_id = ?
       GROUP BY a.id, a.code, a.name, a.type
       ORDER BY a.code ASC`
    )
    .all<{
      code: string;
      name: string;
      type: string;
      debit_paise: number;
      credit_paise: number;
    }>(...args, businessId);

  const totalDebitPaise = rows.reduce((s, r) => s + Number(r.debit_paise), 0);
  const totalCreditPaise = rows.reduce((s, r) => s + Number(r.credit_paise), 0);

  return {
    accounts: rows.map((r) => {
      const dr = Number(r.debit_paise);
      const cr = Number(r.credit_paise);
      const balancePaise =
        r.type === 'asset' || r.type === 'expense' ? dr - cr : cr - dr;
      return {
        ...r,
        debit_paise: dr,
        credit_paise: cr,
        balance_paise: balancePaise,
      };
    }),
    totalDebitPaise,
    totalCreditPaise,
    isBalanced: totalDebitPaise === totalCreditPaise,
  };
}

export async function getProfitAndLoss(db: AsyncDb, businessId: string, fromDate?: string, toDate?: string) {
  const tb = await getTrialBalance(db, businessId, fromDate, toDate);
  const byCode = new Map(tb.accounts.map((a) => [a.code, a.balance_paise]));

  const grossSalesPaise = byCode.get('4000') ?? 0;
  const salesReturnsRow = tb.accounts.find((a) => a.code === '4010');
  const salesReturnsPaise = salesReturnsRow ? salesReturnsRow.debit_paise - salesReturnsRow.credit_paise : 0;
  const netSalesPaise = grossSalesPaise - salesReturnsPaise;
  const otherIncomePaise = byCode.get('4020') ?? 0;

  const cogsPaise = byCode.get('5000') ?? 0;
  const grossProfitPaise = netSalesPaise - cogsPaise;

  const operatingExpensesPaise = (byCode.get('5100') ?? 0) + (byCode.get('5200') ?? 0);
  const salariesPaise = byCode.get('5200') ?? 0;
  const generalExpensesPaise = byCode.get('5100') ?? 0;

  const netProfitPaise = grossProfitPaise + otherIncomePaise - operatingExpensesPaise;

  return {
    grossSalesPaise,
    salesReturnsPaise,
    netSalesPaise,
    cogsPaise,
    grossProfitPaise,
    otherIncomePaise,
    generalExpensesPaise,
    salariesPaise,
    operatingExpensesPaise,
    netProfitPaise,
    grossMarginPercent: netSalesPaise > 0 ? Number(((grossProfitPaise / netSalesPaise) * 100).toFixed(2)) : 0,
    netMarginPercent: netSalesPaise > 0 ? Number(((netProfitPaise / netSalesPaise) * 100).toFixed(2)) : 0,
  };
}

export async function getBalanceSheet(db: AsyncDb, businessId: string) {
  const tb = await getTrialBalance(db, businessId);
  const pnl = await getProfitAndLoss(db, businessId);

  const assets = tb.accounts.filter((a) => a.type === 'asset');
  const liabilities = tb.accounts.filter((a) => a.type === 'liability');
  const equityBase = tb.accounts.filter((a) => a.type === 'equity');

  const totalAssetsPaise = assets.reduce((s, a) => s + a.balance_paise, 0);
  const totalLiabilitiesPaise = liabilities.reduce((s, a) => s + a.balance_paise, 0);
  const drawingsRow = equityBase.find((a) => a.code === '3100');
  const drawingsPaise = drawingsRow ? drawingsRow.debit_paise - drawingsRow.credit_paise : 0;
  const capitalRow = equityBase.find((a) => a.code === '3000');
  const capitalPaise = capitalRow ? capitalRow.credit_paise - capitalRow.debit_paise : 0;
  const totalEquityPaise = capitalPaise - drawingsPaise + pnl.netProfitPaise;

  return {
    assets,
    liabilities,
    capitalPaise,
    drawingsPaise,
    retainedEarningsPaise: pnl.netProfitPaise,
    totalAssetsPaise,
    totalLiabilitiesPaise,
    totalEquityPaise,
    isBalanced: totalAssetsPaise === totalLiabilitiesPaise + totalEquityPaise,
  };
}
