'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { BellRing, CalendarClock, Check, MessageCircle, Trash2, Wallet, X } from 'lucide-react';
import { formatDateIST, formatINR, todayISOIST } from '@/lib/format';
import { buildStatementPdfBlob, sharePdfOnWhatsApp } from '@/lib/whatsapp-share';
import { useApp } from '@/components/providers/AppProvider';
import { DeleteCustomerModal } from '@/components/customers/DeleteCustomerModal';
import { Badge, Button, Card, Input, PageHeader } from '@/components/ui/primitives';

function shiftDaysISO(baseIso: string, delta: number): string {
  const dt = new Date(`${baseIso}T12:00:00+05:30`);
  dt.setDate(dt.getDate() + delta);
  return dt.toISOString().slice(0, 10);
}

function diffDaysISO(fromIso: string, toIso: string): number {
  const a = new Date(`${fromIso}T12:00:00+05:30`).getTime();
  const b = new Date(`${toIso}T12:00:00+05:30`).getTime();
  return Math.round((b - a) / (24 * 60 * 60 * 1000));
}

export default function KhataPage() {
  const { business, refreshSession, toast } = useApp();
  const [customers, setCustomers] = useState<Array<Record<string, unknown>>>([]);
  const [sharingId, setSharingId] = useState<string | null>(null);
  const [savingDateId, setSavingDateId] = useState<string | null>(null);
  const [dateDrafts, setDateDrafts] = useState<Record<string, string>>({});
  const [filterMode, setFilterMode] = useState<'all' | 'due_now' | 'upcoming' | 'unset'>('all');
  const [deleteTarget, setDeleteTarget] = useState<Record<string, unknown> | null>(null);

  const today = todayISOIST();
  const tomorrow = useMemo(() => shiftDaysISO(today, 1), [today]);
  const nextWeek = useMemo(() => shiftDaysISO(today, 7), [today]);

  const loadCustomers = useCallback(() => {
    fetch('/api/customers', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        const list = (d.customers || []).filter(
          (c: Record<string, unknown>) => Number(c.outstanding_paise) > 0
        );
        setCustomers(list);
        const drafts: Record<string, string> = {};
        for (const c of list) {
          drafts[String(c.id)] = c.due_date ? String(c.due_date).slice(0, 10) : '';
        }
        setDateDrafts(drafts);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadCustomers();
  }, [loadCustomers]);

  const savePromiseDate = async (custId: string, nextDate: string | null) => {
    setSavingDateId(custId);
    try {
      const res = await fetch('/api/customers', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: custId, dueDate: nextDate || null }),
      });
      const d = await res.json();
      if (!res.ok) {
        toast({ title: d.error || 'Could not save promise date', tone: 'error' });
        return;
      }
      const normalized = nextDate ? nextDate.slice(0, 10) : '';
      setDateDrafts((prev) => ({ ...prev, [custId]: normalized }));
      setCustomers((prev) =>
        prev.map((c) => (String(c.id) === custId ? { ...c, due_date: normalized || null } : c))
      );
      if (normalized && normalized <= today) {
        toast({
          title: 'Payment Promise Date Saved & Bell Alert Active!',
          description: `Aaj lene wale alert notification & dashboard me update ho gaya.`,
          tone: 'success',
        });
      } else if (normalized) {
        toast({
          title: `Promise Date Saved (${formatDateIST(normalized)})`,
          description: 'Dashboard & alerts me due date track hoga.',
          tone: 'success',
        });
      } else {
        toast({ title: 'Promise date cleared', tone: 'info' });
      }
      refreshSession();
    } finally {
      setSavingDateId(null);
    }
  };

  const handleRemindPdf = async (c: Record<string, unknown>) => {
    const id = String(c.id);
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
      const dueStr = c.due_date ? ` (Promise Date: ${formatDateIST(String(c.due_date).slice(0, 10))})` : '';
      const res = await sharePdfOnWhatsApp({
        pdfBlob,
        filename: `PRINT_HUB_KHATA_${String(c.customer_code || c.name)}.pdf`,
        phone: String(c.mobile || ''),
        message: `नमस्ते ${c.name}, PRINT HUB बरही से निवेदन है कि आपका बकाया ${formatINR(Number(c.outstanding_paise))}${dueStr} कृपया शीघ्र जमा करने की कृपा करें। धन्यवाद! (+91 7250016902)`,
        title: `Khata ${String(c.name)}`,
      });
      if (res.mode === 'downloaded_and_opened') {
        toast({
          title: 'Khata PDF Downloaded + WhatsApp Opened!',
          description: 'WhatsApp me Attach → Document se Statement PDF bhej dein.',
          tone: 'success',
        });
      }
    } catch {
      toast({ title: 'Could not share Khata PDF', tone: 'error' });
    } finally {
      setSharingId(null);
    }
  };

  const totalDue = customers.reduce((s, c) => s + Number(c.outstanding_paise || 0), 0);
  const dueNowCustomers = customers.filter((c) => {
    const dt = c.due_date ? String(c.due_date).slice(0, 10) : '';
    return Boolean(dt) && dt <= today;
  });
  const upcomingCustomers = customers.filter((c) => {
    const dt = c.due_date ? String(c.due_date).slice(0, 10) : '';
    return Boolean(dt) && dt > today;
  });
  const unsetCustomers = customers.filter((c) => !c.due_date);
  const dueNowTotalPaise = dueNowCustomers.reduce((s, c) => s + Number(c.outstanding_paise || 0), 0);

  const visibleCustomers = useMemo(() => {
    if (filterMode === 'due_now') return dueNowCustomers;
    if (filterMode === 'upcoming') return upcomingCustomers;
    if (filterMode === 'unset') return unsetCustomers;
    return customers;
  }, [filterMode, customers, dueNowCustomers, upcomingCustomers, unsetCustomers]);

  return (
    <div className="space-y-4 pb-20">
      <PageHeader
        title="Digital Customer Khata (Udhaar Ledger)"
        subtitle="Har customer ID par Payment Promise Date set karein — aaj lene wale dues Dashboard aur Notification Alert me dikhenge"
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/notifications">
              <Button variant="outline" size="sm">
                <BellRing className="h-3.5 w-3.5" /> Alerts
              </Button>
            </Link>
            <Link href="/payments/receive">
              <Button size="sm">
                <Wallet className="h-4 w-4" /> Receive Payment
              </Button>
            </Link>
          </div>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
        <Card className="p-5 lg:col-span-7 bg-gradient-to-r from-red-500/10 via-pink-500/5 to-amber-500/10 border-red-500/20">
          <div className="text-xs font-semibold text-danger uppercase tracking-wider">Total Market Receivables</div>
          <div className="font-display font-extrabold text-3xl text-ink mt-1">{formatINR(totalDue)}</div>
          <div className="text-xs text-ink-subtle mt-0.5">
            Across {customers.length} customer account(s) with pending balance
          </div>
        </Card>

        <Card
          className={`p-5 lg:col-span-5 border ${
            dueNowCustomers.length > 0
              ? 'border-amber-500/40 bg-amber-500/10'
              : 'border-surface-border bg-surface-card'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
              <CalendarClock className="h-3.5 w-3.5" /> Aaj Paisa Lena Hai
            </span>
            <Badge tone={dueNowCustomers.length > 0 ? 'red' : 'slate'}>
              {dueNowCustomers.length} Customer(s)
            </Badge>
          </div>
          <div className="font-display font-extrabold text-2xl text-ink mt-1">{formatINR(dueNowTotalPaise)}</div>
          <div className="text-xs text-ink-subtle mt-0.5">
            {dueNowCustomers.length > 0
              ? dueNowCustomers.map((c) => `${String(c.customer_code)} ${String(c.name)}`).join(', ')
              : 'Kisi bhi customer ki aaj ya overdue promise date set nahi hai.'}
          </div>
        </Card>
      </div>

      {/* Quick Filter Pills */}
      <div className="flex flex-wrap gap-1.5">
        {[
          { key: 'all', label: `All (${customers.length})` },
          { key: 'due_now', label: `Aaj / Overdue (${dueNowCustomers.length})` },
          { key: 'upcoming', label: `Scheduled (${upcomingCustomers.length})` },
          { key: 'unset', label: `No Date (${unsetCustomers.length})` },
        ].map((f) => (
          <Button
            key={f.key}
            size="sm"
            variant={filterMode === f.key ? 'primary' : 'outline'}
            onClick={() => setFilterMode(f.key as typeof filterMode)}
            className="h-8 text-xs"
          >
            {f.label}
          </Button>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
        {visibleCustomers.map((c) => {
          const cid = String(c.id);
          const dueDate = c.due_date ? String(c.due_date).slice(0, 10) : '';
          const draftDate = dateDrafts[cid] ?? dueDate;
          const isDirty = draftDate !== dueDate;
          const isOverdue = Boolean(dueDate) && dueDate < today;
          const isToday = Boolean(dueDate) && dueDate === today;
          const overdueDays = isOverdue ? diffDaysISO(dueDate, today) : 0;

          return (
            <Card
              key={cid}
              className={`p-4 flex flex-col justify-between gap-3 ${
                isToday || isOverdue ? 'border-amber-500/45 ring-1 ring-amber-500/20' : ''
              }`}
            >
              <div className="flex justify-between items-start gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
                    <Badge tone="blue" className="font-mono text-[10px]">
                      {String(c.customer_code || 'CUST')}
                    </Badge>
                    {isToday && <Badge tone="red">Aaj Lena Hai!</Badge>}
                    {isOverdue && <Badge tone="red">Overdue {overdueDays}d</Badge>}
                    {dueDate && !isToday && !isOverdue && (
                      <Badge tone="cyan">Due {formatDateIST(dueDate)}</Badge>
                    )}
                  </div>
                  <Link href={`/customers/${c.id}`} className="font-bold text-ink hover:text-electric-blue truncate block">
                    {String(c.name)}
                  </Link>
                  <div className="text-xs text-ink-subtle font-mono">{String(c.mobile || 'No mobile')}</div>
                </div>
                <div className="font-display font-extrabold text-lg text-danger shrink-0">
                  {formatINR(Number(c.outstanding_paise))}
                </div>
              </div>

              {/* Dedicated Payment Promise Date Section */}
              <div className="rounded-xl bg-surface-low border border-surface-border p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-1 text-[11px]">
                  <span className="font-semibold text-ink-muted flex items-center gap-1">
                    <CalendarClock className="h-3.5 w-3.5 text-electric-blue" />
                    Kab Paisa Dega (Promise Date)
                  </span>
                  {dueDate && (
                    <button
                      type="button"
                      disabled={savingDateId === cid}
                      onClick={() => savePromiseDate(cid, null)}
                      className="text-[10.5px] text-ink-subtle hover:text-danger inline-flex items-center gap-0.5"
                      title="Clear promise date"
                    >
                      <X className="h-3 w-3" /> Clear
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <Input
                    type="date"
                    value={draftDate}
                    onChange={(e) => setDateDrafts((p) => ({ ...p, [cid]: e.target.value }))}
                    className="h-8 text-xs font-mono flex-1"
                    aria-label={`Promise date for ${String(c.name)}`}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant={isDirty ? 'emerald' : 'outline'}
                    disabled={savingDateId === cid || !draftDate}
                    onClick={() => savePromiseDate(cid, draftDate || null)}
                    className="h-8 px-2.5 text-xs shrink-0"
                  >
                    <Check className="h-3.5 w-3.5" /> {savingDateId === cid ? '...' : 'Save'}
                  </Button>
                </div>

                <div className="flex flex-wrap gap-1 text-[10.5px]">
                  <button
                    type="button"
                    disabled={savingDateId === cid}
                    onClick={() => savePromiseDate(cid, today)}
                    className={`px-2 py-0.5 rounded-md border font-semibold transition-colors ${
                      dueDate === today
                        ? 'bg-red-500 text-white border-red-500'
                        : 'border-surface-border bg-surface-card text-ink-muted hover:text-ink'
                    }`}
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    disabled={savingDateId === cid}
                    onClick={() => savePromiseDate(cid, tomorrow)}
                    className={`px-2 py-0.5 rounded-md border font-semibold transition-colors ${
                      dueDate === tomorrow
                        ? 'bg-electric-blue text-white border-electric-blue'
                        : 'border-surface-border bg-surface-card text-ink-muted hover:text-ink'
                    }`}
                  >
                    Kal (Tomorrow)
                  </button>
                  <button
                    type="button"
                    disabled={savingDateId === cid}
                    onClick={() => savePromiseDate(cid, nextWeek)}
                    className={`px-2 py-0.5 rounded-md border font-semibold transition-colors ${
                      dueDate === nextWeek
                        ? 'bg-electric-blue text-white border-electric-blue'
                        : 'border-surface-border bg-surface-card text-ink-muted hover:text-ink'
                    }`}
                  >
                    +7 Days
                  </button>
                </div>
              </div>

              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="flex-1"
                  disabled={sharingId === cid}
                  onClick={() => handleRemindPdf(c)}
                >
                  <MessageCircle className="h-3.5 w-3.5 text-emerald-green" />{' '}
                  {sharingId === cid ? 'Preparing...' : 'Remind + PDF'}
                </Button>
                <Link href={`/payments/receive?customerId=${c.id}`} className="flex-1">
                  <Button size="sm" className="w-full">Collect</Button>
                </Link>
                {!Boolean(c.is_walkin) && (
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={() => setDeleteTarget(c)}
                    title="Delete Customer"
                  >
                    <Trash2 className="h-3.5 w-3.5 text-danger" />
                  </Button>
                )}
              </div>
            </Card>
          );
        })}
      </div>

      <DeleteCustomerModal
        customer={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onDeleted={loadCustomers}
      />
    </div>
  );
}
