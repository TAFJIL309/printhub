'use client';

import React, { useEffect, useState } from 'react';
import { Calculator, Download } from 'lucide-react';
import { formatDateIST, formatINR, todayISOIST } from '@/lib/format';
import { downloadCsv } from '@/lib/export';
import { useApp } from '@/components/providers/AppProvider';
import { Badge, Button, Card, Label, NumericInput, PageHeader, Textarea } from '@/components/ui/primitives';

export default function CashClosingPage() {
  const { branches, selectedBranchId, toast, hasPerm } = useApp();
  const [history, setHistory] = useState<Array<Record<string, unknown>>>([]);
  const [openingCash, setOpeningCash] = useState(5000);
  const [cashSales, setCashSales] = useState(0);
  const [dueCollected, setDueCollected] = useState(0);
  const [cashPurchases, setCashPurchases] = useState(0);
  const [cashExpenses, setCashExpenses] = useState(0);
  const [cashRefunds, setCashRefunds] = useState(0);
  const [withdrawals, setWithdrawals] = useState(0);
  const [deposits, setDeposits] = useState(0);
  const [actualCounted, setActualCounted] = useState(0);
  const [notes, setNotes] = useState('');

  const load = () => {
    const qs = selectedBranchId ? `?branchId=${selectedBranchId}` : '';
    fetch(`/api/cash-closing${qs}`, { cache: 'no-store' }).then((r) => r.json()).then((d) => {
      setHistory(d.history || []);
      if (d.summary) {
        setCashSales(Number(d.summary.cashSalesPaise || 0) / 100);
        setCashExpenses(Number(d.summary.cashExpensesPaise || 0) / 100);
        setCashPurchases(Number(d.summary.cashPurchasesPaise || 0) / 100);
        setCashRefunds(Number(d.summary.cashRefundsPaise || 0) / 100);
      }
    });
  };
  useEffect(() => { load(); }, [selectedBranchId]); // eslint-disable-line react-hooks/exhaustive-deps

  const expected = openingCash + cashSales + dueCollected - cashPurchases - cashExpenses - cashRefunds - withdrawals + deposits;
  const variance = actualCounted - expected;

  const handleClose = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/cash-closing', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        branchId: selectedBranchId || branches[0]?.id, closingDate: todayISOIST(),
        openingCashRupees: openingCash, cashSalesRupees: cashSales, dueCollectedRupees: dueCollected,
        cashPurchasesRupees: cashPurchases, cashExpensesRupees: cashExpenses, cashRefundsRupees: cashRefunds,
        withdrawalsRupees: withdrawals, depositsRupees: deposits, actualCountedRupees: actualCounted, notes,
      }),
    });
    const d = await res.json();
    if (!res.ok) return toast({ title: d.error, tone: 'error' });
    toast({ title: 'Daily Cash Closed!', description: `Variance: ${formatINR(d.variancePaise)}`, tone: 'success' });
    load();
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Daily Cash Closing (Gala Closing)"
        subtitle="Verify expected vs actual drawer cash, record shortage/excess & export daily closing reports"
        actions={<Button variant="outline" size="sm" onClick={() => downloadCsv('cash-closing', ['Date', 'Expected (₹)', 'Actual (₹)', 'Variance (₹)', 'Status'], history.map((h) => [h.closing_date, Number(h.expected_closing_paise) / 100, Number(h.actual_counted_paise) / 100, Number(h.variance_paise) / 100, h.status]))}><Download className="h-3.5 w-3.5" /> CSV</Button>}
      />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card className="p-6 lg:col-span-6">
          <form onSubmit={handleClose} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Opening Cash ₹</Label><NumericInput min={0} value={openingCash} onValueChange={setOpeningCash} /></div>
              <div><Label>Cash Sales ₹ (auto)</Label><NumericInput min={0} value={cashSales} onValueChange={setCashSales} /></div>
              <div><Label>Dues Collected ₹</Label><NumericInput min={0} value={dueCollected} onValueChange={setDueCollected} /></div>
              <div><Label>Cash Purchases ₹</Label><NumericInput min={0} value={cashPurchases} onValueChange={setCashPurchases} /></div>
              <div><Label>Cash Expenses ₹</Label><NumericInput min={0} value={cashExpenses} onValueChange={setCashExpenses} /></div>
              <div><Label>Cash Refunds ₹</Label><NumericInput min={0} value={cashRefunds} onValueChange={setCashRefunds} /></div>
              <div><Label>Withdrawals ₹</Label><NumericInput min={0} value={withdrawals} onValueChange={setWithdrawals} /></div>
              <div><Label>Deposits ₹</Label><NumericInput min={0} value={deposits} onValueChange={setDeposits} /></div>
            </div>
            <div className="rounded-2xl bg-surface-low border border-surface-border p-4 flex justify-between items-center gap-2">
              <div>
                <span className="text-xs font-bold text-ink-muted block">Expected Closing Cash</span>
                <button
                  type="button"
                  onClick={() => setActualCounted(Math.max(0, Math.round(expected * 100) / 100))}
                  className="text-[11px] font-semibold text-electric-blue hover:underline mt-0.5"
                >
                  Copy Expected to Counted
                </button>
              </div>
              <span className="font-display font-extrabold text-2xl text-electric-blue">₹{expected.toLocaleString('en-IN')}</span>
            </div>
            <div><Label>Actual Counted Cash (₹)</Label><NumericInput min={0} required value={actualCounted} onValueChange={setActualCounted} className="text-lg font-mono font-bold" /></div>
            <div className={`text-xs font-bold px-3 py-2 rounded-xl space-y-0.5 ${variance === 0 ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : variance < 0 ? 'bg-red-500/10 text-danger' : 'bg-blue-500/10 text-electric-blue'}`}>
              <div>{variance === 0 ? 'Exact Match ✓' : variance < 0 ? `Cash Shortage: ₹${Math.abs(variance)}` : `Cash Excess: ₹${variance}`}</div>
              {variance !== 0 && (
                <div className="text-[11px] font-normal opacity-90">
                  {variance < 0
                    ? 'Autopilot Check: Koi cash expense, withdrawal ya return entry chhoot gayi ho sakti hai.'
                    : 'Autopilot Check: Extra cash mila — check karein koi invoice payment ya udhaar receipt cash me record karna baaki ho.'}
                </div>
              )}
            </div>
            <div><Label>Notes</Label><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
            <Button type="submit" size="lg" className="w-full"><Calculator className="h-4 w-4" /> Close Today&apos;s Cash</Button>
          </form>
        </Card>
        <Card className="p-5 lg:col-span-6">
          <h3 className="font-display font-bold text-base mb-3">Closing History</h3>
          {history.length === 0 ? <p className="text-xs text-ink-subtle py-6 text-center">No closed days recorded yet.</p> : history.map((h) => (
            <div key={String(h.id)} className="flex items-center justify-between p-3 rounded-xl bg-surface-low border border-surface-border mb-2 text-xs">
              <div><strong>{formatDateIST(String(h.closing_date))}</strong> · {String(h.branch_name)}<div className="text-ink-subtle">Exp: {formatINR(Number(h.expected_closing_paise))} · Act: {formatINR(Number(h.actual_counted_paise))}</div></div>
              <div className="flex items-center gap-2">
                <Badge tone={h.status === 'closed' ? 'green' : 'yellow'}>{String(h.status)}</Badge>
                {hasPerm('change_settings') && h.status === 'closed' && (
                  <Button size="sm" variant="ghost" onClick={async () => { await fetch('/api/cash-closing', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'reopen', id: h.id }) }); load(); }}>Reopen</Button>
                )}
              </div>
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}
