'use client';

import React, { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useApp } from '@/components/providers/AppProvider';
import { Badge, Card, PageHeader } from '@/components/ui/primitives';

export default function PermissionsPage() {
  const { user, toast } = useApp();
  const [data, setData] = useState<Record<string, unknown>>({});

  const load = () => fetch('/api/admin?section=permissions').then((r) => r.json()).then(setData);
  useEffect(() => { load(); }, []);

  const roles = (data.roles as Array<{ id: string; slug: string; name: string; permissions: string[] }>) || [];
  const permissions = (data.permissions as Array<{ key: string; label: string; category: string }>) || [];
  const users = (data.users as Array<Record<string, unknown>>) || [];

  const toggle = async (roleId: string, permKey: string, enabled: boolean) => {
    const res = await fetch('/api/admin', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'toggle_permission', roleId, permKey, enabled }),
    });
    const d = await res.json();
    if (!res.ok) return toast({ title: d.error, tone: 'error' });
    toast({ title: 'Server RBAC permission updated!', tone: 'success' });
    load();
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Role & Permission Management (RBAC)"
        subtitle="Enforced strictly on every server API route and database security policies"
        badge={<Badge tone="green"><ShieldCheck className="h-3 w-3" /> Server-Enforced</Badge>}
      />

      <Card className="p-5 overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="border-b border-surface-border">
            <tr>
              <th className="py-2.5 px-3 text-left sticky left-0 bg-surface-card">Permission</th>
              {roles.map((r) => <th key={r.id} className="py-2.5 px-2 text-center">{r.name}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-surface-border">
            {permissions.map((p) => (
              <tr key={p.key} className="hover:bg-surface-low/50">
                <td className="py-2.5 px-3 sticky left-0 bg-surface-card">
                  <div className="font-semibold text-ink">{p.label}</div>
                  <div className="text-[10px] font-mono text-ink-subtle">{p.key}</div>
                </td>
                {roles.map((r) => {
                  const checked = r.permissions.includes(p.key);
                  return (
                    <td key={r.id} className="py-2.5 px-2 text-center">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={!user?.isOwner || r.slug === 'owner'}
                        onChange={(e) => toggle(r.id, p.key, e.target.checked)}
                        className="accent-electric-blue h-4 w-4 cursor-pointer disabled:opacity-50"
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card className="p-5">
        <h3 className="font-display font-bold text-base mb-3">Registered Users</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {users.map((u) => (
            <div key={String(u.id)} className="p-3 rounded-xl bg-surface-low border border-surface-border text-xs">
              <div className="font-bold text-ink">{String(u.name)} {Boolean(u.is_owner) && <Badge tone="green">Owner</Badge>}</div>
              <div className="text-ink-subtle font-mono">{String(u.email)}</div>
              <div className="mt-1"><Badge tone="blue">{String(u.role_names || 'Staff')}</Badge></div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
