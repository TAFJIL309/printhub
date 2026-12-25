'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Download, ExternalLink, Eye, X } from 'lucide-react';
import { formatDateIST, formatDateTimeIST, formatINR } from '@/lib/format';
import { Badge, Button, Card, PageHeader } from '@/components/ui/primitives';

export default function SupplierLedgerPage() {
  const params = useParams<{ id: string }>();
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [bills, setBills] = useState<Array<Record<string, unknown>>>([]);
  const [previewBill, setPreviewBill] = useState<{ url: string; invoiceNumber: string } | null>(null);

  const loadSupplier = () => {
    setLoading(true);
    setLoadError('');
    Promise.all([
      fetch(`/api/suppliers?id=${encodeURIComponent(params.id)}`, { cache: 'no-store' }).then(async (r) => {
        const d = (await r.json().catch(() => ({}))) as Record<string, unknown>;
        if (!r.ok || !d?.supplier) {
          throw new Error(String(d?.error || 'Supplier not found'));
        }
        return d;
      }),
      fetch(`/api/purchases?supplierId=${encodeURIComponent(params.id)}`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : { purchases: [] }))
        .catch(() => ({ purchases: [] })),
    ])
      .then(([supData, purData]) => {
        setData(supData);
        setBills(purData.purchases || []);
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : 'Unable to load supplier ledger');
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadSupplier();
  }, [params.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading && !data?.supplier) return <div className="py-12 text-center text-sm text-ink-subtle">Loading supplier ledger...</div>;
  if (loadError || !data?.supplier) {
    return (
      <div className="py-12 text-center space-y-3">
        <p className="text-sm font-medium text-danger">{loadError || 'Supplier not found'}</p>
        <div className="flex items-center justify-center gap-2">
          <Button variant="secondary" size="sm" onClick={loadSupplier}>Retry</Button>
          <Link href="/suppliers"><Button variant="ghost" size="sm"><ArrowLeft className="h-4 w-4" /> Suppliers</Button></Link>
        </div>
      </div>
    );
  }
  const s = data.supplier as Record<string, unknown>;
  const ledger = (data.ledger as Array<Record<string, unknown>>) || [];
  const isPdfUrl = (url: string) => /\.pdf(\?|$)/i.test(url);

  return (
    <div className="space-y-4 pb-20">
      <PageHeader
        title={`${s.name} — Supplier Ledger`}
        subtitle={`Payable Balance: ${formatINR(Number(s.outstanding_paise))} · ${s.company_name || ''}`}
        actions={
          <div className="flex gap-2">
            <Link href="/inventory/import"><Button variant="emerald" size="sm">Upload Bill</Button></Link>
            <Link href="/suppliers"><Button variant="outline" size="sm"><ArrowLeft className="h-3.5 w-3.5" /> Back</Button></Link>
          </div>
        }
      />

      {bills.length > 0 && (
        <Card className="p-4 space-y-3">
          <div className="text-xs font-bold uppercase tracking-wider text-ink-subtle">
            Purchase Bills &amp; Uploaded Bill Copies ({bills.length})
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {bills.map((b) => {
              const billUrl = b.bill_file_url ? String(b.bill_file_url) : '';
              return (
                <div key={String(b.id)} className="rounded-xl bg-surface-low border border-surface-border p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-xs text-electric-blue">{String(b.invoice_number)}</span>
                    <span className="text-[11px] text-ink-subtle">{formatDateIST(String(b.purchase_date))}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono font-bold text-ink">{formatINR(Number(b.total_paise || 0))}</span>
                    {Number(b.due_paise || 0) > 0 ? (
                      <Badge tone="red">Due {formatINR(Number(b.due_paise))}</Badge>
                    ) : (
                      <Badge tone="green">Paid</Badge>
                    )}
                  </div>
                  {billUrl ? (
                    <Button
                      size="sm"
                      variant="outline"
                      className="w-full h-7 text-[11px]"
                      onClick={() => setPreviewBill({ url: billUrl, invoiceNumber: String(b.invoice_number) })}
                    >
                      <Eye className="h-3 w-3" /> View Bill Copy
                    </Button>
                  ) : (
                    <div className="text-[10.5px] text-ink-subtle">No bill copy attached</div>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      )}

      <Card className="overflow-hidden">
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface-low border-b border-surface-border text-[11px] uppercase text-ink-subtle">
              <tr><th className="py-2.5 px-3 text-left whitespace-nowrap">Date</th><th className="py-2.5 px-3 text-left">Type</th><th className="py-2.5 px-3 text-left">Description</th><th className="py-2.5 px-3 text-right whitespace-nowrap">Debit (Paid)</th><th className="py-2.5 px-3 text-right whitespace-nowrap">Credit (Bill)</th><th className="py-2.5 px-3 text-right whitespace-nowrap">Balance</th></tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {ledger.map((l) => (
                <tr key={String(l.id)}>
                  <td className="py-2.5 px-3 text-xs text-ink-subtle whitespace-nowrap">{formatDateTimeIST(String(l.entry_date))}</td>
                  <td className="py-2.5 px-3"><Badge tone={l.entry_type === 'payment' ? 'green' : 'yellow'}>{String(l.entry_type)}</Badge></td>
                  <td className="py-2.5 px-3 text-xs">{String(l.description)}</td>
                  <td className="py-2.5 px-3 text-right font-mono text-xs text-emerald-green whitespace-nowrap">{Number(l.debit_paise) > 0 ? formatINR(Number(l.debit_paise)) : '—'}</td>
                  <td className="py-2.5 px-3 text-right font-mono text-xs text-amber-600 whitespace-nowrap">{Number(l.credit_paise) > 0 ? formatINR(Number(l.credit_paise)) : '—'}</td>
                  <td className="py-2.5 px-3 text-right font-mono text-xs font-bold whitespace-nowrap">{formatINR(Number(l.balance_after_paise))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="md:hidden divide-y divide-surface-border">
          {ledger.map((l) => (
            <div key={String(l.id)} className="p-3.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Badge tone={l.entry_type === 'payment' ? 'green' : 'yellow'}>{String(l.entry_type)}</Badge>
                <span className="font-mono text-xs font-bold text-ink">Bal: {formatINR(Number(l.balance_after_paise))}</span>
              </div>
              <div className="text-xs text-ink">{String(l.description)}</div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-ink-subtle">{formatDateTimeIST(String(l.entry_date))}</span>
                <span className={`font-mono font-semibold ${Number(l.debit_paise) > 0 ? 'text-emerald-green' : 'text-amber-600'}`}>
                  {Number(l.debit_paise) > 0 ? `Paid ${formatINR(Number(l.debit_paise))}` : `Bill ${formatINR(Number(l.credit_paise))}`}
                </span>
              </div>
            </div>
          ))}
        </div>
      </Card>

      {previewBill && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
          <div className="bg-surface-card border border-surface-border rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-surface-border">
              <div className="font-display font-bold text-sm text-ink truncate">Bill Copy: {previewBill.invoiceNumber}</div>
              <div className="flex items-center gap-1.5">
                <a href={previewBill.url} target="_blank" rel="noreferrer"><Button size="sm" variant="outline"><ExternalLink className="h-3.5 w-3.5" /> Open</Button></a>
                <a href={`${previewBill.url}&download=1`}><Button size="sm" variant="emerald"><Download className="h-3.5 w-3.5" /> Download</Button></a>
                <button type="button" onClick={() => setPreviewBill(null)} className="h-8 w-8 rounded-lg border border-surface-border flex items-center justify-center text-ink-muted hover:text-ink">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-slate-100 dark:bg-slate-900 p-3 flex items-center justify-center min-h-[400px]">
              {isPdfUrl(previewBill.url) ? (
                <iframe src={previewBill.url} title={`Bill ${previewBill.invoiceNumber}`} className="w-full h-[72vh] rounded-lg border border-surface-border bg-white" />
              ) : (
                <img src={previewBill.url} alt={`Bill ${previewBill.invoiceNumber}`} className="max-w-full max-h-[75vh] object-contain rounded-lg shadow" />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
