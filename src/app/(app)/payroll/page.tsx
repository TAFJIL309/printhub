'use client';

import React, { useEffect, useState } from 'react';
import { Printer } from 'lucide-react';
import { formatDateIST, formatINR, todayISOIST } from '@/lib/format';
import { useApp } from '@/components/providers/AppProvider';
import { Badge, Button, Card, Input, Label, NumericInput, PageHeader, Select } from '@/components/ui/primitives';

export default function PayrollPage() {
  const { toast } = useApp();
  const [employees, setEmployees] = useState<Array<Record<string, unknown>>>([]);
  const [payroll, setPayroll] = useState<Array<Record<string, unknown>>>([]);
  const [employeeId, setEmployeeId] = useState('');
  const [payMonth, setPayMonth] = useState(todayISOIST().slice(0, 7));
  const [baseSalaryRupees, setBaseSalaryRupees] = useState(14000);
  const [incentiveRupees, setIncentiveRupees] = useState(0);
  const [overtimeRupees, setOvertimeRupees] = useState(0);
  const [advanceDeductionRupees, setAdvanceDeductionRupees] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState('bank_transfer');

  const load = () => fetch('/api/staff').then((r) => r.json()).then((d) => {
    setEmployees(d.employees || []);
    setPayroll(d.payroll || []);
    if (d.employees?.[1] && !employeeId) {
      setEmployeeId(String(d.employees[1].id));
      setBaseSalaryRupees(Number(d.employees[1].monthly_salary_paise) / 100);
    }
  });
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const net = Math.max(0, baseSalaryRupees + incentiveRupees + overtimeRupees - advanceDeductionRupees);

  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/staff', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'salary', employeeId, payMonth, baseSalaryRupees, incentiveRupees, overtimeRupees, advanceDeductionRupees, paymentMethod }),
    });
    const d = await res.json();
    if (!res.ok) return toast({ title: d.error, tone: 'error' });
    toast({ title: `Salary Paid: ${formatINR(d.netPaidPaise)}`, tone: 'success' });
    load();
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Payroll & Salary Slips" subtitle="Calculate salaries with overtime, incentives & advance deductions — posts directly to Accounts" />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card className="p-5 lg:col-span-5">
          <form onSubmit={handlePay} className="space-y-3">
            <div><Label>Employee</Label><Select value={employeeId} onChange={(e) => {
              setEmployeeId(e.target.value);
              const emp = employees.find((x) => x.id === e.target.value);
              if (emp) setBaseSalaryRupees(Number(emp.monthly_salary_paise) / 100);
            }}>{employees.map((e) => <option key={String(e.id)} value={String(e.id)}>{String(e.name)}</option>)}</Select></div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Month</Label><Input type="month" value={payMonth} onChange={(e) => setPayMonth(e.target.value)} /></div>
              <div><Label>Mode</Label><Select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}><option value="bank_transfer">Bank</option><option value="upi">UPI</option><option value="cash">Cash</option></Select></div>
              <div><Label>Base Salary ₹</Label><NumericInput min={0} value={baseSalaryRupees} onValueChange={setBaseSalaryRupees} /></div>
              <div><Label>Overtime ₹</Label><NumericInput min={0} value={overtimeRupees} onValueChange={setOvertimeRupees} /></div>
              <div><Label>Incentive ₹</Label><NumericInput min={0} value={incentiveRupees} onValueChange={setIncentiveRupees} /></div>
              <div><Label>Advance Deduct ₹</Label><NumericInput min={0} value={advanceDeductionRupees} onValueChange={setAdvanceDeductionRupees} /></div>
            </div>
            <div className="rounded-xl bg-emerald-500/10 p-3 flex justify-between font-bold text-emerald-700 dark:text-emerald-300">
              <span>Net Payable</span><span className="font-mono">₹{net.toLocaleString('en-IN')}</span>
            </div>
            <Button type="submit" variant="emerald" className="w-full">Disburse Salary & Post Ledger</Button>
          </form>
        </Card>
        <Card className="p-5 lg:col-span-7">
          <div className="flex justify-between items-center mb-3"><h3 className="font-display font-bold text-base">Salary History</h3><Button size="sm" variant="outline" onClick={() => window.print()}><Printer className="h-3.5 w-3.5" /> Print Slips</Button></div>
          {payroll.length === 0 ? <p className="text-xs text-ink-subtle py-6 text-center">No salary payments processed yet.</p> : payroll.map((sp) => (
            <div key={String(sp.id)} className="flex justify-between items-center p-3 rounded-xl bg-surface-low border border-surface-border mb-2 text-xs">
              <div><strong>{String(sp.employee_name)}</strong> · {String(sp.pay_month)}<div className="text-ink-subtle">{formatDateIST(String(sp.payment_date))} · {String(sp.payment_method)}</div></div>
              <div className="text-right"><strong className="font-mono text-emerald-green">{formatINR(Number(sp.net_paid_paise))}</strong><div><Badge tone="green">Paid</Badge></div></div>
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}
