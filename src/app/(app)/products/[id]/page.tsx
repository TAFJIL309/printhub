'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Loader2, Sparkles } from 'lucide-react';
import { useApp } from '@/components/providers/AppProvider';
import { formatDateTimeIST, formatINR } from '@/lib/format';
import { Code39Barcode } from '@/components/common/Code39Barcode';
import { Badge, Button, Card, PageHeader } from '@/components/ui/primitives';

export default function ProductDetailPage() {
  const params = useParams<{ id: string }>();
  const { toast } = useApp();
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [generating, setGenerating] = useState(false);

  const load = () => fetch(`/api/products/${params.id}`, { cache: 'no-store' }).then((r) => r.json()).then(setData);
  useEffect(() => { load(); }, [params.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleAutoImage = async (p: Record<string, unknown>) => {
    setGenerating(true);
    try {
      const res = await fetch('/api/products/auto-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId: String(p.id), productName: String(p.name) }),
      });
      const d = await res.json();
      if (!res.ok) return toast({ title: d.error || 'Failed', tone: 'error' });
      toast({ title: 'Auto Photo Generated!', tone: 'success' });
      load();
    } finally {
      setGenerating(false);
    }
  };

  if (!data?.product) return <div className="py-12 text-center text-sm text-ink-subtle">Loading product...</div>;
  const p = data.product as Record<string, unknown>;
  const branchStock = (data.branchStock as Array<Record<string, unknown>>) || [];
  const movements = (data.movements as Array<Record<string, unknown>>) || [];

  return (
    <div className="space-y-5">
      <PageHeader
        title={String(p.name)}
        subtitle={`SKU: ${p.sku} · Brand: ${p.brand || '—'} · HSN: ${p.hsn_code || '—'}`}
        actions={<Link href="/products"><Button variant="outline" size="sm"><ArrowLeft className="h-3.5 w-3.5" /> Back</Button></Link>}
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card className="p-5 space-y-4">
          {Boolean(p.image_url) ? (
            <img src={String(p.image_url)} alt={String(p.name)} className="w-full h-48 object-cover rounded-2xl border border-surface-border" />
          ) : (
            <div className="w-full h-40 rounded-2xl border border-dashed border-surface-border bg-surface-low flex items-center justify-center text-xs text-ink-subtle">No product photo yet</div>
          )}
          <Button variant="outline" size="sm" className="w-full" disabled={generating} onClick={() => handleAutoImage(p)}>
            {generating ? <Loader2 className="h-3.5 w-3.5 animate-spin text-purple" /> : <Sparkles className="h-3.5 w-3.5 text-purple" />}
            {generating ? 'Generating Photo...' : p.image_url ? 'Regenerate Auto Photo' : 'Auto Generate Photo'}
          </Button>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div><span className="text-xs text-ink-subtle">MRP</span><div className="font-mono font-bold">{formatINR(Number(p.mrp_paise))}</div></div>
            <div><span className="text-xs text-ink-subtle">Selling Price</span><div className="font-mono font-bold text-emerald-green">{formatINR(Number(p.selling_price_paise))}</div></div>
            <div><span className="text-xs text-ink-subtle">Wholesale</span><div className="font-mono font-bold">{formatINR(Number(p.wholesale_price_paise))}</div></div>
            <div><span className="text-xs text-ink-subtle">GST Rate</span><div className="font-mono font-bold">{String(p.gst_rate)}%</div></div>
          </div>
          <div className="pt-3 border-t border-surface-border text-center">
            <Code39Barcode value={String(p.barcode || p.sku)} />
          </div>
        </Card>

        <div className="lg:col-span-2 space-y-5">
          <Card className="p-5">
            <h3 className="font-display font-bold text-base mb-3">Shop Stock Summary</h3>
            <div className="space-y-2">
              {branchStock.map((b, i) => (
                <div key={i} className="flex items-center justify-between p-3 rounded-xl bg-surface-low border border-surface-border">
                  <span className="text-sm font-semibold text-ink">{String(b.branch_name)}</span>
                  <div className="flex gap-2">
                    <Badge tone="green">On Hand: {Number(b.qty_on_hand)} {String(p.unit)}</Badge>
                    {Number(b.qty_damaged) > 0 && <Badge tone="red">Damaged: {Number(b.qty_damaged)}</Badge>}
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card className="p-5">
            <h3 className="font-display font-bold text-base mb-3">Stock Movement History</h3>
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {movements.length === 0 ? (
                <p className="text-xs text-ink-subtle">No movements recorded yet.</p>
              ) : (
                movements.map((m, i) => (
                  <div key={i} className="flex items-center justify-between text-xs py-2 border-b border-surface-border last:border-0">
                    <div>
                      <span className="font-semibold text-ink uppercase">{String(m.movement_type).replace('_', ' ')}</span>
                      <span className="text-ink-subtle ml-2">{String(m.notes || '')}</span>
                      <div className="text-[10px] text-ink-subtle">{formatDateTimeIST(String(m.created_at))}</div>
                    </div>
                    <span className={`font-mono font-bold ${Number(m.qty_delta) >= 0 ? 'text-emerald-green' : 'text-danger'}`}>
                      {Number(m.qty_delta) >= 0 ? '+' : ''}{Number(m.qty_delta)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
