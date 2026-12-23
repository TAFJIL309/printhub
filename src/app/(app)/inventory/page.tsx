'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Download, Pencil, SlidersHorizontal } from 'lucide-react';
import { useApp } from '@/components/providers/AppProvider';
import { formatDateTimeIST, formatINR } from '@/lib/format';
import { downloadCsv, downloadExcel, downloadPdfTable } from '@/lib/export';
import { Badge, Button, Card, PageHeader } from '@/components/ui/primitives';
import { ImportMenu } from '@/components/inventory/ImportMenu';

export default function InventoryPage() {
  const { selectedBranchId } = useApp();
  const [data, setData] = useState<Record<string, unknown>>({});

  useEffect(() => {
    const qs = selectedBranchId ? `?branchId=${selectedBranchId}` : '';
    fetch(`/api/inventory${qs}`, { cache: 'no-store' }).then((r) => r.json()).then(setData);
  }, [selectedBranchId]);

  const rows = (data.productStock as Array<Record<string, unknown>>) || [];
  const movements = (data.movements as Array<Record<string, unknown>>) || [];
  const lowRows = rows.filter((r) => {
    const qty = Number(r.qty_on_hand || 0);
    const min = Number(r.min_stock || 0);
    return qty < 5 || (min > 0 && qty <= min);
  });

  const headers = ['SKU', 'Item', 'On Hand', 'Unit', 'Selling (₹)', 'Damaged', 'Value (₹)'];
  const expRows = rows.map((r) => [
    String(r.sku), String(r.name), Number(r.qty_on_hand),
    String(r.unit), Number(r.selling_price_paise || 0) / 100, Number(r.qty_damaged),
    Math.round(Number(r.qty_on_hand) * Number(r.avg_cost_paise)) / 100,
  ]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Inventory & Stock Control"
        subtitle="Real-time stock, auto low-stock warning (< 5 pcs), direct Edit for price/stock & PDF/Excel export"
        actions={
          <>
            <ImportMenu />
            <Button variant="outline" size="sm" onClick={() => downloadCsv('printhub-inventory', headers, expRows)}><Download className="h-3.5 w-3.5" /> CSV</Button>
            <Button variant="outline" size="sm" onClick={() => downloadExcel('printhub-inventory', 'Stock', headers, expRows)}>Excel</Button>
            <Button variant="outline" size="sm" onClick={() => downloadPdfTable('printhub-inventory', 'Inventory Valuation', 'PRINT HUB Barhi', headers, expRows)}>PDF</Button>
            <Link href="/raw-materials"><Button variant="outline" size="sm">Raw Materials</Button></Link>
            <Link href="/inventory/adjust"><Button variant="outline" size="sm"><SlidersHorizontal className="h-3.5 w-3.5" /> Adjust</Button></Link>
          </>
        }
      />

      {/* Automatic Low Stock Warning (< 5 pcs or <= min_stock) */}
      {lowRows.length > 0 && (
        <Card className="p-4 border-amber-500/40 bg-amber-500/10 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-amber-900 dark:text-amber-100">
              <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              Low Stock Warning ({lowRows.length} item{lowRows.length > 1 ? 's' : ''}) — 5 se kam stock bacha hai!
            </div>
            <Badge tone="red">{lowRows.filter((r) => Number(r.qty_on_hand) <= 0).length} Out of Stock</Badge>
          </div>
          <div className="flex flex-wrap gap-2">
            {lowRows.map((r) => {
              const qty = Number(r.qty_on_hand || 0);
              return (
                <Link
                  key={String(r.id)}
                  href={`/products/${r.item_id}`}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border transition-all hover:opacity-85 ${
                    qty <= 0
                      ? 'bg-red-500/15 border-red-500/35 text-red-700 dark:text-red-300'
                      : 'bg-surface-card border-amber-500/35 text-ink'
                  }`}
                >
                  <span>{String(r.name)}</span>
                  <span className="font-mono font-bold">({qty} {String(r.unit)})</span>
                  <Pencil className="h-3 w-3 text-electric-blue" />
                </Link>
              );
            })}
          </div>
        </Card>
      )}

      {/* Desktop Table */}
      <Card className="hidden md:block overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface-low border-b border-surface-border text-[11px] uppercase tracking-wider text-ink-subtle">
              <tr>
                <th className="py-3 px-4 text-left">Item</th>
                <th className="py-3 px-4 text-right">Selling</th>
                <th className="py-3 px-4 text-right">On Hand</th>
                <th className="py-3 px-4 text-right">Damaged</th>
                <th className="py-3 px-4 text-right">Stock Value</th>
                <th className="py-3 px-4 text-center">Alert / Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {rows.map((r) => {
                const qty = Number(r.qty_on_hand);
                const min = Math.max(5, Number(r.min_stock || 0));
                const max = Number(r.max_stock || 100);
                const isLow = qty < 5 || (Number(r.min_stock || 0) > 0 && qty <= Number(r.min_stock));
                const reorder = isLow ? Math.max(0, max - Math.max(0, qty)) : 0;
                return (
                  <tr key={String(r.id)} className={`hover:bg-surface-low/60 ${qty <= 0 ? 'bg-red-500/[0.04]' : isLow ? 'bg-amber-500/[0.04]' : ''}`}>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-ink">{String(r.name)}</div>
                      <div className="text-[11px] font-mono text-ink-subtle">{String(r.sku)}</div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-emerald-green">{formatINR(Number(r.selling_price_paise || 0))}</td>
                    <td className={`py-3 px-4 text-right font-mono font-bold ${qty <= 0 ? 'text-danger' : isLow ? 'text-amber-600 dark:text-amber-400' : 'text-ink'}`}>{qty} {String(r.unit)}</td>
                    <td className="py-3 px-4 text-right font-mono text-xs text-danger">{Number(r.qty_damaged)}</td>
                    <td className="py-3 px-4 text-right font-mono text-xs">{formatINR(Math.round(qty * Number(r.avg_cost_paise)))}</td>
                    <td className="py-3 px-4 text-center">
                      {qty <= 0 ? (
                        <Badge tone="red">Out · Order {reorder}</Badge>
                      ) : isLow ? (
                        <Badge tone="yellow">Low (&lt;{min}) · Order {reorder}</Badge>
                      ) : (
                        <Badge tone="green">Healthy</Badge>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <Link href={`/products/${r.item_id}`}>
                        <Button size="sm" variant="outline">
                          <Pencil className="h-3.5 w-3.5 text-electric-blue" /> Edit
                        </Button>
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Mobile Cards */}
      <div className="md:hidden space-y-2.5">
        {rows.map((r) => {
          const qty = Number(r.qty_on_hand);
          const isLow = qty < 5 || (Number(r.min_stock || 0) > 0 && qty <= Number(r.min_stock));
          return (
            <Card key={String(r.id)} className="p-3.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-bold text-sm text-ink truncate">{String(r.name)}</div>
                <div className="text-[11px] text-ink-subtle">{String(r.sku)} · {formatINR(Number(r.selling_price_paise || 0))}</div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <div className="text-right">
                  <div className={`font-mono font-bold text-sm ${qty <= 0 ? 'text-danger' : isLow ? 'text-amber-600' : 'text-ink'}`}>{qty} {String(r.unit)}</div>
                  <Badge tone={qty <= 0 ? 'red' : isLow ? 'yellow' : 'green'}>{qty <= 0 ? 'Out' : isLow ? 'Low' : 'OK'}</Badge>
                </div>
                <Link href={`/products/${r.item_id}`}>
                  <Button size="icon" variant="outline" title="Edit product & stock">
                    <Pencil className="h-3.5 w-3.5 text-electric-blue" />
                  </Button>
                </Link>
              </div>
            </Card>
          );
        })}
      </div>

      <Card className="p-5">
        <h3 className="font-display font-bold text-base mb-3">Recent Stock Movements</h3>
        <div className="space-y-1.5 max-h-64 overflow-y-auto">
          {movements.map((m) => (
            <div key={String(m.id)} className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs py-2 border-b border-surface-border last:border-0">
              <div>
                <Badge tone="slate">{String(m.movement_type).replace('_', ' ')}</Badge>
                <span className="ml-2 text-ink">{String(m.notes || '')}</span>
                <span className="ml-2 text-ink-subtle">({String(m.branch_name)} · {formatDateTimeIST(String(m.created_at))})</span>
              </div>
              <span className={`font-mono font-bold ${Number(m.qty_delta) >= 0 ? 'text-emerald-green' : 'text-danger'}`}>
                {Number(m.qty_delta) >= 0 ? '+' : ''}{Number(m.qty_delta)}
              </span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
