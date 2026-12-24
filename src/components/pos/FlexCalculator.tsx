'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Calculator, CheckCircle2, ClipboardList, Plus, Ruler, Save } from 'lucide-react';
import { calculateFlexQuote, formatINR, type DimensionUnit } from '@/lib/format';
import { useApp } from '@/components/providers/AppProvider';
import { PrintQualityPicker } from '@/components/common/PrintQualityPicker';
import { Button, Card, Input, Label, NumericInput, Select } from '@/components/ui/primitives';

export interface FlexAddItem {
  itemType: 'service';
  itemId?: string;
  itemName: string;
  pricingUnit: 'sq_ft';
  widthFt: number;
  heightFt: number;
  areaSqFt: number;
  qty: number;
  unitPriceRupees: number;
  discountRupees: number;
  extraChargesRupees: number;
  taxRate: number;
  metadata: Record<string, unknown>;
}

export interface FlexOrderQuote {
  serviceId?: string | null;
  material: string;
  quality: string;
  widthFt: number;
  heightFt: number;
  totalAreaSqFt: number;
  qty: number;
  ratePerSqFt: number;
  finalAmountRupees: number;
  gstPercent: number;
  dimensionsText: string;
  notesSummary: string;
  customNote: string;
  paymentPlan: 'due' | 'advance' | 'full';
  advanceRupees: number;
  paymentMode: 'cash' | 'upi' | 'bank_transfer';
}

interface MaterialOption {
  id: string | null;
  label: string;
  rate: number;
  gstRate?: number;
}

const FALLBACK_MATERIALS: MaterialOption[] = [
  { id: null, label: 'Frontlit Flex', rate: 12 },
  { id: null, label: 'Flex Banner Printing', rate: 15 },
  { id: null, label: 'Backlit Flex', rate: 32 },
  { id: null, label: 'Vinyl Printing', rate: 35 },
  { id: null, label: 'One Way Vision', rate: 55 },
  { id: null, label: 'Sunboard Printing', rate: 85 },
  { id: null, label: 'Acrylic Board', rate: 240 },
  { id: null, label: 'Glow Sign Board', rate: 310 },
];

export function FlexCalculator({
  onAddToCart,
  onApplyToOrder,
  onQuoteChange,
  onRateSaved,
  compact = false,
  applyLabel = 'Use This Calculation in Print Order',
}: {
  onAddToCart?: (item: FlexAddItem) => void;
  onApplyToOrder?: (quote: FlexOrderQuote) => void;
  onQuoteChange?: (quote: FlexOrderQuote) => void;
  onRateSaved?: () => void;
  compact?: boolean;
  applyLabel?: string;
}) {
  const { toast } = useApp();
  const [materials, setMaterials] = useState<MaterialOption[]>(FALLBACK_MATERIALS);
  const [selectedServiceId, setSelectedServiceId] = useState<string | null>(null);
  const [width, setWidth] = useState(6);
  const [height, setHeight] = useState(4);
  const [unit, setUnit] = useState<DimensionUnit>('ft');
  const [qty, setQty] = useState(2);
  const [material, setMaterial] = useState(FALLBACK_MATERIALS[1].label);
  const [quality, setQuality] = useState('Star');
  const [customNote, setCustomNote] = useState('');
  const [advanceRupees, setAdvanceRupees] = useState(0);
  const [paymentMode, setPaymentMode] = useState<'cash' | 'upi' | 'bank_transfer'>('cash');
  const [rate, setRate] = useState(15);
  const [savingRate, setSavingRate] = useState(false);
  const [designCharges, setDesignCharges] = useState(0);
  const [eyeletCharges, setEyeletCharges] = useState(0);
  const [pastingCharges, setPastingCharges] = useState(0);
  const [installationCharges, setInstallationCharges] = useState(0);
  const [frameCharges, setFrameCharges] = useState(0);
  const [transportCharges, setTransportCharges] = useState(0);
  const [discount, setDiscount] = useState(0);
  const [gstPercent, setGstPercent] = useState(0);
  const [taxInclusive, setTaxInclusive] = useState(false);

  const loadDbRates = useCallback(() => {
    fetch('/api/services', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        const list = (d.services || []) as Array<Record<string, unknown>>;
        const areaRows = list.filter((s) => Boolean(s.is_area_based) || s.pricing_unit === 'sq_ft');
        if (areaRows.length === 0) return;
        const mapped: MaterialOption[] = areaRows.map((s) => ({
          id: String(s.id),
          label: String(s.name),
          rate: Number(s.selling_price_paise || 0) / 100,
          gstRate: Number(s.gst_rate || 0),
        }));
        setMaterials(mapped);
        setSelectedServiceId((prevId) => {
          const found = prevId
            ? mapped.find((m) => m.id === prevId)
            : mapped.find((m) => m.label.toLowerCase().includes('flex banner')) || mapped[0];
          if (found) {
            setMaterial(found.label);
            setRate(found.rate);
            if (found.gstRate !== undefined && !prevId) setGstPercent(found.gstRate);
            return found.id;
          }
          return prevId;
        });
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    loadDbRates();
  }, [loadDbRates]);

  const currentDbOption = useMemo(
    () => materials.find((m) => m.label === material) || null,
    [materials, material]
  );
  const rateChangedFromDb = currentDbOption ? Math.abs(currentDbOption.rate - rate) > 0.001 : false;

  const saveRateToDb = async () => {
    setSavingRate(true);
    try {
      const res = await fetch('/api/services', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: selectedServiceId || undefined,
          name: material,
          materialType: material,
          category: 'Large Format',
          pricingUnit: 'sq_ft',
          sellingPriceRupees: rate,
          gstRate: gstPercent,
          isAreaBased: true,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        toast({ title: d.error || 'Failed to update rate', tone: 'error' });
        return;
      }
      setSelectedServiceId(d.id);
      toast({
        title: `Rate updated in DB: ₹${rate}/sq.ft`,
        description: `Old rate replaced for "${d.name}". All screens now use ₹${rate}/sq.ft.`,
        tone: 'success',
      });
      loadDbRates();
      onRateSaved?.();
    } catch {
      toast({ title: 'Network error while saving rate.', tone: 'error' });
    } finally {
      setSavingRate(false);
    }
  };

  const calc = useMemo(
    () =>
      calculateFlexQuote({
        width,
        height,
        unit,
        qty: Math.max(1, qty),
        ratePerSqFtRupees: rate,
        designChargesRupees: designCharges,
        eyeletChargesRupees: eyeletCharges,
        pastingChargesRupees: pastingCharges,
        installationChargesRupees: installationCharges,
        frameChargesRupees: frameCharges,
        transportChargesRupees: transportCharges,
        discountRupees: discount,
        gstPercent,
        taxInclusive,
      }),
    [width, height, unit, qty, rate, designCharges, eyeletCharges, pastingCharges, installationCharges, frameCharges, transportCharges, discount, gstPercent, taxInclusive]
  );

  const previewRatio = useMemo(() => {
    const w = Math.max(0.1, calc.widthFt);
    const h = Math.max(0.1, calc.heightFt);
    const scale = Math.min(220 / w, 130 / h);
    return { pw: Math.max(44, Math.round(w * scale)), ph: Math.max(36, Math.round(h * scale)) };
  }, [calc.widthFt, calc.heightFt]);

  const orderQuote = useMemo<FlexOrderQuote>(() => {
    const extras: string[] = [];
    if (designCharges > 0) extras.push(`Design ₹${designCharges}`);
    if (eyeletCharges > 0) extras.push(`Eyelets ₹${eyeletCharges}`);
    if (pastingCharges > 0) extras.push(`Pasting ₹${pastingCharges}`);
    if (installationCharges > 0) extras.push(`Install ₹${installationCharges}`);
    if (frameCharges > 0) extras.push(`Frame ₹${frameCharges}`);
    if (transportCharges > 0) extras.push(`Transport ₹${transportCharges}`);
    if (discount > 0) extras.push(`Disc -₹${discount}`);
    if (gstPercent > 0) extras.push(`GST ${gstPercent}%${taxInclusive ? ' incl' : ''}`);
    const wStr = Number(calc.widthFt.toFixed(2));
    const hStr = Number(calc.heightFt.toFixed(2));
    const aStr = Number(calc.totalAreaSqFt.toFixed(2));
    const finalRupees = Number((calc.finalAmountPaise / 100).toFixed(2));
    const safeAdvance = Math.min(finalRupees, Math.max(0, advanceRupees));
    const derivedPlan: 'due' | 'advance' | 'full' =
      safeAdvance <= 0 ? 'due' : safeAdvance >= finalRupees ? 'full' : 'advance';
    const noteClean = customNote.trim();
    return {
      serviceId: selectedServiceId,
      material,
      quality,
      widthFt: wStr,
      heightFt: hStr,
      totalAreaSqFt: aStr,
      qty: Math.max(1, qty),
      ratePerSqFt: rate,
      finalAmountRupees: finalRupees,
      gstPercent,
      dimensionsText: `${wStr} × ${hStr} ft (${aStr} sq.ft)`,
      notesSummary: `Quality: ${quality} · ₹${rate}/sq.ft${extras.length ? ` · ${extras.join(', ')}` : ''}${noteClean ? ` · Note: ${noteClean}` : ''}`,
      customNote: noteClean,
      paymentPlan: derivedPlan,
      advanceRupees: safeAdvance,
      paymentMode,
    };
  }, [
    selectedServiceId,
    calc.widthFt,
    calc.heightFt,
    calc.totalAreaSqFt,
    calc.finalAmountPaise,
    material,
    quality,
    customNote,
    advanceRupees,
    paymentMode,
    qty,
    rate,
    designCharges,
    eyeletCharges,
    pastingCharges,
    installationCharges,
    frameCharges,
    transportCharges,
    discount,
    gstPercent,
    taxInclusive,
  ]);

  useEffect(() => {
    onQuoteChange?.(orderQuote);
  }, [orderQuote, onQuoteChange]);

  const handleAdd = () => {
    if (!onAddToCart) return;
    const cleanNote = customNote.trim();
    onAddToCart({
      itemType: 'service',
      itemId: selectedServiceId || undefined,
      itemName: `${material} · ${quality} (${calc.widthFt}×${calc.heightFt} ft × ${Math.max(1, qty)})${cleanNote ? ` — ${cleanNote}` : ''}`,
      pricingUnit: 'sq_ft',
      widthFt: calc.widthFt,
      heightFt: calc.heightFt,
      areaSqFt: calc.totalAreaSqFt,
      qty: Math.max(1, qty),
      unitPriceRupees: rate,
      discountRupees: discount,
      extraChargesRupees: designCharges + eyeletCharges + pastingCharges + installationCharges + frameCharges + transportCharges,
      taxRate: gstPercent,
      metadata: { material, quality, note: cleanNote, width, height, unit, designCharges, eyeletCharges, pastingCharges, installationCharges, frameCharges, transportCharges },
    });
  };

  return (
    <div className={compact ? 'space-y-4' : 'grid grid-cols-1 xl:grid-cols-12 gap-5'}>
      {/* Inputs */}
      <Card className={compact ? 'p-4' : 'p-5 xl:col-span-7'}>
        <div className="flex items-center gap-2 mb-4">
          <div className="h-9 w-9 rounded-xl bg-cyan-500/15 dark:bg-cyan-500/20 text-cyan dark:text-cyan-300 flex items-center justify-center">
            <Ruler className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-display font-bold text-base text-ink">Flex &amp; Banner Area Calculator</h3>
            <p className="text-xs text-ink-subtle">Live DB rates — change once &amp; click Save Rate to replace old DB rate</p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <Label>Width</Label>
            <NumericInput value={width} onValueChange={setWidth} min={0} placeholder="Width" />
          </div>
          <div>
            <Label>Height</Label>
            <NumericInput value={height} onValueChange={setHeight} min={0} placeholder="Height" />
          </div>
          <div>
            <Label>Unit</Label>
            <Select value={unit} onChange={(e) => setUnit(e.target.value as DimensionUnit)}>
              <option value="ft">Feet (ft)</option>
              <option value="in">Inches (in)</option>
              <option value="cm">Centimeters (cm)</option>
              <option value="m">Meters (m)</option>
            </Select>
          </div>
          <div>
            <Label>Quantity</Label>
            <NumericInput value={qty} onValueChange={(v) => setQty(v < 1 ? 1 : Math.round(v))} min={1} allowDecimal={false} placeholder="1" />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 mt-3 items-end">
          <div className="sm:col-span-6">
            <Label>Material / Service (Synced from DB)</Label>
            <Select
              value={material}
              onChange={(e) => {
                const m = materials.find((x) => x.label === e.target.value);
                setMaterial(e.target.value);
                if (m) {
                  setSelectedServiceId(m.id);
                  setRate(m.rate);
                  if (m.gstRate !== undefined) setGstPercent(m.gstRate);
                }
              }}
            >
              {materials.map((m) => (
                <option key={m.label} value={m.label}>
                  {m.label} (₹{m.rate}/sq.ft)
                </option>
              ))}
            </Select>
          </div>
          <div className="sm:col-span-3">
            <Label>Rate (₹ / sq.ft)</Label>
            <NumericInput value={rate} onValueChange={setRate} min={0} placeholder="Rate" />
          </div>
          <div className="sm:col-span-3">
            <Button
              type="button"
              size="md"
              variant={rateChangedFromDb ? 'emerald' : 'outline'}
              disabled={savingRate}
              onClick={saveRateToDb}
              className="w-full h-10 text-xs whitespace-nowrap"
              title="Replaces the old rate in database with this new rate"
            >
              <Save className="h-3.5 w-3.5" /> {savingRate ? 'Saving...' : 'Save Rate'}
            </Button>
          </div>
        </div>

        {rateChangedFromDb && (
          <div className="mt-2 text-[11px] text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-3 py-1.5 flex items-center justify-between gap-2">
            <span>
              Rate changed: <strong>₹{currentDbOption?.rate}</strong> → <strong>₹{rate}</strong>/sq.ft. Click <strong>Save Rate</strong> to replace old DB rate permanently.
            </span>
          </div>
        )}

        <div className="space-y-3 mt-3 pt-3 border-t border-surface-border">
          <PrintQualityPicker
            value={quality}
            onChange={setQuality}
            label="Print Quality (Star / Semi / Medium / Low / Customize)"
          />

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-6">
              <Label>Custom Note / Instructions (Optional)</Label>
              <Input
                value={customNote}
                onChange={(e) => setCustomNote(e.target.value)}
                placeholder="e.g. Ring/Eyelets, pasting side, glossy finish..."
              />
            </div>
            <div className="sm:col-span-4">
              <Label>GST %</Label>
              <Select value={gstPercent} onChange={(e) => setGstPercent(Number(e.target.value))}>
                <option value={0}>No GST (0%)</option>
                <option value={5}>5%</option>
                <option value={12}>12%</option>
                <option value={18}>18%</option>
                <option value={28}>28%</option>
              </Select>
            </div>
            <div className="sm:col-span-2 flex items-end pb-2.5">
              <label className="flex items-center gap-1.5 text-xs font-medium text-ink-muted cursor-pointer">
                <input
                  type="checkbox"
                  checked={taxInclusive}
                  onChange={(e) => setTaxInclusive(e.target.checked)}
                  className="rounded border-surface-border accent-electric-blue"
                />
                Incl.
              </label>
            </div>
          </div>
        </div>

        <div className="mt-4 pt-4 border-t border-surface-border">
          <div className="text-xs font-bold uppercase tracking-wider text-ink-subtle mb-2.5">Additional Charges &amp; Discount (₹)</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div><Label>Design</Label><NumericInput value={designCharges} onValueChange={setDesignCharges} min={0} /></div>
            <div><Label>Eyelets</Label><NumericInput value={eyeletCharges} onValueChange={setEyeletCharges} min={0} /></div>
            <div><Label>Pasting</Label><NumericInput value={pastingCharges} onValueChange={setPastingCharges} min={0} /></div>
            <div><Label>Installation</Label><NumericInput value={installationCharges} onValueChange={setInstallationCharges} min={0} /></div>
            <div><Label>Frame</Label><NumericInput value={frameCharges} onValueChange={setFrameCharges} min={0} /></div>
            <div><Label>Transport</Label><NumericInput value={transportCharges} onValueChange={setTransportCharges} min={0} /></div>
            <div className="col-span-2"><Label>Discount (₹)</Label><NumericInput value={discount} onValueChange={setDiscount} min={0} /></div>
          </div>
        </div>
      </Card>

      {/* Live Visual Size Preview + Breakdown */}
      <Card className={compact ? 'p-4' : 'p-5 xl:col-span-5 flex flex-col justify-between'}>
        <div>
          <div className="flex items-center justify-between mb-3">
            <h4 className="font-display font-bold text-sm text-ink flex items-center gap-1.5">
              <Calculator className="h-4 w-4 text-electric-blue" /> Live Size Preview
            </h4>
            <span className="font-mono text-xs font-semibold text-electric-blue bg-blue-500/10 px-2.5 py-1 rounded-full">
              {calc.totalAreaSqFt.toFixed(2)} sq.ft total
            </span>
          </div>

          <div className="h-40 rounded-2xl bg-surface-low border border-dashed border-surface-border flex items-center justify-center relative overflow-hidden mb-4">
            <div
              className="absolute inset-0 opacity-30"
              style={{
                backgroundImage: 'linear-gradient(to right, rgba(37,99,235,0.15) 1px, transparent 1px), linear-gradient(to bottom, rgba(37,99,235,0.15) 1px, transparent 1px)',
                backgroundSize: '18px 18px',
              }}
            />
            <div
              className="relative rounded-md border-2 border-electric-blue bg-gradient-to-br from-cyan/20 via-white/80 to-magenta/15 dark:from-cyan/25 dark:via-slate-800/80 dark:to-magenta/25 shadow-md flex flex-col items-center justify-center transition-all duration-200"
              style={{ width: previewRatio.pw, height: previewRatio.ph }}
            >
              <span className="absolute top-1 left-1 h-2 w-2 rounded-full bg-slate-700 dark:bg-amber-300" />
              <span className="absolute top-1 right-1 h-2 w-2 rounded-full bg-slate-700 dark:bg-amber-300" />
              <span className="absolute bottom-1 left-1 h-2 w-2 rounded-full bg-slate-700 dark:bg-amber-300" />
              <span className="absolute bottom-1 right-1 h-2 w-2 rounded-full bg-slate-700 dark:bg-amber-300" />

              <span className="font-mono text-[11px] font-bold text-deep-navy dark:text-white">
                {calc.widthFt.toFixed(2)} × {calc.heightFt.toFixed(2)} ft
              </span>
              <span className="text-[10px] font-semibold text-electric-blue dark:text-cyan">
                Qty: {Math.max(1, qty)}
              </span>
            </div>
          </div>

          <div className="space-y-1.5 text-sm tabular-nums">
            <div className="flex justify-between text-ink-muted">
              <span>Single Area ({calc.widthFt.toFixed(2)} × {calc.heightFt.toFixed(2)} ft)</span>
              <span className="font-mono font-medium">{calc.singleAreaSqFt.toFixed(2)} sq.ft</span>
            </div>
            <div className="flex justify-between text-ink-muted">
              <span>Total Area (× {Math.max(1, qty)} pcs)</span>
              <span className="font-mono font-semibold text-ink">{calc.totalAreaSqFt.toFixed(2)} sq.ft</span>
            </div>
            <div className="flex justify-between text-ink-muted">
              <span>Printing ({calc.totalAreaSqFt.toFixed(2)} × ₹{rate})</span>
              <span className="font-semibold text-ink">{formatINR(calc.printingAmountPaise, true)}</span>
            </div>
            <div className="flex justify-between text-ink-muted">
              <span>Additional Charges</span>
              <span>+ {formatINR(calc.additionalChargesPaise, true)}</span>
            </div>
            {calc.discountPaise > 0 && (
              <div className="flex justify-between text-emerald-green">
                <span>Discount</span>
                <span>- {formatINR(calc.discountPaise, true)}</span>
              </div>
            )}
            <div className="flex justify-between text-ink-muted pt-1 border-t border-surface-border">
              <span>Before Tax</span>
              <span className="font-semibold text-ink">{formatINR(calc.beforeTaxPaise, true)}</span>
            </div>
            {calc.taxPaise > 0 && (
              <div className="flex justify-between text-ink-muted">
                <span>GST {gstPercent}% (CGST + SGST)</span>
                <span>{formatINR(calc.taxPaise, true)}</span>
              </div>
            )}
            <div className="flex justify-between items-center pt-3 mt-2 border-t-2 border-surface-border">
              <span className="font-display font-bold text-base text-ink">Final Amount</span>
              <span className="font-display font-extrabold text-2xl text-electric-blue dark:text-cyan">
                {formatINR(calc.finalAmountPaise, true)}
              </span>
            </div>
          </div>
        </div>

        <div className="mt-4 space-y-2">
          {onAddToCart && (
            <Button size="lg" className="w-full" onClick={handleAdd}>
              <Plus className="h-4 w-4" /> Add Calculated Flex Job to Bill
            </Button>
          )}
          {onApplyToOrder && (
            <div className="rounded-xl bg-surface-low border border-surface-border p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10.5px] font-bold uppercase tracking-wider text-ink-subtle">Payment Details</span>
                <div className="inline-flex rounded-full bg-surface-card border border-surface-border p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (orderQuote.advanceRupees >= orderQuote.finalAmountRupees && orderQuote.finalAmountRupees > 0) {
                        setAdvanceRupees(0);
                      }
                    }}
                    className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-bold transition-colors ${
                      orderQuote.advanceRupees < orderQuote.finalAmountRupees || orderQuote.finalAmountRupees === 0
                        ? 'bg-electric-blue text-white shadow-sm'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    Advance
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdvanceRupees(orderQuote.finalAmountRupees)}
                    className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-bold transition-colors ${
                      orderQuote.finalAmountRupees > 0 && orderQuote.advanceRupees >= orderQuote.finalAmountRupees
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    Full Payment
                  </button>
                </div>
              </div>
              <div>
                <Label className="text-[10.5px]">Total (₹)</Label>
                <div className="h-9 px-3 rounded-[12px] bg-surface-card border border-surface-border flex items-center font-mono text-sm font-bold text-ink">
                  ₹{orderQuote.finalAmountRupees.toFixed(2)}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label className="text-[10.5px]">
                    {orderQuote.finalAmountRupees > 0 && orderQuote.advanceRupees >= orderQuote.finalAmountRupees ? 'Full Paid (₹)' : 'Advance (₹)'}
                  </Label>
                  <NumericInput
                    value={advanceRupees}
                    min={0}
                    max={orderQuote.finalAmountRupees}
                    onValueChange={(v) => setAdvanceRupees(Math.min(orderQuote.finalAmountRupees, Math.max(0, v)))}
                    className={`h-9 text-xs font-bold ${
                      orderQuote.finalAmountRupees > 0 && orderQuote.advanceRupees >= orderQuote.finalAmountRupees
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : 'text-electric-blue'
                    }`}
                    placeholder="0"
                  />
                </div>
                <div>
                  <Label className="text-[10.5px]">Payment Mode</Label>
                  <Select
                    value={paymentMode}
                    onChange={(e) => setPaymentMode(e.target.value as 'cash' | 'upi' | 'bank_transfer')}
                    className="h-9 text-xs"
                  >
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                    <option value="bank_transfer">Bank</option>
                  </Select>
                </div>
              </div>
              <div className="flex items-center justify-between text-[11px] pt-1 border-t border-surface-border">
                <span className="text-ink-subtle">
                  {orderQuote.finalAmountRupees > 0 && orderQuote.advanceRupees >= orderQuote.finalAmountRupees ? 'Full Paid' : 'Advance'}:{' '}
                  <strong className="font-mono text-emerald-700 dark:text-emerald-300">₹{orderQuote.advanceRupees.toFixed(2)}</strong>
                  {orderQuote.advanceRupees > 0 && (
                    <span className="ml-1">({paymentMode === 'bank_transfer' ? 'BANK' : paymentMode.toUpperCase()})</span>
                  )}
                </span>
                <span className="text-ink-subtle">
                  Balance Due:{' '}
                  <strong className={`font-mono ${Math.max(0, orderQuote.finalAmountRupees - orderQuote.advanceRupees) > 0 ? 'text-danger' : 'text-emerald-green'}`}>
                    ₹{Math.max(0, orderQuote.finalAmountRupees - orderQuote.advanceRupees).toFixed(2)}
                    {orderQuote.finalAmountRupees > 0 && orderQuote.advanceRupees >= orderQuote.finalAmountRupees ? ' (Paid)' : ''}
                  </strong>
                </span>
              </div>
            </div>
          )}
          {onApplyToOrder && (
            <Button
              size="lg"
              className="w-full bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-white border-0 shadow-sm"
              onClick={() => onApplyToOrder(orderQuote)}
            >
              <ClipboardList className="h-4 w-4" /> {applyLabel}
            </Button>
          )}
          {!onAddToCart && !onApplyToOrder && (
            <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 rounded-xl px-3 py-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              Formula: Area (ft²) × Qty × Rate + Charges − Discount + Tax
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
