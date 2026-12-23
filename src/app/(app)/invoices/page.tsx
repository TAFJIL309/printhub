'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Download, Eye, Plus, RefreshCw, Search, Trash2, WifiOff } from 'lucide-react';
import { formatDateTimeIST, formatINR } from '@/lib/format';
import { downloadCsv, downloadExcel, downloadPdfTable } from '@/lib/export';
import {
  readOfflineQueue,
  removeOfflineBill,
  syncOfflineQueue,
  type OfflineQueuedBill,
  type OfflineReceiptData,
} from '@/lib/offline-queue';
import { OfflineReceiptOverlay } from '@/components/invoice/OfflineReceiptOverlay';
import { useApp } from '@/components/providers/AppProvider';
import { Badge, Button, Card, Input, Label, Modal, PageHeader, Textarea } from '@/components/ui/primitives';

export default function InvoicesPage() {
  const { toast, hasPerm } = useApp();
  const [invoices, setInvoices] = useState<Array<Record<string, unknown>>>([]);
  const [offlineBills, setOfflineBills] = useState<OfflineQueuedBill[]>([]);
  const [offlineReceipt, setOfflineReceipt] = useState<OfflineReceiptData | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [cancelTarget, setCancelTarget] = useState<{ saleId: string; invNo: string } | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [removeOfflineTarget, setRemoveOfflineTarget] = useState<OfflineQueuedBill | null>(null);

  const load = async () => {
    setOfflineBills(readOfflineQueue());
    const CACHE_KEY = 'ph_offline_invoices_cache_v1';
    if (!navigator.onLine) {
      try {
        const raw = window.localStorage.getItem(CACHE_KEY);
        if (raw) setInvoices(JSON.parse(raw));
      } catch {
        // ignore
      }
      return;
    }
    try {
      const qs = new URLSearchParams();
      if (q) qs.set('q', q);
      if (status) qs.set('status', status);
      const res = await fetch(`/api/invoices?${qs.toString()}`);
      if (res.ok) {
        const d = await res.json();
        const list = d.invoices || [];
        setInvoices(list);
        if (!q && !status) {
          try {
            window.localStorage.setItem(CACHE_KEY, JSON.stringify(list.slice(0, 100)));
          } catch {
            // ignore
          }
        }
      }
    } catch {
      try {
        const raw = window.localStorage.getItem(CACHE_KEY);
        if (raw) setInvoices(JSON.parse(raw));
      } catch {
        // ignore
      }
    }
  };

  const handleSyncOfflineBills = async () => {
    if (!navigator.onLine) {
      toast({ title: 'Abhi internet band hai', description: 'Internet ON hote hi bills auto-sync honge.', tone: 'warning' });
      return;
    }
    setSyncing(true);
    try {
      const res = await syncOfflineQueue();
      setOfflineBills(readOfflineQueue());
      toast({
        title: res.synced > 0 ? `${res.synced} Bill(s) Synced!` : 'Sync Check Complete',
        description: res.failed > 0 ? `${res.failed} pending — retry after signing in.` : 'All offline bills saved to database.',
        tone: res.failed > 0 ? 'warning' : 'success',
      });
      await load();
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => { load(); }, [status]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-refresh list whenever pending offline bills finish auto-syncing in background
  useEffect(() => {
    if (offlineBills.length === 0) return;
    const id = window.setInterval(() => {
      const latest = readOfflineQueue();
      if (latest.length !== offlineBills.length) {
        load();
      }
    }, 3000);
    return () => window.clearInterval(id);
  }, [offlineBills.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const openCancelModal = (saleId: string, invNo: string) => {
    setCancelTarget({ saleId, invNo });
    setCancelReason('');
  };

  const confirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    const reason = cancelReason.trim();
    if (!reason) {
      toast({ title: 'Please enter a cancellation reason.', tone: 'warning' });
      return;
    }
    setCancelling(true);
    try {
      const res = await fetch('/api/invoices', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ saleId: cancelTarget.saleId, reason }),
      });
      const d = await res.json();
      if (!res.ok) return toast({ title: d.error, tone: 'error' });
      toast({ title: `Invoice ${cancelTarget.invNo} cancelled & reversed`, tone: 'success' });
      setCancelTarget(null);
      setCancelReason('');
      load();
    } finally {
      setCancelling(false);
    }
  };

  const exportRows = () =>
    invoices.map((i) => [
      i.invoice_number,
      formatDateTimeIST(String(i.sale_date)),
      i.customer_name,
      Number(i.grand_total_paise) / 100,
      Number(i.paid_paise) / 100,
      Number(i.due_paise) / 100,
      i.payment_status,
      i.status,
    ]);
  const headers = ['Invoice #', 'Date', 'Customer', 'Total (₹)', 'Paid (₹)', 'Due (₹)', 'Payment', 'Status'];

  return (
    <>
    {offlineReceipt && (
      <OfflineReceiptOverlay receipt={offlineReceipt} onClose={() => setOfflineReceipt(null)} />
    )}
    <div className={`space-y-4 ${offlineReceipt ? 'no-print hidden' : ''}`}>
      <PageHeader
        title="Invoice History"
        subtitle="Search, view, print (A4/A5/58mm/80mm), share on WhatsApp, or cancel invoices with audit reversal"
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => downloadCsv('printhub-invoices', headers, exportRows())}>
              <Download className="h-3.5 w-3.5" /> CSV
            </Button>
            <Button variant="outline" size="sm" onClick={() => downloadExcel('printhub-invoices', 'Invoices', headers, exportRows())}>
              Excel
            </Button>
            <Button variant="outline" size="sm" onClick={() => downloadPdfTable('printhub-invoices', 'Invoices Report', '', headers, exportRows() as Array<Array<string | number>>)}>
              PDF
            </Button>
            <Link href="/pos"><Button size="sm"><Plus className="h-4 w-4" /> New Bill</Button></Link>
          </>
        }
      />

      {offlineBills.length > 0 && (
        <Card className="p-4 border-amber-500/40 bg-amber-500/10 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-amber-900 dark:text-amber-100">
              <WifiOff className="h-4 w-4" />
              Pending Offline Bills ({offlineBills.length}) — Net aate hi Auto-Sync honge
            </div>
            <Button size="sm" variant="emerald" disabled={syncing} onClick={handleSyncOfflineBills}>
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} /> {syncing ? 'Syncing...' : 'Sync Now'}
            </Button>
          </div>
          <div className="space-y-2">
            {offlineBills.map((ob) => (
              <div key={ob.idempotencyKey} className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-surface-card border border-surface-border">
                <div className="min-w-0">
                  <div className="font-mono font-bold text-sm text-electric-blue">
                    {ob.offlineNumber || 'OFFLINE'} · <span className="font-sans text-ink">{ob.customerName}</span>
                  </div>
                  <div className="text-[11px] text-ink-subtle">
                    {formatDateTimeIST(ob.queuedAt)} {ob.lastError ? `· ${ob.lastError}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-sm text-ink">₹{ob.totalRupees.toLocaleString('en-IN')}</span>
                  <Badge tone="yellow">Pending Sync</Badge>
                  {ob.receiptData && (
                    <Button size="sm" variant="outline" onClick={() => setOfflineReceipt(ob.receiptData || null)}>
                      <Eye className="h-3.5 w-3.5" /> View / Print
                    </Button>
                  )}
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8 text-danger"
                    title="Remove pending offline bill"
                    onClick={() => setRemoveOfflineTarget(ob)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card className="p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-ink-subtle absolute left-3 top-3" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && load()} placeholder="Search by invoice #, customer name or mobile..." className="pl-9" />
        </div>
        <div className="flex gap-1.5">
          {['', 'paid', 'partial', 'unpaid'].map((st) => (
            <button
              key={st}
              onClick={() => setStatus(st)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border ${status === st ? 'bg-electric-blue text-white border-electric-blue' : 'bg-surface-low border-surface-border text-ink-muted'}`}
            >
              {st || 'All'}
            </button>
          ))}
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface-low border-b border-surface-border text-[11px] uppercase tracking-wider text-ink-subtle">
              <tr>
                <th className="py-3 px-4 text-left whitespace-nowrap">Invoice</th>
                <th className="py-3 px-4 text-left whitespace-nowrap">Customer</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Total</th>
                <th className="py-3 px-4 text-right">Due</th>
                <th className="py-3 px-4 text-center">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {invoices.map((inv) => (
                <tr key={String(inv.id)} className="hover:bg-surface-low/60">
                  <td className="py-3 px-4">
                    <div className="font-mono font-bold text-electric-blue">{String(inv.invoice_number)}</div>
                    <div className="text-[11px] text-ink-subtle">{formatDateTimeIST(String(inv.sale_date))}</div>
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-semibold text-ink">{String(inv.customer_name)}</div>
                    <div className="text-[11px] text-ink-subtle">{String(inv.customer_mobile || '')}</div>
                  </td>
                  <td className="py-3 px-4 text-right font-mono font-bold text-ink whitespace-nowrap">{formatINR(Number(inv.grand_total_paise))}</td>
                  <td className="py-3 px-4 text-right font-mono font-semibold text-danger whitespace-nowrap">{Number(inv.due_paise) > 0 ? formatINR(Number(inv.due_paise)) : '—'}</td>
                  <td className="py-3 px-4 text-center">
                    <Badge tone={inv.status === 'cancelled' ? 'slate' : inv.payment_status === 'paid' ? 'green' : inv.payment_status === 'partial' ? 'yellow' : 'red'}>
                      {inv.status === 'cancelled' ? 'Cancelled' : String(inv.payment_status)}
                    </Badge>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex gap-1.5">
                      <Link href={`/invoices/${inv.id}`}>
                        <Button size="sm" variant="outline"><Eye className="h-3.5 w-3.5" /> View</Button>
                      </Link>
                      {hasPerm('cancel_bills') && inv.status === 'completed' && (
                        <Button size="sm" variant="ghost" className="text-danger" onClick={() => openCancelModal(String(inv.id), String(inv.invoice_number))}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="md:hidden divide-y divide-surface-border">
          {invoices.map((inv) => (
            <div key={String(inv.id)} className="p-3.5 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-mono font-bold text-sm text-electric-blue">{String(inv.invoice_number)}</div>
                  <div className="font-semibold text-xs text-ink truncate">{String(inv.customer_name)}</div>
                  <div className="text-[11px] text-ink-subtle">{formatDateTimeIST(String(inv.sale_date))}</div>
                </div>
                <Badge tone={inv.status === 'cancelled' ? 'slate' : inv.payment_status === 'paid' ? 'green' : inv.payment_status === 'partial' ? 'yellow' : 'red'}>
                  {inv.status === 'cancelled' ? 'Cancelled' : String(inv.payment_status)}
                </Badge>
              </div>
              <div className="flex items-center justify-between pt-1">
                <div className="font-mono text-sm font-bold text-ink">
                  {formatINR(Number(inv.grand_total_paise))}
                  {Number(inv.due_paise) > 0 && <span className="ml-2 text-xs text-danger">Due {formatINR(Number(inv.due_paise))}</span>}
                </div>
                <div className="flex gap-1.5">
                  <Link href={`/invoices/${inv.id}`}><Button size="sm" variant="outline"><Eye className="h-3.5 w-3.5" /> View</Button></Link>
                  {hasPerm('cancel_bills') && inv.status === 'completed' && (
                    <Button size="icon" variant="ghost" className="text-danger h-8 w-8" onClick={() => openCancelModal(String(inv.id), String(inv.invoice_number))}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </Card>

      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => !cancelling && setCancelTarget(null)}
        title={`Cancel Invoice ${cancelTarget?.invNo || ''}`}
        subtitle="Stock, customer balance, payment ledger, and accounting entries will be reversed safely."
        maxWidth="max-w-md"
      >
        <form onSubmit={confirmCancel} className="space-y-4">
          <div>
            <Label htmlFor="cancel-reason">Cancellation Reason *</Label>
            <Textarea
              id="cancel-reason"
              rows={3}
              required
              autoFocus
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="e.g., Duplicate bill, customer changed order, wrong rate..."
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setCancelTarget(null)} disabled={cancelling}>
              Keep Invoice
            </Button>
            <Button type="submit" variant="danger" size="sm" disabled={cancelling}>
              <Trash2 className="h-3.5 w-3.5" /> {cancelling ? 'Cancelling...' : 'Cancel & Reverse'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(removeOfflineTarget)}
        onClose={() => setRemoveOfflineTarget(null)}
        title={`Remove Offline Bill ${removeOfflineTarget?.offlineNumber || ''}?`}
        subtitle="Ye bill sirf is device ke pending sync queue se hat jayega."
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-xs text-ink-subtle">
            Kya aap <strong>{removeOfflineTarget?.offlineNumber || 'this offline bill'}</strong> (₹{removeOfflineTarget?.totalRupees?.toLocaleString('en-IN')}) ko delete karna chahte hain?
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setRemoveOfflineTarget(null)}>Cancel</Button>
            <Button
              type="button"
              variant="danger"
              size="sm"
              onClick={() => {
                if (removeOfflineTarget) {
                  removeOfflineBill(removeOfflineTarget.idempotencyKey);
                  setOfflineBills(readOfflineQueue());
                  toast({ title: 'Pending offline bill removed', tone: 'info' });
                }
                setRemoveOfflineTarget(null);
              }}
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete
            </Button>
          </div>
        </div>
      </Modal>
    </div>
    </>
  );
}
