'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  BellPlus,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  MessageCircle,
  PackageCheck,
  ReceiptIndianRupee,
  RefreshCw,
  Sparkles,
  TrendingUp,
  Zap,
} from 'lucide-react';
import type { AutopilotActionItem, AutopilotBatchAction, AutopilotDecision, AutopilotReport } from '@/lib/autopilot';
import { formatINR } from '@/lib/format';
import { useApp } from '@/components/providers/AppProvider';
import { Badge, Button, Card } from '@/components/ui/primitives';

export function SmartAutopilotPanel({
  onConvertOrderId,
  onOrderUpdated,
  refreshTrigger = 0,
  compact = false,
}: {
  onConvertOrderId?: (orderId: string) => void;
  onOrderUpdated?: () => void;
  refreshTrigger?: number;
  compact?: boolean;
}) {
  const { branches, selectedBranchId, refreshSession, toast } = useApp();
  const [report, setReport] = useState<AutopilotReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [collapsed, setCollapsed] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [syncingBell, setSyncingBell] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    fetch('/api/autopilot', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.ok) setReport(d as AutopilotReport);
      })
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshTrigger]);

  const executeBatchAction = async (decId: string, batch: AutopilotBatchAction) => {
    setBusyId(`batch-${decId}`);
    try {
      const res = await fetch('/api/autopilot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actionType: batch.actionType,
          branchId: selectedBranchId || branches[0]?.id,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        toast({ title: d.error || 'Autopilot action failed', tone: 'error' });
        return;
      }
      if (batch.actionType === 'batch_advance_overdue') {
        toast({
          title: d.advancedCount > 0 ? `Advanced ${d.advancedCount} overdue order(s) to next stage!` : 'No overdue orders to advance.',
          tone: d.advancedCount > 0 ? 'success' : 'info',
        });
      } else if (batch.actionType === 'create_auto_po') {
        toast({
          title: d.createdCount > 0 ? `Created PO ${(d.poNumbers || []).join(', ')}!` : 'No low-stock retail items for PO.',
          description: d.createdCount > 0 ? 'Grouped by supplier in Purchase Orders.' : undefined,
          tone: d.createdCount > 0 ? 'success' : 'info',
        });
      }
      load();
      onOrderUpdated?.();
    } finally {
      setBusyId(null);
    }
  };

  const executeItemAction = async (item: AutopilotActionItem) => {
    if (item.actionType === 'convert_to_bill' && item.orderId && onConvertOrderId) {
      onConvertOrderId(item.orderId);
      return;
    }
    if (item.actionType === 'whatsapp_reminder' && item.whatsappUrl) {
      window.open(item.whatsappUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    if (item.actionType === 'advance_order_status' && item.orderId && item.nextStatus) {
      setBusyId(item.id);
      try {
        const res = await fetch('/api/autopilot', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            actionType: 'advance_order_status',
            orderId: item.orderId,
            nextStatus: item.nextStatus,
          }),
        });
        const d = await res.json();
        if (!res.ok) {
          toast({ title: d.error || 'Action failed', tone: 'error' });
          return;
        }
        toast({
          title: `Autopilot updated status → ${item.nextStatus.replace(/_/g, ' ')}!`,
          tone: 'success',
        });
        load();
        onOrderUpdated?.();
      } finally {
        setBusyId(null);
      }
      return;
    }
    if (item.actionType === 'create_auto_po') {
      setBusyId(item.id);
      try {
        const res = await fetch('/api/autopilot', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            actionType: 'create_auto_po',
            productId: item.productId,
            branchId: selectedBranchId || branches[0]?.id,
          }),
        });
        const d = await res.json();
        if (!res.ok) {
          toast({ title: d.error || 'Auto-PO failed', tone: 'error' });
          return;
        }
        toast({
          title: d.createdCount > 0 ? `Draft PO ${(d.poNumbers || []).join(', ')} created!` : 'Already stocked.',
          tone: 'success',
        });
        load();
      } finally {
        setBusyId(null);
      }
      return;
    }
    if (item.actionType === 'fix_product_margin' && item.productId) {
      setBusyId(item.id);
      try {
        const res = await fetch('/api/autopilot', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            actionType: 'fix_product_margin',
            productId: item.productId,
            targetMarginPct: item.targetMarginPct || 20,
          }),
        });
        const d = await res.json();
        if (!res.ok) {
          toast({ title: d.error || 'Price fix failed', tone: 'error' });
          return;
        }
        toast({
          title: `Updated "${d.name}" → ${formatINR(Number(d.newSellPaise || 0))}!`,
          description: 'Selling rate raised to +20% above cost.',
          tone: 'success',
        });
        load();
      } finally {
        setBusyId(null);
      }
    }
  };

  const handleSyncNotifications = async () => {
    setSyncingBell(true);
    try {
      const res = await fetch('/api/autopilot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actionType: 'sync_notifications' }),
      });
      const d = await res.json();
      if (!res.ok) return toast({ title: d.error || 'Could not sync alerts', tone: 'error' });
      toast({
        title: d.inserted > 0 ? `Added ${d.inserted} new alert(s) to Bell Center!` : 'All alerts are already synced.',
        tone: d.inserted > 0 ? 'success' : 'info',
      });
      refreshSession();
    } finally {
      setSyncingBell(false);
    }
  };

  if (loading && !report) {
    return (
      <Card className="p-3.5 border-electric-blue/25 bg-surface-card">
        <div className="flex items-center gap-2 text-xs text-ink-subtle">
          <Sparkles className="h-4 w-4 text-electric-blue animate-pulse" />
          Analyzing shop orders, Khata dues, margins, dead stock &amp; cash...
        </div>
      </Card>
    );
  }

  if (!report) return null;

  const toneClass = (sev: AutopilotDecision['severity']) => {
    if (sev === 'red') return 'border-red-500/35 bg-red-500/5';
    if (sev === 'amber') return 'border-amber-500/35 bg-amber-500/5';
    if (sev === 'blue') return 'border-electric-blue/35 bg-electric-blue/5';
    return 'border-emerald-500/35 bg-emerald-500/5';
  };

  const badgeTone = (sev: AutopilotDecision['severity']) =>
    sev === 'red' ? 'red' : sev === 'amber' ? 'yellow' : sev === 'blue' ? 'blue' : 'green';

  return (
    <Card className="p-3.5 sm:p-4 border-electric-blue/25 bg-surface-card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-8 w-8 rounded-lg bg-electric-blue/15 text-electric-blue flex items-center justify-center shrink-0">
            <Sparkles className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-display font-bold text-sm text-ink">PRINT HUB Smart Autopilot</span>
              <Badge tone={report.score >= 85 ? 'green' : report.score >= 65 ? 'yellow' : 'red'}>
                Health {report.score}/100
              </Badge>
            </div>
            <p className="text-[11.5px] text-ink-subtle truncate">{report.headline}</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
          {report.decisions.length > 0 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleSyncNotifications}
              disabled={syncingBell}
              className="h-7 px-2 text-xs"
              title="Send pending shop decisions to notification bell"
            >
              <BellPlus className="h-3.5 w-3.5" /> {syncingBell ? 'Syncing...' : 'Sync Alerts'}
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={load}
            disabled={loading}
            className="h-7 px-2 text-xs"
            title="Re-analyze shop data"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </Button>
          {report.decisions.length > 0 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setCollapsed((c) => !c)}
              className="h-7 px-2 text-xs"
            >
              {collapsed ? (
                <>
                  Show ({report.decisions.length}) <ChevronDown className="h-3.5 w-3.5" />
                </>
              ) : (
                <>
                  Hide <ChevronUp className="h-3.5 w-3.5" />
                </>
              )}
            </Button>
          )}
        </div>
      </div>

      {!collapsed && report.metrics && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
          <div className="rounded-lg bg-surface-low border border-surface-border px-2.5 py-1.5 flex items-center justify-between gap-1">
            <span className="text-ink-subtle truncate">Unbilled Risk</span>
            <strong className={`font-mono ${report.metrics.revenueAtRiskPaise > 0 ? 'text-danger' : 'text-ink'}`}>
              {formatINR(report.metrics.revenueAtRiskPaise)}
            </strong>
          </div>
          <div className="rounded-lg bg-surface-low border border-surface-border px-2.5 py-1.5 flex items-center justify-between gap-1">
            <span className="text-ink-subtle truncate">Market Udhaar</span>
            <strong className="font-mono text-electric-blue">{formatINR(report.metrics.pendingUdhaarPaise)}</strong>
          </div>
          <div className="rounded-lg bg-surface-low border border-surface-border px-2.5 py-1.5 flex items-center justify-between gap-1">
            <span className="text-ink-subtle truncate">Dead Stock Cash</span>
            <strong className="font-mono text-ink">{formatINR(report.metrics.deadStockCapitalPaise)}</strong>
          </div>
          <div className="rounded-lg bg-surface-low border border-surface-border px-2.5 py-1.5 flex items-center justify-between gap-1">
            <span className="text-ink-subtle truncate">Today Cash Net</span>
            <strong className="font-mono text-emerald-700 dark:text-emerald-300">
              {formatINR(report.metrics.todayCashNetPaise)}
            </strong>
          </div>
        </div>
      )}

      {!collapsed && report.decisions.length === 0 && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          Sab clear hai! Koi unbilled ready order, overdue job, margin leak, ya cash mismatch nahi mila.
        </div>
      )}

      {!collapsed && report.decisions.length > 0 && (
        <div className={`grid grid-cols-1 ${compact ? 'lg:grid-cols-2' : 'lg:grid-cols-2'} gap-2.5`}>
          {report.decisions.map((dec) => (
            <div key={dec.id} className={`rounded-xl border p-3 space-y-2 ${toneClass(dec.severity)}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {dec.severity === 'red' ? (
                      <AlertTriangle className="h-3.5 w-3.5 text-danger shrink-0" />
                    ) : (
                      <TrendingUp className="h-3.5 w-3.5 text-electric-blue shrink-0" />
                    )}
                    <span className="font-bold text-xs text-ink">{dec.title}</span>
                  </div>
                  <p className="text-[11px] text-ink-muted mt-0.5 leading-snug">{dec.summary}</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {dec.batchAction && (
                    <Button
                      type="button"
                      size="sm"
                      variant="emerald"
                      disabled={busyId === `batch-${dec.id}`}
                      onClick={() => executeBatchAction(dec.id, dec.batchAction!)}
                      className="h-6 px-2 text-[10.5px]"
                    >
                      <Zap className="h-3 w-3" />
                      {busyId === `batch-${dec.id}` ? 'Running...' : dec.batchAction.label}
                    </Button>
                  )}
                  <Badge tone={badgeTone(dec.severity)} className="shrink-0">
                    {dec.count}
                  </Badge>
                </div>
              </div>

              <div className="space-y-1.5">
                {dec.items.map((item) => {
                  const needsLink =
                    item.actionType === 'open_link' ||
                    (item.actionType === 'convert_to_bill' && !onConvertOrderId);
                  return (
                    <div
                      key={item.id}
                      className="rounded-lg bg-surface-card border border-surface-border px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-ink truncate">{item.label}</div>
                        <div className="text-[10.5px] text-ink-subtle truncate">{item.detail}</div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {item.amountLabel && (
                          <span className="font-mono font-bold text-ink hidden sm:inline">
                            {item.amountLabel}
                          </span>
                        )}
                        {needsLink && item.href ? (
                          <Link href={item.href}>
                            <Button size="sm" variant="outline" className="h-6 px-2 text-[10.5px]">
                              {item.actionLabel} <ArrowRight className="h-3 w-3" />
                            </Button>
                          </Link>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant={
                              item.actionType === 'convert_to_bill' || item.actionType === 'fix_product_margin'
                                ? 'emerald'
                                : 'outline'
                            }
                            disabled={busyId === item.id}
                            onClick={() => executeItemAction(item)}
                            className="h-6 px-2 text-[10.5px]"
                          >
                            {item.actionType === 'convert_to_bill' && (
                              <ReceiptIndianRupee className="h-3 w-3" />
                            )}
                            {item.actionType === 'whatsapp_reminder' && (
                              <MessageCircle className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                            )}
                            {item.actionType === 'create_auto_po' && <PackageCheck className="h-3 w-3" />}
                            {item.actionType === 'fix_product_margin' && <Zap className="h-3 w-3" />}
                            {busyId === item.id ? 'Updating...' : item.actionLabel}
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
