'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  MessageCircle,
  ReceiptIndianRupee,
  RefreshCw,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import type { AutopilotActionItem, AutopilotDecision, AutopilotReport } from '@/lib/autopilot';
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
  const { toast } = useApp();
  const [report, setReport] = useState<AutopilotReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [collapsed, setCollapsed] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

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
  };

  if (loading && !report) {
    return (
      <Card className="p-3.5 border-electric-blue/25 bg-surface-card">
        <div className="flex items-center gap-2 text-xs text-ink-subtle">
          <Sparkles className="h-4 w-4 text-electric-blue animate-pulse" />
          Analyzing shop orders, Khata dues &amp; margins...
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

        <div className="flex items-center gap-1.5 shrink-0">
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

      {!collapsed && report.decisions.length === 0 && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          Sab clear hai! Koi unbilled ready order, overdue job, ya low-margin alert nahi mila.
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
                <Badge tone={badgeTone(dec.severity)} className="shrink-0">
                  {dec.count}
                </Badge>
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
                            variant={item.actionType === 'convert_to_bill' ? 'emerald' : 'outline'}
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
