'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { BadgeIndianRupee, CalendarCheck, Pencil, Plus, Trash2 } from 'lucide-react';
import { formatINR } from '@/lib/format';
import { useApp } from '@/components/providers/AppProvider';
import { Badge, Button, Card, Input, Label, Modal, NumericInput, PageHeader, Select } from '@/components/ui/primitives';

export default function StaffPage() {
  const { branches, toast } = useApp();
  const [employees, setEmployees] = useState<Array<Record<string, unknown>>>([]);
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Record<string, unknown> | null>(null);
  const [form, setForm] = useState({ name: '', mobile: '', designation: 'Designer', department: 'Design', salaryType: 'monthly', monthlySalaryRupees: 15000, commissionRate: 0 });

  const load = () => fetch('/api/staff', { cache: 'no-store' }).then((r) => r.json()).then((d) => setEmployees(d.employees || []));
  useEffect(() => { load(); }, []);

  const openAdd = () => {
    setEditingId(null);
    setForm({ name: '', mobile: '', designation: 'Designer', department: 'Design', salaryType: 'monthly', monthlySalaryRupees: 15000, commissionRate: 0 });
    setOpen(true);
  };

  const openEdit = (emp: Record<string, unknown>) => {
    setEditingId(String(emp.id));
    setForm({
      name: String(emp.name || ''),
      mobile: String(emp.mobile || ''),
      designation: String(emp.designation || 'Staff'),
      department: String(emp.department || 'Operations'),
      salaryType: String(emp.salary_type || 'monthly'),
      monthlySalaryRupees: Number(emp.monthly_salary_paise || 0) / 100,
      commissionRate: Number(emp.commission_rate || 0),
    });
    setOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/staff', {
      method: editingId ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(editingId ? { id: editingId, ...form } : { ...form, branchId: branches[0]?.id }),
    });
    const d = await res.json();
    if (!res.ok) return toast({ title: d.error, tone: 'error' });
    toast({ title: editingId ? 'Employee updated!' : 'Employee added!', tone: 'success' });
    setOpen(false);
    setEditingId(null);
    load();
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    const res = await fetch(`/api/staff?id=${encodeURIComponent(String(deleteTarget.id))}`, { method: 'DELETE' });
    const d = await res.json();
    if (!res.ok) return toast({ title: d.error || 'Failed', tone: 'error' });
    toast({ title: 'Employee deleted!', tone: 'success' });
    setDeleteTarget(null);
    load();
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Employees & Staff"
        subtitle="Manage shop staff, designers, machine operators, salaries & commissions"
        actions={
          <>
            <Link href="/attendance"><Button variant="outline" size="sm"><CalendarCheck className="h-3.5 w-3.5" /> Attendance</Button></Link>
            <Link href="/payroll"><Button variant="outline" size="sm"><BadgeIndianRupee className="h-3.5 w-3.5" /> Payroll</Button></Link>
            <Button size="sm" onClick={openAdd}><Plus className="h-4 w-4" /> Add Staff</Button>
          </>
        }
      />
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {employees.map((emp) => (
          <Card key={String(emp.id)} className="p-5 space-y-2.5">
            <div className="flex items-center gap-3">
              <div className="h-11 w-11 rounded-2xl bg-gradient-to-br from-electric-blue to-cyan text-white font-display font-bold flex items-center justify-center">
                {String(emp.name)[0]}
              </div>
              <div className="min-w-0">
                <div className="font-bold text-ink truncate">{String(emp.name)}</div>
                <div className="text-xs text-ink-subtle">{String(emp.designation)} · {String(emp.department)}</div>
              </div>
            </div>
            <div className="text-xs text-ink-muted font-mono">{String(emp.employee_code)} · {String(emp.mobile || '')}</div>
            <div className="flex justify-between items-center pt-2 border-t border-surface-border text-xs">
              <Badge tone="blue">{String(emp.department || 'Staff')}</Badge>
              <strong className="font-mono text-emerald-green">{formatINR(Number(emp.monthly_salary_paise))}/mo</strong>
            </div>
            <div className="flex justify-end gap-1.5 pt-1">
              <Button size="sm" variant="outline" onClick={() => openEdit(emp)}><Pencil className="h-3.5 w-3.5 text-electric-blue" /> Edit</Button>
              <Button size="sm" variant="outline" onClick={() => setDeleteTarget(emp)} className="text-danger"><Trash2 className="h-3.5 w-3.5" /> Delete</Button>
            </div>
          </Card>
        ))}
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title={editingId ? 'Edit Employee' : 'Add Employee'}>
        <form onSubmit={handleSave} className="space-y-3">
          <div><Label>Full Name *</Label><Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Mobile</Label><Input value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} /></div>
            <div><Label>Designation</Label><Input value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value })} /></div>
            <div><Label>Department</Label><Input value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} /></div>
            <div><Label>Salary Type</Label><Select value={form.salaryType} onChange={(e) => setForm({ ...form, salaryType: e.target.value })}><option value="monthly">Monthly</option><option value="daily">Daily</option></Select></div>
            <div><Label>Monthly Salary (₹)</Label><NumericInput min={0} value={form.monthlySalaryRupees} onValueChange={(v) => setForm({ ...form, monthlySalaryRupees: v })} /></div>
            <div><Label>Commission %</Label><NumericInput min={0} value={form.commissionRate} onValueChange={(v) => setForm({ ...form, commissionRate: v })} /></div>
          </div>
          <Button type="submit" className="w-full">{editingId ? 'Save Changes' : 'Save Employee'}</Button>
        </form>
      </Modal>
      <Modal open={Boolean(deleteTarget)} onClose={() => setDeleteTarget(null)} title="Delete Employee?">
        <div className="space-y-4">
          <p className="text-sm text-ink-subtle">Delete <strong>{String(deleteTarget?.name || '')}</strong> from staff list?</p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button variant="danger" onClick={handleDelete}>Yes, Delete</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
