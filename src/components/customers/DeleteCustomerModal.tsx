'use client';

import React, { useEffect, useState } from 'react';
import { formatINR } from '@/lib/format';
import { useApp } from '@/components/providers/AppProvider';
import { Button, Modal } from '@/components/ui/primitives';

interface ConflictInfo {
  error: string;
  refs?: { sales?: number; printOrders?: number; quotations?: number; returns?: number };
  outstandingPaise?: number;
  canReassign?: boolean;
  canForceDelete?: boolean;
}

interface DeleteCustomerModalProps {
  customer: Record<string, unknown> | null;
  onClose: () => void;
  onDeleted: () => void;
}

export function DeleteCustomerModal({ customer, onClose, onDeleted }: DeleteCustomerModalProps) {
  const { user, toast } = useApp();
  const [deleting, setDeleting] = useState(false);
  const [conflict, setConflict] = useState<ConflictInfo | null>(null);
  const customerId = customer ? String(customer.id || '') : '';

  useEffect(() => {
    setConflict(null);
    setDeleting(false);
  }, [customerId]);

  const runDelete = async (mode: 'strict' | 'reassign' | 'purge') => {
    if (!customerId) return;
    setDeleting(true);
    try {
      const res = await fetch(
        `/api/customers?id=${encodeURIComponent(customerId)}&mode=${mode}`,
        { method: 'DELETE' }
      );
      const d = (await res.json().catch(() => ({}))) as ConflictInfo & { ok?: boolean };
      if (res.status === 409) {
        setConflict(d);
        return;
      }
      if (!res.ok) {
        toast({ title: d.error || 'Could not delete customer', tone: 'error' });
        return;
      }
      toast({
        title:
          mode === 'reassign'
            ? 'Customer deleted (bills shifted to Walk-in)!'
            : mode === 'purge'
            ? 'Customer aur saare linked bills permanently deleted!'
            : 'Customer permanently deleted!',
        tone: 'success',
      });
      onClose();
      onDeleted();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Modal
      open={Boolean(customer)}
      onClose={() => !deleting && onClose()}
      title={conflict ? 'Customer Ke Purane Records Hain' : 'Delete Customer?'}
    >
      <div className="space-y-4">
        {!conflict ? (
          <>
            <p className="text-sm text-ink-subtle">
              <strong>{String(customer?.name || '')}</strong> ko database se permanently delete karein?
              Agar iske purane bills ya orders honge to agle step me aapko options milenge.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="outline" disabled={deleting} onClick={onClose}>
                Cancel
              </Button>
              <Button variant="danger" disabled={deleting} onClick={() => runDelete('strict')}>
                {deleting ? 'Deleting...' : 'Yes, Delete'}
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs space-y-1 text-ink">
              <div className="font-semibold text-amber-700 dark:text-amber-300">{conflict.error}</div>
              {Number(conflict.outstandingPaise || 0) > 0 && (
                <div className="text-danger font-medium">
                  Pending Udhaar Due: {formatINR(Number(conflict.outstandingPaise || 0))} (customer delete karne par iski udhaar profile hat jayegi)
                </div>
              )}
            </div>
            <div className="space-y-2">
              <Button
                variant="outline"
                className="w-full justify-start text-left h-auto py-2.5"
                disabled={deleting}
                onClick={() => runDelete('reassign')}
              >
                <div>
                  <div className="font-semibold text-xs text-ink">Bills Walk-in Customer me Shift Karke Delete Karein</div>
                  <div className="text-[11px] text-ink-subtle">Purane bills, GST aur sales report safe rahenge; sirf customer profile delete hogi.</div>
                </div>
              </Button>
              {(Boolean(user?.isOwner) || Boolean(conflict.canForceDelete)) && (
                <Button
                  variant="danger"
                  className="w-full justify-start text-left h-auto py-2.5"
                  disabled={deleting}
                  onClick={() => runDelete('purge')}
                >
                  <div>
                    <div className="font-semibold text-xs">Customer + Saare Bills/Orders Permanently Delete Karein</div>
                    <div className="text-[11px] opacity-90">Test data clean karne ke liye: customer, bills, print orders, payments aur ledger sab hat jayega.</div>
                  </div>
                </Button>
              )}
            </div>
            <div className="flex justify-end">
              <Button variant="ghost" size="sm" disabled={deleting} onClick={onClose}>
                Cancel
              </Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
