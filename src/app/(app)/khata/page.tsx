'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { MessageCircle, Trash2, Wallet } from 'lucide-react';
import { formatINR } from '@/lib/format';
import { buildStatementPdfBlob, sharePdfOnWhatsApp } from '@/lib/whatsapp-share';
import { useApp } from '@/components/providers/AppProvider';
import { DeleteCustomerModal } from '@/components/customers/DeleteCustomerModal';
import { Button, Card, PageHeader } from '@/components/ui/primitives';

export default function KhataPage() {
  const { business, toast } = useApp();
  const [customers, setCustomers] = useState<Array<Record<string, unknown>>>([]);
  const [sharingId, setSharingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Record<string, unknown> | null>(null);

  const loadCustomers = () => {
    fetch('/api/customers', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        setCustomers((d.customers || []).filter((c: Record<string, unknown>) => Number(c.outstanding_paise) > 0));
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadCustomers();
  }, []);

  const handleRemindPdf = async (c: Record<string, unknown>) => {
    const id = String(c.id);
    setSharingId(id);
    try {
      let ledger: Array<Record<string, unknown>> = [];
      try {
        const r = await fetch(`/api/customers/${encodeURIComponent(id)}`);
        if (r.ok) {
          const d = await r.json();
          ledger = d.ledger || [];
        }
      } catch {
        // Fallback to single balance row PDF
      }
      const pdfBlob = buildStatementPdfBlob(c, ledger, business as unknown as Record<string, unknown>);
      const res = await sharePdfOnWhatsApp({
        pdfBlob,
        filename: `PRINT_HUB_KHATA_${String(c.customer_code || c.name)}.pdf`,
        phone: String(c.mobile || ''),
        message: `नमस्ते ${c.name}, PRINT HUB बरही से निवेदन है कि आपका बकाया ${formatINR(Number(c.outstanding_paise))} कृपया शीघ्र जमा करने की कृपा करें। धन्यवाद! (+91 7250016902)`,
        title: `Khata ${String(c.name)}`,
      });
      if (res.mode === 'downloaded_and_opened') {
        toast({
          title: 'Khata PDF Downloaded + WhatsApp Opened!',
          description: 'WhatsApp me Attach → Document se Statement PDF bhej dein.',
          tone: 'success',
        });
      }
    } catch {
      toast({ title: 'Could not share Khata PDF', tone: 'error' });
    } finally {
      setSharingId(null);
    }
  };

  const totalDue = customers.reduce((s, c) => s + Number(c.outstanding_paise || 0), 0);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Digital Customer Khata (Udhaar Ledger)"
        subtitle="Track outstanding receivables & send polite Hindi/English WhatsApp payment reminders"
        actions={<Link href="/payments/receive"><Button size="sm"><Wallet className="h-4 w-4" /> Receive Payment</Button></Link>}
      />

      <Card className="p-5 bg-gradient-to-r from-red-500/10 via-pink-500/5 to-amber-500/10 border-red-500/20">
        <div className="text-xs font-semibold text-danger uppercase tracking-wider">Total Market Receivables</div>
        <div className="font-display font-extrabold text-3xl text-ink mt-1">{formatINR(totalDue)}</div>
        <div className="text-xs text-ink-subtle mt-0.5">Across {customers.length} customer account(s) with pending balance</div>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
        {customers.map((c) => (
          <Card key={String(c.id)} className="p-4 flex flex-col justify-between gap-3">
            <div className="flex justify-between items-start">
              <div>
                <Link href={`/customers/${c.id}`} className="font-bold text-ink hover:text-electric-blue">{String(c.name)}</Link>
                <div className="text-xs text-ink-subtle font-mono">{String(c.mobile || '')}</div>
              </div>
              <div className="font-display font-extrabold text-lg text-danger">{formatINR(Number(c.outstanding_paise))}</div>
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                className="flex-1"
                disabled={sharingId === String(c.id)}
                onClick={() => handleRemindPdf(c)}
              >
                <MessageCircle className="h-3.5 w-3.5 text-emerald-green" /> {sharingId === String(c.id) ? 'Preparing...' : 'Remind + PDF'}
              </Button>
              <Link href={`/payments/receive?customerId=${c.id}`} className="flex-1">
                <Button size="sm" className="w-full">Collect</Button>
              </Link>
              {!Boolean(c.is_walkin) && (
                <Button variant="outline" size="icon" onClick={() => setDeleteTarget(c)} title="Delete Customer">
                  <Trash2 className="h-3.5 w-3.5 text-danger" />
                </Button>
              )}
            </div>
          </Card>
        ))}
      </div>

      <DeleteCustomerModal
        customer={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onDeleted={loadCustomers}
      />
    </div>
  );
}
