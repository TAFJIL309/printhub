'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Eye, MessageCircle, Pencil, Plus, Printer, Trash2 } from 'lucide-react';
import { formatDateIST, formatINR } from '@/lib/format';
import { buildQuotationPdfBlob, sharePdfOnWhatsApp } from '@/lib/whatsapp-share';
import { useApp } from '@/components/providers/AppProvider';
import { Badge, Button, Card, Input, Label, Modal, PageHeader, Select, Textarea } from '@/components/ui/primitives';

export default function QuotationsPage() {
  const router = useRouter();
  const { business, toast } = useApp();
  const [quotes, setQuotes] = useState<Array<Record<string, unknown>>>([]);
  const [sharingId, setSharingId] = useState<string | null>(null);
  const [editTarget, setEditTarget] = useState<Record<string, unknown> | null>(null);
  const [editForm, setEditForm] = useState({ validUntil: '', status: 'sent', terms: '', notes: '' });
  const [deleteTarget, setDeleteTarget] = useState<Record<string, unknown> | null>(null);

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

  const openEdit = (q: Record<string, unknown>) => {
    setEditTarget(q);
    setEditForm({
      validUntil: q.valid_until ? String(q.valid_until).slice(0, 10) : '',
      status: String(q.status || 'sent'),
      terms: String(q.terms || ''),
      notes: String(q.notes || ''),
    });
  };

  const handleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    const res = await fetch('/api/quotations', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: String(editTarget.id), ...editForm }),
    });
    const d = await res.json();
    if (!res.ok) return toast({ title: d.error || 'Update failed', tone: 'error' });
    toast({ title: 'Quotation updated!', tone: 'success' });
    setEditTarget(null);
    load();
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    const res = await fetch(`/api/quotations?id=${encodeURIComponent(String(deleteTarget.id))}`, { method: 'DELETE' });
    const d = await res.json();
    if (!res.ok) return toast({ title: d.error || 'Delete failed', tone: 'error' });
    toast({ title: 'Quotation deleted!', tone: 'success' });
    setDeleteTarget(null);
    load();
  };

  const handleWhatsAppQuote = async (q: Record<string, unknown>, waMsg: string) => {
    const id = String(q.id);
    setSharingId(id);
    try {
      const pdfBlob = buildQuotationPdfBlob(q, business as unknown as Record<string, unknown>);
      const res = await sharePdfOnWhatsApp({
        pdfBlob,
        filename: `PRINT_HUB_QUOTATION_${String(q.quote_number)}.pdf`,
        phone: String(q.customer_mobile || ''),
        message: waMsg,
        title: `Quotation ${String(q.quote_number)}`,
      });
      if (res.mode === 'downloaded_and_opened') {
        toast({
          title: 'PDF Downloaded + WhatsApp Opened!',
          description: 'WhatsApp me Attach → Document se PDF attach karke bhej dein.',
          tone: 'success',
        });
      }
    } catch {
      toast({ title: 'WhatsApp PDF share failed', tone: 'error' });
    } finally {
      setSharingId(null);
    }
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
                    <Button size="sm" variant="primary"><Printer className="h-3.5 w-3.5" /> Print</Button>
                  </Link>
                  <Link href={`/quotations/${q.id}`}>
                    <Button size="sm" variant="outline"><Eye className="h-3.5 w-3.5" /> Preview / PDF</Button>
                  </Link>
                  <Button size="icon" variant="outline" onClick={() => openEdit(q)} title="Edit Quotation"><Pencil className="h-3.5 w-3.5 text-electric-blue" /></Button>
                  <Button size="icon" variant="outline" onClick={() => setDeleteTarget(q)} title="Delete Quotation"><Trash2 className="h-3.5 w-3.5 text-danger" /></Button>
                  <Button
                    size="icon"
                    variant="outline"
                    disabled={sharingId === String(q.id)}
                    onClick={() => handleWhatsAppQuote(q, waMsg)}
                    title="Share Quotation + PDF on WhatsApp"
                  >
                    <MessageCircle className="h-3.5 w-3.5 text-emerald-green" />
                  </Button>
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

      <Modal open={Boolean(editTarget)} onClose={() => setEditTarget(null)} title={`Edit Quotation ${String(editTarget?.quote_number || '')}`}>
        <form onSubmit={handleEdit} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Valid Till</Label><Input type="date" value={editForm.validUntil} onChange={(e) => setEditForm({ ...editForm, validUntil: e.target.value })} /></div>
            <div><Label>Status</Label>
              <Select value={editForm.status} onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}>
                <option value="draft">Draft</option>
                <option value="sent">Sent</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
              </Select>
            </div>
          </div>
          <div><Label>Terms & Conditions</Label><Textarea rows={2} value={editForm.terms} onChange={(e) => setEditForm({ ...editForm, terms: e.target.value })} /></div>
          <div><Label>Notes</Label><Textarea rows={2} value={editForm.notes} onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })} /></div>
          <Button type="submit" className="w-full">Save Changes</Button>
        </form>
      </Modal>

      <Modal open={Boolean(deleteTarget)} onClose={() => setDeleteTarget(null)} title="Delete Quotation?">
        <div className="space-y-4">
          <p className="text-sm text-ink-subtle">Delete quotation <strong>{String(deleteTarget?.quote_number || '')}</strong>?</p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button variant="danger" onClick={handleDelete}>Yes, Delete</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
