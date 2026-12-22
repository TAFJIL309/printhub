'use client';

import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { formatDateIST, formatINR } from '@/lib/format';
import { downloadCsv, downloadExcel } from '@/lib/export';
import { Badge, Button, Card, PageHeader } from '@/components/ui/primitives';

export default function GstReportsPage() {
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  useEffect(() => { fetch('/api/reports?type=gst').then((r) => r.json()).then(setData); }, []);

  const summary = (data?.summary as Record<string, number>) || {};
  const output = (data?.output as Array<Record<string, unknown>>) || [];
  const input = (data?.input as Array<Record<string, unknown>>) || [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="GST & Tax Reports (GSTR-1 / GSTR-3B Summary)"
        subtitle="Configure your verified GSTIN in Business Settings. Verify applicable filing rules with your CA before production submission."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => downloadCsv('gstr1-output', ['Invoice', 'Date', 'Party GSTIN', 'Taxable', 'CGST', 'SGST', 'IGST'], output.map((o) => [o.invoice_number, o.record_date, o.party_gstin, Number(o.taxable_paise) / 100, Number(o.cgst_paise) / 100, Number(o.sgst_paise) / 100, Number(o.igst_paise) / 100]))}><Download className="h-3.5 w-3.5" /> GSTR-1 CSV</Button>
            <Button variant="outline" size="sm" onClick={() => downloadExcel('gstr3b-summary', 'GSTR3B', ['Metric', 'Amount (₹)'], [['Taxable Sales', Number(summary.taxable || 0) / 100], ['CGST', Number(summary.cgst || 0) / 100], ['SGST', Number(summary.sgst || 0) / 100], ['IGST', Number(summary.igst || 0) / 100]])}>Excel</Button>
          </>
        }
      />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <Card className="p-4"><div className="text-xs text-ink-subtle">Taxable Value</div><div className="font-display font-extrabold text-2xl mt-1">{formatINR(Number(summary.taxable || 0))}</div></Card>
        <Card className="p-4"><div className="text-xs text-ink-subtle">Output CGST</div><div className="font-display font-extrabold text-2xl text-electric-blue mt-1">{formatINR(Number(summary.cgst || 0))}</div></Card>
        <Card className="p-4"><div className="text-xs text-ink-subtle">Output SGST</div><div className="font-display font-extrabold text-2xl text-cyan mt-1">{formatINR(Number(summary.sgst || 0))}</div></Card>
        <Card className="p-4"><div className="text-xs text-ink-subtle">Total Output Tax</div><div className="font-display font-extrabold text-2xl text-emerald-green mt-1">{formatINR(Number(summary.total_tax || 0))}</div></Card>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card className="p-5">
          <h3 className="font-display font-bold text-base mb-3">Sales Tax Ledger ({output.length})</h3>
          {output.length === 0 ? <p className="text-xs text-ink-subtle py-4">No GST tax invoices recorded yet. Enable GST in Settings & POS when applicable.</p> : output.map((o) => (
            <div key={String(o.id)} className="flex justify-between text-xs py-2 border-b border-surface-border"><span><strong className="font-mono">{String(o.invoice_number)}</strong> · {formatDateIST(String(o.record_date))}</span><Badge tone="blue">{formatINR(Number(o.cgst_paise) + Number(o.sgst_paise))}</Badge></div>
          ))}
        </Card>
        <Card className="p-5">
          <h3 className="font-display font-bold text-base mb-3">Purchase Input Credit ({input.length})</h3>
          {input.length === 0 ? <p className="text-xs text-ink-subtle py-4">No input GST purchase records yet.</p> : input.map((o) => (
            <div key={String(o.id)} className="flex justify-between text-xs py-2 border-b border-surface-border"><span><strong className="font-mono">{String(o.invoice_number)}</strong> · {formatDateIST(String(o.record_date))}</span><Badge tone="green">{formatINR(Number(o.cgst_paise) + Number(o.sgst_paise))}</Badge></div>
          ))}
        </Card>
      </div>
    </div>
  );
}
