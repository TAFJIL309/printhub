'use client';

import React, { useEffect, useState } from 'react';
import { Landmark, Plus, Star, Trash2 } from 'lucide-react';
import { formatINR } from '@/lib/format';
import { useApp } from '@/components/providers/AppProvider';
import { Badge, Button, Card, Input, Label, Modal, NumericInput, PageHeader, Select } from '@/components/ui/primitives';

export default function BankAccountsPage() {
  const { branches, toast } = useApp();
  const [accounts, setAccounts] = useState<Array<Record<string, unknown>>>([]);
  const [open, setOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Record<string, unknown> | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [form, setForm] = useState({
    accountNickname: '',
    holderName: 'PRINT HUB',
    bankName: '',
    accountNumber: '',
    confirmAccountNumber: '',
    ifscCode: '',
    bankBranch: '',
    accountType: 'current',
    openingBalanceRupees: 0,
    isDefault: false,
  });

  const load = () =>
    fetch('/api/payments', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => setAccounts(d.bankAccounts || []));
  useEffect(() => {
    load();
  }, []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/payments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'bank', branchId: branches[0]?.id, ...form }),
    });
    const d = await res.json();
    if (!res.ok) return toast({ title: d.error, tone: 'error' });
    toast({ title: 'Bank account added!', tone: 'success' });
    setOpen(false);
    setForm({
      accountNickname: '',
      holderName: 'PRINT HUB',
      bankName: '',
      accountNumber: '',
      confirmAccountNumber: '',
      ifscCode: '',
      bankBranch: '',
      accountType: 'current',
      openingBalanceRupees: 0,
      isDefault: false,
    });
    load();
  };

  const handleSetDefault = async (id: string) => {
    const res = await fetch('/api/payments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'bank_set_default', id }),
    });
    if (res.ok) {
      toast({ title: 'Default bank account updated!', tone: 'success' });
      load();
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/payments?kind=bank&id=${encodeURIComponent(String(deleteTarget.id))}`, {
        method: 'DELETE',
      });
      const d = await res.json();
      if (!res.ok) return toast({ title: d.error || 'Could not delete bank account', tone: 'error' });
      toast({ title: `Deleted bank account: ${String(deleteTarget.account_nickname)}`, tone: 'info' });
      setDeleteTarget(null);
      load();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Bank Accounts"
        subtitle="Multiple business bank accounts for billing selection, invoices & reconciliation"
        actions={
          <Button size="sm" className="whitespace-nowrap shrink-0" onClick={() => setOpen(true)}>
            <Plus className="h-4 w-4" /> Add Bank Account
          </Button>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {accounts.map((a) => (
          <Card key={String(a.id)} className="p-5 space-y-3">
            <div className="flex justify-between items-start gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-11 w-11 rounded-2xl bg-blue-500/10 text-electric-blue flex items-center justify-center shrink-0">
                  <Landmark className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="font-bold text-ink truncate">{String(a.account_nickname)}</div>
                  <div className="text-xs text-ink-subtle truncate">
                    {String(a.bank_name)} {a.bank_branch ? `· ${String(a.bank_branch)}` : ''}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {Boolean(a.is_default) ? (
                  <Badge tone="green">Default</Badge>
                ) : (
                  <Button size="sm" variant="outline" onClick={() => handleSetDefault(String(a.id))} title="Set as Default">
                    <Star className="h-3.5 w-3.5" />
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-danger hover:bg-red-500/10"
                  onClick={() => setDeleteTarget(a)}
                  aria-label={`Delete ${String(a.account_nickname)}`}
                  title="Delete Bank Account"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
            <div className="font-mono text-xs bg-surface-low rounded-xl p-3 border border-surface-border space-y-1">
              <div>Holder: <strong>{String(a.holder_name)}</strong></div>
              <div>A/C: <strong>{String(a.account_number)}</strong> · IFSC: <strong>{String(a.ifsc_code)}</strong></div>
            </div>
            <div className="flex justify-between items-center pt-1">
              <span className="text-xs text-ink-subtle uppercase">{String(a.account_type)} Account</span>
              <span className="font-display font-extrabold text-xl text-emerald-green">{formatINR(Number(a.current_balance_paise))}</span>
            </div>
          </Card>
        ))}
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Add Business Bank Account">
        <form onSubmit={handleAdd} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Nickname</Label><Input required value={form.accountNickname} onChange={(e) => setForm({ ...form, accountNickname: e.target.value })} placeholder="SBI Current" /></div>
            <div><Label>Bank Name</Label><Input required value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} /></div>
            <div><Label>Account Holder</Label><Input required value={form.holderName} onChange={(e) => setForm({ ...form, holderName: e.target.value })} /></div>
            <div><Label>IFSC Code</Label><Input required value={form.ifscCode} onChange={(e) => setForm({ ...form, ifscCode: e.target.value.toUpperCase() })} /></div>
            <div><Label>Account Number</Label><Input required value={form.accountNumber} onChange={(e) => setForm({ ...form, accountNumber: e.target.value })} /></div>
            <div><Label>Confirm Account #</Label><Input required value={form.confirmAccountNumber} onChange={(e) => setForm({ ...form, confirmAccountNumber: e.target.value })} /></div>
            <div><Label>Type</Label><Select value={form.accountType} onChange={(e) => setForm({ ...form, accountType: e.target.value })}><option value="current">Current</option><option value="savings">Savings</option><option value="od">OD</option></Select></div>
            <div><Label>Opening Balance (₹)</Label><NumericInput min={0} value={form.openingBalanceRupees} onValueChange={(v) => setForm({ ...form, openingBalanceRupees: v })} /></div>
          </div>
          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input type="checkbox" checked={form.isDefault} onChange={(e) => setForm({ ...form, isDefault: e.target.checked })} className="accent-electric-blue" />
            Set as default invoice bank
          </label>
          <Button type="submit" className="w-full">Save Bank Account</Button>
        </form>
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        title="Delete Bank Account"
        maxWidth="max-w-sm"
      >
        <div className="space-y-4 text-xs">
          <p className="text-ink-muted leading-relaxed">
            Delete <strong className="text-ink">{String(deleteTarget?.account_nickname || '')}</strong> ({String(deleteTarget?.bank_name || '')})? Past invoices and payment history remain safe.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setDeleteTarget(null)} disabled={deleting}>
              Cancel
            </Button>
            <Button variant="danger" size="sm" onClick={confirmDelete} disabled={deleting}>
              <Trash2 className="h-3.5 w-3.5" /> {deleting ? 'Deleting...' : 'Delete'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
