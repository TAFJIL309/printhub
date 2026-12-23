'use client';

import React from 'react';
import { BRAND } from '@/lib/constants';
import { amountInIndianWords, buildUpiUri, formatDateTimeIST, formatINR } from '@/lib/format';
import { PrintHubLogo } from '@/components/brand/PrintHubLogo';
import { QrCodeImage } from '@/components/common/QrCodeCanvas';

export type InvoiceTemplateFormat = 'a4' | 'a5' | 'thermal_80' | 'thermal_58';
export type InvoiceDesignKey = 'classic';

export const INVOICE_DESIGNS: Array<{ key: InvoiceDesignKey; name: string; desc: string; tag: string }> = [
  { key: 'classic', name: 'Classic Corporate', desc: 'White & ivory print layout with CMYK accents', tag: 'Default' },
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
}: {
  data: InvoiceData;
  format?: InvoiceTemplateFormat;
  design?: InvoiceDesignKey;
}) {
  const { sale, items, business, bank, upi, preferences } = data;
  const isThermal = format === 'thermal_58' || format === 'thermal_80';
  const duePaise = Number(sale.due_paise || 0);
  const grandTotalPaise = Number(sale.grand_total_paise || 0);
  const upiAmount = duePaise > 0 ? duePaise : grandTotalPaise;
  const upiUri = upi
    ? buildUpiUri({
        upiId: String(upi.upi_id),
        payeeName: String(upi.payee_name || BRAND.name),
        amountPaise: upiAmount,
        note: `Invoice ${sale.invoice_number}`,
      })
    : '';

  // Thermal Receipt (58mm / 80mm) — ALWAYS crisp monochrome black on white for thermal printers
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

  const showGst = Boolean(Number(sale.is_gst_invoice));
  const statusStr = String(sale.payment_status || 'paid').toUpperCase();
  const isPaid = duePaise <= 0;

  /* ------------------------- CLASSIC CORPORATE · WHITE IVORY & CMYK ------------------------- */
  return (
    <div
      className={`print-only-area mx-auto rounded-[18px] shadow-card overflow-hidden border border-[#E5DEC9] ${
        format === 'a5' ? 'max-w-[580px] text-xs' : 'max-w-[820px] text-sm'
      }`}
      style={{ color: '#0F172A', backgroundColor: '#FFFEFA' }}
    >
      {/* Vibrant 4-Color CMYK Edge Stripe */}
      <div className="flex h-[6px] w-full">
        <span className="flex-1" style={{ backgroundColor: '#06B6D4' }} />
        <span className="flex-1" style={{ backgroundColor: '#EC4899' }} />
        <span className="flex-1" style={{ backgroundColor: '#EAB308' }} />
        <span className="flex-1" style={{ backgroundColor: '#0F172A' }} />
      </div>

      <div className={format === 'a5' ? 'p-5 space-y-4' : 'p-6 sm:p-8 space-y-5'}>
        {/* Header — White Ivory canvas with subtle warm bottom rule */}
        <div
          className="flex flex-col sm:flex-row justify-between gap-4 pb-5"
          style={{ borderBottom: '1px solid #E5DEC9' }}
        >
          <div>
            <PrintHubLogo forceLightPaper showSubline />
            <p className="text-xs text-slate-600 mt-2.5 max-w-xs leading-relaxed">
              {String(business?.address || BRAND.address)}
            </p>
            <p className="text-xs text-slate-800 mt-1">
              Mob: <strong style={{ color: '#0F172A' }}>{String(business?.mobile || BRAND.mobile)}</strong> · {String(business?.email || BRAND.email)}
            </p>
            {Boolean(business?.gstin) && (
              <p className="text-xs font-mono font-bold mt-1" style={{ color: '#0E7490' }}>
                GSTIN: {String(business?.gstin)}
              </p>
            )}
          </div>

          <div className="text-left sm:text-right space-y-1.5">
            <div
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10.5px] font-extrabold tracking-wider uppercase"
              style={{
                backgroundColor: '#FAF5E8',
                border: '1px solid #06B6D4',
                color: '#0F172A',
              }}
            >
              <span className="inline-flex items-center gap-0.5">
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: '#06B6D4' }} />
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: '#EC4899' }} />
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: '#EAB308' }} />
              </span>
              {showGst ? 'TAX INVOICE (GST)' : 'CLASSIC INVOICE'}
            </div>
            <div className="font-mono font-extrabold text-xl tracking-tight" style={{ color: '#0F172A' }}>
              {String(sale.invoice_number)}
            </div>
            <div className="text-xs text-slate-600">Date: {formatDateTimeIST(String(sale.sale_date))}</div>
            <div className="text-xs text-slate-600">Branch: {String(sale.branch_name || 'Barhi HO')}</div>
            <div className="text-xs text-slate-600">Billed By: {String(sale.salesperson_name || 'Staff')}</div>
          </div>
        </div>

        {/* Bill To & Payment Status — Soft Warm Ivory Card */}
        <div
          className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl p-4"
          style={{ backgroundColor: '#FAF6EE', border: '1px solid #E8E0CE' }}
        >
          <div>
            <div className="text-[10px] font-bold uppercase tracking-widest" style={{ color: '#0E7490' }}>
              Bill To
            </div>
            <div className="font-bold text-base mt-0.5" style={{ color: '#0F172A' }}>
              {String(sale.customer_name)}
            </div>
            {Boolean(sale.customer_mobile) && (
              <div className="text-xs text-slate-700 mt-0.5">Mob: {String(sale.customer_mobile)}</div>
            )}
            {Boolean(sale.customer_address) && (
              <div className="text-xs text-slate-600">{String(sale.customer_address)}</div>
            )}
            {Boolean(sale.customer_gstin) && (
              <div className="text-xs font-mono mt-0.5 font-semibold" style={{ color: '#0F172A' }}>
                GSTIN: {String(sale.customer_gstin)}
              </div>
            )}
          </div>
          <div className="sm:text-right flex flex-col sm:items-end justify-center">
            <div className="text-[10px] font-bold uppercase tracking-widest" style={{ color: '#BE185D' }}>
              Payment Status
            </div>
            <span
              className="inline-block mt-1 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold uppercase tracking-wide"
              style={
                isPaid
                  ? { backgroundColor: '#ECFDF5', color: '#047857', border: '1px solid #A7F3D0' }
                  : { backgroundColor: '#FFF1F2', color: '#BE123C', border: '1px solid #FECDD3' }
              }
            >
              {isPaid ? `${statusStr} ✓` : statusStr}
            </span>
            <div className="text-xs text-slate-700 mt-1.5">
              Total Paid: <strong style={{ color: '#0F172A' }}>{formatINR(Number(sale.paid_paise), true)}</strong>
            </div>
            {duePaise > 0 && (
              <div className="text-xs font-bold mt-0.5" style={{ color: '#BE123C' }}>
                Remaining Due: {formatINR(duePaise, true)}
              </div>
            )}
          </div>
        </div>

        {/* Items Table — Ivory Header with CMYK Accent Bar (ink-friendly!) */}
        <div className="overflow-x-auto rounded-xl" style={{ border: '1px solid #E5DEC9' }}>
          <table className="w-full border-collapse bg-white">
            <thead>
              <tr
                className="text-[10.5px] uppercase tracking-wider font-bold"
                style={{
                  backgroundColor: '#F5EFE2',
                  color: '#0F172A',
                  borderBottom: '2px solid #06B6D4',
                }}
              >
                <th className="py-2.5 px-3 text-left">#</th>
                <th className="py-2.5 px-3 text-left">Item / Service Description</th>
                <th className="py-2.5 px-3 text-right">Size / Qty</th>
                <th className="py-2.5 px-3 text-right">Rate</th>
                {showGst && <th className="py-2.5 px-3 text-right">GST</th>}
                <th className="py-2.5 px-3 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it, idx) => (
                <tr
                  key={idx}
                  style={{
                    backgroundColor: idx % 2 === 0 ? '#FFFFFF' : '#FDFBF5',
                    borderBottom: idx === items.length - 1 ? 'none' : '1px solid #EFE9DC',
                    color: '#0F172A',
                  }}
                >
                  <td className="py-2.5 px-3 text-slate-500 font-mono text-xs">{idx + 1}</td>
                  <td className="py-2.5 px-3">
                    <div className="font-semibold" style={{ color: '#0F172A' }}>{String(it.item_name)}</div>
                    {Boolean(it.hsn_sac) && (
                      <div className="text-[10px] font-mono text-slate-500">HSN/SAC: {String(it.hsn_sac)}</div>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-xs">
                    {it.area_sqft ? `${it.area_sqft} sq.ft` : `${it.qty} ${it.pricing_unit || ''}`}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-xs">{formatINR(Number(it.unit_price_paise), true)}</td>
                  {showGst && (
                    <td className="py-2.5 px-3 text-right font-mono text-xs">{Number(it.tax_rate || 0)}%</td>
                  )}
                  <td className="py-2.5 px-3 text-right font-mono font-bold" style={{ color: '#0F172A' }}>
                    {formatINR(Number(it.line_total_paise), true)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Payment Info & Totals */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-2 items-start">
          {/* Left: Amount in Words + UPI QR + Bank Details */}
          <div className="space-y-2.5">
            <div
              className="rounded-xl p-3"
              style={{ backgroundColor: '#FAF6EE', border: '1px solid #E8E0CE' }}
            >
              <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: '#A16207' }}>
                Amount in Words
              </div>
              <div className="text-xs font-semibold mt-0.5" style={{ color: '#0F172A' }}>
                {amountInIndianWords(grandTotalPaise)}
              </div>
            </div>

            {upi && Boolean(preferences?.showUpiQr !== false) && (
              <div
                className="flex items-center gap-3 p-2.5 rounded-xl bg-white"
                style={{ border: '1px solid #E5DEC9' }}
              >
                <QrCodeImage value={upiUri} size={82} />
                <div className="text-[11px] min-w-0">
                  <div className="font-bold" style={{ color: '#0F172A' }}>UPI Scan &amp; Pay</div>
                  <div className="font-mono text-[10px] text-slate-600 break-all">{String(upi.upi_id)}</div>
                  <div className="text-[10px] font-bold mt-1" style={{ color: '#0E7490' }}>
                    Payable: {formatINR(upiAmount)}
                  </div>
                </div>
              </div>
            )}

            {bank && Boolean(preferences?.showBankDetails !== false) && (
              <div className="text-[11px] text-slate-700 leading-relaxed px-1">
                <div className="font-bold" style={{ color: '#0F172A' }}>Bank Details</div>
                <div>
                  {String(bank.bank_name)} · A/C: <span className="font-mono" style={{ color: '#0F172A' }}>{String(bank.account_number)}</span>
                </div>
                <div>
                  IFSC: <span className="font-mono" style={{ color: '#0F172A' }}>{String(bank.ifsc_code)}</span> · {String(bank.holder_name)}
                </div>
              </div>
            )}
          </div>

          {/* Right: Totals Ivory Card with CMYK Accent Strip */}
          <div className="space-y-2">
            <div
              className="rounded-xl overflow-hidden"
              style={{ backgroundColor: '#FAF6EE', border: '1px solid #E5DEC9' }}
            >
              <div className="flex h-[3px] w-full">
                <span className="flex-1" style={{ backgroundColor: '#06B6D4' }} />
                <span className="flex-1" style={{ backgroundColor: '#EC4899' }} />
                <span className="flex-1" style={{ backgroundColor: '#EAB308' }} />
                <span className="flex-1" style={{ backgroundColor: '#0F172A' }} />
              </div>
              <div className="p-4 space-y-1.5 text-sm tabular-nums" style={{ color: '#334155' }}>
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span className="font-mono" style={{ color: '#0F172A' }}>{formatINR(Number(sale.subtotal_paise), true)}</span>
                </div>
                {Number(sale.item_discount_paise) + Number(sale.overall_discount_paise) > 0 && (
                  <div className="flex justify-between" style={{ color: '#047857' }}>
                    <span>Discount</span>
                    <span className="font-mono">- {formatINR(Number(sale.item_discount_paise) + Number(sale.overall_discount_paise), true)}</span>
                  </div>
                )}
                {Number(sale.design_charge_paise) > 0 && (
                  <div className="flex justify-between"><span>Design Charges</span><span className="font-mono">{formatINR(Number(sale.design_charge_paise), true)}</span></div>
                )}
                {Number(sale.delivery_charge_paise) > 0 && (
                  <div className="flex justify-between"><span>Delivery Charges</span><span className="font-mono">{formatINR(Number(sale.delivery_charge_paise), true)}</span></div>
                )}
                {Number(sale.installation_charge_paise) > 0 && (
                  <div className="flex justify-between"><span>Installation</span><span className="font-mono">{formatINR(Number(sale.installation_charge_paise), true)}</span></div>
                )}
                {Number(sale.cgst_paise) > 0 && (
                  <div className="flex justify-between"><span>CGST</span><span className="font-mono">{formatINR(Number(sale.cgst_paise), true)}</span></div>
                )}
                {Number(sale.sgst_paise) > 0 && (
                  <div className="flex justify-between"><span>SGST</span><span className="font-mono">{formatINR(Number(sale.sgst_paise), true)}</span></div>
                )}
                {Number(sale.round_off_paise) !== 0 && (
                  <div className="flex justify-between"><span>Round Off</span><span className="font-mono">{formatINR(Number(sale.round_off_paise), true)}</span></div>
                )}

                <div
                  className="flex justify-between items-center pt-2.5 mt-2 font-display font-extrabold text-lg"
                  style={{ borderTop: '1.5px solid #D6CCB2', color: '#0F172A' }}
                >
                  <span>Grand Total</span>
                  <span style={{ color: '#0E7490' }}>{formatINR(grandTotalPaise, true)}</span>
                </div>
                <div className="flex justify-between text-xs pt-0.5 text-slate-700">
                  <span>Paid Amount</span>
                  <strong style={{ color: '#047857' }}>{formatINR(Number(sale.paid_paise), true)}</strong>
                </div>
                {duePaise > 0 && (
                  <div className="flex justify-between text-xs font-bold" style={{ color: '#BE123C' }}>
                    <span>Remaining Due</span>
                    <span>{formatINR(duePaise, true)}</span>
                  </div>
                )}
              </div>
            </div>

            {preferences?.showSignature !== false && (
              <div className="pt-8 text-right">
                <div
                  className="inline-block pt-1 px-6 text-[11px] font-semibold"
                  style={{ borderTop: '1px solid #475569', color: '#0F172A' }}
                >
                  Authorized Signatory · {String(business?.name || BRAND.name)}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div
          className="pt-4 flex flex-col sm:flex-row justify-between gap-2 text-[10px] text-slate-600"
          style={{ borderTop: '1px solid #E5DEC9' }}
        >
          <div className="whitespace-pre-line">
            <strong style={{ color: '#0F172A' }}>Terms &amp; Conditions:</strong>
            {'\n'}
            {String(preferences?.terms || 'Goods/prints once prepared as per approved design cannot be returned.')}
          </div>
          <div className="sm:text-right shrink-0">
            <div className="font-semibold" style={{ color: '#0F172A' }}>
              {String(preferences?.thankYouMessage || 'Thank you for printing with PRINT HUB!')}
            </div>
            <div>Powered by {BRAND.poweredBy} · {BRAND.poweredTagline}</div>
          </div>
        </div>
      </div>

      {/* Subtle Bottom CMYK Edge Stripe */}
      <div className="flex h-[4px] w-full">
        <span className="flex-1" style={{ backgroundColor: '#06B6D4' }} />
        <span className="flex-1" style={{ backgroundColor: '#EC4899' }} />
        <span className="flex-1" style={{ backgroundColor: '#EAB308' }} />
        <span className="flex-1" style={{ backgroundColor: '#0F172A' }} />
      </div>
    </div>
  );
}
