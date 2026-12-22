'use client';

import React, { useEffect, useState } from 'react';
import { Download, Pencil, Plus, Trash2 } from 'lucide-react';
import { EXPENSE_CATEGORIES } from '@/lib/constants';
import { formatDateIST, formatINR, todayISOIST } from '@/lib/format';
import { downloadCsv } from '@/lib/export';
import { useApp } from '@/components/providers/AppProvider';
import { Badge, Button, Card, Input, Label, Modal, NumericInput, PageHeader, Select } from '@/components/ui/primitives';

export default function ExpensesPage() {
  const { branches, selectedBranchId, toast } = useApp();
  const [expenses, setExpenses] = useState<Array<Record<string, unknown>>>([]);
  const [byCat, setByCat] = useState<Array<Record<string, unknown>>>([]);
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Record<string, unknown> | null>(null);
  const [form, setForm] = useState({ categoryName: EXPENSE_CATEGORIES[0] as string, expenseDate: todayISOIST(), amountRupees: 0, paymentMode: 'cash', description: '', isRecurring: false });

  const load = () => fetch('/api/expenses', { cache: 'no-store' }).then((r) => r.json()).then((d) => { setExpenses(d.expenses || []); setByCat(d.byCategory || []); });
  useEffect(() => { load(); }, []);

  const totalPaise = expenses.reduce((s, e) => s + Number(e.amount_paise || 0), 0);

  const openAdd = () => {
    setEditingId(null);
    setForm({ categoryName: EXPENSE_CATEGORIES[0] as string, expenseDate: todayISOIST(), amountRupees: 0, paymentMode: 'cash', description: '', isRecurring: false });
    setOpen(true);
  };

  const openEdit = (e: Record<string, unknown>) => {
    setEditingId(String(e.id));
    setForm({
      categoryName: String(e.category_name),
      expenseDate: String(e.expense_date).slice(0, 10),
      amountRupees: Number(e.amount_paise || 0) / 100,
      paymentMode: String(e.payment_mode || 'cash'),
      description: String(e.description || ''),
      isRecurring: Boolean(e.is_recurring),
    });
    setOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/expenses', {
      method: editingId ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(editingId ? { id: editingId, ...form } : { branchId: selectedBranchId || branches[0]?.id, ...form }),
    });
    const d = await res.json();
    if (!res.ok) return toast({ title: d.error, tone: 'error' });
    toast({ title: editingId ? 'Expense updated!' : 'Expense recorded & posted to ledger!', tone: 'success' });
    setOpen(false);
    setEditingId(null);
    load();
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    const res = await fetch(`/api/expenses?id=${encodeURIComponent(String(deleteTarget.id))}`, { method: 'DELETE' });
    const d = await res.json();
    if (!res.ok) return toast({ title: d.error, tone: 'error' });
    toast({ title: 'Expense deleted & ledger reversed!', tone: 'success' });
    setDeleteTarget(null);
    load();
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Expense Management"
        subtitle="Track shop rent, electricity, repairs, fuel, tea & recurring expenses with double-entry posting"
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => downloadCsv('printhub-expenses', ['Date', 'Category', 'Description', 'Mode', 'Amount (₹)'], expenses.map((e) => [formatDateIST(String(e.expense_date)), e.category_name, e.description, e.payment_mode, Number(e.amount_paise) / 100]))}><Download className="h-3.5 w-3.5" /> CSV</Button>
            <Button size="sm" onClick={openAdd}><Plus className="h-4 w-4" /> Add Expense</Button>
          </>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="p-5"><div className="text-xs text-ink-subtle">Total Operating Expenses</div><div className="font-display font-extrabold text-3xl text-danger mt-1">{formatINR(totalPaise)}</div></Card>
        <Card className="p-5 md:col-span-2 flex flex-wrap gap-2 items-center">
          {byCat.map((c) => <Badge key={String(c.category_name)} tone="yellow">{String(c.category_name)}: {formatINR(Number(c.total_paise))}</Badge>)}
        </Card>
      </div>

      <Card className="overflow-hidden">
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface-low border-b border-surface-border text-[11px] uppercase text-ink-subtle">
              <tr><th className="py-3 px-4 text-left whitespace-nowrap">Date</th><th className="py-3 px-4 text-left">Category</th><th className="py-3 px-4 text-left">Description</th><th className="py-3 px-4 text-left">Mode</th><th className="py-3 px-4 text-right whitespace-nowrap">Amount</th><th className="py-3 px-4 text-right">Actions</th></tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {expenses.map((e) => (
                <tr key={String(e.id)}>
                  <td className="py-3 px-4 text-xs text-ink-subtle whitespace-nowrap">{formatDateIST(String(e.expense_date))}</td>
                  <td className="py-3 px-4 font-semibold text-ink text-xs whitespace-nowrap">{String(e.category_name)}</td>
                  <td className="py-3 px-4 text-xs text-ink-muted">{String(e.description || '—')}</td>
                  <td className="py-3 px-4"><Badge tone="slate">{String(e.payment_mode)}</Badge></td>
                  <td className="py-3 px-4 text-right font-mono font-bold text-danger whitespace-nowrap">{formatINR(Number(e.amount_paise), true)}</td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <div className="inline-flex gap-1.5">
                      <Button size="icon" variant="outline" onClick={() => openEdit(e)} title="Edit Expense"><Pencil className="h-3.5 w-3.5 text-electric-blue" /></Button>
                      <Button size="icon" variant="outline" onClick={() => setDeleteTarget(e)} title="Delete Expense"><Trash2 className="h-3.5 w-3.5 text-danger" /></Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="md:hidden divide-y divide-surface-border">
          {expenses.map((e) => (
            <div key={String(e.id)} className="p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-xs text-ink">{String(e.category_name)}</span>
                <span className="font-mono font-bold text-sm text-danger">{formatINR(Number(e.amount_paise), true)}</span>
              </div>
              <div className="text-xs text-ink-muted">{String(e.description || '—')}</div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-ink-subtle">{formatDateIST(String(e.expense_date))}</span>
                  <Badge tone="slate">{String(e.payment_mode)}</Badge>
                </div>
                <div className="flex gap-1.5">
                  <Button size="icon" variant="outline" onClick={() => openEdit(e)}><Pencil className="h-3.5 w-3.5 text-electric-blue" /></Button>
                  <Button size="icon" variant="outline" onClick={() => setDeleteTarget(e)}><Trash2 className="h-3.5 w-3.5 text-danger" /></Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </Card>

      <Modal open={open} onClose={() => setOpen(false)} title={editingId ? 'Edit Shop Expense' : 'Add Shop Expense'}>
        <form onSubmit={handleSave} className="space-y-3">
          <div><Label>Category</Label><Select value={form.categoryName} onChange={(e) => setForm({ ...form, categoryName: e.target.value })}>{EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}</Select></div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Date</Label><Input type="date" value={form.expenseDate} onChange={(e) => setForm({ ...form, expenseDate: e.target.value })} /></div>
            <div><Label>Amount (₹)</Label><NumericInput min={0} required value={form.amountRupees} onValueChange={(v) => setForm({ ...form, amountRupees: v })} placeholder="Enter amount" /></div>
          </div>
          <div><Label>Payment Mode</Label><Select value={form.paymentMode} onChange={(e) => setForm({ ...form, paymentMode: e.target.value })}><option value="cash">Cash</option><option value="upi">UPI</option><option value="bank_transfer">Bank Transfer</option></Select></div>
          <div><Label>Description</Label><Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
          <Button type="submit" className="w-full">{editingId ? 'Save Changes' : 'Save Expense'}</Button>
        </form>
      </Modal>

      <Modal open={Boolean(deleteTarget)} onClose={() => setDeleteTarget(null)} title="Delete Expense?">
        <div className="space-y-4">
          <p className="text-sm text-ink-subtle">Delete <strong>{String(deleteTarget?.category_name || '')}</strong> ({formatINR(Number(deleteTarget?.amount_paise || 0), true)})? Linked ledger entry will automatically reverse.</p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button variant="danger" onClick={handleDelete}>Yes, Delete</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
