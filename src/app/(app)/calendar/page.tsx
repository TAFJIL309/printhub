'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { formatDateIST } from '@/lib/format';
import { Badge, Card, PageHeader } from '@/components/ui/primitives';

export default function DeliveryCalendarPage() {
  const [orders, setOrders] = useState<Array<Record<string, unknown>>>([]);
  useEffect(() => { fetch('/api/orders').then((r) => r.json()).then((d) => setOrders(d.orders || [])); }, []);

  const grouped = orders.reduce<Record<string, Array<Record<string, unknown>>>>((acc, o) => {
    const key = String(o.delivery_date || 'Unscheduled');
    acc[key] = acc[key] || [];
    acc[key].push(o);
    return acc;
  }, {});

  return (
    <div className="space-y-4">
      <PageHeader title="Delivery Schedule & Calendar" subtitle="Track upcoming deadlines grouped by delivery date" />
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {Object.entries(grouped).sort(([a], [b]) => a.localeCompare(b)).map(([date, list]) => (
          <Card key={date} className="p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-surface-border pb-2">
              <span className="font-display font-bold text-sm text-ink">{date === 'Unscheduled' ? date : formatDateIST(date)}</span>
              <Badge tone="blue">{list.length} job(s)</Badge>
            </div>
            <div className="space-y-2">
              {list.map((o) => (
                <Link key={String(o.id)} href={`/jobs/${o.id}`} className="block p-2.5 rounded-xl bg-surface-low border border-surface-border hover:border-electric-blue/50 text-xs">
                  <div className="flex justify-between"><strong className="font-mono text-electric-blue">{String(o.order_number)}</strong><Badge tone={o.status === 'ready' ? 'green' : 'yellow'}>{String(o.status).replace('_', ' ')}</Badge></div>
                  <div className="font-semibold text-ink mt-0.5">{String(o.customer_name)}</div>
                  <div className="text-ink-subtle">{String(o.service_type)}</div>
                </Link>
              ))}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
