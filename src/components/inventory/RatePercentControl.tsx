'use client';

import React, { useEffect, useState } from 'react';
import { Percent } from 'lucide-react';
import { computeMarginPercent } from '@/lib/price-markup';
import { Button } from '@/components/ui/primitives';

export const PRESET_MARGIN_PERCENTS = [5, 10, 20] as const;

export function RowPercentCell({
  costPrice,
  sellingPrice,
  useCostBase = true,
  onSelectPercent,
  presets = PRESET_MARGIN_PERCENTS,
}: {
  costPrice: number;
  sellingPrice: number;
  useCostBase?: boolean;
  onSelectPercent: (pct: number) => void;
  presets?: readonly number[];
}) {
  const hasCost = useCostBase && costPrice > 0;
  const livePct = hasCost ? computeMarginPercent(costPrice, sellingPrice) : null;
  const [draft, setDraft] = useState(livePct !== null ? String(livePct) : '');

  useEffect(() => {
    if (livePct !== null) setDraft(String(livePct));
  }, [livePct]);

  return (
    <div className="flex flex-col items-center gap-1 min-w-[126px]">
      <div className="inline-flex items-center gap-0.5 rounded-lg border border-surface-border bg-surface-low p-0.5">
        {presets.map((p) => {
          const active = livePct !== null && Math.abs(livePct - p) < 0.15;
          return (
            <button
              key={p}
              type="button"
              onClick={() => {
                setDraft(String(p));
                onSelectPercent(p);
              }}
              className={`px-1.5 py-0.5 rounded-md text-[10.5px] font-mono font-bold transition-colors ${
                active
                  ? 'bg-electric-blue text-white shadow-sm'
                  : 'text-ink-muted hover:text-ink hover:bg-surface-high'
              }`}
              title={
                hasCost
                  ? `Set Selling = Purchase + ${p}%`
                  : `Adjust Selling by +${p}%`
              }
            >
              {p}%
            </button>
          );
        })}
      </div>
      <div className="flex items-center gap-0.5">
        <input
          type="number"
          step="any"
          value={draft}
          onChange={(e) => {
            const raw = e.target.value;
            setDraft(raw);
            if (raw.trim() === '' || raw === '-' || raw === '.') return;
            const parsed = Number(raw);
            if (Number.isFinite(parsed) && hasCost) {
              onSelectPercent(parsed);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !hasCost) {
              e.preventDefault();
              const parsed = Number(draft);
              if (Number.isFinite(parsed)) onSelectPercent(parsed);
            }
          }}
          placeholder={hasCost ? 'Margin' : '+/- %'}
          className="w-12 h-6 px-1 text-center font-mono text-[10.5px] rounded border border-surface-border bg-surface-card text-ink focus:outline-none focus:ring-1 focus:ring-electric-blue"
          aria-label="Custom rate percentage"
        />
        <span className="text-[10px] font-mono text-ink-subtle">%</span>
        {!hasCost && (
          <button
            type="button"
            onClick={() => {
              const parsed = Number(draft);
              if (Number.isFinite(parsed)) onSelectPercent(parsed);
            }}
            className="px-1.5 h-6 rounded bg-electric-blue/15 text-electric-blue font-bold text-[10px] hover:bg-electric-blue/25"
            title="Apply custom % change to Selling Price"
          >
            Go
          </button>
        )}
      </div>
    </div>
  );
}

export function BulkPercentRateBar({
  targetLabel,
  mode,
  onModeChange,
  canUseCostMode = true,
  syncMrp,
  onSyncMrpChange,
  onApplyPercent,
}: {
  targetLabel: string;
  mode: 'cost_markup' | 'selling_delta';
  onModeChange: (m: 'cost_markup' | 'selling_delta') => void;
  canUseCostMode?: boolean;
  syncMrp: boolean;
  onSyncMrpChange: (v: boolean) => void;
  onApplyPercent: (pct: number) => void;
}) {
  const [customPct, setCustomPct] = useState('');

  return (
    <div className="rounded-xl bg-surface-low border border-surface-border p-3 flex flex-wrap items-center justify-between gap-2.5 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-bold text-ink flex items-center gap-1.5">
          <Percent className="h-3.5 w-3.5 text-electric-blue" />
          Bulk % Rate Editor ({targetLabel})
        </span>

        {canUseCostMode && (
          <div className="inline-flex rounded-lg border border-surface-border bg-surface-card p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => onModeChange('cost_markup')}
              className={`px-2 py-0.5 rounded-md font-semibold transition-colors ${
                mode === 'cost_markup'
                  ? 'bg-electric-blue text-white'
                  : 'text-ink-subtle hover:text-ink'
              }`}
            >
              Purchase + %
            </button>
            <button
              type="button"
              onClick={() => onModeChange('selling_delta')}
              className={`px-2 py-0.5 rounded-md font-semibold transition-colors ${
                mode === 'selling_delta'
                  ? 'bg-electric-blue text-white'
                  : 'text-ink-subtle hover:text-ink'
              }`}
            >
              Selling +/- %
            </button>
          </div>
        )}

        <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px] font-medium text-ink-muted">
          <input
            type="checkbox"
            checked={syncMrp}
            onChange={(e) => onSyncMrpChange(e.target.checked)}
            className="accent-electric-blue"
          />
          Sync MRP
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {PRESET_MARGIN_PERCENTS.map((pct) => (
          <Button
            key={pct}
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onApplyPercent(pct)}
            className="h-7 px-2.5 font-mono font-bold text-xs border-electric-blue/35 text-electric-blue hover:bg-electric-blue/10"
          >
            +{pct}%
          </Button>
        ))}
        {mode === 'selling_delta' &&
          [-5, -10].map((pct) => (
            <Button
              key={pct}
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onApplyPercent(pct)}
              className="h-7 px-2 font-mono font-bold text-xs text-amber-700 dark:text-amber-300"
            >
              {pct}%
            </Button>
          ))}

        <div className="inline-flex items-center gap-1 ml-1">
          <input
            type="number"
            step="any"
            value={customPct}
            onChange={(e) => setCustomPct(e.target.value)}
            placeholder="Custom %"
            className="w-20 h-7 px-2 rounded-lg border border-surface-border bg-surface-card text-xs font-mono text-ink focus:outline-none focus:ring-1 focus:ring-electric-blue"
            aria-label="Custom percentage rate"
          />
          <Button
            type="button"
            size="sm"
            onClick={() => {
              const val = Number(customPct);
              if (!Number.isFinite(val) || customPct.trim() === '') return;
              onApplyPercent(val);
            }}
            className="h-7 px-2.5 text-xs"
          >
            Apply %
          </Button>
        </div>
      </div>
    </div>
  );
}
