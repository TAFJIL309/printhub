'use client';

import React, { useEffect, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { formatDateIST, formatINR } from '@/lib/format';
import { downloadCsv, downloadExcel, downloadPdfTable } from '@/lib/export';
import { useApp } from '@/components/providers/AppProvider';
import { Button, Card, Input, PageHeader } from '@/components/ui/primitives';

const REPORT_TABS = [
  { key: 'sales', label: 'Sales Report' },
  { key: 'inventory', label: 'Inventory & Valuation' },
  { key: 'financial', label: 'Financial / Expenses' },
  { key: 'dues', label: 'Customer & Supplier Dues' },
  { key: 'production', label: 'Production Report' },
  { key: 'gst', label: 'GST Tax Report' },
];

export default function ReportsCenterPage() {
  const { selectedBranchId } = useApp();
  const [type, setType] = useState('sales');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [data, setData] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    const qs = new URLSearchParams({ type });
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    if (selectedBranchId) qs.set('branchId', selectedBranchId);
    fetch(`/api/reports?${qs.toString()}`).then((r) => r.json()).then(setData);
  }, [type, from, to, selectedBranchId]);

  const rows = ((data?.rows as Array<Record<string, unknown>>) || []);

  const getExportTable = (): { headers: string[]; body: Array<Array<string | number>> } => {
    if (type === 'sales') {
      return {
        headers: ['Invoice', 'Date', 'Customer', 'Total (₹)', 'Paid (₹)', 'Due (₹)', 'Status'],
        body: rows.map((r) => [String(r.invoice_number), formatDateIST(String(r.sale_date)), String(r.customer_name), Number(r.grand_total_paise) / 100, Number(r.paid_paise) / 100, Number(r.due_paise) / 100, String(r.payment_status)]),
      };
    }
    if (type === 'inventory') {
      return {
        headers: ['SKU', 'Product', 'Qty', 'Unit', 'Damaged', 'Avg Cost (₹)', 'Value (₹)'],
        body: rows.map((r) => [String(r.sku), String(r.name), Number(r.qty_on_hand), String(r.unit), Number(r.qty_damaged), Number(r.avg_cost_paise) / 100, Number(r.value_paise) / 100]),
      };
    }
    if (type === 'production') {
      return {
        headers: ['Order #', 'Customer', 'Service', 'Dimensions', 'Qty', 'Status', 'Due', 'Amount (₹)'],
        body: rows.map((r) => [String(r.order_number), String(r.customer_name), String(r.service_type), String(r.dimensions || ''), Number(r.qty), String(r.status), formatDateIST(String(r.delivery_date)), Number(r.order_amount_paise) / 100]),
      };
    }
    if (type === 'dues') {
      const custs = (data?.customers as Array<Record<string, unknown>>) || [];
      return {
        headers: ['Code', 'Customer', 'Mobile', 'Outstanding (₹)'],
        body: custs.map((c) => [String(c.customer_code), String(c.name), String(c.mobile || ''), Number(c.outstanding_paise) / 100]),
      };
    }
    if (type === 'financial') {
      const exps = (data?.expenses as Array<Record<string, unknown>>) || [];
      return {
        headers: ['Date', 'Category', 'Description', 'Mode', 'Amount (₹)'],
        body: exps.map((e) => [formatDateIST(String(e.expense_date)), String(e.category_name), String(e.description || ''), String(e.payment_mode), Number(e.amount_paise) / 100]),
      };
    }
    return {
      headers: ['Metric', 'Value'],
      body: [['Summary', JSON.stringify(data?.summary || {})]],
    };
  };

  const exp = getExportTable();

  return (
    <div className="space-y-4">
      <div className="no-print">
        <PageHeader
          title="Advanced Reports Center"
          subtitle="Generate, filter, print & export PDF, Excel (.xlsx) and CSV reports across all modules"
          actions={
            <>
              <Button variant="outline" size="sm" onClick={() => downloadCsv(`printhub-${type}`, exp.headers, exp.body)}><Download className="h-3.5 w-3.5" /> CSV</Button>
              <Button variant="outline" size="sm" onClick={() => downloadExcel(`printhub-${type}`, type, exp.headers, exp.body)}>Excel</Button>
              <Button variant="outline" size="sm" onClick={() => downloadPdfTable(`printhub-${type}`, type.toUpperCase() + ' REPORT', '', exp.headers, exp.body)}>PDF</Button>
              <Button size="sm" onClick={() => window.print()}><Printer className="h-3.5 w-3.5" /> Print</Button>
            </>
          }
        />

        <div className="flex flex-wrap gap-1.5 mb-3">
          {REPORT_TABS.map((rt) => (
            <button key={rt.key} onClick={() => setType(rt.key)} className={`px-3 py-1.5 rounded-full text-xs font-semibold border ${type === rt.key ? 'bg-electric-blue text-white border-electric-blue' : 'bg-surface-card border-surface-border text-ink-muted'}`}>
              {rt.label}
            </button>
          ))}
        </div>

        <Card className="p-3 flex flex-wrap gap-2 items-center">
          <span className="text-xs font-semibold text-ink-subtle">Date Range:</span>
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40 h-8 text-xs" />
          <span className="text-xs text-ink-subtle">to</span>
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-40 h-8 text-xs" />
        </Card>
      </div>

      <Card className="overflow-hidden print-only-area">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-surface-low border-b border-surface-border uppercase text-ink-subtle">
              <tr>{exp.headers.map((h) => <th key={h} className="py-3 px-3 text-left">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {exp.body.length === 0 ? (
                <tr><td colSpan={exp.headers.length} className="py-8 text-center text-ink-subtle">No matching records for selected filter.</td></tr>
              ) : (
                exp.body.map((r, i) => (
                  <tr key={i} className="hover:bg-surface-low/50">
                    {r.map((cell, ci) => <td key={ci} className="py-2.5 px-3 font-mono">{typeof cell === 'number' ? cell.toLocaleString('en-IN') : cell}</td>)}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
      {Boolean(data?.pnl) && (
        <Card className="p-4 text-xs flex flex-wrap gap-4">
          <span>Net Sales: <strong>{formatINR((data?.pnl as Record<string, number>).netSalesPaise)}</strong></span>
          <span>Gross Profit: <strong className="text-emerald-green">{formatINR((data?.pnl as Record<string, number>).grossProfitPaise)}</strong></span>
          <span>Net Profit: <strong className="text-electric-blue">{formatINR((data?.pnl as Record<string, number>).netProfitPaise)}</strong></span>
        </Card>
      )}
    </div>
  );
}
