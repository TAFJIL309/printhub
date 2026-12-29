'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Bell, CheckCheck, Sparkles } from 'lucide-react';
import { formatDateTimeIST } from '@/lib/format';
import { useApp } from '@/components/providers/AppProvider';
import { Badge, Button, Card, PageHeader } from '@/components/ui/primitives';

export default function NotificationsPage() {
  const { refreshSession, toast } = useApp();
  const [notifs, setNotifs] = useState<Array<Record<string, unknown>>>([]);
  const [templates, setTemplates] = useState<Array<Record<string, unknown>>>([]);
  const [backend, setBackend] = useState<Record<string, unknown>>({});

  const load = () => fetch('/api/admin?section=notifications').then((r) => r.json()).then((d) => {
    setNotifs(d.notifications || []);
    setTemplates(d.templates || []);
    setBackend(d.backend || {});
  });
  useEffect(() => { load(); }, []);

  const runAutopilotScan = async () => {
    const res = await fetch('/api/autopilot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actionType: 'sync_notifications' }),
    });
    const d = await res.json();
    if (res.ok) {
      toast({
        title: d.inserted > 0 ? `Smart Scan found ${d.inserted} new alert(s)!` : 'Shop scanned — alerts already up to date.',
        tone: d.inserted > 0 ? 'success' : 'info',
      });
      load();
      refreshSession();
    }
  };

  const markAllRead = async () => {
    await fetch('/api/admin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'mark_notifications_read' }) });
    toast({ title: 'All notifications marked read', tone: 'success' });
    load();
    refreshSession();
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Notification Center & WhatsApp Templates"
        subtitle="Low stock alerts, urgent orders, payment dues & Hindi/English message templates"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="emerald" size="sm" onClick={runAutopilotScan}><Sparkles className="h-3.5 w-3.5" /> Run Smart Scan</Button>
            <Button variant="outline" size="sm" onClick={markAllRead}><CheckCheck className="h-3.5 w-3.5" /> Mark All Read</Button>
          </div>
        }
      />
      <Card className="p-4 text-xs flex flex-wrap justify-between gap-2 bg-surface-low">
        <span><strong>WhatsApp Business Cloud API:</strong> {backend.whatsappApiConfigured ? 'Connected' : 'Not configured — using manual wa.me sharing fallback'}</span>
        <Badge tone={backend.whatsappApiConfigured ? 'green' : 'yellow'}>{backend.whatsappApiConfigured ? 'API Live' : 'Manual Fallback'}</Badge>
      </Card>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card className="p-5 lg:col-span-7 space-y-2.5">
          <h3 className="font-display font-bold text-base flex items-center gap-2"><Bell className="h-4 w-4 text-electric-blue" /> Alerts ({notifs.length})</h3>
          {notifs.map((n) => (
            <Link key={String(n.id)} href={String(n.link_url || '/dashboard')} className={`block p-3 rounded-xl border ${n.is_read ? 'bg-surface-low border-surface-border opacity-75' : 'bg-blue-500/5 border-electric-blue/30'}`}>
              <div className="flex justify-between items-center"><strong className="text-xs text-ink">{String(n.title)}</strong><Badge tone={n.severity === 'danger' ? 'red' : n.severity === 'warning' ? 'yellow' : 'blue'}>{String(n.category)}</Badge></div>
              <p className="text-xs text-ink-muted mt-0.5">{String(n.message)}</p>
              <div className="text-[10px] text-ink-subtle mt-1">{formatDateTimeIST(String(n.created_at))}</div>
            </Link>
          ))}
        </Card>
        <Card className="p-5 lg:col-span-5 space-y-3">
          <h3 className="font-display font-bold text-base">Message Templates (EN / HI)</h3>
          {templates.map((tpl) => (
            <div key={String(tpl.id)} className="p-3 rounded-xl bg-surface-low border border-surface-border text-xs space-y-1">
              <div className="flex justify-between"><strong>{String(tpl.title)}</strong><Badge tone="purple">{String(tpl.language).toUpperCase()}</Badge></div>
              <p className="text-ink-muted">{String(tpl.body)}</p>
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}
