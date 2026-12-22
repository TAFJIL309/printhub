'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Eye, MessageCircle, Plus, Printer } from 'lucide-react';
import { buildWhatsAppLink, formatDateIST, formatINR } from '@/lib/format';
import { useApp } from '@/components/providers/AppProvider';
import { Badge, Button, Card, PageHeader } from '@/components/ui/primitives';

export default function QuotationsPage() {
  const router = useRouter();
  const { toast } = useApp();
  const [quotes, setQuotes] = useState<Array<Record<string, unknown>>>([]);

  const load = () => fetch('/api/quotations', { cache: 'no-store' }).then((r) => r.json()).then((d) => setQuotes(d.quotations || []));
  useEffect(() => { load(); }, []);

  const convert = async (id: string) => {
    const res = await fetch('/api/quotations', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'convert', quotationId: id }),
    });
    const d = await res.json();
    if (!res.ok) return toast({ title: d.error, tone: 'error' });
    toast({ title: `Converted to Invoice ${d.invoiceNumber}!`, tone: 'success' });
    router.push(`/invoices/${d.saleId}`);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Quotations & Estimates"
        subtitle="Creating a quotation never deducts stock — preview, print A4/A5, share on WhatsApp, or convert to invoice"
        actions={<Link href="/quotations/new"><Button size="sm"><Plus className="h-4 w-4" /> Create Quotation</Button></Link>}
      />
      {quotes.length === 0 ? (
        <Card className="p-10 text-center space-y-3">
          <p className="text-sm text-ink-subtle">No quotations created yet.</p>
          <Link href="/quotations/new"><Button size="sm"><Plus className="h-4 w-4" /> Create First Quotation</Button></Link>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {quotes.map((q) => {
            const items = (q.items as Array<Record<string, unknown>>) || [];
            const waMsg = `Namaste ${String(q.customer_name)}, Quotation ${String(q.quote_number)} from PRINT HUB Barhi — Estimated Total: ${formatINR(Number(q.grand_total_paise), true)}. Valid till: ${formatDateIST(String(q.valid_until || q.quote_date))}. Contact: +91 7250016902.`;
            return (
              <Card key={String(q.id)} className="p-5 space-y-3">
                <div className="flex justify-between items-start gap-3">
                  <div className="min-w-0">
                    <div className="font-mono font-bold text-electric-blue">{String(q.quote_number)}</div>
                    <div className="font-bold text-base text-ink truncate">{String(q.customer_name)}</div>
                    <div className="text-xs text-ink-subtle">
                      {formatDateIST(String(q.quote_date))} · Valid till {formatDateIST(String(q.valid_until))}
                      {items.length > 0 ? ` · ${items.length} item${items.length > 1 ? 's' : ''}` : ''}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-display font-extrabold text-xl text-ink tabular-nums">{formatINR(Number(q.grand_total_paise))}</div>
                    <Badge tone={String(q.status).startsWith('converted') ? 'green' : 'blue'}>{String(q.status).replace('_', ' ')}</Badge>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Link href={`/quotations/${q.id}?print=1`}>
                    <Button size="sm" variant="primary">
                      <Printer className="h-3.5 w-3.5" /> Print
                    </Button>
                  </Link>
                  <Link href={`/quotations/${q.id}`}>
                    <Button size="sm" variant="outline">
                      <Eye className="h-3.5 w-3.5" /> Preview / PDF
                    </Button>
                  </Link>
                  {Boolean(q.customer_mobile) && (
                    <a href={buildWhatsAppLink(String(q.customer_mobile), waMsg)} target="_blank" rel="noreferrer">
                      <Button size="sm" variant="outline" title="Share on WhatsApp">
                        <MessageCircle className="h-3.5 w-3.5 text-emerald-green" />
                      </Button>
                    </a>
                  )}
                  {!String(q.status).startsWith('converted') && (
                    <Button size="sm" variant="emerald" onClick={() => convert(String(q.id))}>
                      Convert to Bill <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
