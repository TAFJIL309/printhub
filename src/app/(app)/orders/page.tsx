'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  CalendarClock,
  ClipboardList,
  Copy,
  Eye,
  MessageCircle,
  Paperclip,
  Phone,
  Plus,
  QrCode,
  ReceiptIndianRupee,
  Search,
  Split,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  Wallet,
  X,
} from 'lucide-react';
import { PRINT_ORDER_STATUSES } from '@/lib/constants';
import { buildUpiUri, formatDateIST, formatINR, todayISOIST, toPaise } from '@/lib/format';
import { useApp } from '@/components/providers/AppProvider';
import { QrCodeImage } from '@/components/common/QrCodeCanvas';
import { Badge, Button, Card, Input, Label, Modal, NumericInput, PageHeader, Select, Textarea } from '@/components/ui/primitives';

interface CustomerRow {
  id: string;
  name: string;
  mobile: string | null;
  address: string | null;
  outstanding_paise?: number;
}

interface ServiceRow {
  id: string;
  name: string;
  category: string;
  material_type: string | null;
  pricing_unit: string;
  selling_price_paise: number;
  is_area_based: boolean | number;
}

interface UpiRow {
  id: string;
  upi_id: string;
  payee_name: string;
  is_default?: boolean | number;
}

const PRESET_NAMES = [
  'Flex Banner Printing',
  'Backlit Flex',
  'Vinyl Printing',
  'Visiting Cards',
  'Black and White Photocopy',
  'Colour Photocopy',
  'Passport Size Photo',
  'Lamination',
  'Wedding Cards',
  'Spiral Binding',
];

export default function PrintOrdersPage() {
  const router = useRouter();
  const { branches, toast } = useApp();
  const today = todayISOIST();

  const [activeTab, setActiveTab] = useState<'orders' | 'studio'>('orders');
  const [orders, setOrders] = useState<Array<Record<string, unknown>>>([]);
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [services, setServices] = useState<ServiceRow[]>([]);
  const [upiAccounts, setUpiAccounts] = useState<UpiRow[]>([]);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [quickStrip, setQuickStrip] = useState<'' | 'today' | 'overdue' | 'urgent' | 'balance'>('');
  const [submitting, setSubmitting] = useState(false);

  // Customer lookup & form
  const [customerSearchOpen, setCustomerSearchOpen] = useState(false);
  const [linkedCustomer, setLinkedCustomer] = useState<CustomerRow | null>(null);
  const [designFile, setDesignFile] = useState<File | null>(null);
  const [designChargeRupees, setDesignChargeRupees] = useState(0);
  const [extraChargeRupees, setExtraChargeRupees] = useState(0);
  const [cashAdvanceRupees, setCashAdvanceRupees] = useState(0);
  const [upiAdvanceRupees, setUpiAdvanceRupees] = useState(0);
  const [bankAdvanceRupees, setBankAdvanceRupees] = useState(0);
  const [showBankInput, setShowBankInput] = useState(false);
  const [autoBalanceSplit, setAutoBalanceSplit] = useState(true);
  const [ratePerSqFt, setRatePerSqFt] = useState(15);
  const [isAreaMode, setIsAreaMode] = useState(true);
  const [isCustomService, setIsCustomService] = useState(false);
  const [savingRate, setSavingRate] = useState(false);

  const [form, setForm] = useState({
    serviceId: '' as string,
    customerName: '',
    customerMobile: '',
    customerAddress: '',
    serviceType: 'Flex Banner Printing',
    material: 'Frontlit Flex 240 GSM',
    widthFt: 0,
    heightFt: 0,
    qty: 0,
    dimensions: '',
    deliveryDate: today,
    priority: 'normal',
    orderAmountRupees: 0,
    advanceRupees: 0,
    advanceMethod: 'cash',
    instructions: '',
  });

  // Convert-to-Bill modal state (with Split Payment + GST option!)
  const [convertTarget, setConvertTarget] = useState<Record<string, unknown> | null>(null);
  const [convPayMode, setConvPayMode] = useState('cash');
  const [convPayAmt, setConvPayAmt] = useState(0);
  const [convSplitOn, setConvSplitOn] = useState(false);
  const [convPay2Mode, setConvPay2Mode] = useState('upi');
  const [convPay2Amt, setConvPay2Amt] = useState(0);
  const [convGst, setConvGst] = useState(false);
  const [convDelivered, setConvDelivered] = useState(true);
  const [converting, setConverting] = useState(false);

  // Quick QR modal for existing order balance
  const [qrOrder, setQrOrder] = useState<Record<string, unknown> | null>(null);
  const [deleteOrderTarget, setDeleteOrderTarget] = useState<Record<string, unknown> | null>(null);

  const handleDeleteOrder = async () => {
    if (!deleteOrderTarget) return;
    const res = await fetch(`/api/orders?id=${encodeURIComponent(String(deleteOrderTarget.id))}`, { method: 'DELETE' });
    const d = await res.json();
    if (!res.ok) return toast({ title: d.error || 'Delete failed', tone: 'error' });
    toast({ title: `Order ${String(deleteOrderTarget.order_number || '')} deleted!`, tone: 'success' });
    setDeleteOrderTarget(null);
    loadOrders();
  };

  const loadOrders = useCallback(() => {
    fetch('/api/orders', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => setOrders(d.orders || []))
      .catch(() => undefined);
  }, []);

  const loadCustomers = useCallback(() => {
    fetch('/api/customers', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => setCustomers(d.customers || []))
      .catch(() => undefined);
  }, []);

  const loadServices = useCallback(() => {
    fetch('/api/services', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => setServices(d.services || []))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    loadOrders();
    loadCustomers();
    loadServices();
    fetch('/api/payments', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => setUpiAccounts(d.upiAccounts || []))
      .catch(() => undefined);

    if (typeof window !== 'undefined') {
      const qs = new URLSearchParams(window.location.search);
      if (qs.get('tab') === 'studio' || qs.get('new') === '1') setActiveTab('studio');
      const flt = qs.get('filter');
      if (flt === 'today' || flt === 'overdue' || flt === 'urgent' || flt === 'balance') {
        setQuickStrip(flt);
      }
      const w = Number(qs.get('w'));
      const h = Number(qs.get('h'));
      const qty = Number(qs.get('qty'));
      const rateParam = Number(qs.get('rate'));
      const amt = Number(qs.get('amt'));
      const mat = qs.get('material');
      const svc = qs.get('service');
      const note = qs.get('note');
      if (rateParam > 0) setRatePerSqFt(rateParam);
      if (w || h || qty || amt || mat || svc || note) {
        if (w > 0 && h > 0) setIsAreaMode(true);
        else if (qs.has('amt') && (!w || !h)) setIsAreaMode(false);
        setForm((prev) => ({
          ...prev,
          widthFt: w > 0 ? w : prev.widthFt,
          heightFt: h > 0 ? h : prev.heightFt,
          qty: qty > 0 ? qty : prev.qty,
          orderAmountRupees: qs.has('amt') && amt >= 0 ? amt : prev.orderAmountRupees,
          material: mat || prev.material,
          serviceType: svc || prev.serviceType,
          dimensions: w > 0 && h > 0 ? `${w} × ${h} ft (${Number((w * h * (qty > 0 ? qty : 1)).toFixed(2))} sq.ft)` : prev.dimensions,
          instructions: note || prev.instructions,
        }));
      }
    }
  }, [loadOrders, loadCustomers, loadServices]);

  // Shortcut Alt+N inside /orders opens studio tab immediately
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setActiveTab('studio');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const defaultUpi = useMemo(
    () => upiAccounts.find((u) => u.is_default) || upiAccounts[0] || null,
    [upiAccounts]
  );

  // Quick 1-tap preset chips pulled live from DB services
  const presetServices = useMemo(() => {
    const picked: ServiceRow[] = [];
    for (const nm of PRESET_NAMES) {
      const m = services.find((s) => s.name.toLowerCase() === nm.toLowerCase());
      if (m) picked.push(m);
    }
    return picked.length > 0 ? picked : services.slice(0, 8);
  }, [services]);

  // #7 — Overdue / Today / Urgent / Balance counters
  const stripCounts = useMemo(() => {
    let todayCnt = 0;
    let overdueCnt = 0;
    let urgentCnt = 0;
    let balancePaise = 0;
    for (const o of orders) {
      const st = String(o.status || '');
      const closed = ['delivered', 'cancelled', 'returned'].includes(st);
      const dDate = String(o.delivery_date || '').slice(0, 10);
      if (!closed && dDate === today) todayCnt++;
      if (!closed && dDate && dDate < today) overdueCnt++;
      if (!closed && o.priority === 'urgent') urgentCnt++;
      if (!['cancelled', 'returned'].includes(st) && Number(o.remaining_paise || 0) > 0) {
        balancePaise += Number(o.remaining_paise || 0);
      }
    }
    return { todayCnt, overdueCnt, urgentCnt, balancePaise };
  }, [orders, today]);

  const handleMobileChange = (val: string) => {
    setForm((prev) => ({ ...prev, customerMobile: val }));
    const digits = val.replace(/\D/g, '');
    if (digits.length >= 10) {
      const tail = digits.slice(-10);
      const found = customers.find((c) => (c.mobile || '').replace(/\D/g, '').endsWith(tail));
      if (found) {
        setLinkedCustomer(found);
        setForm((prev) => ({
          ...prev,
          customerMobile: val,
          customerName: prev.customerName.trim() ? prev.customerName : found.name,
          customerAddress: prev.customerAddress.trim() ? prev.customerAddress : found.address || '',
        }));
        return;
      }
    }
    if (linkedCustomer) {
      const linkedDigits = (linkedCustomer.mobile || '').replace(/\D/g, '').slice(-10);
      if (digits.length >= 10 && digits.slice(-10) !== linkedDigits) {
        setLinkedCustomer(null);
      }
    }
  };

  const customerMatches = useMemo(() => {
    const q = form.customerName.trim().toLowerCase();
    const digits = form.customerMobile.replace(/\D/g, '');
    if (!q && digits.length < 3) return customers.slice(0, 6);
    return customers
      .filter((c) => {
        const nameMatch = q && c.name.toLowerCase().includes(q);
        const mobMatch = digits.length >= 3 && (c.mobile || '').replace(/\D/g, '').includes(digits);
        return nameMatch || mobMatch;
      })
      .slice(0, 8);
  }, [customers, form.customerName, form.customerMobile]);

  const round2 = (n: number) => Math.round(n * 100) / 100;

  const syncPaymentsToTotal = (newTotal: number) => {
    const t = round2(Math.max(0, newTotal));
    const bank = round2(Math.min(Math.max(0, bankAdvanceRupees), t));
    const cash = round2(Math.min(Math.max(0, cashAdvanceRupees), Math.max(0, t - bank)));
    setBankAdvanceRupees(bank);
    setCashAdvanceRupees(cash);
    if (autoBalanceSplit && (cashAdvanceRupees > 0 || upiAdvanceRupees > 0 || bankAdvanceRupees > 0)) {
      setUpiAdvanceRupees(round2(Math.max(0, t - bank - cash)));
    } else if (upiAdvanceRupees > Math.max(0, t - bank - cash)) {
      setUpiAdvanceRupees(round2(Math.max(0, t - bank - cash)));
    }
  };

  const handleCashChange = (v: number) => {
    const total = round2(Math.max(0, Number(form.orderAmountRupees || 0)));
    const cash = round2(Math.min(total, Math.max(0, v)));
    setCashAdvanceRupees(cash);
    if (autoBalanceSplit) {
      const bank = round2(Math.min(Math.max(0, bankAdvanceRupees), Math.max(0, total - cash)));
      setBankAdvanceRupees(bank);
      setUpiAdvanceRupees(round2(Math.max(0, total - cash - bank)));
    }
  };

  const handleUpiChange = (v: number) => {
    const total = round2(Math.max(0, Number(form.orderAmountRupees || 0)));
    const upi = round2(Math.min(total, Math.max(0, v)));
    setUpiAdvanceRupees(upi);
    if (autoBalanceSplit) {
      const bank = round2(Math.min(Math.max(0, bankAdvanceRupees), Math.max(0, total - upi)));
      setBankAdvanceRupees(bank);
      setCashAdvanceRupees(round2(Math.max(0, total - upi - bank)));
    }
  };

  const handleBankChange = (v: number) => {
    const total = round2(Math.max(0, Number(form.orderAmountRupees || 0)));
    const bank = round2(Math.min(total, Math.max(0, v)));
    setBankAdvanceRupees(bank);
    if (autoBalanceSplit) {
      const cashKeep = round2(Math.min(Math.max(0, cashAdvanceRupees), Math.max(0, total - bank)));
      setCashAdvanceRupees(cashKeep);
      setUpiAdvanceRupees(round2(Math.max(0, total - bank - cashKeep)));
    }
  };

  const applyDimensionsAndRate = (
    w: number,
    h: number,
    q: number,
    rate: number,
    design = designChargeRupees,
    extra = extraChargeRupees,
    areaMode = isAreaMode
  ) => {
    const useArea = areaMode && w > 0 && h > 0;
    const hasDims = useArea || q > 0;
    const safeQty = q > 0 ? q : useArea ? 1 : 0;
    const totalArea = Number((w * h * (safeQty || 1)).toFixed(2));
    const baseTotal = !hasDims ? 0 : useArea ? totalArea * rate : safeQty * rate;
    const calcTotal = Math.round((baseTotal + Math.max(0, design) + Math.max(0, extra)) * 100) / 100;
    setRatePerSqFt(rate);
    setDesignChargeRupees(design);
    setExtraChargeRupees(extra);
    setForm((prev) => ({
      ...prev,
      widthFt: w,
      heightFt: h,
      qty: q,
      dimensions: useArea ? `${w} × ${h} ft (${totalArea} sq.ft)` : '',
      orderAmountRupees: calcTotal,
    }));
    syncPaymentsToTotal(calcTotal);
  };

  const matchedDbService = useMemo(
    () =>
      services.find((s) => (form.serviceId && s.id === form.serviceId) || s.name.toLowerCase() === form.serviceType.trim().toLowerCase()) || null,
    [services, form.serviceId, form.serviceType]
  );
  const dbRateRupees = matchedDbService ? Number(matchedDbService.selling_price_paise || 0) / 100 : null;
  const rateDiffersFromDb = dbRateRupees !== null && Math.abs(dbRateRupees - ratePerSqFt) > 0.001;

  const saveOrderRateToDb = async () => {
    setSavingRate(true);
    try {
      const res = await fetch('/api/services', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: matchedDbService?.id || undefined,
          name: form.serviceType.trim() || 'Flex Banner Printing',
          materialType: form.material || form.serviceType.trim(),
          pricingUnit: isAreaMode ? 'sq_ft' : 'piece',
          sellingPriceRupees: ratePerSqFt,
          isAreaBased: isAreaMode,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        toast({ title: d.error || 'Could not update rate', tone: 'error' });
        return;
      }
      toast({
        title: `DB Rate updated: ₹${ratePerSqFt}/${isAreaMode ? 'sq.ft' : 'unit'}`,
        description: `Old rate replaced for "${d.name}".`,
        tone: 'success',
      });
      loadServices();
    } finally {
      setSavingRate(false);
    }
  };

  // #5 — 1-Tap Counter Preset / Service select
  const applyPreset = (s: ServiceRow, silent = false) => {
    const price = Number(s.selling_price_paise || 0) / 100;
    const isArea = Boolean(s.is_area_based) || s.pricing_unit === 'sq_ft';
    setIsCustomService(false);
    setIsAreaMode(isArea);
    setRatePerSqFt(price);
    setForm((prev) => {
      const nextQty = isArea ? prev.qty : prev.qty > 0 ? prev.qty : 1;
      const hasArea = isArea && prev.widthFt > 0 && prev.heightFt > 0;
      const totalArea = hasArea ? Number((prev.widthFt * prev.heightFt * (nextQty || 1)).toFixed(2)) : 0;
      const baseTotal = isArea ? (hasArea ? totalArea * price : 0) : nextQty * price;
      return {
        ...prev,
        serviceId: s.id,
        serviceType: s.name,
        material: s.material_type || s.name,
        qty: nextQty,
        dimensions: hasArea ? `${prev.widthFt} × ${prev.heightFt} ft (${totalArea} sq.ft)` : isArea ? '' : `${nextQty} ${s.pricing_unit.replace('_', ' ')}`,
        orderAmountRupees: Math.round((baseTotal + designChargeRupees + extraChargeRupees) * 100) / 100,
        instructions: `DB Rate: ₹${price}/${s.pricing_unit.replace('_', ' ')}`,
      };
    });
    if (!silent) {
      toast({ title: `Selected: ${s.name} (₹${price}/${s.pricing_unit.replace('_', ' ')})`, tone: 'info' });
    }
  };

  // #3 — 1-Click Repeat Old Order
  const handleRepeatOrder = (o: Record<string, unknown>) => {
    const w = Number(o.width_ft || 0);
    const h = Number(o.height_ft || 0);
    const q = Math.max(1, Number(o.qty || 1));
    const amt = Number(o.order_amount_paise || 0) / 100;
    const area = w * h * q;
    const useArea = w > 0 && h > 0;
    const svcMatch = services.find(
      (s) => (o.service_id && s.id === String(o.service_id)) || s.name.toLowerCase() === String(o.service_type || '').toLowerCase()
    );
    setIsCustomService(!svcMatch);
    setIsAreaMode(useArea);
    setRatePerSqFt(useArea && area > 0 ? Number((amt / area).toFixed(2)) : Number((amt / q).toFixed(2)));
    setLinkedCustomer(
      customers.find((c) => c.id === String(o.customer_id)) || {
        id: String(o.customer_id || ''),
        name: String(o.customer_name || ''),
        mobile: o.customer_mobile ? String(o.customer_mobile) : null,
        address: o.customer_address ? String(o.customer_address) : null,
      }
    );
    setForm({
      serviceId: String(o.service_id || ''),
      customerName: String(o.customer_name || ''),
      customerMobile: String(o.customer_mobile || ''),
      customerAddress: String(o.customer_address || ''),
      serviceType: String(o.service_type || 'Flex Banner Printing'),
      material: String(o.material || ''),
      widthFt: w,
      heightFt: h,
      qty: q,
      dimensions: String(o.dimensions || ''),
      deliveryDate: today,
      priority: String(o.priority || 'normal'),
      orderAmountRupees: amt,
      advanceRupees: 0,
      advanceMethod: 'cash',
      instructions: String(o.instructions || ''),
    });
    setDesignFile(null);
    setDesignChargeRupees(0);
    setExtraChargeRupees(0);
    setCashAdvanceRupees(0);
    setUpiAdvanceRupees(0);
    setBankAdvanceRupees(0);
    setShowBankInput(false);
    setActiveTab('studio');
    toast({ title: `Copied ${String(o.order_number)} for repeat!`, description: 'Adjust qty/date and save.', tone: 'info' });
  };

  const totalAdvanceRupees =
    Math.max(0, cashAdvanceRupees) + Math.max(0, upiAdvanceRupees) + Math.max(0, bankAdvanceRupees);
  const balanceDueRupees = Math.max(0, Number(form.orderAmountRupees || 0) - totalAdvanceRupees);
  const qrDisplayAmount =
    upiAdvanceRupees > 0
      ? upiAdvanceRupees
      : balanceDueRupees > 0
      ? balanceDueRupees
      : Number(form.orderAmountRupees || 0);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.customerName.trim() || form.customerName.trim().length < 2) {
      toast({ title: 'Please enter Customer Name (2+ letters).', tone: 'error' });
      return;
    }
    setSubmitting(true);
    try {
      const advancePayments: Array<{ method: string; amountRupees: number }> = [];
      if (cashAdvanceRupees > 0) advancePayments.push({ method: 'cash', amountRupees: cashAdvanceRupees });
      if (upiAdvanceRupees > 0) advancePayments.push({ method: 'upi', amountRupees: upiAdvanceRupees });
      if (bankAdvanceRupees > 0) advancePayments.push({ method: 'bank_transfer', amountRupees: bankAdvanceRupees });

      const primaryMethod = upiAdvanceRupees > 0 && cashAdvanceRupees === 0 ? 'upi' : bankAdvanceRupees > 0 && cashAdvanceRupees === 0 && upiAdvanceRupees === 0 ? 'bank_transfer' : 'cash';
      const chargeTags: string[] = [];
      if (designChargeRupees > 0) chargeTags.push(`Design ₹${designChargeRupees}`);
      if (extraChargeRupees > 0) chargeTags.push(`Extra ₹${extraChargeRupees}`);
      const finalInstructions = [form.instructions.trim(), chargeTags.join(' · ')].filter(Boolean).join(' | ');

      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          branchId: branches[0]?.id || '',
          customerId: linkedCustomer?.id || null,
          serviceId: form.serviceId || null,
          customerName: form.customerName.trim(),
          customerMobile: form.customerMobile.trim(),
          customerAddress: form.customerAddress.trim(),
          serviceType: form.serviceType.trim() || 'Flex Banner Printing',
          material: form.material,
          dimensions: form.dimensions || `${form.widthFt} × ${form.heightFt} ft`,
          widthFt: Number(form.widthFt) || 0,
          heightFt: Number(form.heightFt) || 0,
          qty: Number(form.qty) || 1,
          deliveryDate: form.deliveryDate,
          priority: form.priority,
          orderAmountRupees: Number(form.orderAmountRupees) || 0,
          advanceRupees: totalAdvanceRupees,
          advanceMethod: primaryMethod,
          advancePayments: advancePayments.length > 0 ? advancePayments : undefined,
          instructions: finalInstructions,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        toast({ title: d.error || 'Could not create order', tone: 'error' });
        return;
      }

      // #2 — Upload attached design file straight into private bucket linked to this order!
      if (designFile && d.orderId) {
        const fd = new FormData();
        fd.append('file', designFile);
        fd.append('printOrderId', d.orderId);
        if (d.customerId) fd.append('customerId', d.customerId);
        fd.append('notes', `Attached with order ${d.orderNumber}`);
        const uRes = await fetch('/api/design-files', { method: 'POST', body: fd });
        if (!uRes.ok) {
          const ud = await uRes.json().catch(() => ({}));
          toast({ title: `Order saved, design upload warning: ${ud.error || 'failed'}`, tone: 'warning' });
        }
      }

      toast({
        title: `Order ${d.orderNumber} & Job Card ${d.jobCardNumber} created!`,
        description: d.customerCreated
          ? `New customer "${d.customerName}" auto-saved${designFile ? ' + design uploaded' : ''}.`
          : `Linked to ${d.customerName}${designFile ? ' + design uploaded' : ''}.`,
        tone: 'success',
      });
      setLinkedCustomer(null);
      setDesignFile(null);
      setDesignChargeRupees(0);
      setExtraChargeRupees(0);
      setCashAdvanceRupees(0);
      setUpiAdvanceRupees(0);
      setBankAdvanceRupees(0);
      setShowBankInput(false);
      setForm((prev) => ({
        ...prev,
        customerName: '',
        customerMobile: '',
        customerAddress: '',
        widthFt: 0,
        heightFt: 0,
        qty: 0,
        dimensions: '',
        orderAmountRupees: 0,
        advanceRupees: 0,
      }));
      loadOrders();
      loadCustomers();
      setActiveTab('orders');
    } catch {
      toast({ title: 'Network error while creating order.', tone: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (orderId: string, newStatus: string) => {
    setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, status: newStatus } : o)));
    const res = await fetch(`/api/orders/${orderId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: newStatus }),
    });
    if (res.ok) toast({ title: `Status updated to ${newStatus.replace(/_/g, ' ')}`, tone: 'info' });
  };

  const openConvertModal = (o: Record<string, unknown>) => {
    const rem = Math.max(0, Number(o.remaining_paise || 0)) / 100;
    setConvertTarget(o);
    setConvPayMode(rem > 0 ? 'cash' : 'credit');
    setConvPayAmt(rem);
    setConvSplitOn(false);
    setConvPay2Mode('upi');
    setConvPay2Amt(0);
    setConvGst(false);
    setConvDelivered(true);
  };

  const handleConvertToBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertTarget) return;
    setConverting(true);
    try {
      const payments = [];
      if (convPayMode !== 'credit' && convPayAmt > 0) {
        payments.push({ method: convPayMode, amountRupees: convPayAmt });
      }
      if (convSplitOn && convPay2Amt > 0) {
        payments.push({ method: convPay2Mode, amountRupees: convPay2Amt });
      }
      const res = await fetch(`/api/orders/${String(convertTarget.id)}/convert-to-bill`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          isGstInvoice: convGst,
          markDelivered: convDelivered,
          payments,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        toast({ title: d.error || 'Could not convert order to bill', tone: 'error' });
        return;
      }
      toast({
        title: `Invoice ${d.invoiceNumber || ''} created!`,
        description: 'Advance adjusted cleanly without double-counting.',
        tone: 'success',
      });
      setConvertTarget(null);
      loadOrders();
      if (d.invoiceId) router.push(`/invoices/${d.invoiceId}`);
    } finally {
      setConverting(false);
    }
  };

  const filtered = orders.filter((o) => {
    const st = String(o.status || '');
    const closed = ['delivered', 'cancelled', 'returned'].includes(st);
    const dDate = String(o.delivery_date || '').slice(0, 10);
    if (statusFilter && st !== statusFilter) return false;
    if (quickStrip === 'today' && !(!closed && dDate === today)) return false;
    if (quickStrip === 'overdue' && !(!closed && dDate && dDate < today)) return false;
    if (quickStrip === 'urgent' && !(!closed && o.priority === 'urgent')) return false;
    if (quickStrip === 'balance' && !(!['cancelled', 'returned'].includes(st) && Number(o.remaining_paise || 0) > 0)) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      String(o.order_number).toLowerCase().includes(q) ||
      String(o.customer_name || '').toLowerCase().includes(q) ||
      String(o.customer_mobile || '').toLowerCase().includes(q) ||
      String(o.service_type || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Print Orders"
        subtitle="Customer lookup, design upload, split advance, UPI QR & 1-click Bill Conversion"
        actions={
          <div className="flex items-center gap-2">
            {activeTab === 'orders' ? (
              <Button
                size="sm"
                onClick={() => setActiveTab('studio')}
                className="whitespace-nowrap bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-white border-0 shadow-sm"
              >
                <Plus className="h-4 w-4" /> New Print Order
              </Button>
            ) : (
              <Button size="sm" variant="outline" onClick={() => setActiveTab('orders')} className="whitespace-nowrap">
                <ClipboardList className="h-4 w-4" /> View Orders ({orders.length})
              </Button>
            )}
          </div>
        }
      />

      {/* #7 — Today / Overdue / Urgent / Balance Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => { setActiveTab('orders'); setQuickStrip((p) => (p === 'today' ? '' : 'today')); }}
          className={`text-left p-3.5 rounded-2xl border transition-all ${
            quickStrip === 'today'
              ? 'bg-cyan-500/15 border-cyan-500/60 shadow-sm'
              : 'bg-surface-card border-surface-border hover:border-cyan-500/40'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-semibold text-ink-subtle">
            <span>Aaj Ki Delivery</span>
            <CalendarClock className="h-4 w-4 text-cyan" />
          </div>
          <div className="font-display font-extrabold text-2xl text-ink mt-1">{stripCounts.todayCnt}</div>
        </button>

        <button
          type="button"
          onClick={() => { setActiveTab('orders'); setQuickStrip((p) => (p === 'overdue' ? '' : 'overdue')); }}
          className={`text-left p-3.5 rounded-2xl border transition-all ${
            quickStrip === 'overdue'
              ? 'bg-red-500/15 border-red-500/60 shadow-sm'
              : 'bg-surface-card border-surface-border hover:border-red-500/40'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-semibold text-ink-subtle">
            <span>Overdue Orders</span>
            <AlertTriangle className="h-4 w-4 text-danger" />
          </div>
          <div className="font-display font-extrabold text-2xl text-danger mt-1">{stripCounts.overdueCnt}</div>
        </button>

        <button
          type="button"
          onClick={() => { setActiveTab('orders'); setQuickStrip((p) => (p === 'urgent' ? '' : 'urgent')); }}
          className={`text-left p-3.5 rounded-2xl border transition-all ${
            quickStrip === 'urgent'
              ? 'bg-amber-500/15 border-amber-500/60 shadow-sm'
              : 'bg-surface-card border-surface-border hover:border-amber-500/40'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-semibold text-ink-subtle">
            <span>Urgent Priority</span>
            <ClipboardList className="h-4 w-4 text-amber-500" />
          </div>
          <div className="font-display font-extrabold text-2xl text-amber-600 dark:text-amber-400 mt-1">{stripCounts.urgentCnt}</div>
        </button>

        <button
          type="button"
          onClick={() => { setActiveTab('orders'); setQuickStrip((p) => (p === 'balance' ? '' : 'balance')); }}
          className={`text-left p-3.5 rounded-2xl border transition-all ${
            quickStrip === 'balance'
              ? 'bg-emerald-500/15 border-emerald-500/60 shadow-sm'
              : 'bg-surface-card border-surface-border hover:border-emerald-500/40'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-semibold text-ink-subtle">
            <span>Balance Baki</span>
            <Wallet className="h-4 w-4 text-emerald-green" />
          </div>
          <div className="font-display font-extrabold text-xl text-emerald-700 dark:text-emerald-300 mt-1 font-mono">
            {formatINR(stripCounts.balancePaise)}
          </div>
        </button>
      </div>

      {/* Unified 2-Tab Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex p-1 rounded-2xl bg-surface-high border border-surface-border">
          <button
            type="button"
            onClick={() => setActiveTab('orders')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all ${
              activeTab === 'orders' ? 'bg-surface-card text-ink shadow-sm' : 'text-ink-subtle hover:text-ink'
            }`}
          >
            <ClipboardList className="h-3.5 w-3.5" />
            All Print Orders ({orders.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('studio')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all ${
              activeTab === 'studio'
                ? 'bg-gradient-to-r from-emerald-500 to-teal-500 text-white shadow-sm'
                : 'text-ink-subtle hover:text-ink'
            }`}
          >
            <Plus className="h-3.5 w-3.5" />
            New Print Order
          </button>
        </div>
        {quickStrip && (
          <Button size="sm" variant="ghost" onClick={() => setQuickStrip('')}>
            <X className="h-3.5 w-3.5" /> Clear filter ({quickStrip})
          </Button>
        )}
      </div>

      {activeTab === 'studio' ? (
        <div className="space-y-4">
          <div className="max-w-3xl mx-auto">
            {/* Customer Name + Mobile + Design Upload + Split Advance */}
            <Card className="p-5 sm:p-6 space-y-4 border-emerald-500/25">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-surface-border">
                <div className="flex items-center gap-2.5">
                  <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-500 text-white flex items-center justify-center shrink-0">
                    <ClipboardList className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="font-display font-bold text-base text-ink">New Print Order</h2>
                    <p className="text-[11px] text-ink-subtle">Auto-finds or creates customer · Press Alt+N anytime</p>
                  </div>
                </div>
                {linkedCustomer ? (
                  <Badge tone="green" className="shrink-0"><UserCheck className="h-3 w-3" /> Existing</Badge>
                ) : form.customerName.trim().length >= 2 ? (
                  <Badge tone="cyan" className="shrink-0"><UserPlus className="h-3 w-3" /> New</Badge>
                ) : null}
              </div>

              <form onSubmit={handleCreate} className="space-y-3.5">
                {/* Customer Mobile + Name */}
                <div className="rounded-2xl bg-surface-low border border-surface-border p-3.5 space-y-3">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                    Customer Details
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <Label htmlFor="order-cust-mobile">Mobile Number</Label>
                      <div className="relative">
                        <Phone className="h-3.5 w-3.5 text-ink-subtle absolute left-3 top-3" />
                        <Input
                          id="order-cust-mobile"
                          type="tel"
                          placeholder="9876543210"
                          value={form.customerMobile}
                          onChange={(e) => handleMobileChange(e.target.value)}
                          onFocus={() => setCustomerSearchOpen(true)}
                          className="pl-9 font-mono"
                        />
                      </div>
                    </div>
                    <div>
                      <Label htmlFor="order-cust-name">Customer Name *</Label>
                      <Input
                        id="order-cust-name"
                        required
                        placeholder="Enter name or pick..."
                        value={form.customerName}
                        onFocus={() => setCustomerSearchOpen(true)}
                        onBlur={() => setTimeout(() => setCustomerSearchOpen(false), 180)}
                        onChange={(e) => {
                          setForm((prev) => ({ ...prev, customerName: e.target.value }));
                          setLinkedCustomer(null);
                        }}
                      />
                    </div>
                  </div>

                  {customerSearchOpen && customerMatches.length > 0 && (
                    <div className="rounded-xl border border-surface-border bg-surface-card shadow-lg max-h-40 overflow-y-auto divide-y divide-surface-border">
                      {customerMatches.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setLinkedCustomer(c);
                            setForm((prev) => ({
                              ...prev,
                              customerName: c.name,
                              customerMobile: c.mobile || prev.customerMobile,
                              customerAddress: c.address || prev.customerAddress,
                            }));
                            setCustomerSearchOpen(false);
                          }}
                          className="w-full px-3 py-2 text-left hover:bg-surface-low flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="font-semibold text-ink truncate">{c.name}</span>
                          <span className="font-mono text-[11px] text-ink-subtle shrink-0">{c.mobile || 'No mobile'}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {linkedCustomer && Number(linkedCustomer.outstanding_paise || 0) > 0 && (
                    <div className="text-[11px] text-amber-700 dark:text-amber-300 font-medium">
                      Previous Khata Balance: {formatINR(Number(linkedCustomer.outstanding_paise))}
                    </div>
                  )}

                  <Input
                    aria-label="Customer address"
                    placeholder="Address / village / market (optional)"
                    value={form.customerAddress}
                    onChange={(e) => setForm((prev) => ({ ...prev, customerAddress: e.target.value }))}
                  />
                </div>

                {/* Job Fields — Presets + All DB Services + Custom Option inside Service Type */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                  <div className="space-y-2">
                    <div>
                      <Label htmlFor="order-service-select">Service Type (DB Rates + Custom)</Label>
                      <Select
                        id="order-service-select"
                        value={isCustomService ? '__custom__' : matchedDbService?.id || ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '__custom__') {
                            setIsCustomService(true);
                            setForm((prev) => ({ ...prev, serviceId: '', serviceType: '', material: '' }));
                            return;
                          }
                          const picked = services.find((s) => s.id === val);
                          if (picked) applyPreset(picked);
                        }}
                      >
                        <optgroup label="Quick Counter Presets (Live DB Rates)">
                          {presetServices.map((s) => (
                            <option key={`preset-${s.id}`} value={s.id}>
                              {s.name} — ₹{Number(s.selling_price_paise || 0) / 100}/{s.pricing_unit.replace('_', ' ')}
                            </option>
                          ))}
                        </optgroup>
                        {services.some((s) => !presetServices.some((p) => p.id === s.id)) && (
                          <optgroup label="All Printing Services (DB)">
                            {services
                              .filter((s) => !presetServices.some((p) => p.id === s.id))
                              .map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name} — ₹{Number(s.selling_price_paise || 0) / 100}/{s.pricing_unit.replace('_', ' ')}
                                </option>
                              ))}
                          </optgroup>
                        )}
                        <option value="__custom__">+ Custom Service (Apna naam likho...)</option>
                      </Select>
                    </div>
                    {isCustomService && (
                      <Input
                        autoFocus
                        required
                        aria-label="Custom service name"
                        placeholder="Custom service name likho (e.g. Flex Standee, Wall Poster...)"
                        value={form.serviceType}
                        onChange={(e) => setForm((prev) => ({ ...prev, serviceType: e.target.value }))}
                      />
                    )}
                  </div>
                  <div>
                    <Label>Priority</Label>
                    <Select value={form.priority} onChange={(e) => setForm((prev) => ({ ...prev, priority: e.target.value }))}>
                      <option value="normal">Normal</option>
                      <option value="high">High</option>
                      <option value="urgent">Urgent</option>
                    </Select>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div>
                      <Label>Width (ft)</Label>
                      <NumericInput
                        value={form.widthFt}
                        min={0}
                        placeholder="Width"
                        onValueChange={(v) => applyDimensionsAndRate(v, form.heightFt, form.qty, ratePerSqFt, designChargeRupees, extraChargeRupees, v > 0 && form.heightFt > 0)}
                      />
                    </div>
                    <div>
                      <Label>Height (ft)</Label>
                      <NumericInput
                        value={form.heightFt}
                        min={0}
                        placeholder="Height"
                        onValueChange={(v) => applyDimensionsAndRate(form.widthFt, v, form.qty, ratePerSqFt, designChargeRupees, extraChargeRupees, form.widthFt > 0 && v > 0)}
                      />
                    </div>
                    <div>
                      <Label>Qty</Label>
                      <NumericInput
                        value={form.qty}
                        min={0}
                        allowDecimal={false}
                        placeholder="Qty"
                        onValueChange={(v) => applyDimensionsAndRate(form.widthFt, form.heightFt, v, ratePerSqFt, designChargeRupees, extraChargeRupees, isAreaMode)}
                      />
                    </div>
                    <div>
                      <Label>{isAreaMode ? 'Rate (₹/sq.ft)' : 'Rate (₹/unit)'}</Label>
                      <NumericInput
                        value={ratePerSqFt}
                        min={0}
                        onValueChange={(v) => applyDimensionsAndRate(form.widthFt, form.heightFt, form.qty, v, designChargeRupees, extraChargeRupees, isAreaMode)}
                      />
                    </div>
                  </div>

                  {/* Design Charges & Extra Charges */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <Label>Design Charge (₹)</Label>
                      <NumericInput
                        value={designChargeRupees}
                        min={0}
                        placeholder="0"
                        onValueChange={(v) => applyDimensionsAndRate(form.widthFt, form.heightFt, form.qty, ratePerSqFt, v, extraChargeRupees, isAreaMode)}
                      />
                    </div>
                    <div>
                      <Label>Extra Charges (₹)</Label>
                      <NumericInput
                        value={extraChargeRupees}
                        min={0}
                        placeholder="Eyelets / Frame / Delivery"
                        onValueChange={(v) => applyDimensionsAndRate(form.widthFt, form.heightFt, form.qty, ratePerSqFt, designChargeRupees, v, isAreaMode)}
                      />
                    </div>
                  </div>

                  {/* Compact Live Auto-Calculation Line */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-cyan-500/10 border border-cyan-500/20 px-3 py-2 text-[11.5px] font-mono">
                    <span className="text-ink-muted">
                      {isAreaMode && form.widthFt > 0 && form.heightFt > 0 ? (
                        <>
                          {form.widthFt} × {form.heightFt} ft × {form.qty > 0 ? form.qty : 1} ={' '}
                          <strong className="text-ink">{Number((form.widthFt * form.heightFt * (form.qty > 0 ? form.qty : 1)).toFixed(2))} sq.ft</strong>{' '}
                          × ₹{ratePerSqFt}
                        </>
                      ) : !isAreaMode && form.qty > 0 ? (
                        <>
                          {form.qty} × ₹{ratePerSqFt}
                        </>
                      ) : (
                        <>Rate: ₹{ratePerSqFt}/{isAreaMode ? 'sq.ft' : 'unit'} — Enter size &amp; qty</>
                      )}
                      {designChargeRupees > 0 ? <> + Design ₹{designChargeRupees}</> : null}
                      {extraChargeRupees > 0 ? <> + Extra ₹{extraChargeRupees}</> : null}
                      {' = '}
                      <strong className="text-electric-blue dark:text-cyan">
                        ₹{(
                          Math.round(
                            ((isAreaMode && form.widthFt > 0 && form.heightFt > 0
                              ? form.widthFt * form.heightFt * (form.qty > 0 ? form.qty : 1) * ratePerSqFt
                              : !isAreaMode && form.qty > 0
                              ? form.qty * ratePerSqFt
                              : 0) +
                              designChargeRupees +
                              extraChargeRupees) *
                              100
                          ) / 100
                        ).toFixed(2)}
                      </strong>
                    </span>
                    {rateDiffersFromDb && (
                      <button
                        type="button"
                        disabled={savingRate}
                        onClick={saveOrderRateToDb}
                        className="px-2 py-0.5 rounded-full bg-emerald-500 hover:bg-emerald-600 text-white font-sans font-bold text-[10.5px] transition-colors disabled:opacity-60"
                      >
                        {savingRate ? 'Saving...' : `Save ₹${ratePerSqFt} to DB`}
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <Label>Delivery Date</Label>
                    <Input type="date" value={form.deliveryDate} onChange={(e) => setForm((prev) => ({ ...prev, deliveryDate: e.target.value }))} />
                  </div>
                  <div>
                    <Label>Material</Label>
                    <Input value={form.material} onChange={(e) => setForm((prev) => ({ ...prev, material: e.target.value }))} />
                  </div>
                </div>

                {/* #2 — Design File Attachment straight inside Print Order */}
                <div className="rounded-2xl bg-surface-low border border-dashed border-surface-border p-3 flex items-center justify-between gap-3">
                  <label className="flex items-center gap-2.5 cursor-pointer min-w-0 flex-1">
                    <div className="h-9 w-9 rounded-xl bg-purple-500/15 text-purple flex items-center justify-center shrink-0">
                      <Upload className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-ink truncate">
                        {designFile ? designFile.name : 'Attach Customer Design File (Optional)'}
                      </div>
                      <div className="text-[10px] text-ink-subtle">JPG, PNG, PDF, SVG, CDR, PSD, AI (max 25 MB)</div>
                    </div>
                    <input
                      type="file"
                      accept=".jpg,.jpeg,.png,.pdf,.svg,.cdr,.psd,.ai,.webp"
                      className="hidden"
                      onChange={(e) => setDesignFile(e.target.files?.[0] || null)}
                    />
                  </label>
                  {designFile && (
                    <button type="button" onClick={() => setDesignFile(null)} className="text-ink-subtle hover:text-danger">
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>

                {/* Payment Summary + Direct Split (Cash + UPI) + Always-Visible Dynamic UPI QR */}
                <div className="rounded-2xl bg-surface-low border border-surface-border p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
                      Payment &amp; Split Bill (Cash + UPI)
                    </span>
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setAutoBalanceSplit((s) => !s)}
                        title="ON: Total fixed rehta hai, Cash dalte hi UPI auto-balance hota hai. OFF: Partial/Udhaar advance mode."
                        className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold border transition-colors ${
                          autoBalanceSplit
                            ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                            : 'border-surface-border bg-surface-card text-ink-subtle'
                        }`}
                      >
                        Auto-Split: {autoBalanceSplit ? 'ON' : 'OFF'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCashAdvanceRupees(Number(form.orderAmountRupees || 0));
                          setUpiAdvanceRupees(0);
                          setBankAdvanceRupees(0);
                        }}
                        className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold border border-surface-border bg-surface-card hover:border-emerald-500/50 text-ink-muted hover:text-ink transition-colors"
                      >
                        Full Cash
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCashAdvanceRupees(0);
                          setUpiAdvanceRupees(Number(form.orderAmountRupees || 0));
                          setBankAdvanceRupees(0);
                        }}
                        className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold border border-surface-border bg-surface-card hover:border-cyan-500/50 text-ink-muted hover:text-ink transition-colors"
                      >
                        Full UPI
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const half = Math.round((Number(form.orderAmountRupees || 0) / 2) * 100) / 100;
                          setCashAdvanceRupees(half);
                          setUpiAdvanceRupees(Math.round((Number(form.orderAmountRupees || 0) - half) * 100) / 100);
                          setBankAdvanceRupees(0);
                        }}
                        className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold border border-purple-500/35 bg-purple-500/10 text-purple hover:bg-purple-500/20 transition-colors"
                      >
                        50/50 Split
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowBankInput((b) => !b)}
                        className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold border transition-colors ${
                          showBankInput ? 'bg-blue-500/15 border-blue-500/40 text-electric-blue' : 'border-surface-border bg-surface-card text-ink-subtle hover:text-ink'
                        }`}
                      >
                        + Bank
                      </button>
                    </div>
                  </div>

                  <div className={`grid gap-2.5 ${showBankInput ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'}`}>
                    <div>
                      <Label>Total (₹)</Label>
                      <NumericInput
                        required
                        min={0}
                        value={form.orderAmountRupees}
                        onValueChange={(v) => {
                          setForm((prev) => ({ ...prev, orderAmountRupees: v }));
                          syncPaymentsToTotal(v);
                        }}
                        className="font-bold"
                      />
                    </div>
                    <div>
                      <Label>Cash (₹)</Label>
                      <NumericInput
                        min={0}
                        max={Math.max(0, Number(form.orderAmountRupees || 0))}
                        placeholder="0"
                        value={cashAdvanceRupees}
                        onValueChange={handleCashChange}
                      />
                    </div>
                    <div>
                      <Label>UPI / QR (₹)</Label>
                      <NumericInput
                        min={0}
                        max={Math.max(0, Number(form.orderAmountRupees || 0))}
                        placeholder="0"
                        value={upiAdvanceRupees}
                        onValueChange={handleUpiChange}
                      />
                    </div>
                    {showBankInput && (
                      <div>
                        <Label>Bank (₹)</Label>
                        <NumericInput
                          min={0}
                          max={Math.max(0, Number(form.orderAmountRupees || 0))}
                          placeholder="0"
                          value={bankAdvanceRupees}
                          onValueChange={handleBankChange}
                        />
                      </div>
                    )}
                  </div>

                  {/* Direct Live Dynamic UPI QR — Always Visible */}
                  {defaultUpi ? (
                    <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-3 rounded-xl bg-white text-slate-900 border border-slate-200">
                      <div className="shrink-0 self-center sm:self-auto">
                        <QrCodeImage
                          value={buildUpiUri({
                            upiId: defaultUpi.upi_id,
                            payeeName: defaultUpi.payee_name,
                            amountPaise: qrDisplayAmount > 0 ? toPaise(qrDisplayAmount) : 0,
                            note: `Print Order ${form.customerName || ''}`.trim(),
                          })}
                          size={96}
                        />
                      </div>
                      <div className="text-[11.5px] leading-snug space-y-1 flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="font-display font-extrabold text-sm text-slate-900">
                            {upiAdvanceRupees > 0
                              ? `Scan UPI: ₹${upiAdvanceRupees.toFixed(2)}`
                              : balanceDueRupees > 0
                              ? `Scan Balance: ₹${balanceDueRupees.toFixed(2)}`
                              : `Scan Total: ₹${Number(form.orderAmountRupees || 0).toFixed(2)}`}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                            LIVE QR
                          </span>
                        </div>
                        <div className="font-mono text-xs text-slate-700 truncate">{defaultUpi.upi_id} · {defaultUpi.payee_name}</div>
                        <div className="text-[10.5px] text-amber-700">
                          Verify payment received in your UPI app before saving order.
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-surface-border p-2.5 text-[11px] text-ink-subtle flex items-center justify-between gap-2">
                      <span>No UPI ID configured yet for live QR code.</span>
                      <Link href="/upi-settings" className="text-electric-blue font-semibold hover:underline">
                        Add UPI ID →
                      </Link>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-2 border-t border-surface-border">
                    <span className="text-ink-subtle">
                      Received: <strong className="font-mono text-emerald-700 dark:text-emerald-300">₹{totalAdvanceRupees.toFixed(2)}</strong>
                      {cashAdvanceRupees > 0 && upiAdvanceRupees > 0 ? (
                        <span className="text-[11px] text-ink-subtle ml-1">
                          (Cash ₹{cashAdvanceRupees} + UPI ₹{upiAdvanceRupees})
                        </span>
                      ) : null}
                    </span>
                    <span className="text-ink-subtle">
                      Balance Due:{' '}
                      <strong className={`font-mono ${balanceDueRupees > 0 ? 'text-danger' : 'text-emerald-green'}`}>
                        ₹{balanceDueRupees.toFixed(2)}
                      </strong>
                    </span>
                  </div>
                </div>

                <div>
                  <Label>Design / Printing Notes</Label>
                  <Textarea
                    rows={2}
                    value={form.instructions}
                    onChange={(e) => setForm((prev) => ({ ...prev, instructions: e.target.value }))}
                    placeholder="Color, eyelets, cutting, delivery instructions..."
                  />
                </div>

                <Button
                  type="submit"
                  size="lg"
                  disabled={submitting}
                  className="w-full h-11 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-white border-0 shadow-sm"
                >
                  <Plus className="h-4 w-4" />
                  {submitting ? 'Saving Order & Design...' : 'Save Print Order & Job Card'}
                </Button>
              </form>
            </Card>
          </div>
        </div>
      ) : (
        <>
          <Card className="p-3.5 flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-ink-subtle absolute left-3 top-3" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search order #, customer name, mobile number, or service..."
                className="pl-9"
              />
            </div>
            <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="sm:w-48">
              <option value="">All Statuses ({orders.length})</option>
              {PRINT_ORDER_STATUSES.map((st) => (
                <option key={st.key} value={st.key}>{st.label}</option>
              ))}
            </Select>
          </Card>

          {filtered.length === 0 ? (
            <Card className="p-10 text-center space-y-3">
              <div className="h-12 w-12 rounded-2xl bg-emerald-500/15 text-emerald-green flex items-center justify-center mx-auto">
                <ClipboardList className="h-6 w-6" />
              </div>
              <div className="font-display font-bold text-base text-ink">No print orders found</div>
              <p className="text-xs text-ink-subtle max-w-sm mx-auto">
                Create your first Print Order with Customer Name &amp; Mobile, 1-tap rate presets, or directly from Flex Calculator.
              </p>
              <Button
                size="sm"
                onClick={() => setActiveTab('studio')}
                className="bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-white border-0"
              >
                <Plus className="h-4 w-4" /> New Print Order
              </Button>
            </Card>
          ) : (
            <>
              {/* Desktop Table */}
              <Card className="hidden md:block overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-surface-low border-b border-surface-border text-[11px] uppercase tracking-wider text-ink-subtle">
                      <tr>
                        <th className="py-3 px-4 text-left whitespace-nowrap">Order #</th>
                        <th className="py-3 px-4 text-left whitespace-nowrap">Customer &amp; Mobile</th>
                        <th className="py-3 px-4 text-left whitespace-nowrap">Job Details</th>
                        <th className="py-3 px-4 text-left whitespace-nowrap">Delivery</th>
                        <th className="py-3 px-4 text-right whitespace-nowrap">Amount</th>
                        <th className="py-3 px-4 text-center whitespace-nowrap">Status</th>
                        <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-surface-border">
                      {filtered.map((o) => {
                        const st = PRINT_ORDER_STATUSES.find((s) => s.key === o.status);
                        const mobile = String(o.customer_mobile || '');
                        const waDigits = mobile.replace(/\D/g, '').slice(-10);
                        const remPaise = Number(o.remaining_paise || 0);
                        return (
                          <tr key={String(o.id)} className="hover:bg-surface-low/60">
                            <td className="py-3 px-4 whitespace-nowrap">
                              <div className="font-mono font-bold text-electric-blue">{String(o.order_number)}</div>
                              <div className="text-[10px] font-mono text-ink-subtle flex items-center gap-1.5">
                                {String(o.job_card_number || '')}
                                {Number(o.design_file_count || 0) > 0 && (
                                  <span className="inline-flex items-center gap-0.5 text-purple font-semibold">
                                    <Paperclip className="h-2.5 w-2.5" />{Number(o.design_file_count)}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              <div className="font-semibold text-ink">{String(o.customer_name)}</div>
                              {mobile ? (
                                <a href={`tel:${mobile}`} className="text-[11px] font-mono text-ink-subtle hover:text-electric-blue flex items-center gap-1 mt-0.5">
                                  <Phone className="h-3 w-3" /> {mobile}
                                </a>
                              ) : (
                                <span className="text-[11px] text-ink-subtle">No mobile</span>
                              )}
                            </td>
                            <td className="py-3 px-4 min-w-[170px]">
                              <div className="text-xs font-semibold text-ink">{String(o.service_type)}</div>
                              <div className="text-[11px] text-ink-subtle whitespace-nowrap">
                                {String(o.dimensions || '')} · Qty {String(o.qty)}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-xs whitespace-nowrap">
                              <div>{o.delivery_date ? formatDateIST(String(o.delivery_date)) : '—'}</div>
                              {o.priority === 'urgent' && <Badge tone="red" className="mt-1">URGENT</Badge>}
                            </td>
                            <td className="py-3 px-4 text-right font-mono text-xs whitespace-nowrap">
                              <div className="font-bold text-ink">{formatINR(Number(o.order_amount_paise))}</div>
                              <div className={remPaise > 0 ? 'text-danger font-semibold' : 'text-emerald-green'}>
                                {remPaise > 0 ? `Bal: ${formatINR(remPaise)}` : 'Paid'}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-center whitespace-nowrap">
                              <select
                                value={String(o.status)}
                                onChange={(e) => handleStatusChange(String(o.id), e.target.value)}
                                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border border-surface-border focus:outline-none cursor-pointer ${st?.bg || 'bg-surface-high text-ink'}`}
                              >
                                {PRINT_ORDER_STATUSES.map((s) => (
                                  <option key={s.key} value={s.key} className="bg-surface-card text-ink">{s.label}</option>
                                ))}
                              </select>
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                {o.invoice_id ? (
                                  <Link href={`/invoices/${String(o.invoice_id)}`}>
                                    <Button size="sm" variant="outline" className="text-electric-blue" title="View Converted Invoice">
                                      <ReceiptIndianRupee className="h-3.5 w-3.5" /> {String(o.invoice_number || 'Bill')}
                                    </Button>
                                  </Link>
                                ) : (
                                  <Button size="sm" variant="emerald" onClick={() => openConvertModal(o)} title="Convert Order to Bill">
                                    <ReceiptIndianRupee className="h-3.5 w-3.5" /> Bill
                                  </Button>
                                )}
                                {remPaise > 0 && defaultUpi && (
                                  <Button size="sm" variant="outline" onClick={() => setQrOrder(o)} title="Show Balance UPI QR">
                                    <QrCode className="h-3.5 w-3.5" />
                                  </Button>
                                )}
                                <Button size="sm" variant="outline" onClick={() => handleRepeatOrder(o)} title="Repeat / Duplicate Order">
                                  <Copy className="h-3.5 w-3.5" />
                                </Button>
                                {waDigits.length === 10 && (
                                  <a
                                    href={`https://wa.me/91${waDigits}?text=${encodeURIComponent(
                                      `PRINT HUB Update: Order ${o.order_number} (${o.service_type}) status "${st?.label || o.status}". Total: ${formatINR(Number(o.order_amount_paise))}, Balance: ${formatINR(remPaise)}.`
                                    )}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                  >
                                    <Button size="sm" variant="outline" className="text-emerald-600 dark:text-emerald-400">
                                      <MessageCircle className="h-3.5 w-3.5" />
                                    </Button>
                                  </a>
                                )}
                                <Link href={`/jobs/${o.id}`}>
                                  <Button size="sm" variant="outline"><Eye className="h-3.5 w-3.5" /></Button>
                                </Link>
                                <Button size="sm" variant="outline" onClick={() => setDeleteOrderTarget(o)} title="Delete Order" className="text-danger">
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>

              {/* Mobile Cards */}
              <div className="md:hidden space-y-3">
                {filtered.map((o) => {
                  const st = PRINT_ORDER_STATUSES.find((s) => s.key === o.status);
                  const mobile = String(o.customer_mobile || '');
                  const remPaise = Number(o.remaining_paise || 0);
                  return (
                    <Card key={String(o.id)} className="p-4 space-y-2.5">
                      <div className="flex justify-between items-start gap-2">
                        <div className="min-w-0">
                          <span className="font-mono font-bold text-electric-blue text-sm">{String(o.order_number)}</span>
                          <div className="font-bold text-ink text-sm truncate">{String(o.customer_name)}</div>
                          {mobile && <a href={`tel:${mobile}`} className="text-xs font-mono text-electric-blue">{mobile}</a>}
                          <div className="text-xs text-ink-subtle">{String(o.service_type)} · {String(o.dimensions || '')}</div>
                        </div>
                        <div className="text-right font-mono text-xs shrink-0">
                          <div className="font-bold text-ink">{formatINR(Number(o.order_amount_paise))}</div>
                          <div className={remPaise > 0 ? 'text-danger' : 'text-emerald-green'}>
                            {remPaise > 0 ? `Bal: ${formatINR(remPaise)}` : 'Paid'}
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-surface-border">
                        <select
                          value={String(o.status)}
                          onChange={(e) => handleStatusChange(String(o.id), e.target.value)}
                          className={`px-2 py-1 rounded-full text-xs font-semibold border border-surface-border ${st?.bg || ''}`}
                        >
                          {PRINT_ORDER_STATUSES.map((s) => (
                            <option key={s.key} value={s.key} className="bg-surface-card text-ink">{s.label}</option>
                          ))}
                        </select>
                        <div className="flex items-center gap-1.5">
                          {o.invoice_id ? (
                            <Link href={`/invoices/${String(o.invoice_id)}`}><Button size="sm" variant="outline"><ReceiptIndianRupee className="h-3.5 w-3.5" /></Button></Link>
                          ) : (
                            <Button size="sm" variant="emerald" onClick={() => openConvertModal(o)}>Bill</Button>
                          )}
                          <Button size="sm" variant="outline" onClick={() => handleRepeatOrder(o)}><Copy className="h-3.5 w-3.5" /></Button>
                          <Link href={`/jobs/${o.id}`}><Button size="sm" variant="outline"><Eye className="h-3.5 w-3.5" /></Button></Link>
                          <Button size="sm" variant="outline" onClick={() => setDeleteOrderTarget(o)} className="text-danger"><Trash2 className="h-3.5 w-3.5" /></Button>
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>
            </>
          )}
        </>
      )}

      {/* #1 — Convert Order to Bill Modal (with Split Payment!) */}
      <Modal
        open={Boolean(convertTarget)}
        onClose={() => !converting && setConvertTarget(null)}
        title={`Convert ${String(convertTarget?.order_number || '')} → Invoice`}
        subtitle="Advance already paid is adjusted cleanly (zero double-counting)."
        maxWidth="max-w-md"
      >
        {convertTarget && (
          <form onSubmit={handleConvertToBill} className="space-y-3.5 text-xs">
            <div className="rounded-xl bg-surface-low border border-surface-border p-3 space-y-1">
              <div className="flex justify-between"><span>Order Total</span><strong className="font-mono">{formatINR(Number(convertTarget.order_amount_paise))}</strong></div>
              <div className="flex justify-between text-emerald-700 dark:text-emerald-300"><span>Advance Paid</span><strong className="font-mono">- {formatINR(Number(convertTarget.advance_paise))}</strong></div>
              <div className="flex justify-between pt-1 border-t border-surface-border text-sm"><span>Remaining Payable</span><strong className="font-mono text-danger">{formatINR(Number(convertTarget.remaining_paise))}</strong></div>
            </div>

            <div className="flex items-center justify-between">
              <span className="font-bold text-ink">Collect Balance Now</span>
              <button
                type="button"
                onClick={() => setConvSplitOn((s) => !s)}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                  convSplitOn ? 'bg-purple-500/15 text-purple border-purple-500/40' : 'bg-surface-low text-ink-subtle border-surface-border'
                }`}
              >
                <Split className="h-3 w-3" /> {convSplitOn ? 'Split Bill ON' : 'Split Bill'}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <Label>Payment 1 Mode</Label>
                <Select value={convPayMode} onChange={(e) => setConvPayMode(e.target.value)}>
                  <option value="cash">Cash</option>
                  <option value="upi">UPI / QR</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="debit_card">Card</option>
                  <option value="credit">Credit (Udhaar)</option>
                </Select>
              </div>
              <div>
                <Label>Amount 1 (₹)</Label>
                <NumericInput
                  min={0}
                  max={Math.max(0, Number(convertTarget.remaining_paise || 0) / 100)}
                  value={convPayAmt}
                  onValueChange={(v) => {
                    const rem = Math.max(0, Number(convertTarget.remaining_paise || 0) / 100);
                    const a1 = round2(Math.min(rem, Math.max(0, v)));
                    setConvPayAmt(a1);
                    if (convSplitOn) setConvPay2Amt(round2(Math.max(0, rem - a1)));
                  }}
                />
              </div>
            </div>

            {convSplitOn && (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <Label>Payment 2 Mode</Label>
                  <Select value={convPay2Mode} onChange={(e) => setConvPay2Mode(e.target.value)}>
                    <option value="upi">UPI / QR</option>
                    <option value="cash">Cash</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="debit_card">Card</option>
                  </Select>
                </div>
                <div>
                  <Label>Amount 2 (₹)</Label>
                  <NumericInput min={0} value={convPay2Amt} onValueChange={setConvPay2Amt} />
                </div>
              </div>
            )}

            <div className="flex items-center gap-4 pt-1">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={convDelivered} onChange={(e) => setConvDelivered(e.target.checked)} className="accent-emerald-500" />
                Mark Order Delivered
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={convGst} onChange={(e) => setConvGst(e.target.checked)} className="accent-electric-blue" />
                GST Invoice
              </label>
            </div>

            <Button type="submit" size="lg" variant="emerald" className="w-full" disabled={converting}>
              <ReceiptIndianRupee className="h-4 w-4" /> {converting ? 'Creating Invoice...' : 'Generate Invoice Now'}
            </Button>
          </form>
        )}
      </Modal>

      {/* #9 — Quick Dynamic UPI QR Modal for Order Balance */}
      <Modal
        open={Boolean(qrOrder)}
        onClose={() => setQrOrder(null)}
        title={`UPI QR — ${String(qrOrder?.order_number || '')}`}
        maxWidth="max-w-xs"
      >
        {qrOrder && defaultUpi && (
          <div className="text-center space-y-3">
            <div className="inline-block p-3 bg-white rounded-2xl border border-slate-200">
              <QrCodeImage
                value={buildUpiUri({
                  upiId: defaultUpi.upi_id,
                  payeeName: defaultUpi.payee_name,
                  amountPaise: Number(qrOrder.remaining_paise || 0),
                  note: `Order ${String(qrOrder.order_number)}`,
                })}
                size={180}
              />
            </div>
            <div>
              <div className="font-display font-extrabold text-xl text-ink font-mono">
                {formatINR(Number(qrOrder.remaining_paise || 0))}
              </div>
              <div className="text-xs font-mono text-ink-subtle">{defaultUpi.upi_id}</div>
              <div className="text-[11px] text-amber-700 dark:text-amber-300 mt-1">
                Verify payment in your UPI app before marking paid.
              </div>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={Boolean(deleteOrderTarget)} onClose={() => setDeleteOrderTarget(null)} title={`Delete Order ${String(deleteOrderTarget?.order_number || '')}?`}>
        <div className="space-y-4">
          <p className="text-sm text-ink-subtle">
            Delete print order <strong>{String(deleteOrderTarget?.order_number || '')}</strong> ({String(deleteOrderTarget?.customer_name || '')}) and its job card?
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDeleteOrderTarget(null)}>Cancel</Button>
            <Button variant="danger" onClick={handleDeleteOrder}>Yes, Delete</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
