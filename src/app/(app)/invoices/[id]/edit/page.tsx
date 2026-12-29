'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Plus, Save, Split, Trash2 } from 'lucide-react';
import { useApp } from '@/components/providers/AppProvider';
import { formatINR, toPaise } from '@/lib/format';
import {
  Badge,
  Button,
  Card,
  Input,
  Label,
  NumericInput,
  PageHeader,
  Select,
  Textarea,
} from '@/components/ui/primitives';

interface EditInvoiceItem {
  itemType: 'product' | 'service';
  itemId?: string | null;
  itemName: string;
  hsnSac?: string | null;
  pricingUnit?: string | null;
  widthFt: number;
  heightFt: number;
  qty: number;
  unitPriceRupees: number;
  discountRupees: number;
  taxRate: number;
  extraChargesRupees: number;
}

const PAYMENT_MODES = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI / QR' },
  { value: 'bank_transfer', label: 'Bank Transfer' },
  { value: 'debit_card', label: 'Debit/Credit Card' },
  { value: 'cheque', label: 'Cheque' },
] as const;

export default function EditInvoicePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { toast } = useApp();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);

  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [saleStatus, setSaleStatus] = useState('completed');
  const [customerId, setCustomerId] = useState('');
  const [saleDate, setSaleDate] = useState('');
  const [isGstInvoice, setIsGstInvoice] = useState(false);
  const [taxInclusive, setTaxInclusive] = useState(false);
  const [applyRoundOff, setApplyRoundOff] = useState(true);
  const [overallDiscountRupees, setOverallDiscountRupees] = useState(0);
  const [designChargeRupees, setDesignChargeRupees] = useState(0);
  const [deliveryChargeRupees, setDeliveryChargeRupees] = useState(0);
  const [installationChargeRupees, setInstallationChargeRupees] = useState(0);
  const [additionalChargesRupees, setAdditionalChargesRupees] = useState(0);
  const [notes, setNotes] = useState('');
  const [advanceAdjustedPaise, setAdvanceAdjustedPaise] = useState(0);

  const [pay1Mode, setPay1Mode] = useState('cash');
  const [pay1Rupees, setPay1Rupees] = useState(0);
  const [splitPayOn, setSplitPayOn] = useState(false);
  const [pay2Mode, setPay2Mode] = useState('upi');
  const [pay2Rupees, setPay2Rupees] = useState(0);

  const [items, setItems] = useState<EditInvoiceItem[]>([]);
  const [customers, setCustomers] = useState<Array<Record<string, unknown>>>([]);
  const [services, setServices] = useState<Array<Record<string, unknown>>>([]);
  const [products, setProducts] = useState<Array<Record<string, unknown>>>([]);
  const [pickServiceId, setPickServiceId] = useState('');
  const [pickProductId, setPickProductId] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError('');

    Promise.all([
      fetch(`/api/invoices/${encodeURIComponent(params.id)}`, { cache: 'no-store' }).then((r) => r.json()),
      fetch('/api/customers', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : { customers: [] })),
      fetch('/api/services', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : { services: [] })),
      fetch('/api/products', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : { products: [] })),
    ])
      .then(([invData, custData, svcData, prodData]) => {
        if (!active) return;
        if (!invData?.sale) {
          setLoadError(String(invData?.error || 'Invoice not found'));
          return;
        }
        const sale = invData.sale as Record<string, unknown>;
        const rawItems = (invData.items || []) as Array<Record<string, unknown>>;
        const rawPays = (invData.payments || []) as Array<Record<string, unknown>>;

        setCustomers(custData?.customers || []);
        setServices(svcData?.services || []);
        setProducts(prodData?.products || []);
        if (svcData?.services?.[0]) setPickServiceId(String(svcData.services[0].id));
        if (prodData?.products?.[0]) setPickProductId(String(prodData.products[0].id));

        setInvoiceNumber(String(sale.invoice_number || ''));
        setSaleStatus(String(sale.status || 'completed'));
        setCustomerId(String(sale.customer_id || ''));
        setSaleDate(String(sale.sale_date || '').slice(0, 10));
        setIsGstInvoice(Boolean(sale.is_gst_invoice));
        setTaxInclusive(Boolean(sale.tax_inclusive));
        setApplyRoundOff(true);
        setOverallDiscountRupees(Number(sale.overall_discount_paise || 0) / 100);
        setDesignChargeRupees(Number(sale.design_charge_paise || 0) / 100);
        setDeliveryChargeRupees(Number(sale.delivery_charge_paise || 0) / 100);
        setInstallationChargeRupees(Number(sale.installation_charge_paise || 0) / 100);

        const itemExtrasSumPaise = rawItems.reduce((s, it) => s + Number(it.extra_charges_paise || 0), 0);
        const headerAddPaise = Math.max(0, Number(sale.additional_charges_paise || 0) - itemExtrasSumPaise);
        setAdditionalChargesRupees(headerAddPaise / 100);
        setNotes(String(sale.notes || ''));

        const advAdj = Math.max(0, Number(invData.advanceAdjustedPaise || 0));
        setAdvanceAdjustedPaise(advAdj);

        if (rawPays.length > 0) {
          setPay1Mode(String(rawPays[0].method || 'cash'));
          setPay1Rupees(Number(rawPays[0].amount_paise || 0) / 100);
          if (rawPays.length > 1) {
            setSplitPayOn(true);
            setPay2Mode(String(rawPays[1].method || 'upi'));
            const restPaise = rawPays.slice(1).reduce((s, p) => s + Number(p.amount_paise || 0), 0);
            setPay2Rupees(restPaise / 100);
          }
        } else {
          const directPaidFallback = Math.max(0, Number(sale.paid_paise || 0) - advAdj);
          setPay1Mode('cash');
          setPay1Rupees(directPaidFallback / 100);
        }

        setItems(
          rawItems.map((it) => ({
            itemType: it.item_type === 'product' ? 'product' : 'service',
            itemId: it.item_id ? String(it.item_id) : null,
            itemName: String(it.item_name || ''),
            hsnSac: it.hsn_sac ? String(it.hsn_sac) : null,
            pricingUnit: it.pricing_unit ? String(it.pricing_unit) : null,
            widthFt: Number(it.width_ft || 0),
            heightFt: Number(it.height_ft || 0),
            qty: Math.max(1, Number(it.qty || 1)),
            unitPriceRupees: Number(it.unit_price_paise || 0) / 100,
            discountRupees: Number(it.discount_paise || 0) / 100,
            taxRate: Number(it.tax_rate || 0),
            extraChargesRupees: Number(it.extra_charges_paise || 0) / 100,
          }))
        );
      })
      .catch(() => {
        if (active) setLoadError('Unable to load invoice for editing.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [params.id]);

  const computeAreaSqFt = (it: EditInvoiceItem) =>
    it.widthFt > 0 && it.heightFt > 0 ? Math.round(it.widthFt * it.heightFt * it.qty * 100) / 100 : 0;

  const totals = useMemo(() => {
    let subtotalPaise = 0;
    let itemDiscountPaise = 0;
    let extraOnItemsPaise = 0;
    let totalTaxPaise = 0;

    for (const it of items) {
      const area = computeAreaSqFt(it);
      const effQty = area > 0 ? area : it.qty;
      const lineGross = Math.round(effQty * toPaise(it.unitPriceRupees));
      const disc = Math.min(lineGross, toPaise(it.discountRupees));
      const extra = toPaise(it.extraChargesRupees);
      const net = lineGross - disc + extra;
      const rate = isGstInvoice ? Math.max(0, Number(it.taxRate || 0)) : 0;
      const tax =
        rate > 0
          ? taxInclusive
            ? net - Math.round(net / (1 + rate / 100))
            : Math.round((net * rate) / 100)
          : 0;
      subtotalPaise += lineGross;
      itemDiscountPaise += disc;
      extraOnItemsPaise += extra;
      totalTaxPaise += tax;
    }

    const billAddPaise =
      toPaise(deliveryChargeRupees) +
      toPaise(designChargeRupees) +
      toPaise(installationChargeRupees) +
      toPaise(additionalChargesRupees) +
      extraOnItemsPaise;
    const baseBeforeOverall = subtotalPaise - itemDiscountPaise + billAddPaise;
    const overallDiscPaise = Math.min(baseBeforeOverall, toPaise(overallDiscountRupees));
    const netBeforeTax = Math.max(0, baseBeforeOverall - overallDiscPaise);
    const unrounded = taxInclusive ? netBeforeTax : netBeforeTax + totalTaxPaise;
    const grandTotalPaise = applyRoundOff ? Math.round(unrounded / 100) * 100 : unrounded;
    const roundOffPaise = grandTotalPaise - unrounded;

    const maxDirect = Math.max(0, grandTotalPaise - advanceAdjustedPaise);
    const directPaidPaise = Math.min(
      maxDirect,
      toPaise(pay1Rupees) + (splitPayOn ? toPaise(pay2Rupees) : 0)
    );
    const totalPaidPaise = directPaidPaise + advanceAdjustedPaise;
    const duePaise = Math.max(0, grandTotalPaise - totalPaidPaise);

    return {
      subtotalPaise,
      itemDiscountPaise,
      overallDiscPaise,
      billAddPaise,
      totalTaxPaise,
      roundOffPaise,
      grandTotalPaise,
      directPaidPaise,
      totalPaidPaise,
      duePaise,
    };
  }, [
    items,
    isGstInvoice,
    taxInclusive,
    applyRoundOff,
    overallDiscountRupees,
    deliveryChargeRupees,
    designChargeRupees,
    installationChargeRupees,
    additionalChargesRupees,
    advanceAdjustedPaise,
    pay1Rupees,
    splitPayOn,
    pay2Rupees,
  ]);

  const updateItem = (idx: number, patch: Partial<EditInvoiceItem>) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  };

  const addServiceItem = () => {
    const svc = services.find((s) => String(s.id) === pickServiceId);
    if (!svc) return;
    setItems((prev) => [
      ...prev,
      {
        itemType: 'service',
        itemId: String(svc.id),
        itemName: String(svc.name),
        hsnSac: svc.sac_code ? String(svc.sac_code) : null,
        pricingUnit: svc.pricing_unit ? String(svc.pricing_unit) : 'sq_ft',
        widthFt: svc.is_area_based || svc.pricing_unit === 'sq_ft' ? 6 : 0,
        heightFt: svc.is_area_based || svc.pricing_unit === 'sq_ft' ? 4 : 0,
        qty: 1,
        unitPriceRupees: Number(svc.selling_price_paise || 0) / 100,
        discountRupees: 0,
        taxRate: Number(svc.gst_rate || 0),
        extraChargesRupees: Number(svc.design_charge_paise || 0) / 100,
      },
    ]);
  };

  const addProductItem = () => {
    const prod = products.find((p) => String(p.id) === pickProductId);
    if (!prod) return;
    setItems((prev) => [
      ...prev,
      {
        itemType: 'product',
        itemId: String(prod.id),
        itemName: String(prod.name),
        hsnSac: prod.hsn_code ? String(prod.hsn_code) : null,
        pricingUnit: prod.unit ? String(prod.unit) : 'pcs',
        widthFt: 0,
        heightFt: 0,
        qty: 1,
        unitPriceRupees: Number(prod.selling_price_paise || 0) / 100,
        discountRupees: 0,
        taxRate: Number(prod.gst_rate || 0),
        extraChargesRupees: 0,
      },
    ]);
  };

  const addCustomItem = () => {
    setItems((prev) => [
      ...prev,
      {
        itemType: 'service',
        itemId: null,
        itemName: 'Flex Banner Printing',
        pricingUnit: 'sq_ft',
        widthFt: 0,
        heightFt: 0,
        qty: 1,
        unitPriceRupees: 15,
        discountRupees: 0,
        taxRate: 0,
        extraChargesRupees: 0,
      },
    ]);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerId) {
      toast({ title: 'Please select a customer.', tone: 'error' });
      return;
    }
    if (items.length === 0) {
      toast({ title: 'Add at least one item.', tone: 'error' });
      return;
    }
    if (totals.grandTotalPaise < advanceAdjustedPaise) {
      toast({
        title: `Grand total cannot be less than pre-adjusted advance (${formatINR(advanceAdjustedPaise, true)})`,
        tone: 'error',
      });
      return;
    }

    setSaving(true);
    try {
      const payments: Array<{ method: string; amountRupees: number }> = [];
      if (pay1Rupees > 0) payments.push({ method: pay1Mode, amountRupees: pay1Rupees });
      if (splitPayOn && pay2Rupees > 0) payments.push({ method: pay2Mode, amountRupees: pay2Rupees });

      const payload = {
        customerId,
        saleDate,
        isGstInvoice,
        taxInclusive,
        overallDiscountRupees,
        overallDiscountPercent: 0,
        deliveryChargeRupees,
        designChargeRupees,
        installationChargeRupees,
        additionalChargesRupees,
        applyRoundOff,
        notes,
        items: items.map((it) => {
          const area = computeAreaSqFt(it);
          return {
            itemType: it.itemType,
            itemId: it.itemId || null,
            itemName: it.itemName.trim() || 'Item',
            hsnSac: it.hsnSac || null,
            pricingUnit: it.pricingUnit || null,
            widthFt: it.widthFt > 0 ? it.widthFt : null,
            heightFt: it.heightFt > 0 ? it.heightFt : null,
            areaSqFt: area > 0 ? area : null,
            qty: Math.max(1, it.qty),
            unitPriceRupees: Math.max(0, it.unitPriceRupees),
            discountRupees: Math.max(0, it.discountRupees),
            taxRate: isGstInvoice ? Math.max(0, it.taxRate) : 0,
            extraChargesRupees: Math.max(0, it.extraChargesRupees),
          };
        }),
        payments,
      };

      const res = await fetch(`/api/invoices/${encodeURIComponent(params.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const d = await res.json();
      if (!res.ok) {
        toast({ title: d.error || 'Could not update invoice', tone: 'error' });
        return;
      }

      toast({ title: `Invoice ${d.invoiceNumber || invoiceNumber} updated cleanly!`, tone: 'success' });
      router.push(`/invoices/${d.saleId || params.id}`);
    } catch {
      toast({ title: 'Network error while updating invoice.', tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="py-12 text-center text-sm text-ink-subtle">Loading invoice editor...</div>;
  }

  if (loadError) {
    return (
      <Card className="p-8 max-w-md mx-auto my-8 text-center space-y-3">
        <div className="font-display font-semibold text-base text-ink">{loadError}</div>
        <Link href="/invoices"><Button size="sm">Back to Invoices</Button></Link>
      </Card>
    );
  }

  if (saleStatus === 'cancelled') {
    return (
      <Card className="p-8 max-w-md mx-auto my-8 text-center space-y-3">
        <div className="font-display font-semibold text-base text-ink">
          Cancelled Invoice ({invoiceNumber}) cannot be edited
        </div>
        <Link href={`/invoices/${params.id}`}><Button size="sm">View Invoice</Button></Link>
      </Card>
    );
  }

  return (
    <form onSubmit={handleSave} className="space-y-4 max-w-5xl mx-auto">
      <PageHeader
        title={`Edit Invoice ${invoiceNumber}`}
        subtitle="Update customer, items, size, rate, discounts, or payments — stock, khata & ledger auto-sync"
        actions={
          <div className="flex items-center gap-2">
            <Link href={`/invoices/${params.id}`}>
              <Button type="button" variant="outline" size="sm">
                <ArrowLeft className="h-3.5 w-3.5" /> Back to Invoice
              </Button>
            </Link>
            <Button type="submit" size="sm" disabled={saving}>
              <Save className="h-3.5 w-3.5" /> {saving ? 'Saving...' : 'Save Invoice Changes'}
            </Button>
          </div>
        }
      />

      {/* Customer & Invoice Options */}
      <Card className="p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <Label htmlFor="edit-inv-customer">Customer *</Label>
            <Select
              id="edit-inv-customer"
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              disabled={advanceAdjustedPaise > 0}
            >
              {customers.map((c) => (
                <option key={String(c.id)} value={String(c.id)}>
                  {String(c.name)} {c.mobile ? `(${String(c.mobile)})` : ''}
                </option>
              ))}
            </Select>
            {advanceAdjustedPaise > 0 && (
              <div className="text-[11px] text-amber-600 dark:text-amber-300 mt-1">
                Print Order advance adjusted: customer locked for this bill.
              </div>
            )}
          </div>
          <div>
            <Label htmlFor="edit-inv-date">Invoice Date</Label>
            <Input
              id="edit-inv-date"
              type="date"
              value={saleDate}
              onChange={(e) => setSaleDate(e.target.value)}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          <label className="inline-flex items-center gap-2 cursor-pointer font-semibold">
            <input
              type="checkbox"
              checked={isGstInvoice}
              onChange={(e) => setIsGstInvoice(e.target.checked)}
              className="rounded border-surface-border"
            />
            GST Invoice
          </label>
          {isGstInvoice && (
            <label className="inline-flex items-center gap-2 cursor-pointer font-semibold">
              <input
                type="checkbox"
                checked={taxInclusive}
                onChange={(e) => setTaxInclusive(e.target.checked)}
                className="rounded border-surface-border"
              />
              Tax Inclusive Prices
            </label>
          )}
          <label className="inline-flex items-center gap-2 cursor-pointer font-semibold">
            <input
              type="checkbox"
              checked={applyRoundOff}
              onChange={(e) => setApplyRoundOff(e.target.checked)}
              className="rounded border-surface-border"
            />
            Round Off (Nearest ₹1)
          </label>
        </div>
      </Card>

      {/* Invoice Line Items */}
      <Card className="p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-surface-border">
          <div>
            <h3 className="font-display font-bold text-base text-ink">Bill Items ({items.length})</h3>
            <p className="text-[11px] text-ink-subtle">Size (Width × Height ft) dalne par Sq.ft automatic calculate hoga</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {services.length > 0 && (
              <div className="flex items-center gap-1">
                <Select
                  value={pickServiceId}
                  onChange={(e) => setPickServiceId(e.target.value)}
                  className="h-8 text-xs max-w-[190px]"
                >
                  {services.map((s) => (
                    <option key={String(s.id)} value={String(s.id)}>
                      {String(s.name)} (₹{Number(s.selling_price_paise || 0) / 100})
                    </option>
                  ))}
                </Select>
                <Button type="button" size="sm" variant="outline" onClick={addServiceItem}>
                  <Plus className="h-3.5 w-3.5" /> Add Service
                </Button>
              </div>
            )}
            {products.length > 0 && (
              <div className="flex items-center gap-1">
                <Select
                  value={pickProductId}
                  onChange={(e) => setPickProductId(e.target.value)}
                  className="h-8 text-xs max-w-[170px]"
                >
                  {products.map((p) => (
                    <option key={String(p.id)} value={String(p.id)}>
                      {String(p.name)} (₹{Number(p.selling_price_paise || 0) / 100})
                    </option>
                  ))}
                </Select>
                <Button type="button" size="sm" variant="outline" onClick={addProductItem}>
                  <Plus className="h-3.5 w-3.5" /> Add Product
                </Button>
              </div>
            )}
            <Button type="button" size="sm" variant="outline" onClick={addCustomItem}>
              <Plus className="h-3.5 w-3.5" /> Custom Item
            </Button>
          </div>
        </div>

        <div className="space-y-3">
          {items.map((it, idx) => {
            const area = computeAreaSqFt(it);
            const effQty = area > 0 ? area : it.qty;
            const lineTotalPaise = Math.max(
              0,
              Math.round(effQty * toPaise(it.unitPriceRupees)) -
                toPaise(it.discountRupees) +
                toPaise(it.extraChargesRupees)
            );
            return (
              <div key={idx} className="rounded-xl bg-surface-low border border-surface-border p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge tone={it.itemType === 'product' ? 'purple' : 'cyan'}>
                      #{idx + 1} {it.itemType === 'product' ? 'Product' : 'Flex / Service'}
                    </Badge>
                    {area > 0 && (
                      <span className="text-[11px] font-mono text-electric-blue dark:text-cyan">
                        {it.widthFt} × {it.heightFt} ft = {area} sq.ft
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-sm text-ink">{formatINR(lineTotalPaise, true)}</span>
                    {items.length > 1 && (
                      <Button
                        type="button"
                        size="icon"
                        variant="outline"
                        className="h-7 w-7 text-danger"
                        onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                        title="Remove item"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-7 gap-2.5">
                  <div className="sm:col-span-2">
                    <Label>Item / Service Name *</Label>
                    <Input
                      required
                      value={it.itemName}
                      onChange={(e) => updateItem(idx, { itemName: e.target.value })}
                    />
                  </div>
                  <div>
                    <Label>Width (ft)</Label>
                    <NumericInput
                      min={0}
                      value={it.widthFt}
                      onValueChange={(v) => updateItem(idx, { widthFt: v })}
                    />
                  </div>
                  <div>
                    <Label>Height (ft)</Label>
                    <NumericInput
                      min={0}
                      value={it.heightFt}
                      onValueChange={(v) => updateItem(idx, { heightFt: v })}
                    />
                  </div>
                  <div>
                    <Label>Qty</Label>
                    <NumericInput
                      min={1}
                      allowDecimal={false}
                      value={it.qty}
                      onValueChange={(v) => updateItem(idx, { qty: Math.max(1, Math.round(v || 1)) })}
                    />
                  </div>
                  <div>
                    <Label>{area > 0 ? 'Rate (₹/sq.ft)' : 'Rate (₹)'}</Label>
                    <NumericInput
                      min={0}
                      value={it.unitPriceRupees}
                      onValueChange={(v) => updateItem(idx, { unitPriceRupees: v })}
                    />
                  </div>
                  <div>
                    <Label>Extra / Disc (₹)</Label>
                    <div className="grid grid-cols-2 gap-1">
                      <NumericInput
                        min={0}
                        value={it.extraChargesRupees}
                        onValueChange={(v) => updateItem(idx, { extraChargesRupees: v })}
                        placeholder="+Ext"
                        title="Extra charges"
                      />
                      <NumericInput
                        min={0}
                        value={it.discountRupees}
                        onValueChange={(v) => updateItem(idx, { discountRupees: v })}
                        placeholder="-Disc"
                        title="Item discount"
                      />
                    </div>
                  </div>
                </div>

                {isGstInvoice && (
                  <div className="w-32">
                    <Label>GST Rate (%)</Label>
                    <NumericInput
                      min={0}
                      max={100}
                      value={it.taxRate}
                      onValueChange={(v) => updateItem(idx, { taxRate: v })}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </Card>

      {/* Charges, Payments & Totals */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="p-4 sm:p-5 space-y-3">
          <h3 className="font-display font-bold text-base text-ink">Discounts, Charges &amp; Notes</h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <div>
              <Label>Overall Discount (₹)</Label>
              <NumericInput min={0} value={overallDiscountRupees} onValueChange={setOverallDiscountRupees} />
            </div>
            <div>
              <Label>Design Charge (₹)</Label>
              <NumericInput min={0} value={designChargeRupees} onValueChange={setDesignChargeRupees} />
            </div>
            <div>
              <Label>Delivery Charge (₹)</Label>
              <NumericInput min={0} value={deliveryChargeRupees} onValueChange={setDeliveryChargeRupees} />
            </div>
            <div>
              <Label>Installation (₹)</Label>
              <NumericInput min={0} value={installationChargeRupees} onValueChange={setInstallationChargeRupees} />
            </div>
            <div>
              <Label>Other Charges (₹)</Label>
              <NumericInput min={0} value={additionalChargesRupees} onValueChange={setAdditionalChargesRupees} />
            </div>
          </div>
          <div>
            <Label>Invoice Notes</Label>
            <Textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional bill notes or terms..."
            />
          </div>
        </Card>

        <Card className="p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display font-bold text-base text-ink">Payments &amp; Updated Summary</h3>
            <Button
              type="button"
              size="sm"
              variant={splitPayOn ? 'primary' : 'outline'}
              onClick={() => {
                setSplitPayOn((s) => !s);
                if (splitPayOn) setPay2Rupees(0);
              }}
            >
              <Split className="h-3.5 w-3.5" /> Split Payment
            </Button>
          </div>

          {advanceAdjustedPaise > 0 && (
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-xs flex items-center justify-between">
              <span className="text-ink-muted">Order Advance Already Adjusted:</span>
              <strong className="font-mono text-emerald-700 dark:text-emerald-300">
                {formatINR(advanceAdjustedPaise, true)}
              </strong>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <Label>Payment 1 Mode</Label>
              <Select value={pay1Mode} onChange={(e) => setPay1Mode(e.target.value)}>
                {PAYMENT_MODES.map((m) => (
                  <option key={m.value} value={m.value}>{m.label}</option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Amount 1 Paid (₹)</Label>
              <NumericInput min={0} value={pay1Rupees} onValueChange={setPay1Rupees} />
            </div>
          </div>

          {splitPayOn && (
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <Label>Payment 2 Mode</Label>
                <Select value={pay2Mode} onChange={(e) => setPay2Mode(e.target.value)}>
                  {PAYMENT_MODES.map((m) => (
                    <option key={m.value} value={m.value}>{m.label}</option>
                  ))}
                </Select>
              </div>
              <div>
                <Label>Amount 2 Paid (₹)</Label>
                <NumericInput min={0} value={pay2Rupees} onValueChange={setPay2Rupees} />
              </div>
            </div>
          )}

          <div className="pt-2 border-t border-surface-border space-y-1.5 text-xs font-mono">
            <div className="flex justify-between text-ink-subtle">
              <span>Subtotal</span>
              <span>{formatINR(totals.subtotalPaise, true)}</span>
            </div>
            {totals.billAddPaise > 0 && (
              <div className="flex justify-between text-ink-subtle">
                <span>Extra &amp; Service Charges</span>
                <span>+{formatINR(totals.billAddPaise, true)}</span>
              </div>
            )}
            {(totals.itemDiscountPaise + totals.overallDiscPaise) > 0 && (
              <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                <span>Total Discounts</span>
                <span>-{formatINR(totals.itemDiscountPaise + totals.overallDiscPaise, true)}</span>
              </div>
            )}
            {totals.totalTaxPaise > 0 && (
              <div className="flex justify-between text-ink-subtle">
                <span>GST Tax</span>
                <span>{formatINR(totals.totalTaxPaise, true)}</span>
              </div>
            )}
            <div className="flex justify-between text-base font-extrabold text-ink pt-1 border-t border-surface-border">
              <span>Grand Total</span>
              <span>{formatINR(totals.grandTotalPaise, true)}</span>
            </div>
            <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
              <span>Total Paid</span>
              <span>{formatINR(totals.totalPaidPaise, true)}</span>
            </div>
            <div className={`flex justify-between font-bold ${totals.duePaise > 0 ? 'text-danger' : 'text-emerald-600 dark:text-emerald-400'}`}>
              <span>Balance Due</span>
              <span>{formatINR(totals.duePaise, true)}</span>
            </div>
          </div>

          <Button type="submit" size="lg" disabled={saving} className="w-full">
            <Save className="h-4 w-4" /> {saving ? 'Updating Invoice...' : 'Save Invoice Changes'}
          </Button>
        </Card>
      </div>
    </form>
  );
}
