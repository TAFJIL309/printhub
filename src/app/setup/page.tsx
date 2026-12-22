'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Moon, ShieldCheck, Sun } from 'lucide-react';
import { BRAND } from '@/lib/constants';
import { PrintHubLogo } from '@/components/brand/PrintHubLogo';
import { useApp } from '@/components/providers/AppProvider';
import { Button, Card, Input, Label, Textarea } from '@/components/ui/primitives';

export default function BusinessSetupPage() {
  const router = useRouter();
  const { refreshSession, toast, theme, setTheme } = useApp();
  const isDark = theme === 'dark';

  const [form, setForm] = useState({
    businessName: BRAND.name as string,
    tagline: BRAND.tagline as string,
    mobile: BRAND.mobile as string,
    email: BRAND.email as string,
    address: BRAND.address as string,
    gstin: '',
    gstEnabled: false,
    ownerName: 'Tafjil',
    ownerEmail: BRAND.email as string,
    ownerPassword: '',
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const res = await fetch('/api/auth/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Setup failed');
        setSaving(false);
        return;
      }
      await refreshSession();
      toast({
        title: 'PRINT HUB Workspace Ready!',
        description: 'Clean shop workspace initialized.',
        tone: 'success',
      });
      router.push('/dashboard');
    } catch {
      setError('Network error during setup.');
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface py-10 px-4 flex items-center justify-center relative">
      <button
        type="button"
        onClick={() => setTheme(isDark ? 'light' : 'dark')}
        aria-label="Toggle color theme"
        className="absolute top-5 right-5 h-9 w-9 rounded-xl border border-surface-border bg-surface-card hover:bg-surface-high flex items-center justify-center text-ink-subtle hover:text-ink transition-colors"
      >
        {isDark ? <Sun className="h-4 w-4 text-golden-yellow" /> : <Moon className="h-4 w-4" />}
      </button>

      <Card className="w-full max-w-2xl p-6 sm:p-8 space-y-6">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <PrintHubLogo showSubline />
          <Link href="/login" className="text-xs font-semibold text-electric-blue hover:underline">
            Already set up? Sign In
          </Link>
        </div>

        <div className="flex items-start gap-3 p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/20">
          <ShieldCheck className="h-5 w-5 text-emerald-green shrink-0 mt-0.5" />
          <div className="text-xs text-emerald-900 dark:text-emerald-200 leading-relaxed">
            <strong>Clean Shop Workspace:</strong>{' '}
            Setting up creates your Owner account and initializes a fresh, empty business database ready for real billing, print orders, and accounting.
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div><Label>Business Name</Label><Input required value={form.businessName} onChange={(e) => setForm({ ...form, businessName: e.target.value })} /></div>
            <div><Label>Tagline</Label><Input value={form.tagline} onChange={(e) => setForm({ ...form, tagline: e.target.value })} /></div>
            <div><Label>Mobile</Label><Input required value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} /></div>
            <div><Label>Business Email</Label><Input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
          </div>
          <div><Label>Shop Address</Label><Textarea rows={2} required value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label>GSTIN (Optional — Leave blank if Non-GST)</Label>
              <Input value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })} placeholder="Enter real GSTIN if registered" />
            </div>
            <div className="flex items-end pb-2.5">
              <label className="flex items-center gap-2 text-xs font-medium text-ink-muted cursor-pointer">
                <input type="checkbox" checked={form.gstEnabled} onChange={(e) => setForm({ ...form, gstEnabled: e.target.checked })} className="rounded accent-electric-blue" />
                Enable GST Tax Invoicing
              </label>
            </div>
          </div>

          <div className="pt-4 border-t border-surface-border grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div><Label>Owner Name</Label><Input required value={form.ownerName} onChange={(e) => setForm({ ...form, ownerName: e.target.value })} /></div>
            <div><Label>Owner Login Email</Label><Input type="email" autoComplete="email" required value={form.ownerEmail} onChange={(e) => setForm({ ...form, ownerEmail: e.target.value })} /></div>
            <div><Label>Owner Password (8+ chars)</Label><Input type="password" autoComplete="new-password" required minLength={8} value={form.ownerPassword} onChange={(e) => setForm({ ...form, ownerPassword: e.target.value })} placeholder="Strong password" /></div>
          </div>

          {error && <div role="alert" className="rounded-xl bg-red-500/10 border border-red-500/30 p-3 text-xs text-red-700 dark:text-red-300">{error}</div>}

          <Button type="submit" size="lg" className="w-full h-11" disabled={saving}>
            {saving ? 'Creating Workspace...' : 'Create Owner Account & Launch'} <ArrowRight className="h-4 w-4" />
          </Button>
        </form>
      </Card>
    </div>
  );
}
