'use client';

import React, { useEffect, useState } from 'react';
import { formatDateTimeIST } from '@/lib/format';
import { Badge, Card, PageHeader } from '@/components/ui/primitives';

export default function ActivityLogsPage() {
  const [logs, setLogs] = useState<Array<Record<string, unknown>>>([]);
  useEffect(() => { fetch('/api/admin?section=logs').then((r) => r.json()).then((d) => setLogs(d.logs || [])); }, []);
  return (
    <div className="space-y-4">
      <PageHeader title="Audit & Activity Logs" subtitle="Immutable history of logins, invoices, cancellations, stock changes, permissions & backups" />
      <Card className="overflow-hidden">
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-surface-low border-b border-surface-border uppercase text-ink-subtle">
              <tr><th className="py-3 px-4 text-left whitespace-nowrap">Timestamp</th><th className="py-3 px-4 text-left">User</th><th className="py-3 px-4 text-left">Action</th><th className="py-3 px-4 text-left">Entity</th><th className="py-3 px-4 text-left">Details</th></tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {logs.map((l) => (
                <tr key={String(l.id)}>
                  <td className="py-2.5 px-4 font-mono text-ink-subtle whitespace-nowrap">{formatDateTimeIST(String(l.created_at))}</td>
                  <td className="py-2.5 px-4 font-semibold text-ink whitespace-nowrap">{String(l.user_name || 'System')}</td>
                  <td className="py-2.5 px-4"><Badge tone="blue">{String(l.action)}</Badge></td>
                  <td className="py-2.5 px-4 text-ink-muted whitespace-nowrap">{String(l.entity_type)}</td>
                  <td className="py-2.5 px-4 font-mono text-[10px] text-ink-subtle max-w-xs truncate">{String(l.details_json)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="md:hidden divide-y divide-surface-border">
          {logs.map((l) => (
            <div key={String(l.id)} className="p-3.5 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-ink">{String(l.user_name || 'System')}</span>
                <Badge tone="blue">{String(l.action)}</Badge>
              </div>
              <div className="text-[11px] text-ink-muted">{String(l.entity_type)} · <span className="font-mono text-ink-subtle">{formatDateTimeIST(String(l.created_at))}</span></div>
              <div className="font-mono text-[10px] text-ink-subtle break-all">{String(l.details_json)}</div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
