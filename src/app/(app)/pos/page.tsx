'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  CheckCircle2,
  PauseCircle,
  Plus,
  Minus,
  Printer,
  QrCode,
  Ruler,
  ScanBarcode,
  Search,
  ShoppingCart,
  Trash2,
  UserPlus,
  Wallet,
} from 'lucide-react';
import { useApp } from '@/components/providers/AppProvider';
import { buildUpiUri, formatINR, toPaise } from '@/lib/format';
import { Badge, Button, Card, Input, Label, Modal, NumericInput, PageHeader, Select } from '@/components/ui/primitives';
import { FlexCalculator, type FlexAddItem } from '@/components/pos/FlexCalculator';
import { QrCodeImage } from '@/components/common/QrCodeCanvas';
import { OfflineReceiptOverlay } from '@/components/invoice/OfflineReceiptOverlay';
import {
  enqueueOfflineBill,
  readOfflineHeldBills,
  removeOfflineHeldBill,
  saveOfflineHeldBill,
  type OfflineReceiptData,
} from '@/lib/offline-queue';

interface CartItem {
  key: string;
  itemType: 'product' | 'service';
  itemId?: string | null;
  itemName: string;
  hsnSac?: string | null;
  pricingUnit?: string | null;
  widthFt?: number | null;
  heightFt?: number | null;
  areaSqFt?: number | null;
  qty: number;
  unitPriceRupees: number;
  mrpRupees?: number;
  wholesaleRupees?: number;
  discountRupees: number;
  taxRate: number;
  extraChargesRupees: number;
  metadata?: Record<string, unknown>;
}

const PAYMENT_MODES = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI / QR' },
  { value: 'bank_transfer', label: 'Bank Transfer' },
  { value: 'debit_card', label: 'Debit/Credit Card' },
  { value: 'cheque', label: 'Cheque' },
  { value: 'credit', label: 'Credit (Udhaar)' },
] as const;

export default function PosBillingPage() {
  const router = useRouter();
  const { branches, business, selectedBranchId, user, toast } = useApp();
  const activeBranchId = selectedBranchId || user?.defaultBranchId || branches[0]?.id || '';

  const [tab, setTab] = useState<'products' | 'services'>('products');
  const [search, setSearch] = useState('');
  const [serviceCategory, setServiceCategory] = useState('All');
  const [showCharges, setShowCharges] = useState(false);
  const [products, setProducts] = useState<Array<Record<string, unknown>>>([]);
  const [services, setServices] = useState<Array<Record<string, unknown>>>([]);
  const [customers, setCustomers] = useState<Array<Record<string, unknown>>>([]);
  const [banks, setBanks] = useState<Array<Record<string, unknown>>>([]);
  const [upis, setUpis] = useState<Array<Record<string, unknown>>>([]);
  const [heldBills, setHeldBills] = useState<Array<Record<string, unknown>>>([]);

  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [isGst, setIsGst] = useState(false);
  const [taxInclusive, setTaxInclusive] = useState(false);
  const [overallDiscount, setOverallDiscount] = useState(0);
  const [deliveryCharge, setDeliveryCharge] = useState(0);
  const [designCharge, setDesignCharge] = useState(0);
  const [installCharge, setInstallCharge] = useState(0);
  const [createPrintJob, setCreatePrintJob] = useState(true);
  const [applyRoundOff, setApplyRoundOff] = useState(true);
  const [notes, setNotes] = useState('');

  // Payment state
  const [paymentMode, setPaymentMode] = useState('cash');
  const [paidInput, setPaidInput] = useState<string>('');
  const [secondMode, setSecondMode] = useState('upi');
  const [secondPaidInput, setSecondPaidInput] = useState<string>('');
  const [selectedBankId, setSelectedBankId] = useState('');
  const [selectedUpiId, setSelectedUpiId] = useState('');
  const [txnRef, setTxnRef] = useState('');

  // Modals
  const [flexOpen, setFlexOpen] = useState(false);
  const [addCustOpen, setAddCustOpen] = useState(false);
  const [heldOpen, setHeldOpen] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [upiModalOpen, setUpiModalOpen] = useState(false);
  const [offlineReceipt, setOfflineReceipt] = useState<OfflineReceiptData | null>(null);
  const [newCust, setNewCust] = useState({ name: '', mobile: '', address: '', gstin: '' });
  const [submitting, setSubmitting] = useState(false);
  const [idempKey, setIdempKey] = useState(() => `pos-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const holdBillRef = useRef<() => void>(() => undefined);
  const completeSaleRef = useRef<() => void>(() => undefined);

  const loadServices = useCallback(() => {
    fetch('/api/services', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => setServices(d.services || []))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const onPosKey = (e: KeyboardEvent) => {
      if (e.key === 'F1') {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
      } else if (e.key === 'F2') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      } else if (e.key === 'F4') {
        e.preventDefault();
        setFlexOpen(true);
      } else if (e.key === 'F7') {
        e.preventDefault();
        holdBillRef.current();
      } else if (e.key === 'F9' || (e.ctrlKey && e.key === 'Enter')) {
        e.preventDefault();
        completeSaleRef.current();
      }
    };
    window.addEventListener('keydown', onPosKey);
    return () => window.removeEventListener('keydown', onPosKey);
  }, []);

  useEffect(() => {
    const CATALOG_KEY = 'ph_offline_pos_catalog_v1';
    const hydrateFromCache = () => {
      try {
        const raw = window.localStorage.getItem(CATALOG_KEY);
        if (!raw) return;
        const c = JSON.parse(raw);
        if (Array.isArray(c.products) && c.products.length > 0) setProducts(c.products);
        if (Array.isArray(c.services) && c.services.length > 0) setServices(c.services);
        if (Array.isArray(c.customers) && c.customers.length > 0) {
          setCustomers(c.customers);
          const walkin = c.customers.find((x: Record<string, unknown>) => x.is_walkin);
          setSelectedCustomerId((prev) => prev || String((walkin || c.customers[0]).id));
        }
        if (Array.isArray(c.bankAccounts)) {
          setBanks(c.bankAccounts);
          if (c.bankAccounts[0]) setSelectedBankId((prev) => prev || String(c.bankAccounts[0].id));
        }
        if (Array.isArray(c.upiAccounts)) {
          setUpis(c.upiAccounts);
          if (c.upiAccounts[0]) setSelectedUpiId((prev) => prev || String(c.upiAccounts[0].id));
        }
      } catch {
        // ignore corrupt cache
      }
    };

    // Hydrate instantly so POS works offline with zero blank screen
    hydrateFromCache();
    const localHeld = readOfflineHeldBills();
    if (localHeld.length > 0) setHeldBills(localHeld);

    const load = async () => {
      if (!navigator.onLine || user?.id === 'offline-counter') return;
      const results = await Promise.allSettled([
        fetch('/api/products').then((r) => (r.ok ? r.json() : null)),
        fetch('/api/services').then((r) => (r.ok ? r.json() : null)),
        fetch('/api/customers').then((r) => (r.ok ? r.json() : null)),
        fetch('/api/payments').then((r) => (r.ok ? r.json() : null)),
        fetch('/api/pos/hold').then((r) => (r.ok ? r.json() : null)),
      ]);
      const pD = results[0].status === 'fulfilled' ? results[0].value : null;
      const sD = results[1].status === 'fulfilled' ? results[1].value : null;
      const cD = results[2].status === 'fulfilled' ? results[2].value : null;
      const payD = results[3].status === 'fulfilled' ? results[3].value : null;
      const hD = results[4].status === 'fulfilled' ? results[4].value : null;

      if (pD?.products) setProducts(pD.products);
      if (sD?.services) setServices(sD.services);
      if (cD?.customers) {
        const custs = cD.customers;
        setCustomers(custs);
        if (custs.length > 0 && !selectedCustomerId) {
          const walkin = custs.find((c: Record<string, unknown>) => c.is_walkin);
          setSelectedCustomerId(String((walkin || custs[0]).id));
        }
      }
      if (payD) {
        setBanks(payD.bankAccounts || []);
        setUpis(payD.upiAccounts || []);
        if (payD.bankAccounts?.[0]) setSelectedBankId(String(payD.bankAccounts[0].id));
        if (payD.upiAccounts?.[0]) setSelectedUpiId(String(payD.upiAccounts[0].id));
      }
      if (hD?.heldBills) {
        const localHeld = readOfflineHeldBills();
        setHeldBills([...localHeld, ...hD.heldBills]);
      }

      // Save fresh snapshot locally for 100% offline POS billing
      if (pD?.products || sD?.services || cD?.customers) {
        try {
          const prevRaw = window.localStorage.getItem(CATALOG_KEY);
          const prev = prevRaw ? JSON.parse(prevRaw) : {};
          window.localStorage.setItem(
            CATALOG_KEY,
            JSON.stringify({
              products: pD?.products || prev.products || [],
              services: sD?.services || prev.services || [],
              customers: cD?.customers || prev.customers || [],
              bankAccounts: payD?.bankAccounts || prev.bankAccounts || [],
              upiAccounts: payD?.upiAccounts || prev.upiAccounts || [],
              savedAt: new Date().toISOString(),
            })
          );
        } catch {
          // ignore storage quota errors
        }
      }
    };
    load();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const selectedCustomer = customers.find((c) => c.id === selectedCustomerId);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter(
      (p) => !q || String(p.name).toLowerCase().includes(q) || String(p.sku).toLowerCase().includes(q) || String(p.barcode || '').toLowerCase().includes(q)
    );
  }, [products, search]);

  const serviceCategories = useMemo(() => {
    const cats = Array.from(new Set(services.map((s) => String(s.category || 'Other')).filter(Boolean))).sort();
    return ['All', ...cats];
  }, [services]);

  const filteredServices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return services.filter((s) => {
      const catOk = serviceCategory === 'All' || String(s.category || 'Other') === serviceCategory;
      const qOk = !q || String(s.name).toLowerCase().includes(q) || String(s.category).toLowerCase().includes(q);
      return catOk && qOk;
    });
  }, [services, search, serviceCategory]);

  const addProductToCart = (p: Record<string, unknown>) => {
    const id = String(p.id);
    const st = Number(p.current_stock || 0);
    if (st <= 0) {
      toast({ title: `Out of Stock: "${String(p.name)}"`, description: 'Stock 0 hai — bill add ho gaya, restock zaroor karein.', tone: 'warning' });
    } else if (st < 5) {
      toast({ title: `Low Stock Alert: "${String(p.name)}"`, description: `Sirf ${st} ${String(p.unit || 'pcs')} bache hain!`, tone: 'warning' });
    }
    setCart((prev) => {
      const ex = prev.find((x) => x.itemType === 'product' && x.itemId === id);
      if (ex) {
        return prev.map((x) => (x.key === ex.key ? { ...x, qty: x.qty + 1 } : x));
      }
      return [
        ...prev,
        {
          key: `p-${id}-${Date.now()}`,
          itemType: 'product',
          itemId: id,
          itemName: String(p.name),
          hsnSac: (p.hsn_code as string) || null,
          pricingUnit: String(p.unit || 'pcs'),
          qty: 1,
          unitPriceRupees: Number(p.selling_price_paise) / 100,
          mrpRupees: Number(p.mrp_paise) / 100,
          wholesaleRupees: Number(p.wholesale_price_paise) / 100,
          discountRupees: 0,
          taxRate: Number(p.gst_rate || 0),
          extraChargesRupees: 0,
        },
      ];
    });
  };

  const addServiceToCart = (s: Record<string, unknown>) => {
    if (s.is_area_based) {
      setFlexOpen(true);
      return;
    }
    const id = String(s.id);
    setCart((prev) => {
      const ex = prev.find((x) => x.itemType === 'service' && x.itemId === id && !x.areaSqFt);
      if (ex) {
        return prev.map((x) => (x.key === ex.key ? { ...x, qty: x.qty + 1 } : x));
      }
      return [
        ...prev,
        {
          key: `s-${id}-${Date.now()}`,
          itemType: 'service',
          itemId: id,
          itemName: String(s.name),
          hsnSac: (s.sac_code as string) || null,
          pricingUnit: String(s.pricing_unit || 'piece'),
          qty: 1,
          unitPriceRupees: Number(s.selling_price_paise) / 100,
          discountRupees: 0,
          taxRate: Number(s.gst_rate || 18),
          extraChargesRupees: 0,
        },
      ];
    });
  };

  const handleBarcodeEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' || !search.trim()) return;
    const match = products.find(
      (p) => String(p.barcode || '').toLowerCase() === search.trim().toLowerCase() || String(p.sku).toLowerCase() === search.trim().toLowerCase()
    );
    if (match) {
      addProductToCart(match);
      setSearch('');
      toast({ title: `Scanned: ${match.name}`, tone: 'info' });
    }
  };

  const handleFlexAdd = (item: FlexAddItem) => {
    setCart((prev) => [
      ...prev,
      { key: `flex-${Date.now()}`, ...item },
    ]);
    setFlexOpen(false);
    toast({ title: 'Flex job added to bill!', description: `${item.areaSqFt.toFixed(2)} sq.ft`, tone: 'success' });
  };

  // Live totals calculated identically to server integer-paise logic
  const totals = useMemo(() => {
    let subP = 0;
    let itemDiscP = 0;
    let extraP = 0;
    let taxP = 0;

    for (const it of cart) {
      const effQty = it.areaSqFt && it.areaSqFt > 0 ? it.areaSqFt : it.qty;
      const gross = Math.round(effQty * toPaise(it.unitPriceRupees));
      const disc = Math.min(gross, toPaise(it.discountRupees));
      const ext = toPaise(it.extraChargesRupees);
      const net = gross - disc + ext;
      if (isGst && it.taxRate > 0) {
        if (taxInclusive) {
          const base = Math.round(net / (1 + it.taxRate / 100));
          taxP += net - base;
        } else {
          taxP += Math.round((net * it.taxRate) / 100);
        }
      }
      subP += gross;
      itemDiscP += disc;
      extraP += ext;
    }

    const base = subP - itemDiscP + extraP + toPaise(deliveryCharge) + toPaise(designCharge) + toPaise(installCharge);
    const overDisc = Math.min(base, toPaise(overallDiscount));
    const afterDisc = Math.max(0, base - overDisc);
    const unrounded = taxInclusive ? afterDisc : afterDisc + taxP;
    const grand = applyRoundOff ? Math.round(unrounded / 100) * 100 : unrounded;
    const roundOff = grand - unrounded;
    const grandRupees = grand / 100;
    const paid1Raw = paidInput === '' ? (paymentMode === 'credit' ? 0 : grandRupees) : Number(paidInput);
    const paid1 = Math.max(0, Math.min(grandRupees, Number.isFinite(paid1Raw) ? paid1Raw : 0));
    const remainingAfter1Paise = Math.max(0, grand - toPaise(paid1));
    const isPartialPayment = paymentMode !== 'credit' && grand > 0 && paidInput !== '' && remainingAfter1Paise > 0;
    const effectiveSecondMode = secondMode === paymentMode ? (paymentMode === 'cash' ? 'upi' : 'cash') : secondMode;
    const remainingRupees = remainingAfter1Paise / 100;
    const paid2Raw = !isPartialPayment || effectiveSecondMode === 'credit'
      ? 0
      : secondPaidInput === ''
        ? remainingRupees
        : Number(secondPaidInput);
    const paid2 = Math.max(0, Math.min(remainingRupees, Number.isFinite(paid2Raw) ? paid2Raw : 0));
    const paidTotalPaise = Math.min(grand, toPaise(paid1) + toPaise(paid2));
    const duePaise = Math.max(0, grand - paidTotalPaise);
    const upiQrAmountPaise =
      paymentMode === 'upi' || paymentMode === 'qr'
        ? toPaise(paid1)
        : isPartialPayment && effectiveSecondMode === 'upi'
          ? toPaise(paid2)
          : 0;

    return {
      subP,
      itemDiscP,
      overDisc,
      taxP,
      roundOff,
      grand,
      paid1,
      paid2,
      remainingAfter1Paise,
      isPartialPayment,
      effectiveSecondMode,
      paidTotalPaise,
      duePaise,
      upiQrAmountPaise,
    };
  }, [cart, isGst, taxInclusive, overallDiscount, deliveryCharge, designCharge, installCharge, applyRoundOff, paymentMode, paidInput, secondMode, secondPaidInput]);

  const handlePrimaryModeChange = (nextMode: string) => {
    setPaymentMode(nextMode);
    if (nextMode === 'credit') {
      setPaidInput('');
      setSecondPaidInput('');
      return;
    }
    // Keep 2nd payment mode strictly different from 1st (e.g. UPI on top -> Cash shifts below)
    if (secondMode === nextMode) {
      setSecondMode(nextMode === 'cash' ? 'upi' : 'cash');
      setSecondPaidInput('');
    }
  };

  const activeUpi = upis.find((u) => u.id === selectedUpiId);
  const upiUri = activeUpi && totals.upiQrAmountPaise > 0
    ? buildUpiUri({
        upiId: String(activeUpi.upi_id),
        payeeName: String(activeUpi.payee_name),
        amountPaise: totals.upiQrAmountPaise,
        note: 'PRINT HUB POS Bill',
      })
    : '';

  const handleQuickAddCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    const createLocalCustomer = () => {
      const tempId = `offline-cust-${Date.now()}`;
      const localCustomer = {
        id: tempId,
        name: newCust.name.trim(),
        mobile: newCust.mobile.trim(),
        address: newCust.address.trim(),
        gstin: newCust.gstin.trim(),
        is_walkin: 0,
        outstanding_paise: 0,
        _offlineNewCustomer: {
          name: newCust.name.trim(),
          mobile: newCust.mobile.trim(),
          address: newCust.address.trim(),
          gstin: newCust.gstin.trim(),
        },
      };
      setCustomers((prev) => [localCustomer, ...prev]);
      setSelectedCustomerId(tempId);
      setNewCust({ name: '', mobile: '', address: '', gstin: '' });
      setAddCustOpen(false);
      toast({ title: 'Customer saved offline & selected!', description: 'Net aate hi cloud me auto-add ho jayega.', tone: 'success' });
    };

    if (!navigator.onLine || user?.id === 'offline-counter') {
      createLocalCustomer();
      return;
    }

    try {
      const res = await fetch('/api/customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newCust),
      });
      const d = await res.json();
      if (!res.ok) return toast({ title: d.error, tone: 'error' });
      setCustomers((prev) => [d.customer, ...prev]);
      setSelectedCustomerId(d.id);
      setNewCust({ name: '', mobile: '', address: '', gstin: '' });
      setAddCustOpen(false);
      toast({ title: 'Customer added & selected!', tone: 'success' });
    } catch {
      createLocalCustomer();
    }
  };

  const handleHoldBill = async () => {
    if (cart.length === 0) return;
    const label = `${selectedCustomer?.name || 'Walk-in'} · ${formatINR(totals.grand)}`;
    const heldPayload = { cart, selectedCustomerId, isGst, overallDiscount, notes };
    const holdLocal = () => {
      const localId = `offline-hold-${Date.now()}`;
      const record = { id: localId, label: `${label} (Offline)`, payload: heldPayload, isOffline: true };
      saveOfflineHeldBill(record);
      setHeldBills((prev) => [record, ...prev]);
      setCart([]);
      toast({ title: 'Bill held offline!', description: 'Resume anytime from Held Bills (F7).', tone: 'info' });
    };

    if (!navigator.onLine || user?.id === 'offline-counter') {
      holdLocal();
      return;
    }
    try {
      const res = await fetch('/api/pos/hold', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ branchId: activeBranchId, label, payload: heldPayload }),
      });
      const d = await res.json();
      if (res.ok) {
        setHeldBills((prev) => [{ id: d.id, label, payload: heldPayload }, ...prev]);
        setCart([]);
        toast({ title: 'Bill held safely!', description: 'Resume anytime from Held Bills.', tone: 'info' });
      } else {
        holdLocal();
      }
    } catch {
      holdLocal();
    }
  };

  const submitSale = async () => {
    if (cart.length === 0) return toast({ title: 'Add at least one product or printing service.', tone: 'warning' });
    const isOfflineFlow = !navigator.onLine || user?.id === 'offline-counter';
    if (!isOfflineFlow && (!selectedCustomerId || !activeBranchId)) {
      return toast({ title: 'Select customer and branch.', tone: 'warning' });
    }

    const payments = [];
    if (paymentMode !== 'credit' && totals.paid1 > 0) {
      payments.push({
        method: paymentMode,
        amountRupees: totals.paid1,
        referenceNumber: ['upi', 'bank_transfer', 'cheque', 'debit_card'].includes(paymentMode) ? txnRef || undefined : undefined,
        bankAccountId: paymentMode === 'bank_transfer' ? selectedBankId || null : null,
        upiAccountId: paymentMode === 'upi' ? selectedUpiId || null : null,
      });
    }
    if (totals.isPartialPayment && totals.effectiveSecondMode !== 'credit' && totals.paid2 > 0) {
      payments.push({
        method: totals.effectiveSecondMode,
        amountRupees: totals.paid2,
        referenceNumber: ['upi', 'bank_transfer', 'cheque', 'debit_card'].includes(totals.effectiveSecondMode) ? txnRef || undefined : undefined,
        bankAccountId: totals.effectiveSecondMode === 'bank_transfer' ? selectedBankId || null : null,
        upiAccountId: totals.effectiveSecondMode === 'upi' ? selectedUpiId || null : null,
      });
    }

    const payload = {
      branchId: activeBranchId,
      customerId: selectedCustomerId,
      isGstInvoice: isGst,
      taxInclusive,
      overallDiscountRupees: overallDiscount,
      overallDiscountPercent: 0,
      deliveryChargeRupees: deliveryCharge,
      designChargeRupees: designCharge,
      installationChargeRupees: installCharge,
      additionalChargesRupees: 0,
      applyRoundOff,
      notes,
      idempotencyKey: idempKey,
      bankAccountId: selectedBankId || null,
      upiAccountId: selectedUpiId || null,
      createPrintJob,
      items: cart.map(({ key: _k, mrpRupees: _m, wholesaleRupees: _w, ...rest }) => rest),
      payments,
    };

    const queueOffline = () => {
      const offlineNumber = `OFF-${Date.now().toString().slice(-6)}`;
      const nowIso = new Date().toISOString();
      const paymentStatus = totals.duePaise <= 0 ? 'paid' : totals.paidTotalPaise > 0 ? 'partial' : 'unpaid';
      const custRecord = selectedCustomer as Record<string, unknown> | undefined;
      const offlineNewCustomer = custRecord?._offlineNewCustomer as
        | { name: string; mobile?: string; address?: string; gstin?: string }
        | undefined;
      const receiptData: OfflineReceiptData = {
        sale: {
          invoice_number: offlineNumber,
          sale_date: nowIso,
          branch_name: branches.find((b) => b.id === activeBranchId)?.name || 'Barhi HO',
          salesperson_name: user?.name || 'Counter',
          customer_name: String(custRecord?.name || 'Walk-in Customer'),
          customer_mobile: String(custRecord?.mobile || ''),
          customer_address: String(custRecord?.address || ''),
          customer_gstin: String(custRecord?.gstin || ''),
          is_gst_invoice: isGst ? 1 : 0,
          payment_status: paymentStatus,
          subtotal_paise: totals.subP,
          item_discount_paise: totals.itemDiscP,
          overall_discount_paise: totals.overDisc,
          design_charge_paise: toPaise(designCharge),
          delivery_charge_paise: toPaise(deliveryCharge),
          installation_charge_paise: toPaise(installCharge),
          cgst_paise: isGst ? Math.round(totals.taxP / 2) : 0,
          sgst_paise: isGst ? totals.taxP - Math.round(totals.taxP / 2) : 0,
          tax_paise: totals.taxP,
          round_off_paise: totals.roundOff,
          grand_total_paise: totals.grand,
          paid_paise: totals.paidTotalPaise,
          due_paise: totals.duePaise,
        },
        items: cart.map((it) => {
          const effQty = it.areaSqFt && it.areaSqFt > 0 ? it.areaSqFt : it.qty;
          const gross = Math.round(effQty * toPaise(it.unitPriceRupees));
          return {
            item_name: it.itemName,
            hsn_sac: it.hsnSac || null,
            pricing_unit: it.pricingUnit || 'pc',
            area_sqft: it.areaSqFt || null,
            qty: it.qty,
            unit_price_paise: toPaise(it.unitPriceRupees),
            tax_rate: it.taxRate,
            line_total_paise: gross - toPaise(it.discountRupees) + toPaise(it.extraChargesRupees),
          };
        }),
        business: business ? (business as unknown as Record<string, unknown>) : null,
        bank: banks.find((b) => String(b.id) === selectedBankId) || banks[0] || null,
        upi: activeUpi || null,
        preferences: { showUpiQr: true, showBankDetails: true, showSignature: true },
      };

      enqueueOfflineBill({
        idempotencyKey: idempKey,
        offlineNumber,
        queuedAt: nowIso,
        customerName: String(custRecord?.name || 'Walk-in Customer'),
        customerMobile: String(custRecord?.mobile || ''),
        totalRupees: totals.grand / 100,
        payload,
        offlineNewCustomer,
        receiptData,
        status: 'queued',
      });
      setCart([]);
      setPaidInput('');
      setSecondPaidInput('');
      setTxnRef('');
      setOverallDiscount(0);
      setDeliveryCharge(0);
      setDesignCharge(0);
      setInstallCharge(0);
      setUpiModalOpen(false);
      setOfflineReceipt(receiptData);
      setIdempKey(`pos-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
      toast({
        title: `Offline Bill ${offlineNumber} Ready!`,
        description: 'Print / PDF / PNG save kar lein — net aate hi auto-sync ho jayega.',
        tone: 'success',
      });
    };

    setSubmitting(true);
    try {
      if (!navigator.onLine || user?.id === 'offline-counter') {
        queueOffline();
        return;
      }

      const res = await fetch('/api/pos/sale', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const d = await res.json();
      if (!res.ok) {
        toast({ title: 'Billing Error', description: d.error, tone: 'error' });
        return;
      }
      setUpiModalOpen(false);
      toast({
        title: `Invoice ${d.invoiceNumber} Completed!`,
        description: `Total ${formatINR(d.grandTotalPaise)}${d.printOrderNumber ? ` · Job ${d.printOrderNumber} created` : ''}`,
        tone: 'success',
      });
      setCart([]);
      setPaidInput('');
      setSecondPaidInput('');
      setTxnRef('');
      setOverallDiscount(0);
      setDeliveryCharge(0);
      setDesignCharge(0);
      setInstallCharge(0);
      setIdempKey(`pos-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
      router.push(`/invoices/${d.saleId}`);
    } catch {
      queueOffline();
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompleteSale = async () => {
    if (cart.length === 0) return toast({ title: 'Add at least one product or printing service.', tone: 'warning' });
    const isOfflineFlow = !navigator.onLine || user?.id === 'offline-counter';
    if (!isOfflineFlow && (!selectedCustomerId || !activeBranchId)) {
      return toast({ title: 'Select customer and branch.', tone: 'warning' });
    }
    // If UPI payment is selected (primary or split), open big scannable QR popup first
    if (totals.upiQrAmountPaise > 0) {
      setUpiModalOpen(true);
      return;
    }
    await submitSale();
  };

  holdBillRef.current = handleHoldBill;
  completeSaleRef.current = handleCompleteSale;

  const hasAnyExtra = overallDiscount > 0 || designCharge > 0 || deliveryCharge > 0 || installCharge > 0;

  const renderCartPanel = (isMobile = false) => (
    <div className={isMobile ? 'flex flex-col' : 'flex-1 min-h-0 flex flex-col overflow-hidden'}>
      {/* Customer selector */}
      <div className="p-2 border-b border-surface-border space-y-1.5 shrink-0">
        <div className="flex items-center gap-2">
          <Select value={selectedCustomerId} onChange={(e) => setSelectedCustomerId(e.target.value)} className="h-8 text-xs flex-1 py-0">
            {customers.map((c) => (
              <option key={String(c.id)} value={String(c.id)}>
                {String(c.name)} {c.mobile ? `(${c.mobile})` : ''}
              </option>
            ))}
          </Select>
          <Button size="icon" variant="outline" className="h-8 w-8 shrink-0" onClick={() => setAddCustOpen(true)} title="Add new customer">
            <UserPlus className="h-3.5 w-3.5" />
          </Button>
        </div>
        {selectedCustomer && Number(selectedCustomer.outstanding_paise) > 0 && (
          <div className="text-[11px] font-semibold text-danger bg-red-500/10 rounded-lg px-2.5 py-1 flex justify-between">
            <span>Previous Khata Balance</span>
            <span>{formatINR(Number(selectedCustomer.outstanding_paise))}</span>
          </div>
        )}
      </div>

      {/* Cart Items — scrollable middle area */}
      <div className={isMobile ? 'overflow-y-auto p-2.5 space-y-2 max-h-[240px]' : 'flex-1 min-h-0 overflow-y-auto p-2 space-y-1.5'}>
        {cart.length === 0 ? (
          <div className="text-center py-6 text-xs text-ink-subtle">
            <ShoppingCart className="h-7 w-7 mx-auto mb-1.5 opacity-40" />
            Add products, print services, or Flex Calc items.
          </div>
        ) : (
          cart.map((it) => {
            const effQty = it.areaSqFt && it.areaSqFt > 0 ? it.areaSqFt : it.qty;
            const lineAmt = Math.round(effQty * toPaise(it.unitPriceRupees)) - toPaise(it.discountRupees) + toPaise(it.extraChargesRupees);
            return (
              <div key={it.key} className="p-2.5 rounded-xl bg-surface-low border border-surface-border space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-ink truncate">{it.itemName}</div>
                    <div className="text-[10px] text-ink-subtle font-mono">
                      {it.areaSqFt ? `${it.areaSqFt} sq.ft × ₹${it.unitPriceRupees}` : `${it.pricingUnit || 'pc'}`}
                    </div>
                  </div>
                  <button
                    onClick={() => setCart((prev) => prev.filter((x) => x.key !== it.key))}
                    className="text-ink-subtle hover:text-danger"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() =>
                        setCart((prev) => prev.map((x) => (x.key === it.key ? { ...x, qty: Math.max(1, x.qty - 1) } : x)))
                      }
                      className="h-6 w-6 rounded-md bg-surface-card border border-surface-border flex items-center justify-center"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <NumericInput
                      min={1}
                      allowDecimal={false}
                      value={it.qty}
                      onValueChange={(v) =>
                        setCart((prev) => prev.map((x) => (x.key === it.key ? { ...x, qty: Math.max(1, Math.round(v)) } : x)))
                      }
                      className="w-12 h-6 px-1 text-center text-xs font-semibold rounded-md"
                    />
                    <button
                      onClick={() =>
                        setCart((prev) => prev.map((x) => (x.key === it.key ? { ...x, qty: x.qty + 1 } : x)))
                      }
                      className="h-6 w-6 rounded-md bg-surface-card border border-surface-border flex items-center justify-center"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] text-ink-subtle">₹</span>
                    <NumericInput
                      min={0}
                      value={it.unitPriceRupees}
                      onValueChange={(v) =>
                        setCart((prev) => prev.map((x) => (x.key === it.key ? { ...x, unitPriceRupees: v } : x)))
                      }
                      className="w-16 h-6 px-1.5 text-right text-xs rounded-md"
                    />
                    <span className="font-mono text-xs font-bold text-ink min-w-[62px] text-right">
                      {formatINR(lineAmt)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Payment Options (scrolls internally only if extras + split + QR all open on small laptops) */}
      <div className={isMobile ? 'px-3 pt-2 pb-1.5 border-t border-surface-border space-y-1.5 bg-surface-low/80 shrink-0' : 'px-3 pt-2 pb-1.5 border-t border-surface-border space-y-1.5 bg-surface-low/80 shrink-0 max-h-[45%] overflow-y-auto'}>
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-2.5">
            <label className="flex items-center gap-1 cursor-pointer">
              <input type="checkbox" checked={isGst} onChange={(e) => setIsGst(e.target.checked)} className="accent-electric-blue" /> GST
            </label>
            <label className="flex items-center gap-1 cursor-pointer">
              <input type="checkbox" checked={createPrintJob} onChange={(e) => setCreatePrintJob(e.target.checked)} className="accent-electric-blue" /> Job
            </label>
            <label className="flex items-center gap-1 cursor-pointer">
              <input type="checkbox" checked={applyRoundOff} onChange={(e) => setApplyRoundOff(e.target.checked)} className="accent-electric-blue" /> Round
            </label>
          </div>
          <button
            type="button"
            onClick={() => setShowCharges((v) => !v)}
            className="text-[10.5px] font-semibold text-electric-blue hover:underline whitespace-nowrap"
          >
            {showCharges || hasAnyExtra ? '− Hide Extras' : '+ Disc / Charges'}
          </button>
        </div>

        {(showCharges || hasAnyExtra) && (
          <div className="grid grid-cols-4 gap-1.5">
            <div><Label className="text-[10px] mb-0.5">Disc ₹</Label><NumericInput className="h-7 text-xs px-2" min={0} value={overallDiscount} onValueChange={setOverallDiscount} /></div>
            <div><Label className="text-[10px] mb-0.5">Design ₹</Label><NumericInput className="h-7 text-xs px-2" min={0} value={designCharge} onValueChange={setDesignCharge} /></div>
            <div><Label className="text-[10px] mb-0.5">Deliv ₹</Label><NumericInput className="h-7 text-xs px-2" min={0} value={deliveryCharge} onValueChange={setDeliveryCharge} /></div>
            <div><Label className="text-[10px] mb-0.5">Install ₹</Label><NumericInput className="h-7 text-xs px-2" min={0} value={installCharge} onValueChange={setInstallCharge} /></div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2 items-end">
          <div>
            <Label className="text-[10px] mb-0.5">Payment Method</Label>
            <Select className="h-8 py-0 text-xs" value={paymentMode} onChange={(e) => handlePrimaryModeChange(e.target.value)}>
              {PAYMENT_MODES.map((m) => (
                <option key={m.value} value={m.value}>{m.label}</option>
              ))}
            </Select>
          </div>
          <div>
            <Label className="text-[10px] mb-0.5">Paid Now (₹)</Label>
            <NumericInput
              className="h-8 py-0 text-xs"
              min={0}
              max={totals.grand / 100}
              disabled={paymentMode === 'credit'}
              placeholder={paymentMode === 'credit' ? '0' : String(totals.grand / 100)}
              value={paidInput === '' ? 0 : Number(paidInput)}
              onValueChange={(v) => {
                if (v === 0 || (totals.grand > 0 && v >= totals.grand / 100)) {
                  setPaidInput('');
                  setSecondPaidInput('');
                } else {
                  setPaidInput(String(v));
                }
              }}
            />
          </div>
        </div>

        {/* Auto-opens ONLY when Paid Now is less than Grand Total */}
        {totals.isPartialPayment && (
          <div className="p-2 rounded-xl bg-electric-blue/5 dark:bg-cyan/5 border border-electric-blue/25 dark:border-cyan/25 space-y-1.5">
            <div className="grid grid-cols-2 gap-2 items-end">
              <div>
                <Label className="text-[10px] mb-0.5 text-electric-blue dark:text-cyan font-semibold">
                  Remaining {formatINR(totals.remainingAfter1Paise, true)} Via
                </Label>
                <Select
                  className="h-8 py-0 text-xs"
                  value={totals.effectiveSecondMode}
                  onChange={(e) => {
                    setSecondMode(e.target.value);
                    setSecondPaidInput('');
                  }}
                >
                  {PAYMENT_MODES.filter((m) => m.value !== paymentMode).map((m) => (
                    <option key={m.value} value={m.value}>{m.label}</option>
                  ))}
                </Select>
              </div>
              <div>
                <Label className="text-[10px] mb-0.5">
                  {totals.effectiveSecondMode === 'credit' ? 'Balance Status' : '2nd Amount (₹)'}
                </Label>
                {totals.effectiveSecondMode === 'credit' ? (
                  <div className="h-8 px-2.5 rounded-[12px] bg-danger/10 border border-danger/30 text-danger text-[11px] font-bold flex items-center tabular-nums">
                    Due: {formatINR(totals.remainingAfter1Paise, true)}
                  </div>
                ) : (
                  <NumericInput
                    className="h-8 py-0 text-xs"
                    min={0}
                    max={totals.remainingAfter1Paise / 100}
                    placeholder={String(totals.remainingAfter1Paise / 100)}
                    value={totals.paid2}
                    onValueChange={(v) => {
                      if (v === 0 || v >= totals.remainingAfter1Paise / 100) {
                        setSecondPaidInput('');
                      } else {
                        setSecondPaidInput(String(v));
                      }
                    }}
                  />
                )}
              </div>
            </div>
            <div className="flex items-center justify-between text-[10.5px] text-ink-muted tabular-nums">
              <span>
                {PAYMENT_MODES.find((m) => m.value === paymentMode)?.label} {formatINR(toPaise(totals.paid1), true)}
                {totals.effectiveSecondMode !== 'credit' && totals.paid2 > 0
                  ? ` + ${PAYMENT_MODES.find((m) => m.value === totals.effectiveSecondMode)?.label} ${formatINR(toPaise(totals.paid2), true)}`
                  : ''}
              </span>
              <span className="font-semibold text-ink">
                Paid: {formatINR(totals.paidTotalPaise, true)}
              </span>
            </div>
          </div>
        )}

        {(paymentMode !== 'cash' || totals.isPartialPayment || showCharges || Boolean(txnRef)) && (
          <Input className="h-7 text-[11px]" placeholder="UPI/Txn Ref (optional)" value={txnRef} onChange={(e) => setTxnRef(e.target.value)} />
        )}

        {/* Dynamic UPI QR Preview (Never auto-confirms!) */}
        {activeUpi && totals.upiQrAmountPaise > 0 && (
          <div className="flex items-center gap-2.5 p-2 rounded-xl bg-white dark:bg-slate-900 border border-surface-border">
            <QrCodeImage value={upiUri} size={52} />
            <div className="text-[10.5px] leading-snug min-w-0">
              <div className="font-bold text-ink flex items-center gap-1">
                <QrCode className="h-3 w-3 text-electric-blue shrink-0" /> Scan UPI: {formatINR(totals.upiQrAmountPaise, true)}
              </div>
              <div className="text-ink-muted font-mono text-[10px] truncate">{String(activeUpi.upi_id)}</div>
              <div className="text-ink-subtle mt-0.5">Verify received payment before completing sale.</div>
            </div>
          </div>
        )}
      </div>

      {/* Pinned Checkout Footer — Grand Total & Complete Sale can NEVER scroll out of view */}
      <div className="px-3 pb-2.5 pt-2 border-t border-surface-border bg-surface-low shrink-0 space-y-1.5">
        <div className="space-y-0.5 text-xs tabular-nums">
          <div className="flex justify-between text-[11px] text-ink-muted">
            <span>Subtotal</span>
            <span>{formatINR(totals.subP, true)}</span>
          </div>
          {totals.taxP > 0 && (
            <div className="flex justify-between text-[11px] text-ink-muted">
              <span>GST (CGST + SGST)</span>
              <span>{formatINR(totals.taxP, true)}</span>
            </div>
          )}
          <div className="flex justify-between items-baseline font-display font-extrabold text-lg text-ink">
            <span>Grand Total</span>
            <span className="text-electric-blue dark:text-cyan">{formatINR(totals.grand, true)}</span>
          </div>
          {totals.duePaise > 0 && (
            <div className="flex justify-between text-[11px] font-bold text-danger">
              <span>Remaining Due (Khata)</span>
              <span>{formatINR(totals.duePaise, true)}</span>
            </div>
          )}
        </div>

        <div className="flex gap-2">
          <Button variant="outline" size="md" className="h-10 px-3" onClick={handleHoldBill} title="Hold current bill">
            <PauseCircle className="h-4 w-4" />
          </Button>
          <Button variant="emerald" size="lg" className="flex-1 h-10 text-sm sm:text-base font-bold shadow-md" disabled={submitting} onClick={handleCompleteSale}>
            <CheckCircle2 className="h-4 w-4 sm:h-5 sm:w-5" /> {submitting ? 'Completing...' : 'Complete Sale'}
          </Button>
        </div>
      </div>
    </div>
  );

  return (
    <>
    {offlineReceipt && (
      <OfflineReceiptOverlay receipt={offlineReceipt} onClose={() => setOfflineReceipt(null)} />
    )}
    <div className={`flex flex-col gap-3 lg:h-[calc(100vh-7.5rem)] lg:min-h-[500px] lg:max-h-[860px] ${offlineReceipt ? 'no-print hidden' : ''}`}>
      <div className="shrink-0">
        <PageHeader
          title="POS Counter Billing"
          subtitle="Combine printing services, flex jobs & retail products in one fast atomic invoice"
          actions={
            <>
              <Button variant="ghost" size="sm" onClick={() => setShortcutsOpen(true)} title="View Keyboard Shortcuts (F1)">
                ⌨️ Shortcuts <span className="text-[10px] bg-surface-high px-1.5 py-0.5 rounded font-mono border">F1</span>
              </Button>
              <Button variant="outline" size="sm" onClick={() => setHeldOpen(true)} title="Hold Bill (F7)">
                <PauseCircle className="h-4 w-4" /> Held ({heldBills.length}) <span className="hidden sm:inline text-[10px] opacity-70 font-mono">F7</span>
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setFlexOpen(true)} title="Flex Calculator (F4)">
                <Ruler className="h-4 w-4" /> Flex Calculator <span className="hidden sm:inline text-[10px] opacity-70 font-mono">F4</span>
              </Button>
            </>
          }
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 lg:flex-1 lg:min-h-0">
        {/* Left Catalog — independent scroll container with category chips */}
        <div className="lg:col-span-7 xl:col-span-8 flex flex-col gap-2.5 lg:min-h-0 lg:h-full">
          <Card className="p-2.5 flex flex-col sm:flex-row gap-2 shrink-0">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-ink-subtle absolute left-3 top-2.5" />
              <input
                ref={searchInputRef}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={handleBarcodeEnter}
                placeholder="Search service, product, SKU or barcode... (F2)"
                className="w-full h-9 pl-9 pr-9 rounded-[12px] bg-surface-card border border-surface-border text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-electric-blue/30 focus:border-electric-blue transition-all"
              />
              <ScanBarcode className="h-4 w-4 text-electric-blue absolute right-3 top-2.5" />
            </div>
            <div className="flex rounded-xl bg-surface-high p-1 shrink-0">
              <button
                onClick={() => setTab('products')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all ${tab === 'products' ? 'bg-surface-card text-electric-blue shadow-sm' : 'text-ink-subtle'}`}
              >
                Retail ({products.length})
              </button>
              <button
                onClick={() => setTab('services')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all ${tab === 'services' ? 'bg-surface-card text-electric-blue shadow-sm' : 'text-ink-subtle'}`}
              >
                <Printer className="h-3.5 w-3.5 inline mr-1" /> Services ({services.length})
              </button>
            </div>
          </Card>

          {/* Quick Category Filter Chips for 44+ Printing Services */}
          {tab === 'services' && serviceCategories.length > 2 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 shrink-0">
              {serviceCategories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setServiceCategory(cat)}
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap border transition-all ${
                    serviceCategory === cat
                      ? 'bg-electric-blue text-white border-electric-blue shadow-sm'
                      : 'bg-surface-card text-ink-muted border-surface-border hover:border-electric-blue/40 hover:text-ink'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}

          <div className="lg:flex-1 lg:min-h-0 lg:overflow-y-auto lg:pr-1 pb-24 lg:pb-2">
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5">
              {tab === 'services'
                ? filteredServices.map((s) => (
                    <button
                      key={String(s.id)}
                      onClick={() => addServiceToCart(s)}
                      className="text-left group bg-surface-card border border-surface-border dark:border-slate-700/70 rounded-2xl p-2.5 hover:border-electric-blue/60 hover:shadow-card-hover hover:-translate-y-0.5 active:scale-[0.98] transition-all flex flex-col justify-between"
                    >
                      <div>
                        {s.image_url ? (
                          <div className="h-16 rounded-xl overflow-hidden bg-surface-low mb-2">
                            <img src={String(s.image_url)} alt={String(s.name)} loading="lazy" decoding="async" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200" />
                          </div>
                        ) : (
                          <div className="h-10 rounded-xl bg-gradient-to-br from-cyan/15 via-blue-500/10 to-magenta/15 flex items-center justify-center mb-2">
                            <Printer className="h-5 w-5 text-electric-blue" />
                          </div>
                        )}
                        <div className="text-[9.5px] font-bold uppercase tracking-wider text-cyan truncate">{String(s.category)}</div>
                        <div className="text-xs font-bold text-ink mt-0.5 line-clamp-2 leading-snug">{String(s.name)}</div>
                      </div>
                      <div className="flex items-center justify-between mt-1.5 pt-1.5 border-t border-surface-border">
                        <span className="font-mono text-[11.5px] font-bold text-electric-blue">
                          {formatINR(Number(s.selling_price_paise))}/{String(s.pricing_unit).replace('_', '.')}
                        </span>
                        {Boolean(s.is_area_based) && <Badge tone="cyan">Calc</Badge>}
                      </div>
                    </button>
                  ))
                : filteredProducts.map((p) => {
                    const st = Number(p.current_stock || 0);
                    return (
                      <button
                        key={String(p.id)}
                        onClick={() => addProductToCart(p)}
                        className="text-left group bg-surface-card border border-surface-border dark:border-slate-700/70 rounded-2xl p-2.5 hover:border-electric-blue/60 hover:shadow-card-hover hover:-translate-y-0.5 active:scale-[0.98] transition-all flex flex-col justify-between"
                      >
                        <div>
                          {p.image_url ? (
                            <div className="h-16 rounded-xl overflow-hidden bg-surface-low mb-2">
                              <img src={String(p.image_url)} alt={String(p.name)} loading="lazy" decoding="async" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200" />
                            </div>
                          ) : (
                            <div className="h-10 rounded-xl bg-surface-high flex items-center justify-center mb-2 text-ink-subtle font-mono text-[10px]">
                              {String(p.sku)}
                            </div>
                          )}
                          <div className="text-xs font-bold text-ink line-clamp-2 leading-snug">{String(p.name)}</div>
                          <div className="text-[10px] font-mono text-ink-subtle mt-0.5">{String(p.sku)}</div>
                        </div>
                        <div className="flex items-center justify-between mt-1.5 pt-1.5 border-t border-surface-border">
                          <span className="font-mono text-[11.5px] font-bold text-emerald-green">{formatINR(Number(p.selling_price_paise))}</span>
                          <Badge tone={st <= 0 || st < 5 || st <= Number(p.min_stock) ? 'red' : 'slate'}>
                            {st} {String(p.unit)}
                          </Badge>
                        </div>
                      </button>
                    );
                  })}
            </div>
          </div>
        </div>

        {/* Right Desktop Live Cart — viewport-locked so Complete Sale is ALWAYS visible */}
        <Card className="hidden lg:flex lg:col-span-5 xl:col-span-4 flex-col h-full min-h-0 overflow-hidden">
          <div className="cmyk-bar shrink-0" />
          <div className="px-3.5 py-2 border-b border-surface-border flex items-center justify-between shrink-0">
            <span className="font-display font-bold text-sm text-ink flex items-center gap-2">
              <ShoppingCart className="h-4 w-4 text-electric-blue" /> Live Bill Cart ({cart.length})
            </span>
            <span className="text-[10px] font-mono text-ink-subtle">{idempKey.slice(-8)}</span>
          </div>
          {renderCartPanel(false)}
        </Card>
      </div>

      {/* Mobile Floating Cart Button */}
      <button
        onClick={() => setMobileCartOpen(true)}
        className="lg:hidden fixed bottom-20 left-4 right-4 z-30 h-14 px-4 rounded-2xl bg-gradient-to-r from-deep-navy via-slate-900 to-blue-950 border border-white/10 text-white shadow-glass flex items-center justify-between font-semibold text-sm active:scale-[0.98] transition-transform"
      >
        <span className="flex items-center gap-2">
          <Wallet className="h-4 w-4 text-cyan" /> {cart.length} item(s) in Cart
        </span>
        <span className="font-mono text-golden-yellow">{formatINR(totals.grand, true)} → Checkout</span>
      </button>

      {/* Modals */}
      <Modal open={mobileCartOpen} onClose={() => setMobileCartOpen(false)} title="Checkout Cart" maxWidth="max-w-lg">
        {renderCartPanel(true)}
      </Modal>

      <Modal open={flexOpen} onClose={() => setFlexOpen(false)} title="Automatic Flex & Banner Calculator" maxWidth="max-w-4xl">
        <FlexCalculator compact={false} onAddToCart={handleFlexAdd} onRateSaved={loadServices} />
      </Modal>

      <Modal open={addCustOpen} onClose={() => setAddCustOpen(false)} title="Add Customer During Billing">
        <form onSubmit={handleQuickAddCustomer} className="space-y-3">
          <div><Label>Customer Name</Label><Input required value={newCust.name} onChange={(e) => setNewCust({ ...newCust, name: e.target.value })} /></div>
          <div><Label>Mobile / WhatsApp</Label><Input value={newCust.mobile} onChange={(e) => setNewCust({ ...newCust, mobile: e.target.value })} /></div>
          <div><Label>Address</Label><Input value={newCust.address} onChange={(e) => setNewCust({ ...newCust, address: e.target.value })} /></div>
          <div><Label>GSTIN (Optional)</Label><Input value={newCust.gstin} onChange={(e) => setNewCust({ ...newCust, gstin: e.target.value })} /></div>
          <Button type="submit" className="w-full">Save & Select Customer</Button>
        </form>
      </Modal>

      <Modal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} title="POS Keyboard Shortcuts Guide">
        <div className="space-y-3 text-sm">
          <p className="text-xs text-ink-subtle">Use these quick keyboard shortcuts anywhere on the POS billing screen for super-fast counter operation:</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-xs">
            <div className="p-2.5 rounded-xl bg-surface-low border border-surface-border flex justify-between items-center">
              <span>Show Shortcuts Guide</span>
              <kbd className="px-2 py-1 rounded bg-surface-card border border-surface-border text-electric-blue font-bold">F1</kbd>
            </div>
            <div className="p-2.5 rounded-xl bg-surface-low border border-surface-border flex justify-between items-center">
              <span>Focus Search / Scan Barcode</span>
              <kbd className="px-2 py-1 rounded bg-surface-card border border-surface-border text-electric-blue font-bold">F2</kbd>
            </div>
            <div className="p-2.5 rounded-xl bg-surface-low border border-surface-border flex justify-between items-center">
              <span>Flex & Banner Calculator</span>
              <kbd className="px-2 py-1 rounded bg-surface-card border border-surface-border text-electric-blue font-bold">F4</kbd>
            </div>
            <div className="p-2.5 rounded-xl bg-surface-low border border-surface-border flex justify-between items-center">
              <span>Hold Current Bill</span>
              <kbd className="px-2 py-1 rounded bg-surface-card border border-surface-border text-electric-blue font-bold">F7</kbd>
            </div>
            <div className="p-2.5 rounded-xl bg-surface-low border border-surface-border flex justify-between items-center col-span-1 sm:col-span-2">
              <span>Complete Sale &amp; Print</span>
              <kbd className="px-2 py-1 rounded bg-surface-card border border-surface-border text-emerald-green font-bold">F9 / Ctrl+Enter</kbd>
            </div>
          </div>
        </div>
      </Modal>

      {/* Big UPI QR Payment Confirmation Popup */}
      <Modal
        open={upiModalOpen}
        onClose={() => !submitting && setUpiModalOpen(false)}
        title="Scan & Pay via UPI"
        maxWidth="max-w-md"
      >
        <div className="space-y-4 text-center">
          <div className="rounded-2xl bg-gradient-to-br from-blue-500/10 via-cyan/10 to-emerald-500/10 border border-electric-blue/25 p-3">
            <div className="text-[11px] uppercase tracking-wider font-bold text-ink-subtle">Payable UPI Amount</div>
            <div className="font-display font-extrabold text-3xl text-electric-blue dark:text-cyan tabular-nums mt-0.5">
              {formatINR(totals.upiQrAmountPaise, true)}
            </div>
            {totals.isPartialPayment && (
              <div className="text-[11px] text-ink-muted mt-1 tabular-nums">
                Total Bill {formatINR(totals.grand, true)} · {PAYMENT_MODES.find((m) => m.value === paymentMode)?.label} {formatINR(toPaise(totals.paid1), true)} + {PAYMENT_MODES.find((m) => m.value === totals.effectiveSecondMode)?.label} {formatINR(toPaise(totals.paid2), true)}
              </div>
            )}
          </div>

          {activeUpi ? (
            <div className="inline-flex flex-col items-center gap-2 p-4 rounded-2xl bg-white border-2 border-slate-200 shadow-sm mx-auto">
              <QrCodeImage value={upiUri} size={240} />
              <div className="text-xs font-bold text-slate-900">{String(activeUpi.payee_name || 'PRINT HUB')}</div>
              <div className="text-[11px] font-mono text-slate-600">{String(activeUpi.upi_id)}</div>
            </div>
          ) : (
            <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-200">
              Abhi koi UPI ID saved nahi hai. <strong>UPI Settings</strong> me apna UPI ID add karein — tab yahan bada scannable QR dikhega.
            </div>
          )}

          <div className="text-left space-y-1">
            <Label htmlFor="upi-modal-ref" className="text-xs">UTR / Transaction Ref (Optional)</Label>
            <Input
              id="upi-modal-ref"
              placeholder="e.g. 435612349876"
              value={txnRef}
              onChange={(e) => setTxnRef(e.target.value)}
            />
          </div>

          <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200 leading-snug">
            PhonePe / GPay / Paytm app me <strong>{formatINR(totals.upiQrAmountPaise, true)}</strong> receive hone ke baad hi neeche confirm dabayein. (Auto webhook verification ke liye Razorpay/Cashfree keys required hain.)
          </div>

          <div className="flex gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              size="lg"
              disabled={submitting}
              onClick={() => setUpiModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="emerald"
              size="lg"
              className="flex-1 font-bold"
              disabled={submitting}
              onClick={submitSale}
            >
              <CheckCircle2 className="h-5 w-5" />
              {submitting ? 'Generating Bill...' : 'Payment Received — Generate Bill'}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal open={heldOpen} onClose={() => setHeldOpen(false)} title="Held Bills — Resume">
        <div className="space-y-2">
          {heldBills.length === 0 ? (
            <p className="text-xs text-ink-subtle py-6 text-center">No held bills.</p>
          ) : (
            heldBills.map((hb) => (
              <div key={String(hb.id)} className="flex items-center justify-between p-3 rounded-xl border border-surface-border bg-surface-low">
                <span className="text-sm font-semibold text-ink">{String(hb.label)}</span>
                <Button
                  size="sm"
                  onClick={async () => {
                    const p = hb.payload as { cart?: CartItem[]; selectedCustomerId?: string; isGst?: boolean; overallDiscount?: number; notes?: string };
                    setCart(p.cart || []);
                    if (p.selectedCustomerId) setSelectedCustomerId(p.selectedCustomerId);
                    setIsGst(Boolean(p.isGst));
                    setOverallDiscount(Number(p.overallDiscount || 0));
                    setNotes(String(p.notes || ''));
                    if (String(hb.id).startsWith('offline-hold-')) {
                      removeOfflineHeldBill(String(hb.id));
                    } else {
                      await fetch(`/api/pos/hold?id=${hb.id}`, { method: 'DELETE' }).catch(() => undefined);
                    }
                    setHeldBills((prev) => prev.filter((x) => x.id !== hb.id));
                    setHeldOpen(false);
                  }}
                >
                  Resume
                </Button>
              </div>
            ))
          )}
        </div>
      </Modal>
    </div>
    </>
  );
}
