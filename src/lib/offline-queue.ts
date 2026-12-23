'use client';

export interface OfflineReceiptData {
  sale: Record<string, unknown>;
  items: Array<Record<string, unknown>>;
  business?: Record<string, unknown> | null;
  bank?: Record<string, unknown> | null;
  upi?: Record<string, unknown> | null;
  preferences?: Record<string, unknown>;
}

export interface OfflineQueuedBill {
  idempotencyKey: string;
  offlineNumber?: string;
  queuedAt: string;
  customerName: string;
  customerMobile?: string;
  totalRupees: number;
  payload: Record<string, unknown>;
  offlineNewCustomer?: {
    name: string;
    mobile?: string;
    address?: string;
    gstin?: string;
  };
  receiptData?: OfflineReceiptData;
  status: 'queued' | 'syncing' | 'failed';
  lastError?: string;
}

const STORAGE_KEY = 'printhub_offline_bill_queue_v1';
const HELD_STORAGE_KEY = 'ph_offline_held_bills_v1';

export function readOfflineQueue(): OfflineQueuedBill[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as OfflineQueuedBill[]) : [];
  } catch {
    return [];
  }
}

export function enqueueOfflineBill(item: OfflineQueuedBill): OfflineQueuedBill[] {
  const current = readOfflineQueue();
  if (current.some((x) => x.idempotencyKey === item.idempotencyKey)) return current;
  const next = [item, ...current];
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function removeOfflineBill(idempotencyKey: string): OfflineQueuedBill[] {
  const next = readOfflineQueue().filter((x) => x.idempotencyKey !== idempotencyKey);
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function readOfflineHeldBills(): Array<Record<string, unknown>> {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(HELD_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Array<Record<string, unknown>>) : [];
  } catch {
    return [];
  }
}

export function saveOfflineHeldBill(bill: Record<string, unknown>): Array<Record<string, unknown>> {
  const next = [bill, ...readOfflineHeldBills()];
  window.localStorage.setItem(HELD_STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function removeOfflineHeldBill(id: string): Array<Record<string, unknown>> {
  const next = readOfflineHeldBills().filter((x) => String(x.id) !== id);
  window.localStorage.setItem(HELD_STORAGE_KEY, JSON.stringify(next));
  return next;
}

export async function syncOfflineQueue(): Promise<{ synced: number; failed: number }> {
  const queue = readOfflineQueue();
  if (queue.length === 0) return { synced: 0, failed: 0 };

  let fallbackBranchId = '';
  let fallbackWalkinCustomerId = '';

  const ensureFallbacks = async () => {
    if (!fallbackBranchId) {
      try {
        const me = await fetch('/api/auth/me', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null));
        fallbackBranchId = me?.user?.defaultBranchId || me?.branches?.[0]?.id || '';
      } catch {
        // ignore
      }
    }
    if (!fallbackWalkinCustomerId) {
      try {
        const c = await fetch('/api/customers', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null));
        const list = (c?.customers || []) as Array<Record<string, unknown>>;
        const walkin = list.find((x) => x.is_walkin) || list[0];
        fallbackWalkinCustomerId = walkin ? String(walkin.id) : '';
      } catch {
        // ignore
      }
    }
  };

  let synced = 0;
  let failed = 0;
  const remaining: OfflineQueuedBill[] = [];

  for (const bill of queue) {
    try {
      const payload: Record<string, unknown> = { ...bill.payload, allowNegativeStock: true };

      if (!payload.branchId || String(payload.customerId || '').startsWith('offline-') || !payload.customerId) {
        await ensureFallbacks();
      }
      if (!payload.branchId && fallbackBranchId) {
        payload.branchId = fallbackBranchId;
      }

      // Auto-create brand-new offline customer on server before posting the bill
      if (bill.offlineNewCustomer && (!payload.customerId || String(payload.customerId).startsWith('offline-cust-'))) {
        const cRes = await fetch('/api/customers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(bill.offlineNewCustomer),
        });
        if (cRes.ok) {
          const cData = (await cRes.json()) as { id?: string };
          if (cData.id) payload.customerId = cData.id;
        }
      }

      if (!payload.customerId || String(payload.customerId).startsWith('offline-')) {
        if (fallbackWalkinCustomerId) payload.customerId = fallbackWalkinCustomerId;
      }

      const res = await fetch('/api/pos/sale', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        synced += 1;
      } else {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        remaining.push({ ...bill, payload, status: 'failed', lastError: data.error || `HTTP ${res.status}` });
        failed += 1;
      }
    } catch (err) {
      remaining.push({
        ...bill,
        status: 'failed',
        lastError: err instanceof Error ? err.message : 'Network error',
      });
      failed += 1;
    }
  }

  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(remaining));
  return { synced, failed };
}
