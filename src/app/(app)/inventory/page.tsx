'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Download, SlidersHorizontal } from 'lucide-react';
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
    fetch(`/api/inventory${qs}`).then((r) => r.json()).then(setData);
  }, [selectedBranchId]);

  const rows = (data.productStock as Array<Record<string, unknown>>) || [];
  const movements = (data.movements as Array<Record<string, unknown>>) || [];
  const headers = ['SKU', 'Item', 'On Hand', 'Unit', 'Damaged', 'Value (₹)'];
  const expRows = rows.map((r) => [
    String(r.sku), String(r.name), Number(r.qty_on_hand),
    String(r.unit), Number(r.qty_damaged), Math.round(Number(r.qty_on_hand) * Number(r.avg_cost_paise)) / 100,
  ]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Inventory & Stock Control"
        subtitle="Real-time stock, damaged stock separation & PDF/Excel/CSV export for PRINT HUB Barhi"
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

      {/* Desktop Table */}
      <Card className="hidden md:block overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface-low border-b border-surface-border text-[11px] uppercase tracking-wider text-ink-subtle">
              <tr>
                <th className="py-3 px-4 text-left">Item</th>
                <th className="py-3 px-4 text-right">On Hand</th>
                <th className="py-3 px-4 text-right">Damaged</th>
                <th className="py-3 px-4 text-right">Stock Value</th>
                <th className="py-3 px-4 text-center">Alert / Reorder</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {rows.map((r) => {
                const qty = Number(r.qty_on_hand);
                const min = Number(r.min_stock);
                const max = Number(r.max_stock || 100);
                const reorder = qty <= min ? Math.max(0, max - qty) : 0;
                return (
                  <tr key={String(r.id)} className="hover:bg-surface-low/60">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-ink">{String(r.name)}</div>
                      <div className="text-[11px] font-mono text-ink-subtle">{String(r.sku)}</div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-ink">{qty} {String(r.unit)}</td>
                    <td className="py-3 px-4 text-right font-mono text-xs text-danger">{Number(r.qty_damaged)}</td>
                    <td className="py-3 px-4 text-right font-mono text-xs">{formatINR(Math.round(qty * Number(r.avg_cost_paise)))}</td>
                    <td className="py-3 px-4 text-center">
                      {qty <= 0 ? (
                        <Badge tone="red">Out · Order {reorder}</Badge>
                      ) : qty <= min ? (
                        <Badge tone="yellow">Low · Order {reorder}</Badge>
                      ) : (
                        <Badge tone="green">Healthy</Badge>
                      )}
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
          const min = Number(r.min_stock);
          return (
            <Card key={String(r.id)} className="p-3.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-bold text-sm text-ink truncate">{String(r.name)}</div>
                <div className="text-[11px] text-ink-subtle">{String(r.sku)} · Value {formatINR(Math.round(qty * Number(r.avg_cost_paise)))}</div>
              </div>
              <div className="text-right shrink-0">
                <div className="font-mono font-bold text-sm text-ink">{qty} {String(r.unit)}</div>
                <Badge tone={qty <= 0 ? 'red' : qty <= min ? 'yellow' : 'green'}>{qty <= 0 ? 'Out' : qty <= min ? 'Low' : 'OK'}</Badge>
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
