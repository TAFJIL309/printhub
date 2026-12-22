'use client';

import React, { useEffect, useState } from 'react';
import { formatDateTimeIST } from '@/lib/format';
import { useApp } from '@/components/providers/AppProvider';
import { Badge, Button, Card, Input, Label, PageHeader } from '@/components/ui/primitives';

export default function ProfilePage() {
  const { user, refreshSession, toast } = useApp();
  const [name, setName] = useState(user?.name || '');
  const [mobile, setMobile] = useState(user?.mobile || '');
  const [sessions, setSessions] = useState<Array<Record<string, unknown>>>([]);
  const [history, setHistory] = useState<Array<Record<string, unknown>>>([]);
  const [currentSid, setCurrentSid] = useState('');

  const load = () => fetch('/api/auth/sessions').then((r) => r.json()).then((d) => {
    setSessions(d.sessions || []);
    setHistory(d.history || []);
    setCurrentSid(d.currentSessionId || '');
  });
  useEffect(() => { load(); }, []);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/admin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'update_profile', name, mobile }) });
    if (res.ok) { toast({ title: 'Profile updated!', tone: 'success' }); refreshSession(); }
  };

  return (
    <div className="space-y-5 max-w-4xl">
      <PageHeader title="My Profile & Session Security" subtitle="Manage active devices, login history & account details" />
      <Card className="p-6">
        <form onSubmit={saveProfile} className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
          <div><Label>Display Name</Label><Input value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div><Label>Mobile</Label><Input value={mobile} onChange={(e) => setMobile(e.target.value)} /></div>
          <Button type="submit">Update Profile</Button>
        </form>
        <div className="mt-4 flex flex-wrap gap-2 text-xs">
          <Badge tone="blue">{user?.email}</Badge>
          {user?.roles.map((r) => <Badge key={r} tone="purple">{r}</Badge>)}
        </div>
      </Card>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <Card className="p-5 space-y-2">
          <h3 className="font-display font-bold text-base">Active Sessions & Devices</h3>
          {sessions.map((s) => (
            <div key={String(s.id)} className="flex items-center justify-between p-2.5 rounded-xl bg-surface-low border border-surface-border text-xs">
              <div><strong>{String(s.device_name)}</strong> {s.id === currentSid && <Badge tone="green">Current</Badge>}<div className="text-ink-subtle">{formatDateTimeIST(String(s.created_at))}</div></div>
              {s.id !== currentSid && !s.revoked_at && (
                <Button size="sm" variant="ghost" className="text-danger" onClick={async () => { await fetch('/api/auth/sessions', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId: s.id }) }); load(); }}>Revoke</Button>
              )}
            </div>
          ))}
        </Card>
        <Card className="p-5 space-y-2">
          <h3 className="font-display font-bold text-base">Login History</h3>
          {history.map((h) => (
            <div key={String(h.id)} className="flex items-center justify-between py-2 border-b border-surface-border last:border-0 text-xs">
              <span>{String(h.device_name)} · {formatDateTimeIST(String(h.created_at))}</span>
              <Badge tone={h.status === 'success' ? 'green' : 'red'}>{String(h.status)}</Badge>
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}
