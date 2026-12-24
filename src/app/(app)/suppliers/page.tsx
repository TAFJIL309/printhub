'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Eye, Pencil, Plus, Trash2, Wallet } from 'lucide-react';
import { formatINR } from '@/lib/format';
import { useApp } from '@/components/providers/AppProvider';
import { Button, Card, Input, Label, Modal, NumericInput, PageHeader, Select } from '@/components/ui/primitives';

export default function SuppliersPage() {
  const { branches, toast } = useApp();
  const [suppliers, setSuppliers] = useState<Array<Record<string, unknown>>>([]);
  const [addOpen, setAddOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Record<string, unknown> | null>(null);
  const [payTarget, setPayTarget] = useState<Record<string, unknown> | null>(null);
  const [payAmt, setPayAmt] = useState(0);
  const [payMethod, setPayMethod] = useState('bank_transfer');
  const [form, setForm] = useState({ name: '', companyName: '', mobile: '', address: '', gstin: '', bankDetails: '', openingBalanceRupees: 0 });

  const load = () => fetch('/api/suppliers', { cache: 'no-store' }).then((r) => r.json()).then((d) => setSuppliers(d.suppliers || []));
  useEffect(() => { load(); }, []);

  const openAdd = () => {
    setEditingId(null);
    setForm({ name: '', companyName: '', mobile: '', address: '', gstin: '', bankDetails: '', openingBalanceRupees: 0 });
    setAddOpen(true);
  };

  const openEdit = (s: Record<string, unknown>) => {
    setEditingId(String(s.id));
    setForm({
      name: String(s.name || ''),
      companyName: String(s.company_name || ''),
      mobile: String(s.mobile || ''),
      address: String(s.address || ''),
      gstin: String(s.gstin || ''),
      bankDetails: String(s.bank_details || ''),
      openingBalanceRupees: Number(s.opening_balance_paise || 0) / 100,
    });
    setAddOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/suppliers', {
      method: editingId ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(editingId ? { id: editingId, ...form } : form),
    });
    const d = await res.json();
    if (!res.ok) return toast({ title: d.error || 'Failed', tone: 'error' });
    toast({ title: editingId ? 'Supplier updated!' : 'Supplier added!', tone: 'success' });
    setAddOpen(false);
    setEditingId(null);
    load();
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    const res = await fetch(`/api/suppliers?id=${encodeURIComponent(String(deleteTarget.id))}`, { method: 'DELETE' });
    const d = await res.json();
    if (!res.ok) return toast({ title: d.error || 'Failed', tone: 'error' });
    toast({ title: 'Supplier deleted!', tone: 'success' });
    setDeleteTarget(null);
    load();
  };

  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    const res = await fetch('/api/payments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ branchId: branches[0]?.id, partyType: 'supplier', partyId: payTarget.id, method: payMethod, amountRupees: payAmt }),
    });
    const d = await res.json();
    if (!res.ok) return toast({ title: d.error, tone: 'error' });
    toast({ title: `Paid ${formatINR(d.amountPaise)} to ${payTarget.name}`, tone: 'success' });
    setPayTarget(null);
    setPayAmt(0);
    load();
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Suppliers & Vendors"
        subtitle="Manage flex, paper, ink & hardware suppliers with live payable ledgers"
        actions={<Button size="sm" onClick={openAdd}><Plus className="h-4 w-4" /> Add Supplier</Button>}
      />

      <Card className="overflow-hidden">
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface-low border-b border-surface-border text-[11px] uppercase text-ink-subtle">
              <tr>
                <th className="py-3 px-4 text-left">Supplier</th>
                <th className="py-3 px-4 text-left">Mobile</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Purchases</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Payable Due</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {suppliers.map((s) => (
                <tr key={String(s.id)} className="hover:bg-surface-low/60">
                  <td className="py-3 px-4">
                    <div className="font-semibold text-ink">{String(s.name)}</div>
                    <div className="text-[11px] text-ink-subtle">{String(s.company_name || '')} · {String(s.supplier_code)}</div>
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-ink-muted whitespace-nowrap">{String(s.mobile || '—')}</td>
                  <td className="py-3 px-4 text-right font-mono text-xs whitespace-nowrap">{formatINR(Number(s.total_purchases_paise || 0))}</td>
                  <td className="py-3 px-4 text-right font-mono font-bold text-amber-600 whitespace-nowrap">{formatINR(Number(s.outstanding_paise || 0))}</td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <div className="inline-flex gap-1.5">
                      {Number(s.outstanding_paise) > 0 && (
                        <Button size="sm" variant="emerald" onClick={() => { setPayTarget(s); setPayAmt(Number(s.outstanding_paise) / 100); }}>
                          <Wallet className="h-3.5 w-3.5" /> Pay
                        </Button>
                      )}
                      <Button size="icon" variant="outline" onClick={() => openEdit(s)} title="Edit Supplier"><Pencil className="h-3.5 w-3.5 text-electric-blue" /></Button>
                      <Button size="icon" variant="outline" onClick={() => setDeleteTarget(s)} title="Delete Supplier"><Trash2 className="h-3.5 w-3.5 text-danger" /></Button>
                      <Link href={`/suppliers/${s.id}`}><Button size="sm" variant="outline"><Eye className="h-3.5 w-3.5" /> Ledger</Button></Link>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="md:hidden divide-y divide-surface-border">
          {suppliers.map((s) => (
            <div key={String(s.id)} className="p-3.5 space-y-2">
              <div>
                <div className="font-semibold text-sm text-ink">{String(s.name)}</div>
                <div className="text-[11px] text-ink-subtle">{String(s.company_name || '')} · {String(s.mobile || '—')}</div>
              </div>
              <div className="flex items-center justify-between pt-1">
                <div className="text-xs">
                  <span className="text-ink-subtle">Payable: </span>
                  <span className="font-mono font-bold text-amber-600">{formatINR(Number(s.outstanding_paise || 0))}</span>
                </div>
                <div className="flex gap-1.5">
                  <Button size="icon" variant="outline" onClick={() => openEdit(s)}><Pencil className="h-3.5 w-3.5 text-electric-blue" /></Button>
                  <Button size="icon" variant="outline" onClick={() => setDeleteTarget(s)}><Trash2 className="h-3.5 w-3.5 text-danger" /></Button>
                  <Link href={`/suppliers/${s.id}`}><Button size="sm" variant="outline"><Eye className="h-3.5 w-3.5" /></Button></Link>
                </div>
              </div>
            </div>
          ))}
        </div>
      </Card>

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title={editingId ? 'Edit Supplier' : 'Add Supplier'}>
        <form onSubmit={handleSave} className="space-y-3">
          <div><Label>Supplier Name *</Label><Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Company Name</Label><Input value={form.companyName} onChange={(e) => setForm({ ...form, companyName: e.target.value })} /></div>
            <div><Label>Mobile</Label><Input value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} /></div>
            <div><Label>GSTIN</Label><Input value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value })} /></div>
            {!editingId && <div><Label>Opening Payable (₹)</Label><NumericInput min={0} value={form.openingBalanceRupees} onValueChange={(v) => setForm({ ...form, openingBalanceRupees: v })} /></div>}
          </div>
          <div><Label>Address</Label><Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></div>
          <div><Label>Bank Details</Label><Input value={form.bankDetails} onChange={(e) => setForm({ ...form, bankDetails: e.target.value })} /></div>
          <Button type="submit" className="w-full">{editingId ? 'Save Changes' : 'Save Supplier'}</Button>
        </form>
      </Modal>

      <Modal open={Boolean(deleteTarget)} onClose={() => setDeleteTarget(null)} title="Delete Supplier?">
        <div className="space-y-4">
          <p className="text-sm text-ink-subtle"><strong>{String(deleteTarget?.name || '')}</strong> ko database se permanently delete karein? Agar iske koi purane purchase bill/PO hue to system safely delete block kar dega.</p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button variant="danger" onClick={handleDelete}>Yes, Delete</Button>
          </div>
        </div>
      </Modal>

      <Modal open={Boolean(payTarget)} onClose={() => setPayTarget(null)} title={`Pay Supplier: ${payTarget?.name || ''}`}>
        <form onSubmit={handlePay} className="space-y-3">
          <div><Label>Amount (₹)</Label><NumericInput min={0} required value={payAmt} onValueChange={setPayAmt} /></div>
          <div><Label>Method</Label><Select value={payMethod} onChange={(e) => setPayMethod(e.target.value)}><option value="bank_transfer">Bank Transfer</option><option value="upi">UPI</option><option value="cash">Cash</option><option value="cheque">Cheque</option></Select></div>
          <Button type="submit" variant="emerald" className="w-full">Confirm Payment</Button>
        </form>
      </Modal>
    </div>
  );
}
