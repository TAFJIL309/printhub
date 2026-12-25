'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, MessageCircle, Printer } from 'lucide-react';
import { formatDateIST, formatINR } from '@/lib/format';
import { renderElementToPdfBlob } from '@/lib/invoice-export';
import { sharePdfOnWhatsApp } from '@/lib/whatsapp-share';
import { useApp } from '@/components/providers/AppProvider';
import { QrCodeImage } from '@/components/common/QrCodeCanvas';
import { PrintHubLogo } from '@/components/brand/PrintHubLogo';
import { Badge, Button, Card, Label, NumericInput, PageHeader, Select } from '@/components/ui/primitives';

export default function JobCardPage() {
  const params = useParams<{ id: string }>();
  const { toast } = useApp();
  const jobCardRef = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [sharing, setSharing] = useState(false);
  const [rawMats, setRawMats] = useState<Array<Record<string, unknown>>>([]);
  const [rmId, setRmId] = useState('');
  const [qtyUsed, setQtyUsed] = useState(48);
  const [wastageQty, setWastageQty] = useState(2);

  const load = () => {
    setLoading(true);
    setLoadError('');
    return fetch(`/api/orders/${encodeURIComponent(params.id)}`, { cache: 'no-store' })
      .then(async (r) => {
        const d = (await r.json().catch(() => ({}))) as Record<string, unknown>;
        if (!r.ok || !d?.order) {
          throw new Error(String(d?.error || 'Job card not found'));
        }
        setData(d);
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : 'Unable to load job card');
      })
      .finally(() => setLoading(false));
  };
  useEffect(() => {
    load();
    fetch('/api/raw-materials')
      .then((r) => (r.ok ? r.json() : { rawMaterials: [] }))
      .then((d) => {
        setRawMats(d.rawMaterials || []);
        if (d.rawMaterials?.[0]) setRmId(String(d.rawMaterials[0].id));
      })
      .catch(() => {});
  }, [params.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading && !data?.order) return <div className="py-12 text-center text-sm text-ink-subtle">Loading job card...</div>;
  if (loadError || !data?.order) {
    return (
      <div className="py-12 text-center space-y-3">
        <p className="text-sm font-medium text-danger">{loadError || 'Job card not found'}</p>
        <div className="flex items-center justify-center gap-2">
          <Button variant="secondary" size="sm" onClick={load}>Retry</Button>
          <Link href="/orders"><Button variant="ghost" size="sm"><ArrowLeft className="h-4 w-4" /> Print Orders</Button></Link>
        </div>
      </div>
    );
  }
  const o = data.order as Record<string, unknown>;
  const consumptions = (data.consumptions as Array<Record<string, unknown>>) || [];

  const handleConsume = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch(`/api/orders/${params.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ consumeMaterialId: rmId, qtyUsed, wastageQty }),
    });
    const d = await res.json();
    if (!res.ok) return toast({ title: d.error, tone: 'error' });
    toast({ title: 'Raw material deducted from roll/stock!', tone: 'success' });
    load();
  };

  const handleWhatsAppJob = async () => {
    if (!jobCardRef.current) return;
    setSharing(true);
    try {
      const pdfBlob = await renderElementToPdfBlob(jobCardRef.current, 'a5');
      const msg = `PRINT HUB Job Card ${String(o.job_card_number || o.order_number)} — ${String(o.service_type)}. Total: ${formatINR(Number(o.order_amount_paise))}, Advance: ${formatINR(Number(o.advance_paise))}, Balance: ${formatINR(Number(o.remaining_paise))}.`;
      const res = await sharePdfOnWhatsApp({
        pdfBlob,
        filename: `PRINT_HUB_JOB_${String(o.order_number)}.pdf`,
        phone: String(o.customer_mobile || ''),
        message: msg,
        title: `Job Card ${String(o.order_number)}`,
      });
      if (res.mode === 'downloaded_and_opened') {
        toast({
          title: 'Job Card PDF Downloaded + WhatsApp Opened!',
          description: 'WhatsApp me Attach → Document se Job Card PDF bhej dein.',
          tone: 'success',
        });
      }
    } catch {
      toast({ title: 'Could not share Job Card PDF', tone: 'error' });
    } finally {
      setSharing(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="no-print">
        <PageHeader
          title={`Job Card ${o.job_card_number || o.order_number}`}
          subtitle="Printable shop-floor production card with QR tracking & raw material deduction"
          actions={
            <>
              <Link href="/orders"><Button variant="outline" size="sm"><ArrowLeft className="h-3.5 w-3.5" /> Print Orders</Button></Link>
              <Button variant="emerald" size="sm" onClick={handleWhatsAppJob} disabled={sharing}>
                <MessageCircle className="h-4 w-4" /> {sharing ? 'Preparing...' : 'WhatsApp + PDF'}
              </Button>
              <Button size="sm" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print Job Card</Button>
            </>
          }
        />
      </div>

      {/* Printable Job Card */}
      <div ref={jobCardRef} className="print-only-area max-w-2xl p-6 bg-white text-slate-900 border-2 border-slate-900 rounded-[10px] space-y-4">
        <div className="flex justify-between items-start border-b-2 border-slate-900 pb-4">
          <div>
            <PrintHubLogo forceBlack />
            <div className="text-xs font-mono font-bold mt-2 text-blue-700">{String(o.job_card_number)} · ORDER {String(o.order_number)}</div>
          </div>
          <QrCodeImage value={String(o.qr_payload || o.order_number)} size={82} />
        </div>
        <div className="grid grid-cols-2 gap-4 text-sm">
          <div><div className="text-[10px] font-bold uppercase text-slate-500">Customer</div><div className="font-bold">{String(o.customer_name)}</div><div className="text-xs">{String(o.customer_mobile || '')}</div></div>
          <div><div className="text-[10px] font-bold uppercase text-slate-500">Delivery</div><div className="font-bold">{formatDateIST(String(o.delivery_date))} {String(o.delivery_time || '')}</div><Badge tone={o.priority === 'urgent' ? 'red' : 'blue'}>{String(o.priority).toUpperCase()}</Badge></div>
          <div><div className="text-[10px] font-bold uppercase text-slate-500">Service</div><div className="font-bold">{String(o.service_type)}</div><div className="text-xs font-mono">{String(o.dimensions || 'Standard')} · Qty {String(o.qty)}</div></div>
          <div><div className="text-[10px] font-bold uppercase text-slate-500">Assigned</div><div className="text-xs">Designer: <strong>{String(o.designer_name || '—')}</strong></div><div className="text-xs">Operator: <strong>{String(o.operator_name || '—')}</strong></div><div className="text-xs">Machine: <strong>{String(o.machine_name || '—')}</strong></div></div>
        </div>
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs">
          <strong>Instructions:</strong> {String(o.instructions || 'Verify dimensions, spelling & color proof before printing.')}
        </div>
        <div className="flex justify-between text-xs pt-2 border-t border-slate-300 font-mono">
          <span>Order: <strong>{formatINR(Number(o.order_amount_paise))}</strong></span>
          <span>Advance: <strong className="text-emerald-700">{formatINR(Number(o.advance_paise))}</strong></span>
          <span>Balance: <strong className="text-red-600">{formatINR(Number(o.remaining_paise))}</strong></span>
        </div>
      </div>

      {/* Raw Material Deduction */}
      <Card className="p-5 max-w-2xl no-print">
        <h3 className="font-display font-bold text-base mb-3">Consume Raw Material for This Job</h3>
        <form onSubmit={handleConsume} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div className="sm:col-span-2"><Label>Roll / Material</Label><Select value={rmId} onChange={(e) => setRmId(e.target.value)}>{rawMats.map((rm) => <option key={String(rm.id)} value={String(rm.id)}>{String(rm.name)} ({Number(rm.current_qty)} {String(rm.unit)})</option>)}</Select></div>
          <div><Label>Qty Used</Label><NumericInput min={0} value={qtyUsed} onValueChange={setQtyUsed} /></div>
          <div><Label>Wastage</Label><NumericInput min={0} value={wastageQty} onValueChange={setWastageQty} /></div>
          <Button type="submit" className="sm:col-span-4">Deduct Material Stock</Button>
        </form>
        {consumptions.length > 0 && (
          <div className="mt-4 pt-3 border-t border-surface-border space-y-1.5 text-xs">
            {consumptions.map((c) => (
              <div key={String(c.id)} className="flex justify-between">
                <span>{String(c.material_name)}</span>
                <span className="font-mono">Used: {Number(c.qty_used)} · Waste: {Number(c.wastage_qty)} · Cost: {formatINR(Number(c.cost_paise))}</span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
