'use client';

import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { INVOICE_DESIGNS } from '@/components/invoice/InvoiceTemplate';
import { useApp } from '@/components/providers/AppProvider';
import { Badge, Button, Card, Input, Label, PageHeader, Textarea } from '@/components/ui/primitives';

export default function SettingsPage() {
  const { refreshSession, toast, workspaceMode } = useApp();
  const [biz, setBiz] = useState<Record<string, unknown>>({});
  const [prefs, setPrefs] = useState<Record<string, unknown>>({});
  const [backend, setBackend] = useState<Record<string, unknown>>({});

  useEffect(() => {
    fetch('/api/admin?section=overview').then((r) => r.json()).then((d) => {
      setBiz(d.business || {});
      setPrefs(d.settings?.invoice_preferences || {});
      setBackend(d.backend || {});
    });
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/admin', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'update_settings', business: biz, settingKey: 'invoice_preferences', settingValue: prefs }),
    });
    const d = await res.json();
    if (!res.ok) return toast({ title: d.error, tone: 'error' });
    toast({ title: 'Business & invoice settings saved!', tone: 'success' });
    refreshSession();
  };

  const integrations = [
    ['Shop Database Sync', Boolean(backend.supabaseConfigured && backend.databaseUrlConfigured), 'Encrypted primary business database'],
    ['Private File Storage', Boolean(backend.storageCloudConfigured), 'Customer design files, bills & product photos'],
    ['Razorpay Gateway', Boolean(backend.razorpayConfigured), 'Configure RAZORPAY_KEY_ID & SECRET'],
    ['Cashfree Gateway', Boolean(backend.cashfreeConfigured), 'Configure CASHFREE_APP_ID & SECRET'],
    ['WhatsApp Business Cloud API', Boolean(backend.whatsappApiConfigured), 'Manual wa.me share active by default'],
    ['Mobile OTP SMS Provider', Boolean(backend.smsOtpConfigured), 'Configure OTP_PROVIDER & SMS_API_KEY'],
    ['SMTP Email Invoices', Boolean(backend.smtpConfigured), 'Configure SMTP_HOST, USER, PASS'],
  ] as const;

  return (
    <div className="space-y-5 max-w-4xl">
      <PageHeader
        title="Business Settings & Integrations"
        subtitle="Customize shop details, GSTIN, invoice terms, branding & check honest external integration status"
        badge={<Badge tone="green">{workspaceMode === 'production' ? 'Active' : 'Local DB'}</Badge>}
      />

      <Card className="p-6">
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div><Label>Business Name</Label><Input value={String(biz.name || '')} onChange={(e) => setBiz({ ...biz, name: e.target.value })} /></div>
            <div><Label>Tagline</Label><Input value={String(biz.tagline || '')} onChange={(e) => setBiz({ ...biz, tagline: e.target.value })} /></div>
            <div><Label>Mobile</Label><Input value={String(biz.mobile || '')} onChange={(e) => setBiz({ ...biz, mobile: e.target.value })} /></div>
            <div><Label>Email</Label><Input value={String(biz.email || '')} onChange={(e) => setBiz({ ...biz, email: e.target.value })} /></div>
          </div>
          <div><Label>Address</Label><Textarea rows={2} value={String(biz.address || '')} onChange={(e) => setBiz({ ...biz, address: e.target.value })} /></div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div><Label>GSTIN (Real number only)</Label><Input value={String(biz.gstin || '')} onChange={(e) => setBiz({ ...biz, gstin: e.target.value.toUpperCase() })} placeholder="Leave blank if Non-GST" /></div>
            <div className="flex items-end pb-2.5"><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={Boolean(biz.gst_enabled)} onChange={(e) => setBiz({ ...biz, gst_enabled: e.target.checked ? 1 : 0 })} /> Enable GST Billing Default</label></div>
          </div>

          <div className="pt-4 border-t border-surface-border space-y-3">
            <h3 className="font-display font-bold text-sm">Invoice Design Preferences</h3>
            <div>
              <Label>Default Bill Design (5 Styles — All use Solid Black PRINT HUB Logo)</Label>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 mt-1">
                {INVOICE_DESIGNS.map((d) => (
                  <button
                    key={d.key}
                    type="button"
                    onClick={() => setPrefs({ ...prefs, defaultDesign: d.key })}
                    className={`text-left p-2.5 rounded-xl border text-[11px] transition-all ${
                      (prefs.defaultDesign || 'classic') === d.key
                        ? 'border-electric-blue bg-blue-500/10 ring-1 ring-electric-blue/30 font-bold text-ink'
                        : 'border-surface-border bg-surface-low text-ink-muted hover:bg-surface-high'
                    }`}
                  >
                    <div className="truncate">{d.name}</div>
                    <div className="text-[10px] font-normal text-ink-subtle mt-0.5">{d.tag}</div>
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap gap-4 text-xs">
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={prefs.showUpiQr !== false} onChange={(e) => setPrefs({ ...prefs, showUpiQr: e.target.checked })} /> Show UPI QR</label>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={prefs.showBankDetails !== false} onChange={(e) => setPrefs({ ...prefs, showBankDetails: e.target.checked })} /> Show Bank Details</label>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={prefs.showSignature !== false} onChange={(e) => setPrefs({ ...prefs, showSignature: e.target.checked })} /> Show Signature Line</label>
            </div>
            <div><Label>Terms & Conditions</Label><Textarea rows={3} value={String(prefs.terms || '')} onChange={(e) => setPrefs({ ...prefs, terms: e.target.value })} /></div>
            <div><Label>Thank-you Message</Label><Input value={String(prefs.thankYouMessage || '')} onChange={(e) => setPrefs({ ...prefs, thankYouMessage: e.target.value })} /></div>
          </div>

          <Button type="submit" size="lg"><Save className="h-4 w-4" /> Save Settings</Button>
        </form>
      </Card>

      <Card className="p-5 space-y-3">
        <h3 className="font-display font-bold text-base">External Integrations Status (Honest Live Check)</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {integrations.map(([label, ok, note]) => (
            <div key={label} className="flex items-start justify-between gap-2 p-3 rounded-xl bg-surface-low border border-surface-border text-xs">
              <div><div className="font-bold text-ink">{label}</div><div className="text-ink-subtle mt-0.5">{note}</div></div>
              <Badge tone={ok ? 'green' : 'yellow'}>{ok ? 'Configured' : 'Needs Keys'}</Badge>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
