'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { PRINT_ORDER_STATUSES } from '@/lib/constants';
import { formatDateIST, todayISOIST } from '@/lib/format';
import { Badge, Button, Card, PageHeader } from '@/components/ui/primitives';

export default function ProductionDashboardPage() {
  const [orders, setOrders] = useState<Array<Record<string, unknown>>>([]);
  useEffect(() => { fetch('/api/orders').then((r) => r.json()).then((d) => setOrders(d.orders || [])); }, []);
  const today = todayISOIST();
  const urgent = orders.filter((o) => o.priority === 'urgent' && o.status !== 'delivered');
  const dueToday = orders.filter((o) => o.delivery_date === today && o.status !== 'delivered');
  const overdue = orders.filter((o) => o.delivery_date && String(o.delivery_date) < today && !['delivered', 'cancelled'].includes(String(o.status)));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Production Dashboard"
        subtitle="Queue health, urgent jobs, overdue alerts & stage breakdown"
        actions={<Link href="/orders"><Button size="sm">View Print Orders</Button></Link>}
      />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <Card className="p-4"><div className="text-xs text-ink-subtle">Total Pipeline</div><div className="font-display font-extrabold text-3xl text-electric-blue mt-1">{orders.filter((o) => !['delivered','cancelled'].includes(String(o.status))).length}</div></Card>
        <Card className="p-4"><div className="text-xs text-ink-subtle">Urgent Jobs</div><div className="font-display font-extrabold text-3xl text-danger mt-1">{urgent.length}</div></Card>
        <Card className="p-4"><div className="text-xs text-ink-subtle">Today&apos;s Deliveries</div><div className="font-display font-extrabold text-3xl text-emerald-green mt-1">{dueToday.length}</div></Card>
        <Card className="p-4"><div className="text-xs text-ink-subtle">Overdue Jobs</div><div className="font-display font-extrabold text-3xl text-amber-600 mt-1">{overdue.length}</div></Card>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {PRINT_ORDER_STATUSES.slice(0, 10).map((st) => {
          const cnt = orders.filter((o) => o.status === st.key).length;
          return (
            <Card key={st.key} className="p-3.5">
              <div className="text-[11px] font-semibold text-ink-subtle">{st.label}</div>
              <div className="font-display font-extrabold text-2xl mt-1" style={{ color: st.color }}>{cnt}</div>
            </Card>
          );
        })}
      </div>
      <Card className="p-5">
        <h3 className="font-display font-bold text-base mb-3">Urgent & Due Queue</h3>
        <div className="space-y-2">
          {[...urgent, ...dueToday].slice(0, 10).map((o, i) => (
            <Link key={`${o.id}-${i}`} href={`/jobs/${o.id}`} className="flex items-center justify-between p-3 rounded-xl bg-surface-low border border-surface-border text-xs">
              <div><strong>{String(o.order_number)}</strong> · {String(o.customer_name)} — {String(o.service_type)}</div>
              <div className="flex gap-2 items-center"><span className="text-ink-subtle">Due {formatDateIST(String(o.delivery_date))}</span><Badge tone={o.priority === 'urgent' ? 'red' : 'blue'}>{String(o.status).replace('_', ' ')}</Badge></div>
            </Link>
          ))}
        </div>
      </Card>
    </div>
  );
}
