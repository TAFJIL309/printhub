'use client';

export interface OfflineQueuedBill {
  idempotencyKey: string;
  queuedAt: string;
  customerName: string;
  totalRupees: number;
  payload: Record<string, unknown>;
  status: 'queued' | 'syncing' | 'failed';
  lastError?: string;
}

const STORAGE_KEY = 'printhub_offline_bill_queue_v1';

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

export async function syncOfflineQueue(): Promise<{ synced: number; failed: number }> {
  const queue = readOfflineQueue();
  let synced = 0;
  let failed = 0;
  const remaining: OfflineQueuedBill[] = [];

  for (const bill of queue) {
    try {
      const res = await fetch('/api/pos/sale', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bill.payload),
      });
      if (res.ok) {
        synced += 1;
      } else {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        remaining.push({ ...bill, status: 'failed', lastError: data.error || `HTTP ${res.status}` });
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
