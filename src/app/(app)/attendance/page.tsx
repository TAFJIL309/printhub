'use client';

import React, { useEffect, useState } from 'react';
import { todayISOIST } from '@/lib/format';
import { useApp } from '@/components/providers/AppProvider';
import { Badge, Button, Card, Input, PageHeader } from '@/components/ui/primitives';

const STATUSES = ['present', 'absent', 'half_day', 'paid_leave', 'unpaid_leave'] as const;

export default function AttendancePage() {
  const { toast } = useApp();
  const [date, setDate] = useState(todayISOIST());
  const [employees, setEmployees] = useState<Array<Record<string, unknown>>>([]);
  const [attMap, setAttMap] = useState<Record<string, string>>({});

  const load = (dStr: string) =>
    fetch(`/api/staff?date=${dStr}`).then((r) => r.json()).then((d) => {
      setEmployees(d.employees || []);
      const map: Record<string, string> = {};
      for (const a of (d.attendance || []) as Array<Record<string, unknown>>) {
        map[String(a.employee_id)] = String(a.status);
      }
      setAttMap(map);
    });

  useEffect(() => { load(date); }, [date]);

  const mark = async (empId: string, status: string) => {
    setAttMap((prev) => ({ ...prev, [empId]: status }));
    const res = await fetch('/api/staff', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'attendance', employeeId: empId, attendanceDate: date, status }),
    });
    if (res.ok) toast({ title: `Marked ${status.replace('_', ' ')}`, tone: 'success' });
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Staff Attendance"
        subtitle="Mark daily present, absent, half-day & leaves — linked to payroll calculations"
        actions={<Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-44 h-9" />}
      />
      <Card className="p-4 space-y-3">
        {employees.map((emp) => {
          const cur = attMap[String(emp.id)] || 'unmarked';
          return (
            <div key={String(emp.id)} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-surface-low border border-surface-border">
              <div>
                <div className="font-bold text-sm text-ink">{String(emp.name)}</div>
                <div className="text-xs text-ink-subtle">{String(emp.designation)} · Status: <Badge tone={cur === 'present' ? 'green' : cur === 'absent' ? 'red' : 'yellow'}>{cur.replace('_', ' ')}</Badge></div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {STATUSES.map((st) => (
                  <Button key={st} size="sm" variant={cur === st ? 'primary' : 'outline'} onClick={() => mark(String(emp.id), st)} className="capitalize text-[11px] h-7 px-2.5">
                    {st.replace('_', ' ')}
                  </Button>
                ))}
              </div>
            </div>
          );
        })}
      </Card>
    </div>
  );
}
