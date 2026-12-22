'use client';

import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Plus, QrCode, Star, Trash2, Upload } from 'lucide-react';
import { buildUpiUri } from '@/lib/format';
import { decodeUpiQrFromFile } from '@/lib/upi-qr-decoder';
import { useApp } from '@/components/providers/AppProvider';
import { QrCodeImage } from '@/components/common/QrCodeCanvas';
import { Badge, Button, Card, Input, Label, Modal, NumericInput, PageHeader } from '@/components/ui/primitives';

export default function UpiSettingsPage() {
  const { branches, toast } = useApp();
  const [upis, setUpis] = useState<Array<Record<string, unknown>>>([]);
  const [open, setOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Record<string, unknown> | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [testAmt, setTestAmt] = useState(500);
  const [form, setForm] = useState({ upiId: '', payeeName: 'PRINT HUB Barhi', isDefault: true });
  const [scanning, setScanning] = useState(false);
  const [scanMsg, setScanMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const quickFileRef = useRef<HTMLInputElement>(null);

  const load = () =>
    fetch('/api/payments', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => setUpis(d.upiAccounts || []));
  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleQrFile = async (file: File | null, openModalIfClosed = false) => {
    if (!file) return;
    if (openModalIfClosed) setOpen(true);
    setScanning(true);
    setScanMsg(null);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const localUrl = URL.createObjectURL(file);
    setPreviewUrl(localUrl);

    try {
      const decoded = await decodeUpiQrFromFile(file);
      if (!decoded || !decoded.upiId) {
        setScanMsg({
          tone: 'err',
          text: 'QR code me UPI ID nahi mila. Clear PhonePe / GPay / Paytm QR screenshot upload karein ya manually type karein.',
        });
        toast({ title: 'Could not detect UPI ID from image', tone: 'warning' });
        return;
      }
      setForm((prev) => ({
        ...prev,
        upiId: decoded.upiId || prev.upiId,
        payeeName: decoded.payeeName || prev.payeeName,
      }));
      setScanMsg({
        tone: 'ok',
        text: `Auto-detected! UPI ID: ${decoded.upiId}${decoded.payeeName ? ` · Name: ${decoded.payeeName}` : ''}`,
      });
      toast({
        title: `UPI ID detected: ${decoded.upiId}`,
        description: decoded.payeeName ? `Payee: ${decoded.payeeName}` : 'Check details and click Save UPI ID.',
        tone: 'success',
      });
    } catch {
      setScanMsg({ tone: 'err', text: 'Image read nahi hui. JPG, PNG ya WEBP file try karein.' });
    } finally {
      setScanning(false);
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/payments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'upi',
        branchId: branches[0]?.id,
        upiId: form.upiId.trim(),
        payeeName: form.payeeName.trim(),
        isDefault: form.isDefault,
      }),
    });
    const d = await res.json();
    if (!res.ok) return toast({ title: d.error || 'Could not save UPI ID', tone: 'error' });
    toast({ title: 'UPI account added!', tone: 'success' });
    setOpen(false);
    setScanMsg(null);
    setForm({ upiId: '', payeeName: 'PRINT HUB Barhi', isDefault: true });
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
    load();
  };

  const handleSetDefault = async (id: string) => {
    const res = await fetch('/api/payments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'upi_set_default', id }),
    });
    if (res.ok) {
      toast({ title: 'Default UPI updated across Orders, POS & Invoices!', tone: 'success' });
      load();
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/payments?kind=upi&id=${encodeURIComponent(String(deleteTarget.id))}`, {
        method: 'DELETE',
      });
      const d = await res.json();
      if (!res.ok) return toast({ title: d.error || 'Could not delete UPI ID', tone: 'error' });
      toast({ title: `Deleted UPI: ${String(deleteTarget.upi_id)}`, tone: 'info' });
      setDeleteTarget(null);
      load();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="UPI & Dynamic QR Settings"
        subtitle="Upload any PhonePe / GPay / Paytm QR to auto-fill UPI ID — never stores PIN, OTP, CVV or passwords"
        actions={
          <div className="flex items-center gap-2">
            <input
              ref={quickFileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0] || null;
                e.target.value = '';
                void handleQrFile(f, true);
              }}
            />
            <Button
              size="sm"
              variant="emerald"
              className="whitespace-nowrap shrink-0"
              onClick={() => quickFileRef.current?.click()}
            >
              <Upload className="h-4 w-4" /> Upload QR
            </Button>
            <Button
              size="sm"
              className="whitespace-nowrap shrink-0"
              onClick={() => {
                setScanMsg(null);
                setOpen(true);
              }}
            >
              <Plus className="h-4 w-4" /> Add UPI ID
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {upis.map((u) => {
          const uri = buildUpiUri({
            upiId: String(u.upi_id),
            payeeName: String(u.payee_name),
            amountPaise: Math.round(Math.max(0, testAmt) * 100),
            note: 'PRINT HUB Payment',
          });
          return (
            <Card key={String(u.id)} className="p-5 flex flex-col sm:flex-row items-center gap-5">
              <div className="p-2 bg-white rounded-2xl border border-slate-200 shrink-0">
                <QrCodeImage value={uri} size={130} />
              </div>
              <div className="space-y-2 flex-1 min-w-0 w-full">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <strong className="text-ink">{String(u.payee_name)}</strong>
                    {Boolean(u.is_default) && <Badge tone="green">Default</Badge>}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {!Boolean(u.is_default) && (
                      <Button size="sm" variant="outline" onClick={() => handleSetDefault(String(u.id))}>
                        <Star className="h-3.5 w-3.5" /> Set Default
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-danger hover:bg-red-500/10"
                      onClick={() => setDeleteTarget(u)}
                      aria-label={`Delete ${String(u.upi_id)}`}
                      title="Delete UPI ID"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
                <div className="font-mono text-sm text-electric-blue break-all">{String(u.upi_id)}</div>
                <div>
                  <Label className="text-[10px]">Preview QR Amount (₹)</Label>
                  <NumericInput
                    min={0}
                    value={testAmt}
                    onValueChange={setTestAmt}
                    className="h-8 w-32 text-xs"
                  />
                </div>
                <div className="text-[10px] text-amber-700 dark:text-amber-300">
                  Note: Displaying a QR does not confirm payment. Verify receipt manually in your UPI app.
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Add UPI Account (QR Upload Supported)">
        <form onSubmit={handleAdd} className="space-y-3.5">
          {/* QR Image Auto-Scan Upload Zone */}
          <label className="flex items-center gap-3 p-3.5 rounded-2xl border-2 border-dashed border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/15 cursor-pointer transition-colors">
            {previewUrl ? (
              <img src={previewUrl} alt="Uploaded QR" className="h-14 w-14 rounded-xl object-cover border border-surface-border bg-white shrink-0" />
            ) : (
              <div className="h-12 w-12 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-500 text-white flex items-center justify-center shrink-0">
                <QrCode className="h-6 w-6" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-ink">
                {scanning ? 'Scanning QR code...' : 'Upload PhonePe / GPay / Paytm QR Image'}
              </div>
              <div className="text-[11px] text-ink-subtle">
                QR image upload karte hi UPI ID aur Payee Name auto-fill ho jayenge
              </div>
            </div>
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0] || null;
                e.target.value = '';
                void handleQrFile(f);
              }}
            />
          </label>

          {scanMsg && (
            <div
              className={`rounded-xl px-3 py-2 text-xs font-medium flex items-start gap-2 border ${
                scanMsg.tone === 'ok'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
                  : 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-200'
              }`}
            >
              {scanMsg.tone === 'ok' && <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-green" />}
              <span className="break-all">{scanMsg.text}</span>
            </div>
          )}

          <div>
            <Label>UPI ID *</Label>
            <Input
              required
              placeholder="name@oksbi / number@ybl"
              value={form.upiId}
              onChange={(e) => setForm({ ...form, upiId: e.target.value })}
              className="font-mono"
            />
          </div>
          <div>
            <Label>Payee Name *</Label>
            <Input
              required
              value={form.payeeName}
              onChange={(e) => setForm({ ...form, payeeName: e.target.value })}
            />
          </div>
          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={form.isDefault}
              onChange={(e) => setForm({ ...form, isDefault: e.target.checked })}
              className="accent-emerald-500"
            />
            Default UPI on Invoices, Print Orders &amp; POS
          </label>
          <Button type="submit" size="lg" className="w-full">
            Save UPI ID
          </Button>
        </form>
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        title="Delete UPI ID"
        maxWidth="max-w-sm"
      >
        <div className="space-y-4 text-xs">
          <p className="text-ink-muted leading-relaxed">
            Delete <strong className="font-mono text-ink break-all">{String(deleteTarget?.upi_id || '')}</strong> ({String(deleteTarget?.payee_name || '')})? Past invoices and payment history remain safe.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setDeleteTarget(null)} disabled={deleting}>
              Cancel
            </Button>
            <Button variant="danger" size="sm" onClick={confirmDelete} disabled={deleting}>
              <Trash2 className="h-3.5 w-3.5" /> {deleting ? 'Deleting...' : 'Delete'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
