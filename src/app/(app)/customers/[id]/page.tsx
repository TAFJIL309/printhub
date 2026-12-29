'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, CalendarClock, Check, Download, MessageCircle, Trash2, Wallet, X } from 'lucide-react';
import { formatDateIST, formatDateTimeIST, formatINR, todayISOIST } from '@/lib/format';
import { downloadCsv } from '@/lib/export';
import { buildStatementPdfBlob, sharePdfOnWhatsApp } from '@/lib/whatsapp-share';
import { useApp } from '@/components/providers/AppProvider';
import { DeleteCustomerModal } from '@/components/customers/DeleteCustomerModal';
import { Badge, Button, Card, Input, PageHeader } from '@/components/ui/primitives';

export default function CustomerProfilePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { business, refreshSession, toast } = useApp();
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [sharing, setSharing] = useState(false);
  const [dueDraft, setDueDraft] = useState('');
  const [savingDue, setSavingDue] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const loadCustomer = () => {
    setLoading(true);
    setLoadError('');
    fetch(`/api/customers/${encodeURIComponent(params.id)}`, { cache: 'no-store' })
      .then(async (r) => {
        const d = (await r.json().catch(() => ({}))) as Record<string, unknown>;
        if (!r.ok || !d?.customer) {
          throw new Error(String(d?.error || 'Customer not found'));
        }
        setData(d);
        const cust = d.customer as Record<string, unknown>;
        setDueDraft(cust.due_date ? String(cust.due_date).slice(0, 10) : '');
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : 'Unable to load customer ledger');
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadCustomer();
  }, [params.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading && !data?.customer) return <div className="py-12 text-center text-sm text-ink-subtle">Loading customer ledger...</div>;
  if (loadError || !data?.customer) {
    const savePromiseDate = async (nextDate: string | null) => {
    setSavingDue(true);
    try {
      const res = await fetch('/api/customers', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: String(c.id), dueDate: nextDate || null }),
      });
      const resJson = await res.json();
      if (!res.ok) return toast({ title: resJson.error || 'Could not update promise date', tone: 'error' });
      const normalized = nextDate ? nextDate.slice(0, 10) : '';
      setDueDraft(normalized);
      setData((prev) =>
        prev ? { ...prev, customer: { ...(prev.customer as Record<string, unknown>), due_date: normalized || null } } : prev
      );
      toast({
        title: normalized ? `Promise Date set: ${formatDateIST(normalized)}` : 'Promise Date cleared',
        tone: normalized && normalized <= todayISOIST() ? 'success' : 'info',
      });
      refreshSession();
    } finally {
      setSavingDue(false);
    }
  };

  return (
      <div className="py-12 text-center space-y-3">
        <p className="text-sm font-medium text-danger">{loadError || 'Customer not found'}</p>
        <div className="flex items-center justify-center gap-2">
          <Button variant="secondary" size="sm" onClick={loadCustomer}>Retry</Button>
          <Link href="/customers"><Button variant="ghost" size="sm"><ArrowLeft className="h-4 w-4" /> Customers</Button></Link>
        </div>
      </div>
    );
  }
  const c = data.customer as Record<string, unknown>;
  const ledger = (data.ledger as Array<Record<string, unknown>>) || [];
  const invoices = (data.invoices as Array<Record<string, unknown>>) || [];

  const handleWhatsAppStatement = async () => {
    setSharing(true);
    try {
      const pdfBlob = buildStatementPdfBlob(c, ledger, business as unknown as Record<string, unknown>);
      const res = await sharePdfOnWhatsApp({
        pdfBlob,
        filename: `PRINT_HUB_STATEMENT_${String(c.customer_code || c.name)}.pdf`,
        phone: String(c.mobile || ''),
        message: `Namaste ${c.name}, your account statement balance at PRINT HUB is ${formatINR(Number(c.outstanding_paise))}.`,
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
      setSharing(false);
    }
  };

  const savePromiseDate = async (nextDate: string | null) => {
    setSavingDue(true);
    try {
      const res = await fetch('/api/customers', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: String(c.id), dueDate: nextDate || null }),
      });
      const resJson = await res.json();
      if (!res.ok) return toast({ title: resJson.error || 'Could not update promise date', tone: 'error' });
      const normalized = nextDate ? nextDate.slice(0, 10) : '';
      setDueDraft(normalized);
      setData((prev) =>
        prev ? { ...prev, customer: { ...(prev.customer as Record<string, unknown>), due_date: normalized || null } } : prev
      );
      toast({
        title: normalized ? `Promise Date set: ${formatDateIST(normalized)}` : 'Promise Date cleared',
        tone: normalized && normalized <= todayISOIST() ? 'success' : 'info',
      });
      refreshSession();
    } finally {
      setSavingDue(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={String(c.name)}
        subtitle={`${c.customer_code} · ${c.mobile || ''} · ${c.address || 'Barhi'}`}
        actions={
          <>
            <Link href="/customers"><Button variant="outline" size="sm"><ArrowLeft className="h-3.5 w-3.5" /> Back</Button></Link>
            <Button
              variant="outline"
              size="sm"
              onClick={() => downloadCsv(`statement-${c.customer_code}`, ['Date', 'Type', 'Description', 'Debit (₹)', 'Credit (₹)', 'Balance (₹)'], ledger.map((l) => [formatDateTimeIST(String(l.entry_date)), l.entry_type, l.description, Number(l.debit_paise) / 100, Number(l.credit_paise) / 100, Number(l.balance_after_paise) / 100]))}
            >
              <Download className="h-3.5 w-3.5" /> Statement CSV
            </Button>
            {c.mobile && (
              <Button variant="emerald" size="sm" onClick={handleWhatsAppStatement} disabled={sharing}>
                <MessageCircle className="h-3.5 w-3.5" /> {sharing ? 'Preparing...' : 'WhatsApp + PDF'}
              </Button>
            )}
            <Link href={`/payments/receive?customerId=${c.id}`}><Button size="sm"><Wallet className="h-3.5 w-3.5" /> Receive Payment</Button></Link>
            {!Boolean(c.is_walkin) && (
              <Button variant="danger" size="sm" onClick={() => setDeleteOpen(true)}>
                <Trash2 className="h-3.5 w-3.5" /> Delete
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3.5">
        <Card className="p-4"><div className="text-xs text-ink-subtle">Outstanding Due</div><div className="font-display font-extrabold text-2xl text-danger mt-1">{formatINR(Number(c.outstanding_paise))}</div></Card>
        <Card className="p-4"><div className="text-xs text-ink-subtle">Credit Limit</div><div className="font-display font-extrabold text-2xl text-ink mt-1">{formatINR(Number(c.credit_limit_paise))}</div></Card>
        <Card className="p-4"><div className="text-xs text-ink-subtle">Total Invoices</div><div className="font-display font-extrabold text-2xl text-electric-blue mt-1">{invoices.length}</div></Card>
        <Card className="p-4"><div className="text-xs text-ink-subtle">Loyalty Points</div><div className="font-display font-extrabold text-2xl text-purple mt-1">{Number(c.loyalty_points || 0)}</div></Card>
        <Card className="p-4 col-span-2 sm:col-span-1 space-y-2">
          <div className="text-xs text-ink-subtle flex items-center justify-between gap-1">
            <span className="flex items-center gap-1"><CalendarClock className="h-3.5 w-3.5 text-electric-blue" /> Promise Date</span>
            {Boolean(c.due_date) && (
              <button type="button" onClick={() => savePromiseDate(null)} disabled={savingDue} className="text-[10px] hover:text-danger">
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          <div className="flex gap-1">
            <Input type="date" value={dueDraft} onChange={(e) => setDueDraft(e.target.value)} className="h-8 text-xs font-mono flex-1" />
            <Button size="sm" variant="emerald" disabled={savingDue || !dueDraft} onClick={() => savePromiseDate(dueDraft)} className="h-8 px-2">
              <Check className="h-3.5 w-3.5" />
            </Button>
          </div>
        </Card>
      </div>

      <Card className="p-0 sm:p-5 overflow-hidden">
        <h3 className="font-display font-bold text-base p-4 sm:p-0 sm:mb-3 text-ink">Digital Khata Statement</h3>
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface-low border-b border-surface-border text-[11px] uppercase text-ink-subtle">
              <tr>
                <th className="py-2.5 px-3 text-left whitespace-nowrap">Date</th>
                <th className="py-2.5 px-3 text-left">Type</th>
                <th className="py-2.5 px-3 text-left">Description</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Debit</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Credit</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {ledger.map((l) => (
                <tr key={String(l.id)}>
                  <td className="py-2.5 px-3 text-xs text-ink-subtle whitespace-nowrap">{formatDateTimeIST(String(l.entry_date))}</td>
                  <td className="py-2.5 px-3"><Badge tone={l.entry_type === 'payment' ? 'green' : 'blue'}>{String(l.entry_type)}</Badge></td>
                  <td className="py-2.5 px-3 text-xs text-ink">{String(l.description)}</td>
                  <td className="py-2.5 px-3 text-right font-mono text-xs text-danger whitespace-nowrap">{Number(l.debit_paise) > 0 ? formatINR(Number(l.debit_paise)) : '—'}</td>
                  <td className="py-2.5 px-3 text-right font-mono text-xs text-emerald-green whitespace-nowrap">{Number(l.credit_paise) > 0 ? formatINR(Number(l.credit_paise)) : '—'}</td>
                  <td className="py-2.5 px-3 text-right font-mono text-xs font-bold whitespace-nowrap">{formatINR(Number(l.balance_after_paise))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="md:hidden divide-y divide-surface-border border-t border-surface-border">
          {ledger.map((l) => (
            <div key={String(l.id)} className="p-3.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Badge tone={l.entry_type === 'payment' ? 'green' : 'blue'}>{String(l.entry_type)}</Badge>
                <span className="font-mono text-xs font-bold text-ink">Bal: {formatINR(Number(l.balance_after_paise))}</span>
              </div>
              <div className="text-xs text-ink">{String(l.description)}</div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-ink-subtle">{formatDateTimeIST(String(l.entry_date))}</span>
                <span className={`font-mono font-semibold ${Number(l.debit_paise) > 0 ? 'text-danger' : 'text-emerald-green'}`}>
                  {Number(l.debit_paise) > 0 ? `Dr ${formatINR(Number(l.debit_paise))}` : `Cr ${formatINR(Number(l.credit_paise))}`}
                </span>
              </div>
            </div>
          ))}
        </div>
      </Card>

      <DeleteCustomerModal
        customer={deleteOpen ? c : null}
        onClose={() => setDeleteOpen(false)}
        onDeleted={() => router.replace('/customers')}
      />
    </div>
  );
}
