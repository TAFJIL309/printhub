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
  Minus,
  MoreVertical,
  Paperclip,
  Pencil,
  Phone,
  Plus,
  QrCode,
  ReceiptIndianRupee,
  Search,
  Sparkles,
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
import {
  type PrintOrderItemEntry,
  computePrintOrderItemArea,
  computePrintOrderItemTotal,
  formatPrintOrderItemDims,
  parseOrderItemsFromRecord,
  summarizePrintOrderItems,
} from '@/lib/print-order-items';
import { buildOrderPdfBlob, sharePdfOnWhatsApp } from '@/lib/whatsapp-share';
import { useApp } from '@/components/providers/AppProvider';
import { QrCodeImage } from '@/components/common/QrCodeCanvas';
import { PrintQualityPicker } from '@/components/common/PrintQualityPicker';
import { SmartAutopilotPanel } from '@/components/common/SmartAutopilotPanel';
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
  cost_price_paise?: number;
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
  const [quickStrip, setQuickStrip] = useState<'' | 'today' | 'overdue' | 'active' | 'balance'>('');
  const [submitting, setSubmitting] = useState(false);
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [editingOrderMeta, setEditingOrderMeta] = useState<{
    orderNumber: string;
    invoiceNumber?: string | null;
    saleId?: string | null;
  } | null>(null);

  // Customer lookup & form
  const [customerSearchOpen, setCustomerSearchOpen] = useState(false);
  const [linkedCustomer, setLinkedCustomer] = useState<CustomerRow | null>(null);
  const [designFile, setDesignFile] = useState<File | null>(null);
  const [advanceMode, setAdvanceMode] = useState<'cash' | 'upi' | 'bank_transfer'>('cash');
  const [advanceAmountRupees, setAdvanceAmountRupees] = useState(0);
  const [orderPrintQuality, setOrderPrintQuality] = useState('Star');
  const [savingRateIdx, setSavingRateIdx] = useState<number | null>(null);

  const createBlankOrderItem = useCallback((seed?: Partial<PrintOrderItemEntry>): PrintOrderItemEntry => {
    const item: PrintOrderItemEntry = {
      serviceId: seed?.serviceId ?? null,
      serviceType: seed?.serviceType ?? 'Flex Banner Printing',
      material: seed?.material ?? 'Frontlit Flex 240 GSM',
      printQuality: seed?.printQuality ?? 'Star',
      widthFt: seed?.widthFt ?? 0,
      heightFt: seed?.heightFt ?? 0,
      qty: seed?.qty ?? 1,
      ratePerUnit: seed?.ratePerUnit ?? 15,
      isAreaMode: seed?.isAreaMode ?? true,
      designChargeRupees: seed?.designChargeRupees ?? 0,
      extraChargeRupees: seed?.extraChargeRupees ?? 0,
      dimensions: seed?.dimensions ?? '',
      isCustomService: seed?.isCustomService ?? false,
    };
    return {
      ...item,
      dimensions: formatPrintOrderItemDims(item),
      lineTotalRupees:
        seed?.lineTotalRupees !== undefined ? seed.lineTotalRupees : computePrintOrderItemTotal(item),
    };
  }, []);

  const [jobItems, setJobItems] = useState<PrintOrderItemEntry[]>(() => [
    {
      serviceId: null,
      serviceType: 'Flex Banner Printing',
      material: 'Frontlit Flex 240 GSM',
      printQuality: 'Star',
      widthFt: 0,
      heightFt: 0,
      qty: 1,
      ratePerUnit: 15,
      isAreaMode: true,
      designChargeRupees: 0,
      extraChargeRupees: 0,
      lineTotalRupees: 0,
      dimensions: '',
      isCustomService: false,
    },
  ]);

  const [form, setForm] = useState({
    customerName: '',
    customerMobile: '',
    customerAddress: '',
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

  // Quick QR & More menu state
  const [qrOrder, setQrOrder] = useState<Record<string, unknown> | null>(null);
  const [deleteOrderTarget, setDeleteOrderTarget] = useState<Record<string, unknown> | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [pendingConvertId, setPendingConvertId] = useState<string | null>(null);
  const [autopilotTick, setAutopilotTick] = useState(0);

  const handleDeleteOrder = async () => {
    if (!deleteOrderTarget) return;
    const res = await fetch(`/api/orders?id=${encodeURIComponent(String(deleteOrderTarget.id))}`, { method: 'DELETE' });
    const d = await res.json();
    if (!res.ok) return toast({ title: d.error || 'Delete failed', tone: 'error' });
    toast({ title: `Order ${String(deleteOrderTarget.order_number || '')} deleted!`, tone: 'success' });
    setDeleteOrderTarget(null);
    loadOrders();
    setAutopilotTick((t) => t + 1);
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
      const convId = qs.get('convert');
      if (convId) setPendingConvertId(convId);
      const flt = qs.get('filter');
      if (flt === 'today' || flt === 'overdue' || flt === 'active' || flt === 'balance') {
        setQuickStrip(flt);
      } else if (flt === 'urgent') {
        setQuickStrip('active');
      }
      const w = Number(qs.get('w'));
      const h = Number(qs.get('h'));
      const qty = Number(qs.get('qty'));
      const rateParam = Number(qs.get('rate'));
      const amt = Number(qs.get('amt'));
      const mat = qs.get('material');
      const qual = qs.get('quality');
      const svc = qs.get('service');
      const note = qs.get('note');
      const advParam = Number(qs.get('adv'));
      const payModeParam = qs.get('payMode');
      if (qual) setOrderPrintQuality(qual);
      if (payModeParam === 'cash' || payModeParam === 'upi' || payModeParam === 'bank_transfer') {
        setAdvanceMode(payModeParam);
      }
      if (advParam >= 0 && qs.has('adv')) {
        setAdvanceAmountRupees(amt > 0 ? Math.min(amt, advParam) : advParam);
      }
      if (w || h || qty || rateParam || amt || mat || qual || svc || note) {
        const useArea = w > 0 && h > 0 ? true : qs.has('amt') && (!w || !h) ? false : true;
        const firstItem = createBlankOrderItem({
          serviceType: svc || 'Flex Banner Printing',
          material: mat || 'Frontlit Flex 240 GSM',
          printQuality: qual || 'Star',
          widthFt: w > 0 ? w : 0,
          heightFt: h > 0 ? h : 0,
          qty: qty > 0 ? qty : 1,
          ratePerUnit: rateParam > 0 ? rateParam : 15,
          isAreaMode: useArea,
          lineTotalRupees: qs.has('amt') && amt >= 0 ? amt : undefined,
        });
        setJobItems([firstItem]);
        setForm((prev) => ({
          ...prev,
          orderAmountRupees: qs.has('amt') && amt >= 0 ? amt : Number(firstItem.lineTotalRupees || 0),
          instructions: note || prev.instructions,
        }));
      }
    }
  }, [loadOrders, loadCustomers, loadServices, createBlankOrderItem]);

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

  // #7 — Overdue / Today / Active Jobs / Balance counters
  const stripCounts = useMemo(() => {
    let todayCnt = 0;
    let overdueCnt = 0;
    let activeCnt = 0;
    let balancePaise = 0;
    for (const o of orders) {
      const st = String(o.status || '');
      const closed = ['delivered', 'cancelled', 'returned'].includes(st);
      const dDate = String(o.delivery_date || '').slice(0, 10);
      if (!closed && dDate === today) todayCnt++;
      if (!closed && dDate && dDate < today) overdueCnt++;
      if (!closed) activeCnt++;
      if (!['cancelled', 'returned'].includes(st) && Number(o.remaining_paise || 0) > 0) {
        balancePaise += Number(o.remaining_paise || 0);
      }
    }
    return { todayCnt, overdueCnt, activeCnt, balancePaise };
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

  const clampAdvanceToTotal = (newTotal: number) => {
    const t = round2(Math.max(0, newTotal));
    setAdvanceAmountRupees((prev) => (prev > t ? t : Math.max(0, prev)));
  };

  const syncOrderTotalFromItems = (nextItems: PrintOrderItemEntry[]) => {
    const summary = summarizePrintOrderItems(nextItems);
    setForm((prev) => ({
      ...prev,
      orderAmountRupees: summary.totalAmountRupees,
    }));
    clampAdvanceToTotal(summary.totalAmountRupees);
  };

  const updateJobItem = (index: number, patch: Partial<PrintOrderItemEntry>) => {
    setJobItems((prev) => {
      const next = prev.map((it, idx) => {
        if (idx !== index) return it;
        const merged: PrintOrderItemEntry = {
          ...it,
          ...patch,
        };
        if (patch.widthFt !== undefined || patch.heightFt !== undefined) {
          if (merged.widthFt > 0 && merged.heightFt > 0) merged.isAreaMode = true;
          else if (merged.widthFt === 0 && merged.heightFt === 0 && patch.isAreaMode === undefined) {
            // Preserve non-area mode for piece-priced services; keep area mode if service is area-based
          }
        }
        merged.dimensions = formatPrintOrderItemDims(merged);
        merged.lineTotalRupees = computePrintOrderItemTotal(merged);
        return merged;
      });
      syncOrderTotalFromItems(next);
      return next;
    });
  };

  const addJobItem = () => {
    setJobItems((prev) => {
      const last = prev[prev.length - 1];
      const nextItem = createBlankOrderItem({
        serviceId: last?.serviceId ?? null,
        serviceType: last?.serviceType ?? 'Flex Banner Printing',
        material: last?.material ?? 'Frontlit Flex 240 GSM',
        printQuality: orderPrintQuality || last?.printQuality || 'Star',
        ratePerUnit: last?.ratePerUnit ?? 15,
        isAreaMode: last?.isAreaMode ?? true,
        widthFt: 0,
        heightFt: 0,
        qty: 1,
        designChargeRupees: 0,
        extraChargeRupees: 0,
        isCustomService: last?.isCustomService ?? false,
      });
      const next = [...prev, nextItem];
      syncOrderTotalFromItems(next);
      return next;
    });
  };

  const handleOrderQualityChange = (q: string) => {
    setOrderPrintQuality(q);
    setJobItems((prev) => prev.map((it) => ({ ...it, printQuality: q })));
  };

  const extractCleanUserNote = (rawInstructions: string) => {
    const raw = rawInstructions.trim();
    if (!raw) return '';
    if (raw.includes(' | ')) {
      const parts = raw.split(' | ');
      const first = parts[0] || '';
      if (/^(Quality:|Design |Extra |Adv |Full Due )/i.test(first)) {
        return parts.slice(1).join(' | ').trim();
      }
    }
    if (/^(Quality:|Adv |Full Due )/i.test(raw) && !raw.includes(' | ')) {
      return '';
    }
    return raw;
  };

  const extractQualityFromOrder = (o: Record<string, unknown>, parsed: PrintOrderItemEntry[]) => {
    const fromItem = parsed.find((it) => (it.printQuality || '').trim())?.printQuality?.trim();
    if (fromItem) return fromItem;
    const instr = String(o.instructions || '');
    const m = instr.match(/Quality:\s*([^|·]+)/i);
    if (m?.[1]?.trim()) return m[1].split(',')[0].trim();
    return 'Star';
  };

  const resetStudioForm = () => {
    setEditingOrderId(null);
    setEditingOrderMeta(null);
    setLinkedCustomer(null);
    setDesignFile(null);
    setAdvanceAmountRupees(0);
    setAdvanceMode('cash');
    setOrderPrintQuality('Star');
    setJobItems([createBlankOrderItem({ printQuality: 'Star' })]);
    setForm((prev) => ({
      ...prev,
      customerName: '',
      customerMobile: '',
      customerAddress: '',
      deliveryDate: today,
      priority: 'normal',
      orderAmountRupees: 0,
      advanceRupees: 0,
      instructions: '',
    }));
  };

  const duplicateJobItem = (index: number) => {
    setJobItems((prev) => {
      const src = prev[index];
      if (!src) return prev;
      const copy = createBlankOrderItem({ ...src });
      const next = [...prev.slice(0, index + 1), copy, ...prev.slice(index + 1)];
      syncOrderTotalFromItems(next);
      return next;
    });
  };

  const removeJobItem = (index: number) => {
    setJobItems((prev) => {
      if (prev.length <= 1) return prev;
      const next = prev.filter((_, idx) => idx !== index);
      syncOrderTotalFromItems(next);
      return next;
    });
  };

  const getMatchedDbService = (item: PrintOrderItemEntry) =>
    services.find(
      (s) =>
        (item.serviceId && s.id === item.serviceId) ||
        s.name.toLowerCase() === item.serviceType.trim().toLowerCase()
    ) || null;

  const saveOrderRateToDb = async (index: number) => {
    const item = jobItems[index];
    if (!item) return;
    const matched = getMatchedDbService(item);
    setSavingRateIdx(index);
    try {
      const res = await fetch('/api/services', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: matched?.id || undefined,
          name: item.serviceType.trim() || 'Flex Banner Printing',
          materialType: item.material || item.serviceType.trim(),
          pricingUnit: item.isAreaMode ? 'sq_ft' : 'piece',
          sellingPriceRupees: item.ratePerUnit,
          isAreaBased: item.isAreaMode,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        toast({ title: d.error || 'Could not update rate', tone: 'error' });
        return;
      }
      toast({
        title: `DB Rate updated: ₹${item.ratePerUnit}/${item.isAreaMode ? 'sq.ft' : 'unit'}`,
        description: `Old rate replaced for "${d.name}".`,
        tone: 'success',
      });
      loadServices();
    } finally {
      setSavingRateIdx(null);
    }
  };

  // #5 — 1-Tap Counter Preset / Service select per item
  const applyPresetToItem = (index: number, s: ServiceRow, silent = false) => {
    const price = Number(s.selling_price_paise || 0) / 100;
    const isArea = Boolean(s.is_area_based) || s.pricing_unit === 'sq_ft';
    const current = jobItems[index];
    const nextQty = current && current.qty > 0 ? current.qty : 1;
    updateJobItem(index, {
      serviceId: s.id,
      serviceType: s.name,
      material: s.material_type || s.name,
      ratePerUnit: price,
      isAreaMode: isArea,
      isCustomService: false,
      qty: nextQty,
    });
    if (!silent) {
      toast({ title: `Item #${index + 1}: ${s.name} (₹${price}/${s.pricing_unit.replace('_', ' ')})`, tone: 'info' });
    }
  };

  const hydrateStudioFromOrder = (o: Record<string, unknown>, mode: 'repeat' | 'edit') => {
    const parsed = parseOrderItemsFromRecord(o).map((it) => {
      const svcMatch = services.find(
        (s) =>
          (it.serviceId && s.id === it.serviceId) ||
          s.name.toLowerCase() === it.serviceType.trim().toLowerCase()
      );
      return createBlankOrderItem({
        ...it,
        serviceId: it.serviceId || svcMatch?.id || null,
        isCustomService: !svcMatch,
      });
    });
    const qual = extractQualityFromOrder(o, parsed);
    const amt = Number(o.order_amount_paise || 0) / 100;
    const adv = mode === 'edit' ? Number(o.advance_paise || 0) / 100 : 0;

    setLinkedCustomer(
      customers.find((c) => c.id === String(o.customer_id)) || {
        id: String(o.customer_id || ''),
        name: String(o.customer_name || ''),
        mobile: o.customer_mobile ? String(o.customer_mobile) : null,
        address: o.customer_address ? String(o.customer_address) : null,
      }
    );
    setOrderPrintQuality(qual);
    setJobItems(
      parsed.length > 0
        ? parsed.map((it) => ({ ...it, printQuality: it.printQuality || qual }))
        : [createBlankOrderItem({ printQuality: qual })]
    );
    setForm({
      customerName: String(o.customer_name || ''),
      customerMobile: String(o.customer_mobile || ''),
      customerAddress: String(o.customer_address || ''),
      deliveryDate: mode === 'edit' && o.delivery_date ? String(o.delivery_date).slice(0, 10) : today,
      priority: 'normal',
      orderAmountRupees: amt,
      advanceRupees: adv,
      advanceMethod: String(o.advance_method || 'cash'),
      instructions: extractCleanUserNote(String(o.instructions || '')),
    });
    setDesignFile(null);
    setAdvanceAmountRupees(adv);
    setAdvanceMode('cash');
    if (mode === 'edit') {
      setEditingOrderId(String(o.id));
      setEditingOrderMeta({
        orderNumber: String(o.order_number || ''),
        invoiceNumber: o.invoice_number ? String(o.invoice_number) : null,
        saleId: o.sale_id ? String(o.sale_id) : null,
      });
    } else {
      setEditingOrderId(null);
      setEditingOrderMeta(null);
    }
    setActiveTab('studio');
    toast({
      title:
        mode === 'edit'
          ? `Editing ${String(o.order_number)} (${parsed.length} item${parsed.length === 1 ? '' : 's'})`
          : `Copied ${String(o.order_number)} (${parsed.length} item${parsed.length === 1 ? '' : 's'})!`,
      description: mode === 'edit' ? 'Update size, quality, items, or amount and save.' : 'Adjust qty/size/date and save.',
      tone: 'info',
    });
  };

  // #3 — 1-Click Repeat Old Order (restores single or unlimited multi-item orders)
  const handleRepeatOrder = (o: Record<string, unknown>) => hydrateStudioFromOrder(o, 'repeat');

  const handleEditOrder = (o: Record<string, unknown>) => hydrateStudioFromOrder(o, 'edit');

  const handleWhatsAppOrder = async (o: Record<string, unknown>, stLabel: string) => {
    const remPaise = Number(o.remaining_paise || 0);
    const msg = `PRINT HUB Update: Order ${o.order_number} (${o.service_type}) status "${stLabel}". Total: ${formatINR(Number(o.order_amount_paise))}, Balance: ${formatINR(remPaise)}.`;
    try {
      const pdfBlob = buildOrderPdfBlob(o);
      const res = await sharePdfOnWhatsApp({
        pdfBlob,
        filename: `PRINT_HUB_ORDER_${String(o.order_number)}.pdf`,
        phone: String(o.customer_mobile || ''),
        message: msg,
        title: `Order ${String(o.order_number)}`,
      });
      if (res.mode === 'downloaded_and_opened') {
        toast({
          title: 'Order PDF Downloaded + WhatsApp Opened!',
          description: 'WhatsApp me Attach → Document se Order Slip PDF bhej dein.',
          tone: 'success',
        });
      }
    } catch {
      toast({ title: 'Could not share Order PDF', tone: 'error' });
    }
  };

  const itemsSummary = useMemo(() => summarizePrintOrderItems(jobItems), [jobItems]);
  const totalRupeesOrder = round2(Math.max(0, Number(form.orderAmountRupees || 0)));
  const totalAdvanceRupees = round2(Math.min(totalRupeesOrder, Math.max(0, advanceAmountRupees)));
  const balanceDueRupees = round2(Math.max(0, totalRupeesOrder - totalAdvanceRupees));

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.customerName.trim() || form.customerName.trim().length < 2) {
      toast({ title: 'Please enter Customer Name (2+ letters).', tone: 'error' });
      return;
    }
    const normalizedItems: PrintOrderItemEntry[] = jobItems.map((it) => {
      const safeQty = Math.max(1, Number(it.qty || 1));
      const clean: PrintOrderItemEntry = {
        ...it,
        serviceType: it.serviceType.trim() || 'Flex Banner Printing',
        material: (it.material || '').trim() || it.serviceType.trim() || 'Frontlit Flex 240 GSM',
        printQuality: (orderPrintQuality || it.printQuality || 'Star').trim(),
        qty: safeQty,
      };
      return {
        ...clean,
        dimensions: formatPrintOrderItemDims(clean),
        lineTotalRupees: computePrintOrderItemTotal(clean),
      };
    });
    const orderSummary = summarizePrintOrderItems(normalizedItems);

    setSubmitting(true);
    try {
      const advancePayments: Array<{ method: string; amountRupees: number }> =
        totalAdvanceRupees > 0 ? [{ method: advanceMode, amountRupees: totalAdvanceRupees }] : [];

      const primaryMethod = advanceMode;
      const chargeTags: string[] = [];
      if (orderPrintQuality.trim()) chargeTags.push(`Quality: ${orderPrintQuality.trim()}`);
      const totalDesign = round2(normalizedItems.reduce((s, it) => s + Number(it.designChargeRupees || 0), 0));
      const totalExtra = round2(normalizedItems.reduce((s, it) => s + Number(it.extraChargeRupees || 0), 0));
      if (totalDesign > 0) chargeTags.push(`Design ₹${totalDesign}`);
      if (totalExtra > 0) chargeTags.push(`Extra ₹${totalExtra}`);
      if (totalAdvanceRupees > 0 && balanceDueRupees > 0) {
        chargeTags.push(`Adv ₹${totalAdvanceRupees} (${primaryMethod.toUpperCase()}) · Due ₹${balanceDueRupees}`);
      } else if (totalAdvanceRupees === 0 && totalRupeesOrder > 0) {
        chargeTags.push(`Full Due ₹${balanceDueRupees}`);
      }
      const finalInstructions = [chargeTags.join(' · '), form.instructions.trim()].filter(Boolean).join(' | ');

      const orderPayload = {
        branchId: branches[0]?.id || '',
        customerId: linkedCustomer?.id || null,
        serviceId: normalizedItems[0]?.serviceId || null,
        customerName: form.customerName.trim(),
        customerMobile: form.customerMobile.trim(),
        customerAddress: form.customerAddress.trim(),
        serviceType: orderSummary.primaryServiceType,
        material: normalizedItems[0]?.material || '',
        dimensions: orderSummary.summaryDimensions,
        widthFt: normalizedItems.length === 1 ? Number(normalizedItems[0].widthFt || 0) : 0,
        heightFt: normalizedItems.length === 1 ? Number(normalizedItems[0].heightFt || 0) : 0,
        qty: orderSummary.totalQty,
        deliveryDate: form.deliveryDate,
        priority: 'normal',
        orderAmountRupees: Number(form.orderAmountRupees) || orderSummary.totalAmountRupees,
        advanceRupees: totalAdvanceRupees,
        advanceMethod: primaryMethod,
        advancePayments: advancePayments.length > 0 ? advancePayments : undefined,
        instructions: finalInstructions,
        items: normalizedItems,
      };

      const isEdit = Boolean(editingOrderId);
      const res = await fetch(
        isEdit ? `/api/orders/${encodeURIComponent(String(editingOrderId))}` : '/api/orders',
        {
          method: isEdit ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(isEdit ? { action: 'edit', ...orderPayload } : orderPayload),
        }
      );
      const d = await res.json();
      if (!res.ok) {
        toast({ title: d.error || (isEdit ? 'Could not update order' : 'Could not create order'), tone: 'error' });
        return;
      }

      // #2 — Upload attached design file straight into private bucket linked to this order!
      if (designFile && (d.orderId || editingOrderId)) {
        const fd = new FormData();
        fd.append('file', designFile);
        fd.append('printOrderId', String(d.orderId || editingOrderId));
        if (d.customerId || linkedCustomer?.id) fd.append('customerId', String(d.customerId || linkedCustomer?.id));
        fd.append('notes', `Attached with order ${d.orderNumber || editingOrderMeta?.orderNumber || ''}`);
        const uRes = await fetch('/api/design-files', { method: 'POST', body: fd });
        if (!uRes.ok) {
          const ud = await uRes.json().catch(() => ({}));
          toast({ title: `Order saved, design upload warning: ${ud.error || 'failed'}`, tone: 'warning' });
        }
      }

      toast({
        title: isEdit
          ? `Print Order ${d.orderNumber || editingOrderMeta?.orderNumber || ''} updated!`
          : `Order ${d.orderNumber} & Job Card ${d.jobCardNumber} created!`,
        description: isEdit
          ? d.linkedSaleId
            ? 'Print order updated (linked invoice bhi Edit kar sakte hain).'
            : 'Updated size, quality & amount saved cleanly.'
          : d.customerCreated
          ? `New customer "${d.customerName}" auto-saved${designFile ? ' + design uploaded' : ''}.`
          : `Linked to ${d.customerName}${designFile ? ' + design uploaded' : ''}.`,
        tone: 'success',
      });
      resetStudioForm();
      loadOrders();
      loadCustomers();
      setAutopilotTick((t) => t + 1);
      setActiveTab('orders');
    } catch {
      toast({ title: 'Network error while saving order.', tone: 'error' });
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
    if (res.ok) {
      toast({ title: `Status updated to ${newStatus.replace(/_/g, ' ')}`, tone: 'info' });
      setAutopilotTick((t) => t + 1);
    }
  };

  const openConvertModal = useCallback((o: Record<string, unknown>) => {
    const rem = Math.max(0, Number(o.remaining_paise || 0)) / 100;
    setConvertTarget(o);
    setConvPayMode('credit');
    setConvPayAmt(rem);
    setConvSplitOn(false);
    setConvPay2Mode('upi');
    setConvPay2Amt(0);
    setConvGst(false);
    setConvDelivered(true);
  }, []);

  useEffect(() => {
    if (!pendingConvertId || orders.length === 0) return;
    const target = orders.find((x) => String(x.id) === pendingConvertId);
    if (target && !target.invoice_id) {
      openConvertModal(target);
    }
    setPendingConvertId(null);
  }, [pendingConvertId, orders, openConvertModal]);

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
      setAutopilotTick((t) => t + 1);
      const targetInvoiceRef = d.saleId || d.invoiceId;
      if (targetInvoiceRef) router.push(`/invoices/${targetInvoiceRef}`);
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
    if (quickStrip === 'active' && closed) return false;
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
                onClick={() => {
                  resetStudioForm();
                  setActiveTab('studio');
                }}
                className="whitespace-nowrap bg-emerald-green hover:bg-emerald-800 text-white border-0"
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

      {/* #7 — Today / Overdue / Active / Balance Summary Strip */}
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
          onClick={() => { setActiveTab('orders'); setQuickStrip((p) => (p === 'active' ? '' : 'active')); }}
          className={`text-left p-3.5 rounded-2xl border transition-all ${
            quickStrip === 'active'
              ? 'bg-electric-blue/15 border-electric-blue/60 shadow-sm'
              : 'bg-surface-card border-surface-border hover:border-electric-blue/40'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-semibold text-ink-subtle">
            <span>Active Orders</span>
            <ClipboardList className="h-4 w-4 text-electric-blue" />
          </div>
          <div className="font-display font-extrabold text-2xl text-electric-blue mt-1">{stripCounts.activeCnt}</div>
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
            onClick={() => setActiveTab('studio')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all ${
              activeTab === 'studio'
                ? 'bg-emerald-green text-white shadow-sm'
                : 'text-ink-subtle hover:text-ink'
            }`}
          >
            {editingOrderId ? <Pencil className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            {editingOrderId ? `Edit ${editingOrderMeta?.orderNumber || 'Order'}` : 'New Print Order'}
          </button>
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
                  <div className="h-9 w-9 rounded-[7px] bg-surface-high border border-surface-border text-ink flex items-center justify-center shrink-0">
                    {editingOrderId ? <Pencil className="h-4 w-4 text-electric-blue" /> : <ClipboardList className="h-4 w-4" />}
                  </div>
                  <div>
                    <h2 className="font-display font-bold text-base text-ink">
                      {editingOrderId ? `Edit Print Order — ${editingOrderMeta?.orderNumber || ''}` : 'New Print Order'}
                    </h2>
                    <p className="text-[11px] text-ink-subtle">
                      {editingOrderId
                        ? 'Order details, size, print quality aur amount update karein'
                        : 'Auto-finds or creates customer · Press Alt+N anytime'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {editingOrderId && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        resetStudioForm();
                        setActiveTab('orders');
                      }}
                    >
                      <X className="h-3.5 w-3.5" /> Cancel Edit
                    </Button>
                  )}
                  {linkedCustomer ? (
                    <Badge tone="green"><UserCheck className="h-3 w-3" /> Existing</Badge>
                  ) : form.customerName.trim().length >= 2 ? (
                    <Badge tone="cyan"><UserPlus className="h-3 w-3" /> New</Badge>
                  ) : null}
                </div>
              </div>

              {editingOrderMeta?.saleId && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
                  <span className="text-ink">
                    Note: Ye order already Invoice <strong>{editingOrderMeta.invoiceNumber || ''}</strong> ban chuka hai.
                  </span>
                  <Link href={`/invoices/${editingOrderMeta.saleId}/edit`} className="text-electric-blue font-semibold hover:underline">
                    Invoice Edit karein →
                  </Link>
                </div>
              )}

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

                {/* Print Quality (Moved UP — Star / Semi / Medium / Low / Customize) & Delivery Date */}
                <div className="rounded-2xl bg-surface-low border border-surface-border p-3.5 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
                    <div className="sm:col-span-2">
                      <PrintQualityPicker
                        value={orderPrintQuality}
                        onChange={handleOrderQualityChange}
                        label="Print Quality — Kisme Chhapwana Hai (Star / Semi / Medium / Low / Customize)"
                      />
                    </div>
                    <div>
                      <Label>Delivery Date</Label>
                      <Input
                        type="date"
                        value={form.deliveryDate}
                        onChange={(e) => setForm((prev) => ({ ...prev, deliveryDate: e.target.value }))}
                      />
                    </div>
                  </div>
                </div>

                {/* Unlimited Multi-Item Flex / Print Job List */}
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-bold uppercase tracking-wider text-electric-blue">
                        Flex / Print Items ({jobItems.length})
                      </div>
                      <div className="text-[11px] text-ink-subtle">
                        Har ek flex/banner alag size &amp; qty (1, 2, 3... unlimited) me jodein — bill me sab alag line aayegi
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      onClick={addJobItem}
                      className="bg-electric-blue hover:bg-blue-700 text-white border-0"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add Item #{jobItems.length + 1}
                    </Button>
                  </div>

                  {jobItems.map((item, idx) => {
                    const matchedDb = getMatchedDbService(item);
                    const dbRate = matchedDb ? Number(matchedDb.selling_price_paise || 0) / 100 : null;
                    const dbCost = matchedDb ? Number(matchedDb.cost_price_paise || 0) / 100 : 0;
                    const rateDiffers = dbRate !== null && Math.abs(dbRate - item.ratePerUnit) > 0.001;
                    const belowCost = dbCost > 0 && item.ratePerUnit > 0 && item.ratePerUnit < dbCost;
                    const lowMargin = !belowCost && dbRate !== null && dbRate > 0 && item.ratePerUnit > 0 && item.ratePerUnit < dbRate * 0.8;
                    const itemArea = computePrintOrderItemArea(item);
                    const itemTotal = computePrintOrderItemTotal(item);
                    return (
                      <div
                        key={idx}
                        className="rounded-2xl bg-surface-low border border-surface-border p-3.5 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-surface-border">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="h-6 min-w-6 px-2 rounded-full bg-electric-blue text-white text-xs font-mono font-bold inline-flex items-center justify-center">
                              #{idx + 1}
                            </span>
                            <span className="font-semibold text-xs sm:text-sm text-ink truncate">
                              {item.serviceType || `Flex / Print Item ${idx + 1}`}
                            </span>
                            {orderPrintQuality && (
                              <Badge tone="cyan" className="text-[10px] shrink-0">
                                {orderPrintQuality}
                              </Badge>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="font-mono font-bold text-xs text-electric-blue dark:text-cyan mr-1">
                              ₹{itemTotal.toFixed(2)}
                            </span>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => duplicateJobItem(idx)}
                              className="h-7 px-2 text-[11px]"
                              title="Duplicate this flex item"
                            >
                              <Copy className="h-3 w-3" /> Copy
                            </Button>
                            {jobItems.length > 1 && (
                              <Button
                                type="button"
                                size="icon"
                                variant="outline"
                                onClick={() => removeJobItem(idx)}
                                className="h-7 w-7 text-danger"
                                title="Remove this item"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        </div>

                        {/* Service Type + Material */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-start">
                          <div className="space-y-2">
                            <Label htmlFor={`order-service-select-${idx}`}>Service Type (DB Rates + Custom)</Label>
                            <Select
                              id={`order-service-select-${idx}`}
                              value={item.isCustomService ? '__custom__' : matchedDb?.id || ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                if (val === '__custom__') {
                                  updateJobItem(idx, {
                                    isCustomService: true,
                                    serviceId: null,
                                    serviceType: '',
                                    material: '',
                                  });
                                  return;
                                }
                                const picked = services.find((s) => s.id === val);
                                if (picked) applyPresetToItem(idx, picked);
                              }}
                            >
                              <optgroup label="Quick Counter Presets (Live DB Rates)">
                                {presetServices.map((s) => (
                                  <option key={`preset-${idx}-${s.id}`} value={s.id}>
                                    {s.name} — ₹{Number(s.selling_price_paise || 0) / 100}/{s.pricing_unit.replace('_', ' ')}
                                  </option>
                                ))}
                              </optgroup>
                              {services.some((s) => !presetServices.some((p) => p.id === s.id)) && (
                                <optgroup label="All Printing Services (DB)">
                                  {services
                                    .filter((s) => !presetServices.some((p) => p.id === s.id))
                                    .map((s) => (
                                      <option key={`${idx}-${s.id}`} value={s.id}>
                                        {s.name} — ₹{Number(s.selling_price_paise || 0) / 100}/{s.pricing_unit.replace('_', ' ')}
                                      </option>
                                    ))}
                                </optgroup>
                              )}
                              <option value="__custom__">+ Custom Service (Apna naam likho...)</option>
                            </Select>
                            {item.isCustomService && (
                              <Input
                                required
                                aria-label={`Custom service name item ${idx + 1}`}
                                placeholder="Custom service name likho (e.g. Flex Standee, Wall Poster...)"
                                value={item.serviceType}
                                onChange={(e) => updateJobItem(idx, { serviceType: e.target.value })}
                              />
                            )}
                          </div>
                          <div>
                            <Label>Material</Label>
                            <Input
                              value={item.material || ''}
                              onChange={(e) => updateJobItem(idx, { material: e.target.value })}
                            />
                          </div>
                        </div>

                        {/* Size, Unlimited Qty Stepper, Rate */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                          <div>
                            <Label>Width (ft)</Label>
                            <NumericInput
                              value={item.widthFt}
                              min={0}
                              placeholder="Width"
                              onValueChange={(v) =>
                                updateJobItem(idx, {
                                  widthFt: v,
                                  isAreaMode: v > 0 && item.heightFt > 0 ? true : item.isAreaMode,
                                })
                              }
                            />
                          </div>
                          <div>
                            <Label>Height (ft)</Label>
                            <NumericInput
                              value={item.heightFt}
                              min={0}
                              placeholder="Height"
                              onValueChange={(v) =>
                                updateJobItem(idx, {
                                  heightFt: v,
                                  isAreaMode: item.widthFt > 0 && v > 0 ? true : item.isAreaMode,
                                })
                              }
                            />
                          </div>
                          <div>
                            <Label>Qty (1..Unlimited)</Label>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => updateJobItem(idx, { qty: Math.max(1, (item.qty || 1) - 1) })}
                                className="h-9 w-8 shrink-0 rounded-lg border border-surface-border bg-surface-card text-ink hover:bg-surface-high flex items-center justify-center"
                                title="Decrease Qty"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <NumericInput
                                value={item.qty}
                                min={1}
                                allowDecimal={false}
                                placeholder="Qty"
                                className="text-center font-mono font-bold px-1.5"
                                onValueChange={(v) => updateJobItem(idx, { qty: Math.max(1, Math.round(v || 1)) })}
                              />
                              <button
                                type="button"
                                onClick={() => updateJobItem(idx, { qty: Math.max(1, (item.qty || 0) + 1) })}
                                className="h-9 w-8 shrink-0 rounded-lg border border-surface-border bg-surface-card text-ink hover:bg-surface-high flex items-center justify-center"
                                title="Increase Qty (+1)"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                          <div>
                            <Label>{item.isAreaMode ? 'Rate (₹/sq.ft)' : 'Rate (₹/unit)'}</Label>
                            <NumericInput
                              value={item.ratePerUnit}
                              min={0}
                              onValueChange={(v) => updateJobItem(idx, { ratePerUnit: v })}
                            />
                          </div>
                        </div>

                        {/* Design Charges & Extra Charges */}
                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <Label>Design Charge (₹)</Label>
                            <NumericInput
                              value={item.designChargeRupees}
                              min={0}
                              placeholder="0"
                              onValueChange={(v) => updateJobItem(idx, { designChargeRupees: v })}
                            />
                          </div>
                          <div>
                            <Label>Extra Charges (₹)</Label>
                            <NumericInput
                              value={item.extraChargeRupees}
                              min={0}
                              placeholder="Eyelets / Frame / Delivery"
                              onValueChange={(v) => updateJobItem(idx, { extraChargeRupees: v })}
                            />
                          </div>
                        </div>

                        {/* Compact Live Auto-Calculation Line */}
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-cyan-500/10 border border-cyan-500/20 px-3 py-2 text-[11.5px] font-mono">
                          <span className="text-ink-muted">
                            {item.isAreaMode && item.widthFt > 0 && item.heightFt > 0 ? (
                              <>
                                {item.widthFt} × {item.heightFt} ft × {item.qty} ={' '}
                                <strong className="text-ink">{itemArea} sq.ft</strong> × ₹{item.ratePerUnit}
                              </>
                            ) : !item.isAreaMode && item.qty > 0 ? (
                              <>
                                {item.qty} × ₹{item.ratePerUnit}
                              </>
                            ) : (
                              <>Rate: ₹{item.ratePerUnit}/{item.isAreaMode ? 'sq.ft' : 'unit'} — Enter size &amp; qty</>
                            )}
                            {item.designChargeRupees > 0 ? <> + Design ₹{item.designChargeRupees}</> : null}
                            {item.extraChargeRupees > 0 ? <> + Extra ₹{item.extraChargeRupees}</> : null}
                            {' = '}
                            <strong className="text-electric-blue dark:text-cyan">
                              ₹{itemTotal.toFixed(2)}
                            </strong>
                          </span>
                          {rateDiffers && (
                            <button
                              type="button"
                              disabled={savingRateIdx === idx}
                              onClick={() => saveOrderRateToDb(idx)}
                              className="px-2 py-0.5 rounded-full bg-emerald-500 hover:bg-emerald-600 text-white font-sans font-bold text-[10.5px] transition-colors disabled:opacity-60"
                            >
                              {savingRateIdx === idx ? 'Saving...' : `Save ₹${item.ratePerUnit} to DB`}
                            </button>
                          )}
                        </div>

                        {(belowCost || lowMargin) && dbRate !== null && (
                          <div
                            className={`rounded-xl px-3 py-2 text-[11px] flex flex-wrap items-center justify-between gap-2 border ${
                              belowCost
                                ? 'bg-red-500/10 border-red-500/30 text-danger'
                                : 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            <span className="font-semibold flex items-center gap-1.5">
                              <Sparkles className="h-3.5 w-3.5 shrink-0" />
                              {belowCost
                                ? `Margin Guard: ₹${item.ratePerUnit} cost price (₹${dbCost}) se kam hai!`
                                : `Margin Guard: ₹${item.ratePerUnit} standard rate (₹${dbRate}) se >20% kam hai`}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateJobItem(idx, { ratePerUnit: dbRate })}
                              className="px-2.5 py-0.5 rounded-full bg-surface-card border border-surface-border text-ink font-bold text-[10.5px] hover:border-electric-blue"
                            >
                              Reset ₹{dbRate}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    onClick={addJobItem}
                    className="w-full py-2.5 px-4 rounded-2xl border-2 border-dashed border-electric-blue/50 hover:border-electric-blue bg-electric-blue/5 hover:bg-electric-blue/10 text-electric-blue dark:text-cyan font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors"
                  >
                    <Plus className="h-4 w-4" />
                    Add Another Flex / Print Item (Item #{jobItems.length + 1} · Unlimited)
                  </button>

                  {jobItems.length > 1 && (
                    <div className="rounded-2xl bg-surface-card border border-surface-border p-3 space-y-2 text-xs">
                      <div className="flex items-center justify-between font-bold text-ink">
                        <span>All Added Items Summary ({jobItems.length} items)</span>
                        <span className="font-mono text-electric-blue dark:text-cyan">
                          Subtotal: ₹{itemsSummary.totalAmountRupees.toFixed(2)}
                        </span>
                      </div>
                      <div className="divide-y divide-surface-border">
                        {jobItems.map((it, idx) => (
                          <div key={idx} className="py-1.5 flex items-center justify-between gap-2">
                            <span className="truncate text-ink-muted">
                              <strong className="text-ink font-mono">#{idx + 1}</strong> {it.serviceType}{' '}
                              <span className="font-mono text-[11px]">
                                ({formatPrintOrderItemDims(it) || 'Standard'} · Qty {it.qty})
                              </span>
                            </span>
                            <span className="font-mono font-semibold text-ink shrink-0">
                              ₹{computePrintOrderItemTotal(it).toFixed(2)}
                            </span>
                          </div>
                        ))}
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-surface-border text-[11px] text-ink-subtle font-mono">
                        <span>Total Pieces/Qty: {itemsSummary.totalQty}</span>
                        {itemsSummary.totalAreaSqFt > 0 && <span>Total Area: {itemsSummary.totalAreaSqFt} sq.ft</span>}
                      </div>
                    </div>
                  )}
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

                {/* Simple Advance / Full Payment & Balance Due Section */}
                <div className="rounded-2xl bg-surface-low border border-surface-border p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
                      Payment Details
                    </span>
                    <div className="inline-flex rounded-full bg-surface-card border border-surface-border p-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          if (balanceDueRupees === 0 && totalRupeesOrder > 0) setAdvanceAmountRupees(0);
                        }}
                        className={`px-3 py-1 rounded-full text-[11px] font-bold transition-colors ${
                          totalAdvanceRupees < totalRupeesOrder || totalRupeesOrder === 0
                            ? 'bg-electric-blue text-white shadow-sm'
                            : 'text-ink-muted hover:text-ink'
                        }`}
                      >
                        Advance
                      </button>
                      <button
                        type="button"
                        onClick={() => setAdvanceAmountRupees(totalRupeesOrder)}
                        className={`px-3 py-1 rounded-full text-[11px] font-bold transition-colors ${
                          totalRupeesOrder > 0 && balanceDueRupees === 0
                            ? 'bg-emerald-600 text-white shadow-sm'
                            : 'text-ink-muted hover:text-ink'
                        }`}
                      >
                        Full Payment
                      </button>
                    </div>
                  </div>

                  {/* Row 1: Total */}
                  {linkedCustomer &&
                    Number(linkedCustomer.outstanding_paise || 0) > 0 &&
                    totalRupeesOrder > 0 &&
                    totalAdvanceRupees < round2(totalRupeesOrder * 0.5) && (
                      <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-[11px] flex flex-wrap items-center justify-between gap-2 text-amber-800 dark:text-amber-200">
                        <span className="font-semibold flex items-center gap-1.5">
                          <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                          Smart Advice: Purana Udhaar {formatINR(Number(linkedCustomer.outstanding_paise))} baki hai — 50% Advance (₹{round2(totalRupeesOrder * 0.5).toFixed(0)}) lena safe hai
                        </span>
                        <button
                          type="button"
                          onClick={() => setAdvanceAmountRupees(round2(totalRupeesOrder * 0.5))}
                          className="px-2.5 py-0.5 rounded-full bg-amber-600 hover:bg-amber-700 text-white font-bold text-[10.5px] transition-colors shrink-0"
                        >
                          Apply 50%
                        </button>
                      </div>
                    )}

                  <div>
                    <Label>Total (₹)</Label>
                    <NumericInput
                      required
                      min={0}
                      value={form.orderAmountRupees}
                      onValueChange={(v) => {
                        const wasFull = totalRupeesOrder > 0 && balanceDueRupees === 0;
                        setForm((prev) => ({ ...prev, orderAmountRupees: v }));
                        if (wasFull) setAdvanceAmountRupees(Math.max(0, v));
                        else clampAdvanceToTotal(v);
                      }}
                      className="font-bold text-base"
                    />
                  </div>

                  {/* Row 2: Advance / Full Paid + Payment Mode dropdown side-by-side */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <Label>{totalRupeesOrder > 0 && balanceDueRupees === 0 ? 'Full Paid (₹)' : 'Advance (₹)'}</Label>
                      <NumericInput
                        min={0}
                        max={totalRupeesOrder}
                        placeholder="0"
                        value={advanceAmountRupees}
                        onValueChange={(v) => setAdvanceAmountRupees(Math.min(totalRupeesOrder, Math.max(0, v)))}
                        className={`font-bold ${totalRupeesOrder > 0 && balanceDueRupees === 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-electric-blue'}`}
                      />
                    </div>
                    <div>
                      <Label>Payment Mode</Label>
                      <Select
                        value={advanceMode}
                        onChange={(e) => setAdvanceMode(e.target.value as 'cash' | 'upi' | 'bank_transfer')}
                      >
                        <option value="cash">Cash</option>
                        <option value="upi">UPI</option>
                        <option value="bank_transfer">Bank</option>
                      </Select>
                    </div>
                  </div>

                  {/* Live Dynamic UPI QR — ONLY when UPI mode is selected and amount > 0 */}
                  {defaultUpi && advanceMode === 'upi' && totalAdvanceRupees > 0 ? (
                    <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-3 rounded-xl bg-white text-slate-900 border border-slate-200">
                      <div className="shrink-0 self-center sm:self-auto">
                        <QrCodeImage
                          value={buildUpiUri({
                            upiId: defaultUpi.upi_id,
                            payeeName: defaultUpi.payee_name,
                            amountPaise: toPaise(totalAdvanceRupees),
                            note: `Print Order ${form.customerName || ''}`.trim(),
                          })}
                          size={96}
                        />
                      </div>
                      <div className="text-[11.5px] leading-snug space-y-1 flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="font-display font-extrabold text-sm text-slate-900">
                            {balanceDueRupees === 0
                              ? `Scan Full Payment: ₹${totalAdvanceRupees.toFixed(2)}`
                              : `Scan UPI Advance: ₹${totalAdvanceRupees.toFixed(2)}`}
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
                  ) : !defaultUpi && advanceMode === 'upi' ? (
                    <div className="rounded-xl border border-dashed border-surface-border p-2.5 text-[11px] text-ink-subtle flex items-center justify-between gap-2">
                      <span>No UPI ID configured yet for live QR code.</span>
                      <Link href="/upi-settings" className="text-electric-blue font-semibold hover:underline">
                        Add UPI ID →
                      </Link>
                    </div>
                  ) : null}

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-2 border-t border-surface-border">
                    <span className="text-ink-subtle">
                      {totalRupeesOrder > 0 && balanceDueRupees === 0 ? 'Full Paid' : 'Advance'}:{' '}
                      <strong className="font-mono text-emerald-700 dark:text-emerald-300">₹{totalAdvanceRupees.toFixed(2)}</strong>
                      {totalAdvanceRupees > 0 && (
                        <span className="text-[11px] text-ink-subtle ml-1">
                          ({advanceMode === 'bank_transfer' ? 'BANK' : advanceMode.toUpperCase()})
                        </span>
                      )}
                    </span>
                    <span className="text-ink-subtle">
                      Balance Due{balanceDueRupees > 0 ? ' (Final Bill)' : ''}:{' '}
                      <strong className={`font-mono ${balanceDueRupees > 0 ? 'text-danger' : 'text-emerald-green'}`}>
                        ₹{balanceDueRupees.toFixed(2)}{totalRupeesOrder > 0 && balanceDueRupees === 0 ? ' (Paid)' : ''}
                      </strong>
                    </span>
                  </div>
                </div>

                <div>
                  <Label>Custom Note / Design &amp; Printing Instructions</Label>
                  <Textarea
                    rows={2}
                    value={form.instructions}
                    onChange={(e) => setForm((prev) => ({ ...prev, instructions: e.target.value }))}
                    placeholder="Kuch bhi note likhein — color, eyelets, cutting, fitting, delivery time..."
                  />
                </div>

                <Button
                  type="submit"
                  size="lg"
                  disabled={submitting}
                  className="w-full h-11 bg-emerald-green hover:bg-emerald-800 text-white border-0"
                >
                  {editingOrderId ? <Pencil className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                  {submitting
                    ? editingOrderId
                      ? 'Updating Order...'
                      : 'Saving Order & Design...'
                    : editingOrderId
                    ? 'Update Print Order'
                    : 'Save Print Order & Job Card'}
                </Button>
              </form>
            </Card>
          </div>
        </div>
      ) : (
        <>
          <SmartAutopilotPanel
            compact
            refreshTrigger={autopilotTick}
            onConvertOrderId={(oid) => {
              const found = orders.find((x) => String(x.id) === oid);
              if (found) openConvertModal(found);
            }}
            onOrderUpdated={() => {
              loadOrders();
              setAutopilotTick((t) => t + 1);
            }}
          />

          <Card className="p-3.5 flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-ink-subtle absolute left-3 top-2.5" />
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
                className="bg-emerald-green hover:bg-emerald-800 text-white border-0"
              >
                <Plus className="h-4 w-4" /> New Print Order
              </Button>
            </Card>
          ) : (
            <>
              {/* Desktop Table — Fitted cleanly so left/right sides NEVER clip */}
              <Card className="hidden xl:block overflow-visible">
                <div className="w-full">
                  <table className="w-full text-[12.5px] table-auto">
                    <thead className="bg-surface-low border-b border-surface-border text-[10.5px] uppercase tracking-wider text-ink-subtle">
                      <tr>
                        <th className="py-2.5 px-2.5 text-left whitespace-nowrap">Order #</th>
                        <th className="py-2.5 px-2 text-left">Customer</th>
                        <th className="py-2.5 px-2 text-left">Job Details</th>
                        <th className="py-2.5 px-2 text-left whitespace-nowrap">Delivery</th>
                        <th className="py-2.5 px-2 text-right whitespace-nowrap">Amount</th>
                        <th className="py-2.5 px-2 text-center whitespace-nowrap">Status</th>
                        <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-surface-border">
                      {filtered.map((o) => {
                        const oid = String(o.id);
                        const st = PRINT_ORDER_STATUSES.find((s) => s.key === o.status);
                        const mobile = String(o.customer_mobile || '');
                        const waDigits = mobile.replace(/\D/g, '').slice(-10);
                        const remPaise = Number(o.remaining_paise || 0);
                        const menuOpen = openMenuId === oid;
                        return (
                          <tr key={oid} className="hover:bg-surface-low/60">
                            <td className="py-2.5 px-2.5 whitespace-nowrap">
                              <div className="font-mono font-bold text-xs text-electric-blue">{String(o.order_number)}</div>
                              <div className="text-[10px] font-mono text-ink-subtle flex items-center gap-1">
                                {String(o.job_card_number || '')}
                                {Number(o.design_file_count || 0) > 0 && (
                                  <span className="inline-flex items-center gap-0.5 text-purple font-semibold">
                                    <Paperclip className="h-2.5 w-2.5" />{Number(o.design_file_count)}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 px-2 max-w-[145px]">
                              <div className="font-semibold text-ink truncate" title={String(o.customer_name)}>{String(o.customer_name)}</div>
                              {mobile ? (
                                <a href={`tel:${mobile}`} className="text-[10.5px] font-mono text-ink-subtle hover:text-electric-blue inline-flex items-center gap-1 mt-0.5 truncate">
                                  <Phone className="h-2.5 w-2.5 shrink-0" /> {mobile}
                                </a>
                              ) : (
                                <span className="text-[10.5px] text-ink-subtle">No mobile</span>
                              )}
                            </td>
                            <td className="py-2.5 px-2 max-w-[175px]">
                              {(() => {
                                const parsedItems = parseOrderItemsFromRecord(o);
                                return (
                                  <>
                                    <div className="flex items-center gap-1">
                                      <span className="text-xs font-semibold text-ink truncate" title={String(o.service_type)}>
                                        {String(o.service_type)}
                                      </span>
                                      {parsedItems.length > 1 && (
                                        <Badge tone="cyan" className="shrink-0 text-[9.5px] px-1.5 py-0">
                                          {parsedItems.length}
                                        </Badge>
                                      )}
                                    </div>
                                    <div className="text-[10.5px] text-ink-subtle truncate">
                                      {o.dimensions ? `${String(o.dimensions)} · ` : ''}Qty {String(o.qty)}
                                    </div>
                                  </>
                                );
                              })()}
                            </td>
                            <td className="py-2.5 px-2 text-[11.5px] whitespace-nowrap">
                              {o.delivery_date ? formatDateIST(String(o.delivery_date)) : '—'}
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono text-xs whitespace-nowrap">
                              <div className="font-bold text-ink">{formatINR(Number(o.order_amount_paise))}</div>
                              <div className={remPaise > 0 ? 'text-danger font-semibold text-[11px]' : 'text-emerald-green text-[11px]'}>
                                {remPaise > 0 ? `Bal: ${formatINR(remPaise)}` : 'Paid'}
                              </div>
                            </td>
                            <td className="py-2.5 px-1.5 text-center whitespace-nowrap">
                              <select
                                value={String(o.status)}
                                onChange={(e) => handleStatusChange(oid, e.target.value)}
                                className={`px-2 py-1 rounded-full text-[11px] font-semibold border border-surface-border focus:outline-none cursor-pointer max-w-[116px] ${st?.bg || 'bg-surface-high text-ink'}`}
                              >
                                {PRINT_ORDER_STATUSES.map((s) => (
                                  <option key={s.key} value={s.key} className="bg-surface-card text-ink">{s.label}</option>
                                ))}
                              </select>
                            </td>
                            <td className="py-2.5 px-2.5 text-right whitespace-nowrap relative">
                              <div className="inline-flex items-center gap-1">
                                {o.invoice_id ? (
                                  <Link href={`/invoices/${String(o.sale_id || o.invoice_id)}`}>
                                    <Button size="sm" variant="outline" className="h-7 px-2 text-[11px] text-electric-blue" title="View Converted Invoice">
                                      <ReceiptIndianRupee className="h-3 w-3" /> {String(o.invoice_number || 'Bill')}
                                    </Button>
                                  </Link>
                                ) : (
                                  <Button size="sm" variant="emerald" className="h-7 px-2 text-[11px]" onClick={() => openConvertModal(o)} title="Convert Order to Bill">
                                    <ReceiptIndianRupee className="h-3 w-3" /> Bill
                                  </Button>
                                )}
                                <Button size="icon" variant="outline" className="h-7 w-7 text-electric-blue" onClick={() => handleEditOrder(o)} title="Edit Print Order">
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                                {waDigits.length === 10 && (
                                  <Button
                                    size="icon"
                                    variant="outline"
                                    className="h-7 w-7 text-emerald-600 dark:text-emerald-400"
                                    onClick={() => handleWhatsAppOrder(o, st?.label || String(o.status))}
                                    title="Share Order Slip PDF on WhatsApp"
                                  >
                                    <MessageCircle className="h-3.5 w-3.5" />
                                  </Button>
                                )}
                                <div className="relative">
                                  <Button
                                    size="icon"
                                    variant="outline"
                                    className="h-7 w-7"
                                    onClick={() => setOpenMenuId(menuOpen ? null : oid)}
                                    title="More order actions"
                                  >
                                    <MoreVertical className="h-3.5 w-3.5" />
                                  </Button>
                                  {menuOpen && (
                                    <>
                                      <div className="fixed inset-0 z-30" onClick={() => setOpenMenuId(null)} />
                                      <div className="absolute right-0 mt-1 w-44 rounded-xl border border-surface-border bg-surface-card shadow-glass p-1 z-40 text-left space-y-0.5">
                                        {remPaise > 0 && defaultUpi && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setOpenMenuId(null);
                                              setQrOrder(o);
                                            }}
                                            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-ink hover:bg-surface-high"
                                          >
                                            <QrCode className="h-3.5 w-3.5 text-electric-blue" /> Show Balance QR
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setOpenMenuId(null);
                                            handleRepeatOrder(o);
                                          }}
                                          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-ink hover:bg-surface-high"
                                        >
                                          <Copy className="h-3.5 w-3.5" /> Repeat Order
                                        </button>
                                        <Link
                                          href={`/jobs/${oid}`}
                                          onClick={() => setOpenMenuId(null)}
                                          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-ink hover:bg-surface-high"
                                        >
                                          <Eye className="h-3.5 w-3.5" /> View Job Card
                                        </Link>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setOpenMenuId(null);
                                            setDeleteOrderTarget(o);
                                          }}
                                          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-danger hover:bg-red-500/10"
                                        >
                                          <Trash2 className="h-3.5 w-3.5" /> Delete Order
                                        </button>
                                      </div>
                                    </>
                                  )}
                                </div>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>

              {/* Mobile & Compact Screen Cards */}
              <div className="xl:hidden grid grid-cols-1 md:grid-cols-2 gap-3">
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
                        <div className="flex flex-wrap items-center gap-1.5">
                          {o.invoice_id ? (
                            <Link href={`/invoices/${String(o.sale_id || o.invoice_id)}`}><Button size="sm" variant="outline"><ReceiptIndianRupee className="h-3.5 w-3.5" /></Button></Link>
                          ) : (
                            <Button size="sm" variant="emerald" onClick={() => openConvertModal(o)}>Bill</Button>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-emerald-600 dark:text-emerald-400"
                            onClick={() => handleWhatsAppOrder(o, st?.label || String(o.status))}
                            title="WhatsApp + PDF"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => handleEditOrder(o)} title="Edit Print Order" className="text-electric-blue">
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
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
              <span className="font-bold text-ink">
                {Number(convertTarget.remaining_paise || 0) > 0 ? 'Balance Settlement / Udhaar' : 'Balance Status'}
              </span>
              {Number(convertTarget.remaining_paise || 0) > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const next = !convSplitOn;
                    setConvSplitOn(next);
                    if (next && convPayMode === 'credit') {
                      setConvPayMode('cash');
                      const rem = Math.max(0, Number(convertTarget.remaining_paise || 0) / 100);
                      setConvPayAmt(rem);
                      setConvPay2Amt(0);
                    }
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                    convSplitOn ? 'bg-purple-500/15 text-purple border-purple-500/40' : 'bg-surface-low text-ink-subtle border-surface-border'
                  }`}
                >
                  <Split className="h-3 w-3" /> {convSplitOn ? 'Split Bill ON' : 'Split Bill'}
                </button>
              )}
            </div>

            {Number(convertTarget.remaining_paise || 0) > 0 ? (
              <>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <Label>Payment 1 Mode</Label>
                    <Select
                      value={convPayMode}
                      onChange={(e) => {
                        const mode = e.target.value;
                        const rem = Math.max(0, Number(convertTarget.remaining_paise || 0) / 100);
                        setConvPayMode(mode);
                        if (mode === 'credit') {
                          setConvSplitOn(false);
                          setConvPayAmt(rem);
                          setConvPay2Amt(0);
                        } else if (convPayAmt <= 0) {
                          setConvPayAmt(rem);
                        }
                      }}
                    >
                      <option value="credit">Credit (Udhaar)</option>
                      <option value="cash">Cash</option>
                      <option value="upi">UPI / QR</option>
                      <option value="bank_transfer">Bank Transfer</option>
                      <option value="debit_card">Card</option>
                    </Select>
                  </div>
                  <div>
                    <Label>{convPayMode === 'credit' ? 'Udhaar / Due (₹)' : 'Amount 1 (₹)'}</Label>
                    {convPayMode === 'credit' ? (
                      <div className="h-10 px-3 rounded-xl bg-red-500/10 border border-red-500/30 text-danger font-mono font-bold flex items-center">
                        ₹{Math.max(0, Number(convertTarget.remaining_paise || 0) / 100).toFixed(2)}
                      </div>
                    ) : (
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
                    )}
                  </div>
                </div>

                {convSplitOn && convPayMode !== 'credit' && (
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

                {(() => {
                  const rem = Math.max(0, Number(convertTarget.remaining_paise || 0) / 100);
                  const paidNow =
                    convPayMode === 'credit'
                      ? 0
                      : Math.min(rem, convPayAmt + (convSplitOn ? convPay2Amt : 0));
                  const udhaarNow = round2(Math.max(0, rem - paidNow));
                  return (
                    <div
                      className={`rounded-xl px-3 py-2 flex items-center justify-between border ${
                        udhaarNow > 0
                          ? 'bg-red-500/10 border-red-500/25 text-danger'
                          : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      <span className="font-semibold">
                        {udhaarNow > 0 ? 'Khata / Udhaar me baki rahega:' : 'Full Remaining Paid:'}
                      </span>
                      <strong className="font-mono">
                        {udhaarNow > 0 ? `₹${udhaarNow.toFixed(2)} (Due)` : '₹0.00 Due'}
                      </strong>
                    </div>
                  );
                })()}
              </>
            ) : (
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-3 py-2 text-emerald-700 dark:text-emerald-300 font-semibold">
                Full order advance already received — Zero Balance Due.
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
