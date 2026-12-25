'use client';

import React, { useState } from 'react';
import { AlertTriangle, RotateCcw, ShieldAlert } from 'lucide-react';
import { useApp } from '@/components/providers/AppProvider';
import { Badge, Button, Card, Input, Label, Modal, Textarea } from '@/components/ui/primitives';

export function FullResetSection() {
  const { user, toast, refreshSession } = useApp();
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [reason, setReason] = useState('');
  const [confirmStep1, setConfirmStep1] = useState(false);
  const [confirmStep2, setConfirmStep2] = useState(false);
  const [confirmPhrase, setConfirmPhrase] = useState('');
  const [includeServices, setIncludeServices] = useState(false);
  const [includeUpiAndBank, setIncludeUpiAndBank] = useState(true);
  const [resetting, setResetting] = useState(false);

  if (!user?.isOwner) return null;

  const openStep1 = () => {
    setReason('');
    setConfirmStep1(false);
    setConfirmStep2(false);
    setConfirmPhrase('');
    setIncludeServices(false);
    setIncludeUpiAndBank(true);
    setStep(1);
  };

  const closeAll = () => {
    if (resetting) return;
    setStep(0);
    setConfirmStep1(false);
    setConfirmStep2(false);
    setConfirmPhrase('');
  };

  const goToStep2 = (e: React.FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 5) {
      toast({ title: 'Kam se kam 5 characters ka reset reason likhein.', tone: 'warning' });
      return;
    }
    if (!confirmStep1) {
      toast({ title: 'Pehle Confirmation 1/2 checkbox tick karein.', tone: 'warning' });
      return;
    }
    setConfirmStep2(false);
    setConfirmPhrase('');
    setStep(2);
  };

  const handleExecuteReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmStep2 || confirmPhrase.trim().toUpperCase() !== 'RESET TO ZERO') {
      toast({ title: 'Confirmation 2/2 aur "RESET TO ZERO" type karna zaroori hai.', tone: 'warning' });
      return;
    }
    setResetting(true);
    try {
      const res = await fetch('/api/admin/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason: reason.trim(),
          confirmFirstStep: confirmStep1,
          confirmSecondStep: confirmStep2,
          confirmPhrase: confirmPhrase.trim(),
          includeServices,
          includeUpiAndBank,
        }),
      });
      const d = (await res.json().catch(() => ({}))) as { error?: string; ok?: boolean };
      if (!res.ok) {
        toast({ title: d.error || 'Full reset failed', tone: 'error' });
        return;
      }
      toast({
        title: 'Full ERP Database Reset Complete!',
        description: 'Saara business data zero (0) ho gaya hai.',
        tone: 'success',
      });
      setStep(0);
      await refreshSession();
      window.location.href = '/dashboard';
    } finally {
      setResetting(false);
    }
  };

  return (
    <>
      <Card className="p-6 border-red-500/35 bg-red-500/5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-danger" />
              <h3 className="font-display font-bold text-base text-danger">Danger Zone — Full ERP Database Reset</h3>
              <Badge tone="red">Owner Only · 2-Step Confirmation</Badge>
            </div>
            <p className="text-xs text-ink-muted max-w-2xl">
              Naye customer ko software deliver karne ya poora hisab-kitab shuru se zero karne ke liye is option se saare bills, print orders, quotations, products, stock, customers, suppliers, staff, accounting, aur uploaded files permanently delete aur zero (`0`) ho jate hain. Reset se pehle 2 baar confirmation aur reason poochha jayega.
            </p>
          </div>
          <Button type="button" variant="danger" onClick={openStep1}>
            <RotateCcw className="h-4 w-4" /> Reset Full Database to Zero
          </Button>
        </div>
      </Card>

      {/* Confirmation 1/2 + Reason */}
      <Modal
        open={step === 1}
        onClose={closeAll}
        title="Step 1 of 2 — Full ERP Reset Confirmation & Reason"
      >
        <form onSubmit={goToStep2} className="space-y-4">
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3.5 text-xs space-y-1.5 text-ink">
            <div className="font-bold text-danger flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4 shrink-0" /> Yeh saara data permanently delete aur ₹0 ho jayega:
            </div>
            <ul className="list-disc pl-5 space-y-0.5 text-ink-muted">
              <li>Saare Sales Invoices, Print Orders, Production Jobs, Quotations, Purchases & Expenses</li>
              <li>Saare Products, Barcodes, Stock/Inventory quantities, Raw Materials aur uploaded PDFs/Images</li>
              <li>Saare Customers (Walk-in ₹0 par reset hoga), Suppliers, Staff/Employees, Ledger & Accounting</li>
              <li>Invoice sequence reset होकर `PH-0001` se shuru hoga (Owner logins & Shop setup safe rahenge)</li>
            </ul>
          </div>

          <div className="space-y-2 rounded-xl border border-surface-border bg-surface-low p-3 text-xs">
            <div className="font-semibold text-ink">Additional Zero Options:</div>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeUpiAndBank}
                onChange={(e) => setIncludeUpiAndBank(e.target.checked)}
              />
              <span>Saved Bank Accounts aur UPI IDs bhi delete karein</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeServices}
                onChange={(e) => setIncludeServices(e.target.checked)}
              />
              <span>Printing Services (rates catalog) bhi delete karein (sab kuch bilkul khali karne ke liye)</span>
            </label>
          </div>

          <div>
            <Label htmlFor="erp-reset-reason">Reset Reason (Kyu reset kar rahe hain?) *</Label>
            <Textarea
              id="erp-reset-reason"
              rows={2}
              required
              minLength={5}
              placeholder="e.g. Customer delivery ke liye poora test data zero kar rahe hain"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>

          <label className="flex items-start gap-2.5 text-xs cursor-pointer rounded-lg border border-surface-border p-2.5">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={confirmStep1}
              onChange={(e) => setConfirmStep1(e.target.checked)}
            />
            <span className="text-ink">
              <strong>Confirmation 1/2:</strong> Haan, maine samajh liya hai ki iske baad deleted data wapas nahi aayega.
            </span>
          </label>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={closeAll}>Cancel</Button>
            <Button type="submit" variant="danger" disabled={reason.trim().length < 5 || !confirmStep1}>
              Continue (Step 2 of 2) →
            </Button>
          </div>
        </form>
      </Modal>

      {/* Confirmation 2/2 — Final Verify */}
      <Modal
        open={step === 2}
        onClose={closeAll}
        title="Step 2 of 2 — Final Confirmation (Aakhri Verification)"
      >
        <form onSubmit={handleExecuteReset} className="space-y-4">
          <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3.5 text-xs space-y-1.5">
            <div className="font-bold text-danger">Aakhri Baar Verify Karein:</div>
            <div className="text-ink">
              <strong>Reason:</strong> {reason.trim()}
            </div>
            <div className="text-ink-muted">
              Bank/UPI Wipe: <strong>{includeUpiAndBank ? 'Yes' : 'No'}</strong> · Printing Services Wipe:{' '}
              <strong>{includeServices ? 'Yes' : 'No'}</strong>
            </div>
          </div>

          <label className="flex items-start gap-2.5 text-xs cursor-pointer rounded-lg border border-surface-border p-2.5">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={confirmStep2}
              onChange={(e) => setConfirmStep2(e.target.checked)}
            />
            <span className="text-ink">
              <strong>Confirmation 2/2:</strong> Haan, confirm karta hoon — poora ERP database zero (0) kar dein.
            </span>
          </label>

          <div>
            <Label htmlFor="erp-reset-phrase">Confirm karne ke liye exact `RESET TO ZERO` type karein *</Label>
            <Input
              id="erp-reset-phrase"
              required
              autoComplete="off"
              placeholder="RESET TO ZERO"
              value={confirmPhrase}
              onChange={(e) => setConfirmPhrase(e.target.value)}
            />
          </div>

          <div className="flex justify-between gap-2 pt-1">
            <Button type="button" variant="outline" disabled={resetting} onClick={() => setStep(1)}>
              ← Back
            </Button>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" disabled={resetting} onClick={closeAll}>Cancel</Button>
              <Button
                type="submit"
                variant="danger"
                disabled={resetting || !confirmStep2 || confirmPhrase.trim().toUpperCase() !== 'RESET TO ZERO'}
              >
                {resetting ? 'Resetting to Zero...' : 'Permanently Reset Everything'}
              </Button>
            </div>
          </div>
        </form>
      </Modal>
    </>
  );
}
