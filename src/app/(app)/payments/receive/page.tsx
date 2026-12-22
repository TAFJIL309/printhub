'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { useApp } from '@/components/providers/AppProvider';
import { formatINR } from '@/lib/format';
import { Button, Card, Input, Label, NumericInput, PageHeader, Select } from '@/components/ui/primitives';

export default function ReceivePaymentPage() {
  const { branches, selectedBranchId, toast } = useApp();
  const [customers, setCustomers] = useState<Array<Record<string, unknown>>>([]);
  const [unpaidSales, setUnpaidSales] = useState<Array<Record<string, unknown>>>([]);
  const [customerId, setCustomerId] = useState('');
  const [amountRupees, setAmountRupees] = useState(0);
  const [method, setMethod] = useState('upi');
  const [refNo, setRefNo] = useState('');
  const [allocMap, setAllocMap] = useState<Record<string, number>>({});

  const load = async () => {
    const [cRes, pRes] = await Promise.all([fetch('/api/customers'), fetch('/api/payments')]);
    const [cD, pD] = await Promise.all([cRes.json(), pRes.json()]);
    setCustomers((cD.customers || []).filter((c: Record<string, unknown>) => !c.is_walkin));
    setUnpaidSales(pD.unpaidSales || []);
    const params = new URLSearchParams(window.location.search);
    const cid = params.get('customerId') || cD.customers?.find((c: Record<string, unknown>) => Number(c.outstanding_paise) > 0)?.id;
    if (cid) setCustomerId(String(cid));
  };

  useEffect(() => { load(); }, []);

  const custInvoices = unpaidSales.filter((s) => s.customer_id === customerId);
  const cust = customers.find((c) => c.id === customerId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const allocations = Object.entries(allocMap)
      .filter(([, amt]) => amt > 0)
      .map(([saleId, amt]) => ({ targetType: 'sale', targetId: saleId, amountRupees: amt }));

    const res = await fetch('/api/payments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        branchId: selectedBranchId || branches[0]?.id,
        partyType: 'customer',
        partyId: customerId,
        method,
        amountRupees,
        referenceNumber: refNo,
        allocations,
      }),
    });
    const d = await res.json();
    if (!res.ok) return toast({ title: d.error, tone: 'error' });
    toast({ title: `Receipt ${d.paymentNumber} Recorded!`, description: `${formatINR(d.amountPaise)} received`, tone: 'success' });
    setAmountRupees(0);
    setAllocMap({});
    load();
  };

  return (
    <div className="space-y-4 max-w-3xl">
      <PageHeader title="Receive Customer Payment" subtitle="Record cash/UPI/bank payment and allocate against one or multiple unpaid invoices" />
      <Card className="p-6">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div><Label>Customer</Label><Select value={customerId} onChange={(e) => setCustomerId(e.target.value)}>{customers.map((c) => <option key={String(c.id)} value={String(c.id)}>{String(c.name)} (Due: {formatINR(Number(c.outstanding_paise))})</option>)}</Select></div>
            <div><Label>Payment Method</Label><Select value={method} onChange={(e) => setMethod(e.target.value)}><option value="upi">UPI / QR</option><option value="cash">Cash</option><option value="bank_transfer">Bank Transfer</option><option value="cheque">Cheque</option></Select></div>
            <div><Label>Amount Received (₹)</Label><NumericInput min={0} required value={amountRupees} onValueChange={setAmountRupees} /></div>
            <div><Label>UTR / Reference #</Label><Input value={refNo} onChange={(e) => setRefNo(e.target.value)} placeholder="Optional txn reference" /></div>
          </div>

          {cust && (
            <div className="rounded-xl bg-surface-low border border-surface-border p-3 text-xs flex justify-between">
              <span>Current Khata Balance:</span>
              <strong className="font-mono text-danger">{formatINR(Number(cust.outstanding_paise))}</strong>
            </div>
          )}

          {custInvoices.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-surface-border">
              <div className="text-xs font-bold text-ink">Allocate Against Unpaid Invoices (Optional)</div>
              {custInvoices.map((inv) => (
                <div key={String(inv.id)} className="flex items-center justify-between p-2.5 rounded-xl bg-surface-low border border-surface-border text-xs">
                  <div>
                    <span className="font-mono font-bold text-electric-blue">{String(inv.invoice_number)}</span>
                    <span className="ml-2 text-ink-subtle">Due: {formatINR(Number(inv.due_paise))}</span>
                  </div>
                  <NumericInput
                    min={0}
                    max={Number(inv.due_paise) / 100}
                    placeholder="Allocate ₹"
                    className="w-28 h-8 text-xs font-mono"
                    value={allocMap[String(inv.id)] || 0}
                    onValueChange={(v) => setAllocMap({ ...allocMap, [String(inv.id)]: v })}
                  />
                </div>
              ))}
            </div>
          )}

          <Button type="submit" variant="emerald" size="lg" className="w-full">
            <CheckCircle2 className="h-4 w-4" /> Post Payment & Update Khata
          </Button>
        </form>
      </Card>
    </div>
  );
}
