'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Eye, MessageCircle, Pencil, Plus, Search, Trash2, Wallet } from 'lucide-react';
import { formatINR } from '@/lib/format';
import { buildStatementPdfBlob, sharePdfOnWhatsApp } from '@/lib/whatsapp-share';
import { useApp } from '@/components/providers/AppProvider';
import { Badge, Button, Card, Input, Label, Modal, NumericInput, PageHeader, Select } from '@/components/ui/primitives';

export default function CustomersPage() {
  const { business, toast } = useApp();
  const [customers, setCustomers] = useState<Array<Record<string, unknown>>>([]);
  const [sharingId, setSharingId] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Record<string, unknown> | null>(null);
  const [form, setForm] = useState({
    name: '', mobile: '', whatsapp: '', email: '', address: '', businessName: '',
    gstin: '', category: 'retail', creditLimitRupees: 15000, openingBalanceRupees: 0, notes: '',
  });

  const load = () => fetch(`/api/customers?q=${encodeURIComponent(q)}`, { cache: 'no-store' }).then((r) => r.json()).then((d) => setCustomers(d.customers || []));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const openAdd = () => {
    setEditingId(null);
    setForm({ name: '', mobile: '', whatsapp: '', email: '', address: '', businessName: '', gstin: '', category: 'retail', creditLimitRupees: 15000, openingBalanceRupees: 0, notes: '' });
    setOpen(true);
  };

  const openEdit = (c: Record<string, unknown>) => {
    setEditingId(String(c.id));
    setForm({
      name: String(c.name || ''),
      mobile: String(c.mobile || ''),
      whatsapp: String(c.whatsapp || c.mobile || ''),
      email: String(c.email || ''),
      address: String(c.address || ''),
      businessName: String(c.business_name || ''),
      gstin: String(c.gstin || ''),
      category: String(c.category || 'retail'),
      creditLimitRupees: Number(c.credit_limit_paise || 0) / 100,
      openingBalanceRupees: Number(c.opening_balance_paise || 0) / 100,
      notes: String(c.notes || ''),
    });
    setOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/customers', {
      method: editingId ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(editingId ? { id: editingId, ...form } : form),
    });
    const d = await res.json();
    if (!res.ok) return toast({ title: d.error, tone: 'error' });
    toast({ title: editingId ? 'Customer updated!' : 'Customer created!', tone: 'success' });
    setOpen(false);
    setEditingId(null);
    load();
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    const res = await fetch(`/api/customers?id=${encodeURIComponent(String(deleteTarget.id))}`, { method: 'DELETE' });
    const d = await res.json();
    if (!res.ok) return toast({ title: d.error, tone: 'error' });
    toast({ title: 'Customer deleted!', tone: 'success' });
    setDeleteTarget(null);
    load();
  };

  const handleWhatsAppReminder = async (c: Record<string, unknown>) => {
    const id = String(c.id);
    const due = Number(c.outstanding_paise || 0);
    setSharingId(id);
    try {
      let ledger: Array<Record<string, unknown>> = [];
      try {
        const r = await fetch(`/api/customers/${encodeURIComponent(id)}`);
        if (r.ok) {
          const d = await r.json();
          ledger = d.ledger || [];
        }
      } catch {
        // Fallback to single balance row PDF
      }
      const pdfBlob = buildStatementPdfBlob(c, ledger, business as unknown as Record<string, unknown>);
      const res = await sharePdfOnWhatsApp({
        pdfBlob,
        filename: `PRINT_HUB_STATEMENT_${String(c.customer_code || c.name)}.pdf`,
        phone: String(c.mobile || ''),
        message: `Namaste ${c.name}, friendly reminder from PRINT HUB Barhi: Your pending balance is ${formatINR(due)}. Contact: +91 7250016902.`,
        title: `Statement ${String(c.name)}`,
      });
      if (res.mode === 'downloaded_and_opened') {
        toast({
          title: 'Statement PDF Downloaded + WhatsApp Opened!',
          description: 'WhatsApp me Attach → Document se Statement PDF bhej dein.',
          tone: 'success',
        });
      }
    } catch {
      toast({ title: 'Could not share Statement PDF', tone: 'error' });
    } finally {
      setSharingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Customers & CRM"
        subtitle="Manage customer profiles, loyalty points, credit limits & digital udhaar accounts"
        actions={
          <>
            <Link href="/khata"><Button variant="outline" size="sm"><Wallet className="h-3.5 w-3.5" /> Digital Khata</Button></Link>
            <Button size="sm" onClick={openAdd}><Plus className="h-4 w-4" /> Add Customer</Button>
          </>
        }
      />

      <Card className="p-3.5 flex gap-2">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-ink-subtle absolute left-3 top-3" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && load()} placeholder="Search customer name, mobile or ID..." className="pl-9" />
        </div>
        <Button variant="outline" onClick={load}>Search</Button>
      </Card>

      <Card className="overflow-hidden">
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface-low border-b border-surface-border text-[11px] uppercase tracking-wider text-ink-subtle">
              <tr>
                <th className="py-3 px-4 text-left">Customer</th>
                <th className="py-3 px-4 text-left">Category</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Total Business</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Due Balance</th>
                <th className="py-3 px-4 text-right">Points</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {customers.map((c) => {
                const due = Number(c.outstanding_paise || 0);
                const isWalkin = Boolean(c.is_walkin);
                return (
                  <tr key={String(c.id)} className="hover:bg-surface-low/60">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-ink">{String(c.name)}</div>
                      <div className="text-[11px] text-ink-subtle font-mono">{String(c.customer_code)} · {String(c.mobile || 'Walk-in')}</div>
                    </td>
                    <td className="py-3 px-4"><Badge tone="blue">{String(c.category)}</Badge></td>
                    <td className="py-3 px-4 text-right font-mono text-xs whitespace-nowrap">{formatINR(Number(c.total_purchases_paise || 0))}</td>
                    <td className="py-3 px-4 text-right font-mono font-bold whitespace-nowrap">
                      <span className={due > 0 ? 'text-danger' : 'text-emerald-green'}>{formatINR(due)}</span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs text-purple">{Number(c.loyalty_points || 0)}</td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex gap-1.5">
                        {due > 0 && Boolean(c.mobile) && (
                          <Button
                            size="icon"
                            variant="outline"
                            disabled={sharingId === String(c.id)}
                            onClick={() => handleWhatsAppReminder(c)}
                            title="WhatsApp Reminder + Statement PDF"
                          >
                            <MessageCircle className="h-3.5 w-3.5 text-emerald-green" />
                          </Button>
                        )}
                        <Button size="icon" variant="outline" onClick={() => openEdit(c)} title="Edit Customer"><Pencil className="h-3.5 w-3.5 text-electric-blue" /></Button>
                        {!isWalkin && (
                          <Button size="icon" variant="outline" onClick={() => setDeleteTarget(c)} title="Delete Customer"><Trash2 className="h-3.5 w-3.5 text-danger" /></Button>
                        )}
                        <Link href={`/customers/${c.id}`}><Button size="sm" variant="outline"><Eye className="h-3.5 w-3.5" /> Profile</Button></Link>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="md:hidden divide-y divide-surface-border">
          {customers.map((c) => {
            const due = Number(c.outstanding_paise || 0);
            const isWalkin = Boolean(c.is_walkin);
            return (
              <div key={String(c.id)} className="p-3.5 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-ink truncate">{String(c.name)}</div>
                    <div className="text-[11px] font-mono text-ink-subtle">{String(c.customer_code)} · {String(c.mobile || 'Walk-in')}</div>
                  </div>
                  <Badge tone="blue">{String(c.category)}</Badge>
                </div>
                <div className="flex items-center justify-between pt-1">
                  <div className="text-xs">
                    <span className="text-ink-subtle">Due: </span>
                    <span className={`font-mono font-bold ${due > 0 ? 'text-danger' : 'text-emerald-green'}`}>{formatINR(due)}</span>
                  </div>
                  <div className="flex gap-1.5">
                    <Button size="icon" variant="outline" onClick={() => openEdit(c)}><Pencil className="h-3.5 w-3.5 text-electric-blue" /></Button>
                    {!isWalkin && <Button size="icon" variant="outline" onClick={() => setDeleteTarget(c)}><Trash2 className="h-3.5 w-3.5 text-danger" /></Button>}
                    <Link href={`/customers/${c.id}`}><Button size="sm" variant="outline"><Eye className="h-3.5 w-3.5" /></Button></Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <Modal open={open} onClose={() => setOpen(false)} title={editingId ? 'Edit Customer' : 'Add New Customer'}>
        <form onSubmit={handleSave} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div><Label>Customer Name *</Label><Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div><Label>Mobile Number</Label><Input value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value, whatsapp: e.target.value })} /></div>
            <div><Label>Business Name</Label><Input value={form.businessName} onChange={(e) => setForm({ ...form, businessName: e.target.value })} /></div>
            <div><Label>Category</Label>
              <Select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                <option value="retail">Retail</option><option value="corporate">Corporate</option><option value="school">School</option>
                <option value="agency">Agency</option><option value="wholesale">Wholesale</option>
              </Select>
            </div>
            <div><Label>Credit Limit (₹)</Label><NumericInput min={0} value={form.creditLimitRupees} onValueChange={(v) => setForm({ ...form, creditLimitRupees: v })} /></div>
            {!editingId && <div><Label>Opening Udhaar (₹)</Label><NumericInput min={0} value={form.openingBalanceRupees} onValueChange={(v) => setForm({ ...form, openingBalanceRupees: v })} /></div>}
            <div><Label>GSTIN</Label><Input value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value })} /></div>
            <div><Label>Email</Label><Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
          </div>
          <div><Label>Address</Label><Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></div>
          <Button type="submit" className="w-full">{editingId ? 'Save Changes' : 'Save Customer'}</Button>
        </form>
      </Modal>

      <Modal open={Boolean(deleteTarget)} onClose={() => setDeleteTarget(null)} title="Delete Customer?">
        <div className="space-y-4">
          <p className="text-sm text-ink-subtle"><strong>{String(deleteTarget?.name || '')}</strong> ko database se permanently delete karein? Agar iske koi purane bill/order/quotation hue to system safely delete block kar dega.</p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button variant="danger" onClick={handleDelete}>Yes, Delete</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
