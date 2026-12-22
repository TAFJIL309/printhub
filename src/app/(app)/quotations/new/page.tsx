'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Ruler, Trash2 } from 'lucide-react';
import { useApp } from '@/components/providers/AppProvider';
import { todayISOIST } from '@/lib/format';
import { Button, Card, Input, Label, NumericInput, PageHeader, Select, Textarea } from '@/components/ui/primitives';

interface ServiceOption {
  id: string;
  name: string;
  pricing_unit: string;
  selling_price_paise: number;
  is_area_based: number | boolean;
  gst_rate?: number;
}

interface ProductOption {
  id: string;
  name: string;
  selling_price_paise: number;
  gst_rate?: number;
}

interface QuoteLine {
  itemType: 'product' | 'service';
  itemId: string | null;
  itemName: string;
  useSqFt: boolean;
  widthFt: number;
  heightFt: number;
  pieces: number;
  qty: number;
  unitPriceRupees: number;
  discountRupees: number;
  taxRate: number;
}

function getLineAreaSqFt(it: QuoteLine): number {
  if (!it.useSqFt) return it.qty;
  if (it.widthFt <= 0 || it.heightFt <= 0) return 0;
  const pcs = it.pieces > 0 ? it.pieces : 1;
  return Number((it.widthFt * it.heightFt * pcs).toFixed(2));
}

function getLineTotal(it: QuoteLine): number {
  return Math.round(getLineAreaSqFt(it) * it.unitPriceRupees * 100) / 100;
}

export default function NewQuotationPage() {
  const router = useRouter();
  const { branches, selectedBranchId, toast } = useApp();
  const [customers, setCustomers] = useState<Array<Record<string, unknown>>>([]);
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [customerId, setCustomerId] = useState('');
  const [validUntil, setValidUntil] = useState(todayISOIST());
  const [discountRupees, setDiscountRupees] = useState(0);
  const [terms, setTerms] = useState('Valid for 15 days. 50% advance required before printing.');
  const [saving, setSaving] = useState(false);
  const [items, setItems] = useState<QuoteLine[]>([
    {
      itemType: 'service',
      itemId: null,
      itemName: 'Flex Banner Printing',
      useSqFt: true,
      widthFt: 0,
      heightFt: 0,
      pieces: 1,
      qty: 0,
      unitPriceRupees: 15,
      discountRupees: 0,
      taxRate: 0,
    },
  ]);

  useEffect(() => {
    Promise.all([
      fetch('/api/customers', { cache: 'no-store' }).then((r) => r.json()),
      fetch('/api/services', { cache: 'no-store' }).then((r) => r.json()),
      fetch('/api/products', { cache: 'no-store' }).then((r) => r.json()),
    ])
      .then(([cD, sD, pD]) => {
        const custList = cD.customers || [];
        setCustomers(custList);
        if (custList[0]) setCustomerId(String(custList[0].id));
        const svcList = (sD.services || []) as ServiceOption[];
        setServices(svcList);
        setProducts((pD.products || []) as ProductOption[]);
        // Sync initial Flex Banner rate from live DB if available
        const flex = svcList.find((s) => s.name.toLowerCase() === 'flex banner printing');
        if (flex) {
          setItems((prev) =>
            prev.map((row, i) =>
              i === 0 && !row.itemId
                ? {
                    ...row,
                    itemId: flex.id,
                    unitPriceRupees: Number(flex.selling_price_paise || 0) / 100,
                  }
                : row
            )
          );
        }
      })
      .catch(() => undefined);
  }, []);

  const updateRow = (idx: number, patch: Partial<QuoteLine>) => {
    setItems((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  };

  const handleCatalogPick = (idx: number, value: string) => {
    if (value === '__custom__') {
      updateRow(idx, { itemId: null, itemName: '', itemType: 'service' });
      return;
    }
    if (value.startsWith('svc:')) {
      const id = value.slice(4);
      const s = services.find((x) => x.id === id);
      if (!s) return;
      const isArea = Boolean(s.is_area_based) || s.pricing_unit === 'sq_ft';
      updateRow(idx, {
        itemType: 'service',
        itemId: s.id,
        itemName: s.name,
        useSqFt: isArea,
        unitPriceRupees: Number(s.selling_price_paise || 0) / 100,
        qty: isArea ? 0 : 1,
        taxRate: 0,
      });
      return;
    }
    if (value.startsWith('prd:')) {
      const id = value.slice(4);
      const p = products.find((x) => x.id === id);
      if (!p) return;
      updateRow(idx, {
        itemType: 'product',
        itemId: p.id,
        itemName: p.name,
        useSqFt: false,
        widthFt: 0,
        heightFt: 0,
        qty: 1,
        unitPriceRupees: Number(p.selling_price_paise || 0) / 100,
        taxRate: 0,
      });
    }
  };

  const subtotal = items.reduce((s, it) => s + getLineTotal(it), 0);
  const total = Math.max(0, subtotal - discountRupees);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const preparedItems = items.map((it) => {
      const effQty = getLineAreaSqFt(it);
      const pcs = it.pieces > 0 ? it.pieces : 1;
      const labelName =
        it.useSqFt && it.widthFt > 0 && it.heightFt > 0
          ? `${it.itemName.trim()} (${it.widthFt}×${it.heightFt} ft${pcs > 1 ? ` × ${pcs} pcs` : ''} = ${effQty} sq.ft)`
          : it.itemName.trim();
      return {
        itemType: it.itemType,
        itemId: it.itemId,
        itemName: labelName,
        widthFt: it.useSqFt && it.widthFt > 0 ? it.widthFt : null,
        heightFt: it.useSqFt && it.heightFt > 0 ? it.heightFt : null,
        qty: effQty,
        unitPriceRupees: it.unitPriceRupees,
        discountRupees: it.discountRupees,
        taxRate: it.taxRate,
      };
    });

    if (preparedItems.some((x) => !x.itemName || x.qty <= 0)) {
      toast({ title: 'Enter item name and valid size (Width × Height) or Qty for every line.', tone: 'warning' });
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/quotations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          branchId: selectedBranchId || branches[0]?.id,
          customerId,
          validUntil,
          discountRupees,
          terms,
          items: preparedItems,
        }),
      });
      const d = await res.json();
      if (!res.ok) return toast({ title: d.error, tone: 'error' });
      toast({ title: `Quotation ${d.quoteNumber} created!`, tone: 'success' });
      router.push(`/quotations/${d.id}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4 max-w-4xl">
      <PageHeader
        title="Create Quotation"
        subtitle="Built-in Sq.ft calculator & live DB service rates — no stock is deducted when saving a quotation"
      />
      <Card className="p-5 sm:p-6">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label>Customer</Label>
              <Select value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                {customers.map((c) => (
                  <option key={String(c.id)} value={String(c.id)}>
                    {String(c.name)}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Valid Until</Label>
              <Input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
            </div>
          </div>

          <div className="space-y-3">
            {items.map((it, idx) => {
              const areaSqFt = getLineAreaSqFt(it);
              const lineTotal = getLineTotal(it);
              const selectValue = it.itemId
                ? `${it.itemType === 'product' ? 'prd' : 'svc'}:${it.itemId}`
                : '__custom__';

              return (
                <div
                  key={idx}
                  className="bg-surface-low p-3.5 rounded-2xl border border-surface-border space-y-3"
                >
                  {/* Top row: DB Catalog Picker + Editable Item Name + Sq.ft Toggle + Remove */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                    <div className="sm:col-span-5">
                      <Label className="text-[10.5px]">Select Service / Product (DB Rates)</Label>
                      <Select
                        className="h-9 text-xs"
                        value={selectValue}
                        onChange={(e) => handleCatalogPick(idx, e.target.value)}
                      >
                        <option value="__custom__">+ Custom Item / Service</option>
                        {services.length > 0 && (
                          <optgroup label="Printing Services (Live DB Rates)">
                            {services.map((s) => (
                              <option key={s.id} value={`svc:${s.id}`}>
                                {s.name} — ₹{Number(s.selling_price_paise || 0) / 100}/{s.pricing_unit.replace('_', ' ')}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {products.length > 0 && (
                          <optgroup label="Retail Products">
                            {products.map((p) => (
                              <option key={p.id} value={`prd:${p.id}`}>
                                {p.name} — ₹{Number(p.selling_price_paise || 0) / 100}
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </Select>
                    </div>
                    <div className="sm:col-span-4">
                      <Label className="text-[10.5px]">Item / Service Name *</Label>
                      <Input
                        className="h-9 text-xs"
                        required
                        placeholder="e.g., Flex Banner Printing"
                        value={it.itemName}
                        onChange={(e) => updateRow(idx, { itemName: e.target.value })}
                      />
                    </div>
                    <div className="sm:col-span-3 flex items-center gap-2 justify-end">
                      <button
                        type="button"
                        onClick={() =>
                          updateRow(idx, {
                            useSqFt: !it.useSqFt,
                            qty: !it.useSqFt ? 0 : it.qty > 0 ? it.qty : 1,
                          })
                        }
                        className={`h-9 px-3 rounded-xl text-xs font-semibold border inline-flex items-center gap-1.5 transition-all flex-1 sm:flex-initial justify-center ${
                          it.useSqFt
                            ? 'bg-cyan-500/15 border-cyan-500/50 text-cyan-700 dark:text-cyan'
                            : 'bg-surface-card border-surface-border text-ink-muted hover:text-ink'
                        }`}
                        title="Toggle Width × Height Square Feet calculator"
                      >
                        <Ruler className="h-3.5 w-3.5" />
                        Sq.ft {it.useSqFt ? 'ON' : 'OFF'}
                      </button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        disabled={items.length === 1}
                        onClick={() => setItems(items.filter((_, i) => i !== idx))}
                        title="Remove line"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-danger" />
                      </Button>
                    </div>
                  </div>

                  {/* Bottom row: Sq.ft Mode (W × H × Pcs × Rate) OR Standard Qty × Rate */}
                  {it.useSqFt ? (
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        <div>
                          <Label className="text-[10.5px]">Width (ft)</Label>
                          <NumericInput
                            className="h-9 text-xs"
                            min={0}
                            placeholder="Width"
                            value={it.widthFt}
                            onValueChange={(v) => updateRow(idx, { widthFt: v })}
                          />
                        </div>
                        <div>
                          <Label className="text-[10.5px]">Height (ft)</Label>
                          <NumericInput
                            className="h-9 text-xs"
                            min={0}
                            placeholder="Height"
                            value={it.heightFt}
                            onValueChange={(v) => updateRow(idx, { heightFt: v })}
                          />
                        </div>
                        <div>
                          <Label className="text-[10.5px]">Pieces (Qty)</Label>
                          <NumericInput
                            className="h-9 text-xs"
                            min={0}
                            allowDecimal={false}
                            placeholder="1"
                            value={it.pieces}
                            onValueChange={(v) => updateRow(idx, { pieces: v })}
                          />
                        </div>
                        <div>
                          <Label className="text-[10.5px]">Rate (₹/sq.ft)</Label>
                          <NumericInput
                            className="h-9 text-xs"
                            min={0}
                            value={it.unitPriceRupees}
                            onValueChange={(v) => updateRow(idx, { unitPriceRupees: v })}
                          />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-cyan-500/10 border border-cyan-500/20 px-3 py-1.5 text-[11.5px] font-mono">
                        <span className="text-ink-muted">
                          {it.widthFt > 0 && it.heightFt > 0 ? (
                            <>
                              {it.widthFt} × {it.heightFt} ft × {it.pieces > 0 ? it.pieces : 1} pcs ={' '}
                              <strong className="text-ink">{areaSqFt} sq.ft</strong> × ₹{it.unitPriceRupees}
                            </>
                          ) : (
                            <>Enter Width &amp; Height — Rate ₹{it.unitPriceRupees}/sq.ft</>
                          )}
                        </span>
                        <strong className="text-electric-blue dark:text-cyan">
                          ₹{lineTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </strong>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 gap-2.5 items-end">
                      <div>
                        <Label className="text-[10.5px]">Qty</Label>
                        <NumericInput
                          className="h-9 text-xs"
                          min={0}
                          placeholder="Qty"
                          value={it.qty}
                          onValueChange={(v) => updateRow(idx, { qty: v })}
                        />
                      </div>
                      <div>
                        <Label className="text-[10.5px]">Rate (₹)</Label>
                        <NumericInput
                          className="h-9 text-xs"
                          min={0}
                          value={it.unitPriceRupees}
                          onValueChange={(v) => updateRow(idx, { unitPriceRupees: v })}
                        />
                      </div>
                      <div>
                        <Label className="text-[10.5px]">Line Total</Label>
                        <div className="h-9 rounded-xl bg-surface-card border border-surface-border px-3 flex items-center justify-end font-mono font-bold text-xs text-electric-blue dark:text-cyan">
                          ₹{lineTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              setItems((prev) => [
                ...prev,
                {
                  itemType: 'service',
                  itemId: null,
                  itemName: '',
                  useSqFt: true,
                  widthFt: 0,
                  heightFt: 0,
                  pieces: 1,
                  qty: 0,
                  unitPriceRupees: 15,
                  discountRupees: 0,
                  taxRate: 0,
                },
              ])
            }
          >
            <Plus className="h-3.5 w-3.5" /> Add Line
          </Button>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-surface-border">
            <div>
              <Label>Overall Discount (₹)</Label>
              <NumericInput min={0} value={discountRupees} onValueChange={setDiscountRupees} />
            </div>
            <div>
              <Label>Estimated Total</Label>
              <div className="h-10 rounded-xl bg-blue-500/10 text-electric-blue dark:text-cyan font-mono font-extrabold text-lg flex items-center justify-center tabular-nums">
                ₹{total.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
            </div>
          </div>

          <div>
            <Label>Terms &amp; Conditions</Label>
            <Textarea rows={2} value={terms} onChange={(e) => setTerms(e.target.value)} />
          </div>
          <Button type="submit" size="lg" className="w-full" disabled={saving}>
            {saving ? 'Saving Quotation...' : 'Save Quotation'}
          </Button>
        </form>
      </Card>
    </div>
  );
}
