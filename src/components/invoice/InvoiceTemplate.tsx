'use client';

import React from 'react';
import { BRAND } from '@/lib/constants';
import { amountInIndianWords, buildUpiUri, formatDateTimeIST, formatINR } from '@/lib/format';
import { PrintHubLogo } from '@/components/brand/PrintHubLogo';
import { QrCodeImage } from '@/components/common/QrCodeCanvas';

export type InvoiceTemplateFormat = 'a4' | 'a5' | 'thermal_80' | 'thermal_58';
export type InvoiceDesignKey = 'classic' | 'modern_cmyk' | 'minimal' | 'compact' | 'retail_pro';

export const INVOICE_DESIGNS: Array<{ key: InvoiceDesignKey; name: string; desc: string; tag: string }> = [
  { key: 'classic', name: '1. Classic Corporate', desc: 'Black masthead, structured table & CMYK bar', tag: 'Default' },
  { key: 'modern_cmyk', name: '2. Modern CMYK Studio', desc: 'Vertical CMYK ribbon & soft rounded cards', tag: 'Premium' },
  { key: 'minimal', name: '3. Minimal Luxury', desc: 'Ultra-clean editorial white layout with hairlines', tag: 'Clean' },
  { key: 'compact', name: '4. Shop Ledger', desc: 'Dense grid + Previous Khata & Closing Balance', tag: 'Indian POS' },
  { key: 'retail_pro', name: '5. Bold Retail Pro', desc: 'Bold header banner, PAID/DUE stamp & big QR', tag: 'Vibrant' },
];

interface InvoiceData {
  sale: Record<string, unknown>;
  items: Array<Record<string, unknown>>;
  business?: Record<string, unknown> | null;
  bank?: Record<string, unknown> | null;
  upi?: Record<string, unknown> | null;
  preferences?: Record<string, unknown>;
}

export function InvoiceTemplate({
  data,
  format = 'a4',
  design = 'classic',
}: {
  data: InvoiceData;
  format?: InvoiceTemplateFormat;
  design?: InvoiceDesignKey;
}) {
  const { sale, items, business, bank, upi, preferences } = data;
  const isThermal = format === 'thermal_58' || format === 'thermal_80';
  const duePaise = Number(sale.due_paise || 0);
  const grandTotalPaise = Number(sale.grand_total_paise || 0);
  const prevBalancePaise = Math.max(0, Number(sale.customer_outstanding_paise || 0) - duePaise);
  const closingBalancePaise = Number(sale.customer_outstanding_paise || 0);
  const upiAmount = duePaise > 0 ? duePaise : grandTotalPaise;
  const upiUri = upi
    ? buildUpiUri({
        upiId: String(upi.upi_id),
        payeeName: String(upi.payee_name || BRAND.name),
        amountPaise: upiAmount,
        note: `Invoice ${sale.invoice_number}`,
      })
    : '';

  // Thermal Receipt (58mm / 80mm) — ALWAYS pure black on white
  if (isThermal) {
    return (
      <div
        className={`print-only-area mx-auto bg-white text-black font-mono p-3 border border-slate-300 shadow-sm ${
          format === 'thermal_58' ? 'w-[228px] thermal-58 text-[10px]' : 'w-[308px] thermal-80 text-[11px]'
        }`}
        style={{ color: '#000000', backgroundColor: '#FFFFFF' }}
      >
        <div className="text-center border-b border-dashed border-slate-500 pb-2">
          <div className="flex justify-center mb-1">
            <PrintHubLogo forceBlack compact />
          </div>
          <div className="font-extrabold text-sm tracking-tight text-black">{String(business?.name || BRAND.name)}</div>
          <div className="text-[9px] text-slate-800">{String(business?.tagline || BRAND.tagline)}</div>
          <div className="text-[9px] mt-0.5 text-slate-800">{String(business?.address || BRAND.address)}</div>
          <div className="text-[9px] text-black font-semibold">Mob: {String(business?.mobile || BRAND.mobile)}</div>
          {business?.gstin ? <div className="text-[9px] font-bold text-black">GSTIN: {String(business.gstin)}</div> : null}
        </div>
        <div className="py-1.5 border-b border-dashed border-slate-500 text-[10px]">
          <div className="flex justify-between"><span>INV:</span><strong>{String(sale.invoice_number)}</strong></div>
          <div className="flex justify-between"><span>Date:</span><span>{formatDateTimeIST(String(sale.sale_date))}</span></div>
          <div className="flex justify-between"><span>Cust:</span><span>{String(sale.customer_name)}</span></div>
        </div>
        <div className="py-1.5 border-b border-dashed border-slate-500 space-y-1">
          {items.map((it, i) => (
            <div key={i}>
              <div className="font-semibold text-black">{String(it.item_name)}</div>
              <div className="flex justify-between text-[10px]">
                <span>{it.area_sqft ? `${it.area_sqft} sq.ft` : `${it.qty}x`} @ ₹{(Number(it.unit_price_paise) / 100).toFixed(2)}</span>
                <span className="font-semibold">{formatINR(Number(it.line_total_paise), true)}</span>
              </div>
            </div>
          ))}
        </div>
        <div className="py-1.5 border-b border-dashed border-slate-500 space-y-0.5">
          <div className="flex justify-between"><span>Subtotal</span><span>{formatINR(Number(sale.subtotal_paise), true)}</span></div>
          {Number(sale.tax_paise) > 0 && <div className="flex justify-between"><span>GST</span><span>{formatINR(Number(sale.tax_paise), true)}</span></div>}
          <div className="flex justify-between font-bold text-xs pt-1 text-black"><span>TOTAL</span><span>{formatINR(grandTotalPaise, true)}</span></div>
          <div className="flex justify-between"><span>Paid</span><span>{formatINR(Number(sale.paid_paise), true)}</span></div>
          {duePaise > 0 && <div className="flex justify-between font-bold text-black"><span>DUE</span><span>{formatINR(duePaise, true)}</span></div>}
        </div>
        {upi && Boolean(preferences?.showUpiQr !== false) && duePaise > 0 && (
          <div className="text-center py-2 border-b border-dashed border-slate-500">
            <div className="flex justify-center"><QrCodeImage value={upiUri} size={96} /></div>
            <div className="text-[9px] mt-1 font-semibold">Scan to Pay ({String(upi.upi_id)})</div>
            <div className="text-[8px] text-slate-700">Confirm payment manually before marking paid</div>
          </div>
        )}
        <div className="text-center pt-2 text-[9px] text-black">
          <div>{String(preferences?.thankYouMessage || 'Thank you! Visit again.')}</div>
          <div className="mt-1 opacity-75">Powered by OrinaTech</div>
        </div>
      </div>
    );
  }

  const widthClass = format === 'a5' ? 'max-w-[580px] text-xs' : 'max-w-[820px] text-sm';
  const showGst = Boolean(Number(sale.is_gst_invoice));

  const TotalsLines = () => (
    <div className="space-y-1.5 text-sm tabular-nums text-slate-900">
      <div className="flex justify-between"><span>Subtotal</span><span className="font-mono">{formatINR(Number(sale.subtotal_paise), true)}</span></div>
      {Number(sale.item_discount_paise) + Number(sale.overall_discount_paise) > 0 && (
        <div className="flex justify-between text-emerald-700">
          <span>Discount</span>
          <span className="font-mono">- {formatINR(Number(sale.item_discount_paise) + Number(sale.overall_discount_paise), true)}</span>
        </div>
      )}
      {Number(sale.design_charge_paise) > 0 && <div className="flex justify-between"><span>Design Charges</span><span className="font-mono">{formatINR(Number(sale.design_charge_paise), true)}</span></div>}
      {Number(sale.delivery_charge_paise) > 0 && <div className="flex justify-between"><span>Delivery Charges</span><span className="font-mono">{formatINR(Number(sale.delivery_charge_paise), true)}</span></div>}
      {Number(sale.installation_charge_paise) > 0 && <div className="flex justify-between"><span>Installation</span><span className="font-mono">{formatINR(Number(sale.installation_charge_paise), true)}</span></div>}
      {Number(sale.cgst_paise) > 0 && <div className="flex justify-between"><span>CGST</span><span className="font-mono">{formatINR(Number(sale.cgst_paise), true)}</span></div>}
      {Number(sale.sgst_paise) > 0 && <div className="flex justify-between"><span>SGST</span><span className="font-mono">{formatINR(Number(sale.sgst_paise), true)}</span></div>}
      {Number(sale.round_off_paise) !== 0 && <div className="flex justify-between"><span>Round Off</span><span className="font-mono">{formatINR(Number(sale.round_off_paise), true)}</span></div>}
    </div>
  );

  const PaymentInfoBlock = ({ bigQr = false }: { bigQr?: boolean }) => (
    <div className="space-y-2.5 text-slate-900">
      <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
        <div className="text-[10px] font-bold uppercase text-slate-500">Amount in Words</div>
        <div className="text-xs font-semibold text-black mt-0.5">{amountInIndianWords(grandTotalPaise)}</div>
      </div>
      {upi && Boolean(preferences?.showUpiQr !== false) && (
        <div className="flex items-center gap-3 p-2.5 rounded-xl border border-slate-200 bg-white">
          <QrCodeImage value={upiUri} size={bigQr ? 104 : 78} />
          <div className="text-[11px] min-w-0">
            <div className="font-bold text-black">UPI Scan & Pay</div>
            <div className="font-mono text-[10px] text-slate-700 break-all">{String(upi.upi_id)}</div>
            <div className="text-[10px] font-semibold text-slate-900 mt-1">Payable: {formatINR(upiAmount)}</div>
          </div>
        </div>
      )}
      {bank && Boolean(preferences?.showBankDetails !== false) && (
        <div className="text-[11px] text-slate-700 leading-relaxed">
          <div className="font-bold text-black">Bank Details</div>
          <div>{String(bank.bank_name)} · A/C: <span className="font-mono text-black">{String(bank.account_number)}</span></div>
          <div>IFSC: <span className="font-mono text-black">{String(bank.ifsc_code)}</span> · {String(bank.holder_name)}</div>
        </div>
      )}
    </div>
  );

  const FooterBlock = () => (
    <div className="mt-6 pt-4 border-t border-slate-200 flex flex-col sm:flex-row justify-between gap-2 text-[10px] text-slate-600">
      <div className="whitespace-pre-line">
        <strong className="text-black">Terms & Conditions:</strong>
        {'\n'}
        {String(preferences?.terms || 'Goods/prints once prepared as per approved design cannot be returned.')}
      </div>
      <div className="sm:text-right shrink-0">
        <div className="font-semibold text-black">{String(preferences?.thankYouMessage || 'Thank you for printing with PRINT HUB!')}</div>
        <div>Powered by {BRAND.poweredBy} · {BRAND.poweredTagline}</div>
      </div>
    </div>
  );

  const ItemsTable = ({ headerClass = 'bg-slate-900 text-white', bordered = false }: { headerClass?: string; bordered?: boolean }) => (
    <div className="overflow-x-auto">
      <table className={`w-full border-collapse ${bordered ? 'border border-slate-400' : ''}`}>
        <thead>
          <tr className={`${headerClass} text-[11px] uppercase tracking-wider`}>
            <th className={`py-2.5 px-3 text-left ${bordered ? 'border border-slate-400' : ''}`}>#</th>
            <th className={`py-2.5 px-3 text-left ${bordered ? 'border border-slate-400' : ''}`}>Item / Service Description</th>
            <th className={`py-2.5 px-3 text-right ${bordered ? 'border border-slate-400' : ''}`}>Size / Qty</th>
            <th className={`py-2.5 px-3 text-right ${bordered ? 'border border-slate-400' : ''}`}>Rate</th>
            {showGst && <th className={`py-2.5 px-3 text-right ${bordered ? 'border border-slate-400' : ''}`}>GST</th>}
            <th className={`py-2.5 px-3 text-right ${bordered ? 'border border-slate-400' : ''}`}>Amount</th>
          </tr>
        </thead>
        <tbody className={bordered ? '' : 'divide-y divide-slate-200'}>
          {items.map((it, idx) => (
            <tr key={idx} className="text-slate-900">
              <td className={`py-2.5 px-3 ${bordered ? 'border border-slate-300' : ''}`}>{idx + 1}</td>
              <td className={`py-2.5 px-3 ${bordered ? 'border border-slate-300' : ''}`}>
                <div className="font-semibold text-black">{String(it.item_name)}</div>
                {Boolean(it.hsn_sac) && <div className="text-[10px] font-mono text-slate-600">HSN/SAC: {String(it.hsn_sac)}</div>}
              </td>
              <td className={`py-2.5 px-3 text-right font-mono ${bordered ? 'border border-slate-300' : ''}`}>
                {it.area_sqft ? `${it.area_sqft} sq.ft` : `${it.qty} ${it.pricing_unit || ''}`}
              </td>
              <td className={`py-2.5 px-3 text-right font-mono ${bordered ? 'border border-slate-300' : ''}`}>{formatINR(Number(it.unit_price_paise), true)}</td>
              {showGst && <td className={`py-2.5 px-3 text-right font-mono ${bordered ? 'border border-slate-300' : ''}`}>{Number(it.tax_rate || 0)}%</td>}
              <td className={`py-2.5 px-3 text-right font-mono font-bold text-black ${bordered ? 'border border-slate-300' : ''}`}>{formatINR(Number(it.line_total_paise), true)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  /* ------------------------- DESIGN 2: MODERN CMYK STUDIO ------------------------- */
  if (design === 'modern_cmyk') {
    return (
      <div className={`print-only-area mx-auto bg-white text-slate-900 border border-slate-200 rounded-[20px] shadow-card overflow-hidden flex ${widthClass}`} style={{ color: '#0F172A', backgroundColor: '#FFFFFF' }}>
        <div className="w-2.5 shrink-0 flex flex-col">
          <span className="flex-1 bg-cyan" />
          <span className="flex-1 bg-magenta" />
          <span className="flex-1 bg-golden-yellow" />
          <span className="flex-1 bg-black" />
        </div>
        <div className="flex-1 p-5 sm:p-7 space-y-5">
          <div className="flex flex-col sm:flex-row justify-between gap-4 items-start">
            <div>
              <PrintHubLogo forceBlack showSubline />
              <p className="text-xs text-slate-700 mt-2 max-w-xs">{String(business?.address || BRAND.address)}</p>
              <p className="text-xs text-black font-semibold mt-0.5">{String(business?.mobile || BRAND.mobile)} · {String(business?.email || BRAND.email)}</p>
            </div>
            <div className="bg-slate-50 rounded-2xl border border-slate-200 px-4 py-3 text-left sm:text-right min-w-[200px]">
              <div className="text-[10px] font-bold uppercase tracking-widest text-blue-700">{showGst ? 'GST Tax Invoice' : 'Print Hub Invoice'}</div>
              <div className="font-mono font-extrabold text-xl text-black mt-0.5">{String(sale.invoice_number)}</div>
              <div className="text-[11px] text-slate-600">{formatDateTimeIST(String(sale.sale_date))}</div>
            </div>
          </div>
          <div className="flex flex-wrap justify-between gap-3 rounded-2xl bg-gradient-to-r from-cyan/10 via-white to-magenta/10 border border-slate-200 p-4">
            <div><div className="text-[10px] font-bold uppercase text-slate-500">Customer</div><div className="font-bold text-black">{String(sale.customer_name)}</div><div className="text-xs text-slate-700">{String(sale.customer_mobile || '')}</div></div>
            <div className="sm:text-right"><div className="text-[10px] font-bold uppercase text-slate-500">Branch & Staff</div><div className="text-xs font-semibold text-black">{String(sale.branch_name || 'Barhi HO')}</div><div className="text-xs text-slate-600">{String(sale.salesperson_name || 'Staff')}</div></div>
          </div>
          <ItemsTable headerClass="bg-slate-900 text-white" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 items-start">
            <PaymentInfoBlock />
            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-2">
              <TotalsLines />
              <div className="flex justify-between items-center bg-electric-blue text-white rounded-xl px-4 py-3 font-display font-extrabold text-lg mt-2">
                <span>Total</span><span>{formatINR(grandTotalPaise, true)}</span>
              </div>
              <div className="flex justify-between text-xs px-1"><span>Paid</span><strong className="text-emerald-700">{formatINR(Number(sale.paid_paise), true)}</strong></div>
              {duePaise > 0 && <div className="flex justify-between text-xs px-1 font-bold text-red-600"><span>Balance Due</span><span>{formatINR(duePaise, true)}</span></div>}
            </div>
          </div>
          <FooterBlock />
        </div>
      </div>
    );
  }

  /* ------------------------- DESIGN 3: MINIMAL LUXURY ------------------------- */
  if (design === 'minimal') {
    return (
      <div className={`print-only-area mx-auto bg-white text-black border border-slate-200 rounded-[18px] shadow-card p-6 sm:p-10 space-y-6 ${widthClass}`} style={{ color: '#000000', backgroundColor: '#FFFFFF' }}>
        <div className="flex flex-col sm:flex-row justify-between gap-4 pb-6 border-b border-slate-200">
          <div>
            <PrintHubLogo forceBlack />
            <div className="text-xs text-slate-600 mt-2">{String(business?.tagline || BRAND.tagline)}</div>
            <div className="text-[11px] text-slate-500 mt-1">{String(business?.address || BRAND.address)}</div>
          </div>
          <div className="sm:text-right">
            <div className="text-xs uppercase tracking-[0.2em] text-slate-500">{showGst ? 'Tax Invoice' : 'Invoice'}</div>
            <div className="font-mono font-bold text-2xl text-black mt-1">{String(sale.invoice_number)}</div>
            <div className="text-xs text-slate-600 mt-1">{formatDateTimeIST(String(sale.sale_date))}</div>
          </div>
        </div>
        <div className="flex flex-wrap justify-between gap-4 text-xs">
          <div><div className="uppercase tracking-wider text-slate-400 font-semibold mb-1">Issued To</div><div className="font-bold text-base text-black">{String(sale.customer_name)}</div><div className="text-slate-600">{String(sale.customer_mobile || '')}</div></div>
          <div className="sm:text-right"><div className="uppercase tracking-wider text-slate-400 font-semibold mb-1">Payment Status</div><div className="font-bold uppercase text-sm text-black">{String(sale.payment_status)}</div><div className="text-slate-600">{String(sale.branch_name || 'Barhi')}</div></div>
        </div>
        <ItemsTable headerClass="bg-transparent text-black border-y-2 border-black" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-2">
          <PaymentInfoBlock />
          <div className="space-y-2">
            <TotalsLines />
            <div className="flex justify-between items-baseline border-t-2 border-black pt-3 mt-2">
              <span className="text-xs uppercase tracking-widest font-bold text-black">Total Payable</span>
              <span className="font-display font-extrabold text-3xl text-black">{formatINR(grandTotalPaise, true)}</span>
            </div>
            <div className="flex justify-between text-xs"><span>Paid</span><strong>{formatINR(Number(sale.paid_paise), true)}</strong></div>
            {duePaise > 0 && <div className="flex justify-between text-xs font-bold text-red-700"><span>Due</span><span>{formatINR(duePaise, true)}</span></div>}
          </div>
        </div>
        <FooterBlock />
      </div>
    );
  }

  /* ------------------------- DESIGN 4: COMPACT SHOP LEDGER ------------------------- */
  if (design === 'compact') {
    return (
      <div className={`print-only-area mx-auto bg-white text-black border-2 border-black rounded-lg p-4 sm:p-6 space-y-4 ${widthClass}`} style={{ color: '#000000', backgroundColor: '#FFFFFF' }}>
        <div className="text-center border-b-2 border-black pb-3">
          <div className="flex justify-center mb-1"><PrintHubLogo forceBlack showSubline /></div>
          <div className="text-[11px] text-slate-800 mt-1">{String(business?.address || BRAND.address)} | Mob: <strong>{String(business?.mobile || BRAND.mobile)}</strong></div>
          {Boolean(business?.gstin) && <div className="text-[11px] font-mono font-bold">GSTIN: {String(business?.gstin)}</div>}
        </div>
        <div className="grid grid-cols-2 border border-black text-xs divide-x divide-black">
          <div className="p-2.5"><div><strong>Party:</strong> {String(sale.customer_name)}</div><div><strong>Mob:</strong> {String(sale.customer_mobile || '—')}</div><div><strong>Addr:</strong> {String(sale.customer_address || 'Barhi')}</div></div>
          <div className="p-2.5 text-right"><div><strong>Bill No:</strong> <span className="font-mono">{String(sale.invoice_number)}</span></div><div><strong>Date:</strong> {formatDateTimeIST(String(sale.sale_date))}</div><div><strong>By:</strong> {String(sale.salesperson_name || 'Staff')}</div></div>
        </div>
        <ItemsTable headerClass="bg-slate-200 text-black" bordered />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
          <PaymentInfoBlock />
          <div className="border border-black text-xs">
            <div className="p-2.5 space-y-1">
              <TotalsLines />
            </div>
            <div className="flex justify-between font-bold text-base bg-slate-100 border-y border-black px-3 py-2">
              <span>Current Bill Total</span><span className="font-mono">{formatINR(grandTotalPaise, true)}</span>
            </div>
            <div className="p-2.5 space-y-1 font-mono">
              <div className="flex justify-between"><span>Previous Khata Balance</span><span>{formatINR(prevBalancePaise, true)}</span></div>
              <div className="flex justify-between text-emerald-800"><span>Paid Today</span><span>- {formatINR(Number(sale.paid_paise), true)}</span></div>
              <div className="flex justify-between font-bold text-sm border-t border-black pt-1 text-red-700"><span>Closing Net Due</span><span>{formatINR(closingBalancePaise, true)}</span></div>
            </div>
          </div>
        </div>
        <FooterBlock />
      </div>
    );
  }

  /* ------------------------- DESIGN 5: BOLD RETAIL PRO ------------------------- */
  if (design === 'retail_pro') {
    return (
      <div className={`print-only-area mx-auto bg-white text-black rounded-[20px] border border-slate-300 shadow-card overflow-hidden ${widthClass}`} style={{ color: '#000000', backgroundColor: '#FFFFFF' }}>
        <div className="bg-slate-100 border-b-4 border-black p-5 sm:p-7 flex flex-col sm:flex-row justify-between gap-4 items-start">
          <div>
            <PrintHubLogo forceBlack showSubline />
            <p className="text-xs text-slate-700 mt-2">{String(business?.address || BRAND.address)}</p>
            <p className="text-xs font-semibold text-black">{String(business?.mobile || BRAND.mobile)} · {String(business?.email || BRAND.email)}</p>
          </div>
          <div className="sm:text-right space-y-1.5">
            <span className={`inline-block px-3.5 py-1 rounded-full text-xs font-extrabold uppercase tracking-wider border-2 ${duePaise === 0 ? 'border-emerald-700 text-emerald-800 bg-emerald-50' : 'border-red-600 text-red-700 bg-red-50'}`}>
              {duePaise === 0 ? 'PAID IN FULL ✓' : `BALANCE DUE ${formatINR(duePaise)}`}
            </span>
            <div className="font-mono font-extrabold text-2xl text-black">{String(sale.invoice_number)}</div>
            <div className="text-xs text-slate-700">{formatDateTimeIST(String(sale.sale_date))}</div>
          </div>
        </div>
        <div className="cmyk-bar" />
        <div className="p-5 sm:p-7 space-y-5">
          <div className="grid grid-cols-2 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-200">
            <div><div className="text-[10px] font-bold uppercase text-slate-500">Billed To</div><div className="font-bold text-base text-black">{String(sale.customer_name)}</div><div className="text-xs text-slate-700">{String(sale.customer_mobile || '')}</div></div>
            <div className="text-right"><div className="text-[10px] font-bold uppercase text-slate-500">Branch</div><div className="font-bold text-black">{String(sale.branch_name || 'Barhi HO')}</div><div className="text-xs text-slate-600">{String(sale.salesperson_name || '')}</div></div>
          </div>
          <ItemsTable headerClass="bg-black text-white" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 items-start">
            <PaymentInfoBlock bigQr />
            <div className="space-y-2 border-2 border-black rounded-2xl p-4">
              <TotalsLines />
              <div className="flex justify-between items-center border-t-2 border-black pt-3 mt-2 font-display font-extrabold text-xl text-black">
                <span>Grand Total</span><span>{formatINR(grandTotalPaise, true)}</span>
              </div>
              <div className="flex justify-between text-xs"><span>Paid Amount</span><strong className="text-emerald-700">{formatINR(Number(sale.paid_paise), true)}</strong></div>
              {duePaise > 0 && <div className="flex justify-between text-xs font-bold text-red-700"><span>Remaining Due</span><span>{formatINR(duePaise, true)}</span></div>}
              <div className="pt-6 text-right text-[10px] font-semibold text-black"><span className="border-t border-black pt-1 px-4 inline-block">Authorized Signatory</span></div>
            </div>
          </div>
          <FooterBlock />
        </div>
      </div>
    );
  }

  /* ------------------------- DESIGN 1: CLASSIC CORPORATE ------------------------- */
  return (
    <div
      className={`print-only-area mx-auto bg-white text-slate-900 border border-slate-200 rounded-[18px] shadow-card overflow-hidden ${
        format === 'a5' ? 'max-w-[580px] p-5 text-xs' : 'max-w-[820px] p-5 sm:p-8 text-sm'
      }`}
      style={{ color: '#0F172A', backgroundColor: '#FFFFFF' }}
    >
      <div className="flex flex-col sm:flex-row justify-between gap-4 pb-5 border-b-2 border-black">
        <div>
          <PrintHubLogo forceBlack showSubline />
          <p className="text-xs text-slate-700 mt-2 max-w-xs">{String(business?.address || BRAND.address)}</p>
          <p className="text-xs text-black mt-0.5">
            Mob: <strong>{String(business?.mobile || BRAND.mobile)}</strong> · {String(business?.email || BRAND.email)}
          </p>
          {Boolean(business?.gstin) && (
            <p className="text-xs font-mono font-bold text-black mt-1">GSTIN: {String(business?.gstin)}</p>
          )}
        </div>
        <div className="text-left sm:text-right">
          <div className="inline-block px-3 py-1 rounded-full bg-black text-white text-[11px] font-bold tracking-wider uppercase">
            {showGst ? 'TAX INVOICE (GST)' : 'BILL OF SUPPLY / INVOICE'}
          </div>
          <div className="font-mono font-extrabold text-xl text-black mt-2">{String(sale.invoice_number)}</div>
          <div className="text-xs text-slate-700 mt-0.5">Date: {formatDateTimeIST(String(sale.sale_date))}</div>
          <div className="text-xs text-slate-700">Branch: {String(sale.branch_name || 'Barhi HO')}</div>
          <div className="text-xs text-slate-700">Billed By: {String(sale.salesperson_name || 'Staff')}</div>
        </div>
      </div>
      <div className="cmyk-bar -mx-5 sm:-mx-8 mb-5" />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-5 bg-slate-50 rounded-xl p-4 border border-slate-200">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Bill To</div>
          <div className="font-bold text-base text-black mt-0.5">{String(sale.customer_name)}</div>
          {Boolean(sale.customer_mobile) && <div className="text-xs text-slate-700">Mob: {String(sale.customer_mobile)}</div>}
          {Boolean(sale.customer_address) && <div className="text-xs text-slate-700">{String(sale.customer_address)}</div>}
          {Boolean(sale.customer_gstin) && <div className="text-xs font-mono mt-0.5 text-black">GSTIN: {String(sale.customer_gstin)}</div>}
        </div>
        <div className="sm:text-right">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Payment Status</div>
          <div className="font-bold uppercase text-sm mt-0.5 text-emerald-700">{String(sale.payment_status)}</div>
          <div className="text-xs text-slate-700 mt-1">Total Paid: <strong className="text-black">{formatINR(Number(sale.paid_paise), true)}</strong></div>
          {duePaise > 0 && <div className="text-xs text-red-600 font-bold">Remaining Due: {formatINR(duePaise, true)}</div>}
        </div>
      </div>

      <ItemsTable headerClass="bg-black text-white" />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-5 border-t border-slate-200 mt-4">
        <PaymentInfoBlock />
        <div className="space-y-1.5">
          <TotalsLines />
          <div className="flex justify-between items-center pt-2.5 mt-2 border-t-2 border-black font-display font-extrabold text-lg text-black">
            <span>Grand Total</span>
            <span>{formatINR(grandTotalPaise, true)}</span>
          </div>
          <div className="flex justify-between text-xs pt-1 text-slate-800"><span>Paid Amount</span><strong className="text-emerald-700">{formatINR(Number(sale.paid_paise), true)}</strong></div>
          {duePaise > 0 && <div className="flex justify-between text-xs text-red-600 font-bold"><span>Remaining Due</span><span>{formatINR(duePaise, true)}</span></div>}
          <div className="pt-8 text-right">
            <div className="inline-block border-t border-black pt-1 px-6 text-[11px] font-semibold text-black">
              Authorized Signatory · {String(business?.name || BRAND.name)}
            </div>
          </div>
        </div>
      </div>

      <FooterBlock />
    </div>
  );
}
