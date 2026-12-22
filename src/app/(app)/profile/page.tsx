'use client';

import React, { useEffect, useState } from 'react';
import { KeyRound } from 'lucide-react';
import { formatDateTimeIST } from '@/lib/format';
import { useApp } from '@/components/providers/AppProvider';
import { Badge, Button, Card, Input, Label, PageHeader } from '@/components/ui/primitives';

export default function ProfilePage() {
  const { user, refreshSession, toast } = useApp();
  const [name, setName] = useState(user?.name || '');
  const [mobile, setMobile] = useState(user?.mobile || '');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPw, setSavingPw] = useState(false);
  const [sessions, setSessions] = useState<Array<Record<string, unknown>>>([]);
  const [history, setHistory] = useState<Array<Record<string, unknown>>>([]);
  const [currentSid, setCurrentSid] = useState('');

  useEffect(() => {
    if (user?.name) setName(user.name);
    if (user?.mobile) setMobile(user.mobile);
  }, [user?.name, user?.mobile]);

  const load = () =>
    fetch('/api/auth/sessions', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        setSessions(d.sessions || []);
        setHistory(d.history || []);
        setCurrentSid(d.currentSessionId || '');
      });
  useEffect(() => { load(); }, []);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'update_profile', name, mobile }),
    });
    if (res.ok) {
      toast({ title: 'Profile updated!', tone: 'success' });
      refreshSession();
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      return toast({ title: 'Password kam se kam 6 characters ka hona chahiye.', tone: 'warning' });
    }
    if (newPassword !== confirmPassword) {
      return toast({ title: 'Dono passwords match nahi kar rahe.', tone: 'error' });
    }
    setSavingPw(true);
    try {
      const res = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'change_own_password', newPassword }),
      });
      const d = await res.json();
      if (!res.ok) return toast({ title: d.error || 'Failed to update password', tone: 'error' });
      toast({
        title: 'Login Password Updated!',
        description: `Ab ${user?.email} ke saath ye naya password login page par kaam karega.`,
        tone: 'success',
      });
      setNewPassword('');
      setConfirmPassword('');
    } finally {
      setSavingPw(false);
    }
  };

  return (
    <div className="space-y-5 max-w-4xl">
      <PageHeader title="My Profile & Session Security" subtitle="Manage your name, login password, active devices & login history" />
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

      <Card className="p-6 space-y-4">
        <div className="flex items-center gap-2">
          <KeyRound className="h-5 w-5 text-electric-blue" />
          <div>
            <h3 className="font-display font-bold text-base text-ink">Set / Change Login Password</h3>
            <p className="text-xs text-ink-subtle">
              Ye password <span className="font-mono font-semibold">{user?.email}</span> ke login form (`Sign In with Password`) par kaam karta hai.
            </p>
          </div>
        </div>
        <form onSubmit={handleChangePassword} className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
          <div>
            <Label htmlFor="own-new-pw">New Password</Label>
            <Input
              id="own-new-pw"
              type="password"
              required
              minLength={6}
              placeholder="Min 6 characters"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="own-confirm-pw">Confirm Password</Label>
            <Input
              id="own-confirm-pw"
              type="password"
              required
              minLength={6}
              placeholder="Re-enter password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </div>
          <Button type="submit" disabled={savingPw}>
            {savingPw ? 'Saving...' : 'Change Password'}
          </Button>
        </form>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <Card className="p-5 space-y-2">
          <h3 className="font-display font-bold text-base">Active Sessions & Devices</h3>
          {sessions.map((s) => (
            <div key={String(s.id)} className="flex items-center justify-between p-2.5 rounded-xl bg-surface-low border border-surface-border text-xs">
              <div>
                <strong>{String(s.device_name)}</strong> {s.id === currentSid && <Badge tone="green">Current</Badge>}
                <div className="text-ink-subtle">{formatDateTimeIST(String(s.created_at))}</div>
              </div>
              {s.id !== currentSid && !s.revoked_at && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-danger"
                  onClick={async () => {
                    await fetch('/api/auth/sessions', {
                      method: 'DELETE',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ sessionId: s.id }),
                    });
                    load();
                  }}
                >
                  Revoke
                </Button>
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
