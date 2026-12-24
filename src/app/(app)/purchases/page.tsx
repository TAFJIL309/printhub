'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  Plus,
  RotateCcw,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { formatDateIST, formatINR } from '@/lib/format';
import { Badge, Button, Card, Input, PageHeader, Select } from '@/components/ui/primitives';

interface PurchaseItemRow {
  id: string;
  item_name: string;
  item_type: string;
  qty: number;
  unit_price_paise: number;
  tax_rate: number;
  total_paise: number;
}

export default function PurchasesPage() {
  const [purchases, setPurchases] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'paid' | 'partial' | 'due'>('all');
  const [supplierFilter, setSupplierFilter] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [itemsCache, setItemsCache] = useState<Record<string, PurchaseItemRow[]>>({});
  const [loadingItemsId, setLoadingItemsId] = useState<string | null>(null);
  const [previewBill, setPreviewBill] = useState<{ url: string; invoiceNumber: string; supplierName: string } | null>(null);

  useEffect(() => {
    setLoading(true);
    fetch('/api/purchases')
      .then((r) => r.json())
      .then((d) => setPurchases(d.purchases || []))
      .finally(() => setLoading(false));
  }, []);

  const supplierNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of purchases) {
      const id = String(p.supplier_id || '');
      const name = String(p.supplier_name || '');
      if (id && name) map.set(id, name);
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [purchases]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return purchases.filter((p) => {
      const total = Number(p.total_paise || 0);
      const paid = Number(p.paid_paise || 0);
      const due = Number(p.due_paise || 0);
      if (statusFilter === 'paid' && due > 0) return false;
      if (statusFilter === 'partial' && !(paid > 0 && due > 0)) return false;
      if (statusFilter === 'due' && !(paid === 0 && total > 0 && due > 0)) return false;
      if (supplierFilter && String(p.supplier_id || '') !== supplierFilter) return false;
      if (term) {
        const inv = String(p.invoice_number || '').toLowerCase();
        const sup = String(p.supplier_name || '').toLowerCase();
        if (!inv.includes(term) && !sup.includes(term)) return false;
      }
      return true;
    });
  }, [purchases, q, statusFilter, supplierFilter]);

  const summary = useMemo(() => {
    let totalPaise = 0;
    let paidPaise = 0;
    let duePaise = 0;
    let withBill = 0;
    for (const p of filtered) {
      totalPaise += Number(p.total_paise || 0);
      paidPaise += Number(p.paid_paise || 0);
      duePaise += Number(p.due_paise || 0);
      if (p.bill_file_url) withBill += 1;
    }
    return { totalPaise, paidPaise, duePaise, withBill };
  }, [filtered]);

  const toggleExpand = async (purchaseId: string) => {
    if (expandedId === purchaseId) {
      setExpandedId(null);
      return;
    }
    setExpandedId(purchaseId);
    if (itemsCache[purchaseId]) return;
    setLoadingItemsId(purchaseId);
    try {
      const res = await fetch(`/api/purchases?id=${encodeURIComponent(purchaseId)}`);
      const d = await res.json();
      if (res.ok && Array.isArray(d.items)) {
        setItemsCache((prev) => ({ ...prev, [purchaseId]: d.items }));
      }
    } finally {
      setLoadingItemsId(null);
    }
  };

  const getPayStatusBadge = (p: Record<string, unknown>) => {
    const paid = Number(p.paid_paise || 0);
    const due = Number(p.due_paise || 0);
    if (due <= 0) return <Badge tone="green">Paid</Badge>;
    if (paid > 0) return <Badge tone="yellow">Partial</Badge>;
    return <Badge tone="red">Due</Badge>;
  };

  const isPdfUrl = (url: string) => /\.pdf(\?|$)/i.test(url);

  return (
    <div className="space-y-4 pb-20">
      <PageHeader
        title="Purchase History & Bill Copies"
        subtitle="Har supplier bill, date, items breakdown, original bill copy preview & auto-updated inventory stock ek jagah"
        actions={
          <>
            <Link href="/purchases/orders"><Button variant="outline" size="sm"><FileSpreadsheet className="h-3.5 w-3.5" /> Purchase Orders</Button></Link>
            <Link href="/purchases/returns"><Button variant="outline" size="sm"><RotateCcw className="h-3.5 w-3.5" /> Returns</Button></Link>
            <Link href="/inventory/import"><Button variant="emerald" size="sm"><Upload className="h-3.5 w-3.5" /> Upload Bill</Button></Link>
            <Link href="/purchases/new"><Button size="sm"><Plus className="h-4 w-4" /> New Purchase</Button></Link>
          </>
        }
      />

      {/* 4 Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-subtle">Total Purchases</div>
          <div className="font-display font-extrabold text-xl text-ink mt-1 font-mono">{formatINR(summary.totalPaise)}</div>
          <div className="text-[11px] text-ink-subtle mt-0.5">{filtered.length} bill(s)</div>
        </Card>
        <Card className="p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-subtle">Total Paid</div>
          <div className="font-display font-extrabold text-xl text-emerald-700 dark:text-emerald-300 mt-1 font-mono">{formatINR(summary.paidPaise)}</div>
          <div className="text-[11px] text-ink-subtle mt-0.5">Settled with suppliers</div>
        </Card>
        <Card className="p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-subtle">Pending Due</div>
          <div className={`font-display font-extrabold text-xl mt-1 font-mono ${summary.duePaise > 0 ? 'text-danger' : 'text-emerald-green'}`}>
            {formatINR(summary.duePaise)}
          </div>
          <div className="text-[11px] text-ink-subtle mt-0.5">Payable in Khata</div>
        </Card>
        <Card className="p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-subtle">Bills with Copy</div>
          <div className="font-display font-extrabold text-xl text-electric-blue mt-1 font-mono">{summary.withBill}</div>
          <div className="text-[11px] text-ink-subtle mt-0.5">PDF / Photo attached</div>
        </Card>
      </div>

      {/* Search & Filter Bar */}
      <Card className="p-3.5 flex flex-col md:flex-row gap-2.5 md:items-center">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search bill # or supplier name..."
            className="pl-9 h-9 text-xs"
          />
        </div>
        <Select value={supplierFilter} onChange={(e) => setSupplierFilter(e.target.value)} className="h-9 text-xs md:w-52">
          <option value="">All Suppliers</option>
          {supplierNames.map(([id, name]) => (
            <option key={id} value={id}>{name}</option>
          ))}
        </Select>
        <div className="flex flex-wrap gap-1">
          {(['all', 'paid', 'partial', 'due'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-full text-[11px] font-bold border capitalize transition-colors ${
                statusFilter === st
                  ? 'bg-electric-blue text-white border-electric-blue'
                  : 'bg-surface-low border-surface-border text-ink-muted hover:text-ink'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </Card>

      {/* Desktop Table */}
      <Card className="overflow-hidden">
        {loading ? (
          <div className="py-12 text-center text-xs text-ink-subtle">Loading purchase history...</div>
        ) : filtered.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-2">
            <FileText className="h-8 w-8 mx-auto text-ink-subtle opacity-60" />
            <div className="text-sm font-semibold text-ink">No purchases found</div>
            <p className="text-xs text-ink-subtle">Upload a PDF or Photo bill to auto-fill supplier, bill copy, and inventory stock.</p>
            <div className="pt-1">
              <Link href="/inventory/import"><Button size="sm" variant="emerald"><Upload className="h-3.5 w-3.5" /> Upload First Bill</Button></Link>
            </div>
          </div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-surface-low border-b border-surface-border text-[11px] uppercase text-ink-subtle">
                  <tr>
                    <th className="py-3 px-4 text-left whitespace-nowrap">Bill # &amp; Date</th>
                    <th className="py-3 px-4 text-left">Supplier</th>
                    <th className="py-3 px-4 text-center">Items</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Total</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Paid</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Due</th>
                    <th className="py-3 px-4 text-center">Bill Copy</th>
                    <th className="py-3 px-4 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-border">
                  {filtered.map((p) => {
                    const pid = String(p.id);
                    const isOpen = expandedId === pid;
                    const billUrl = p.bill_file_url ? String(p.bill_file_url) : '';
                    return (
                      <React.Fragment key={pid}>
                        <tr className="hover:bg-surface-low/60 transition-colors">
                          <td className="py-3 px-4">
                            <div className="font-mono font-bold text-electric-blue whitespace-nowrap">{String(p.invoice_number)}</div>
                            <div className="text-[11px] text-ink-subtle">{formatDateIST(String(p.purchase_date))}</div>
                          </td>
                          <td className="py-3 px-4">
                            <Link href={`/suppliers/${String(p.supplier_id)}`} className="font-semibold text-ink hover:text-electric-blue hover:underline">
                              {String(p.supplier_name)}
                            </Link>
                            {p.supplier_mobile ? <div className="text-[11px] text-ink-subtle">{String(p.supplier_mobile)}</div> : null}
                          </td>
                          <td className="py-3 px-4 text-center">
                            <button
                              type="button"
                              onClick={() => toggleExpand(pid)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-surface-low border border-surface-border text-xs font-semibold text-ink hover:border-electric-blue/50"
                            >
                              {Number(p.item_count || 0)} item(s)
                              {isOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                            </button>
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold whitespace-nowrap">{formatINR(Number(p.total_paise))}</td>
                          <td className="py-3 px-4 text-right font-mono text-xs text-emerald-green whitespace-nowrap">{formatINR(Number(p.paid_paise))}</td>
                          <td className="py-3 px-4 text-right font-mono text-xs text-amber-600 whitespace-nowrap">{formatINR(Number(p.due_paise))}</td>
                          <td className="py-3 px-4 text-center">
                            {billUrl ? (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 px-2.5 text-[11px]"
                                onClick={() =>
                                  setPreviewBill({
                                    url: billUrl,
                                    invoiceNumber: String(p.invoice_number),
                                    supplierName: String(p.supplier_name),
                                  })
                                }
                              >
                                <Eye className="h-3 w-3" /> View Bill
                              </Button>
                            ) : (
                              <span className="text-[11px] text-ink-subtle">—</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-center">{getPayStatusBadge(p)}</td>
                        </tr>
                        {isOpen && (
                          <tr className="bg-surface-low/50">
                            <td colSpan={8} className="px-6 py-3">
                              {loadingItemsId === pid ? (
                                <div className="text-xs text-ink-subtle">Loading items...</div>
                              ) : (itemsCache[pid] || []).length === 0 ? (
                                <div className="text-xs text-ink-subtle">No line items recorded.</div>
                              ) : (
                                <div className="space-y-1.5">
                                  <div className="text-[11px] font-bold uppercase tracking-wider text-ink-subtle">Items Received into Inventory</div>
                                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
                                    {(itemsCache[pid] || []).map((it) => (
                                      <div key={it.id} className="flex items-center justify-between gap-2 rounded-xl bg-surface-card border border-surface-border px-3 py-2 text-xs">
                                        <div className="min-w-0">
                                          <div className="font-semibold text-ink truncate">{it.item_name}</div>
                                          <div className="text-[10.5px] text-ink-subtle">
                                            Qty {it.qty} × {formatINR(it.unit_price_paise)} {it.tax_rate > 0 ? `+ GST ${it.tax_rate}%` : ''}
                                          </div>
                                        </div>
                                        <div className="font-mono font-bold text-ink whitespace-nowrap">{formatINR(it.total_paise)}</div>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-surface-border">
              {filtered.map((p) => {
                const pid = String(p.id);
                const isOpen = expandedId === pid;
                const billUrl = p.bill_file_url ? String(p.bill_file_url) : '';
                return (
                  <div key={pid} className="p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-mono font-bold text-xs text-electric-blue">{String(p.invoice_number)}</div>
                        <Link href={`/suppliers/${String(p.supplier_id)}`} className="text-xs font-semibold text-ink">
                          {String(p.supplier_name)}
                        </Link>
                      </div>
                      {getPayStatusBadge(p)}
                    </div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-ink-subtle">{formatDateIST(String(p.purchase_date))}</span>
                      <span className="font-mono font-bold text-ink">
                        {formatINR(Number(p.total_paise))}{' '}
                        {Number(p.due_paise) > 0 && <span className="text-amber-600">(Due {formatINR(Number(p.due_paise))})</span>}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => toggleExpand(pid)}>
                        {Number(p.item_count || 0)} items {isOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                      </Button>
                      {billUrl && (
                        <Button
                          size="sm"
                          variant="emerald"
                          className="h-7 text-[11px]"
                          onClick={() =>
                            setPreviewBill({
                              url: billUrl,
                              invoiceNumber: String(p.invoice_number),
                              supplierName: String(p.supplier_name),
                            })
                          }
                        >
                          <Eye className="h-3 w-3" /> View Bill
                        </Button>
                      )}
                    </div>
                    {isOpen && (itemsCache[pid] || []).length > 0 && (
                      <div className="space-y-1 pt-2 border-t border-surface-border">
                        {(itemsCache[pid] || []).map((it) => (
                          <div key={it.id} className="flex justify-between text-[11px] text-ink-muted">
                            <span className="truncate">{it.item_name} ({it.qty})</span>
                            <span className="font-mono font-semibold text-ink">{formatINR(it.total_paise)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </Card>

      {/* Inline Bill Copy Preview Modal */}
      {previewBill && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
          <div className="bg-surface-card border border-surface-border rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-surface-border">
              <div className="min-w-0">
                <div className="font-display font-bold text-sm text-ink truncate">
                  Bill Copy: {previewBill.invoiceNumber} — {previewBill.supplierName}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <a href={previewBill.url} target="_blank" rel="noreferrer">
                  <Button size="sm" variant="outline"><ExternalLink className="h-3.5 w-3.5" /> Open</Button>
                </a>
                <a href={`${previewBill.url}&download=1`}>
                  <Button size="sm" variant="emerald"><Download className="h-3.5 w-3.5" /> Download</Button>
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewBill(null)}
                  className="h-8 w-8 rounded-lg border border-surface-border flex items-center justify-center text-ink-muted hover:text-ink"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-slate-100 dark:bg-slate-900 p-3 flex items-center justify-center min-h-[400px]">
              {isPdfUrl(previewBill.url) ? (
                <iframe
                  src={previewBill.url}
                  title={`Bill ${previewBill.invoiceNumber}`}
                  className="w-full h-[72vh] rounded-lg border border-surface-border bg-white"
                />
              ) : (
                <img
                  src={previewBill.url}
                  alt={`Bill ${previewBill.invoiceNumber}`}
                  className="max-w-full max-h-[75vh] object-contain rounded-lg shadow"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
