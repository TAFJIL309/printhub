'use client';

import React from 'react';
import { BRAND } from '@/lib/constants';
import { amountInIndianWords, buildUpiUri, formatDateTimeIST, formatINR } from '@/lib/format';
import { PrintHubLogo } from '@/components/brand/PrintHubLogo';
import { QrCodeImage } from '@/components/common/QrCodeCanvas';

export type InvoiceTemplateFormat = 'a4' | 'a5' | 'thermal_80' | 'thermal_58';
export type InvoiceDesignKey = 'classic';

export const INVOICE_DESIGNS: Array<{ key: InvoiceDesignKey; name: string; desc: string; tag: string }> = [
  { key: 'classic', name: 'Classic Corporate', desc: 'Ivory white editorial print layout with CMYK press accents', tag: 'Default' },
];

interface InvoiceData {
  sale: Record<string, unknown>;
  items: Array<Record<string, unknown>>;
  business?: Record<string, unknown> | null;
  bank?: Record<string, unknown> | null;
  upi?: Record<string, unknown> | null;
  preferences?: Record<string, unknown>;
}

const CmykBar = ({ height = 5 }: { height?: number }) => (
  <div className="flex w-full shrink-0" style={{ height }}>
    <span className="flex-1" style={{ backgroundColor: '#06B6D4' }} />
    <span className="flex-1" style={{ backgroundColor: '#EC4899' }} />
    <span className="flex-1" style={{ backgroundColor: '#EAB308' }} />
    <span className="flex-1" style={{ backgroundColor: '#0F172A' }} />
  </div>
);

const CmykDots = ({ size = 7 }: { size?: number }) => (
  <span className="inline-flex items-center gap-1 shrink-0" aria-hidden="true">
    <span className="rounded-full" style={{ width: size, height: size, backgroundColor: '#06B6D4' }} />
    <span className="rounded-full" style={{ width: size, height: size, backgroundColor: '#EC4899' }} />
    <span className="rounded-full" style={{ width: size, height: size, backgroundColor: '#EAB308' }} />
    <span className="rounded-full" style={{ width: size, height: size, backgroundColor: '#0F172A' }} />
  </span>
);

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
  const isA5 = format === 'a5';
  const duePaise = Number(sale.due_paise || 0);
  const grandTotalPaise = Number(sale.grand_total_paise || 0);
  const paidPaise = Number(sale.paid_paise || 0);
  const discountPaise = Number(sale.item_discount_paise || 0) + Number(sale.overall_discount_paise || 0);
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
          <div className="flex justify-between"><span>Paid</span><span>{formatINR(paidPaise, true)}</span></div>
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

  /* ------------------------- CLASSIC CORPORATE · LUXURY IVORY WHITE & CMYK ------------------------- */
  return (
    <div
      className={`print-only-area relative mx-auto rounded-[20px] overflow-hidden ${
        isA5 ? 'max-w-[590px] text-xs' : 'max-w-[840px] text-sm'
      }`}
      style={{
        color: '#0F172A',
        backgroundColor: '#FFFEFA',
        border: '1px solid #E6DEC8',
        boxShadow: '0 18px 46px -14px rgba(15, 23, 42, 0.14), 0 2px 10px rgba(214, 200, 170, 0.25)',
      }}
    >
      {/* Top Precision CMYK Press Ribbon */}
      <CmykBar height={7} />

      {/* Warm Ivory Masthead Band */}
      <div
        className={`relative overflow-hidden ${isA5 ? 'px-5 pt-5 pb-4' : 'px-6 sm:px-9 pt-6 pb-5'}`}
        style={{
          background: 'linear-gradient(135deg, #FFFFFF 0%, #FDF9EE 62%, #F6EFE0 100%)',
          borderBottom: '1px solid #E8DFCA',
        }}
      >
        {/* Subtle CMYK diagonal press corner accents */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-12 -top-12 h-36 w-36 rounded-full opacity-[0.14]"
          style={{ background: 'radial-gradient(circle, #06B6D4 0%, transparent 70%)' }}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-20 -bottom-16 h-32 w-32 rounded-full opacity-[0.12]"
          style={{ background: 'radial-gradient(circle, #EC4899 0%, transparent 70%)' }}
        />

        <div className="relative flex flex-col sm:flex-row justify-between gap-5 items-start">
          {/* Brand Identity */}
          <div className="space-y-2 max-w-sm">
            <PrintHubLogo forceLightPaper showSubline />
            <div className="text-[11.5px] leading-relaxed text-slate-600 pt-0.5">
              <div>{String(business?.address || BRAND.address)}</div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5" style={{ color: '#1E293B' }}>
                <span>
                  Mob: <strong style={{ color: '#0F172A' }}>{String(business?.mobile || BRAND.mobile)}</strong>
                </span>
                <span style={{ color: '#D6CCB2' }}>•</span>
                <span>{String(business?.email || BRAND.email)}</span>
              </div>
            </div>
            {Boolean(business?.gstin) && (
              <div
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md font-mono text-[10.5px] font-bold"
                style={{
                  backgroundColor: '#ECFEFF',
                  border: '1px solid #A5F3FC',
                  color: '#0E7490',
                }}
              >
                GSTIN: {String(business?.gstin)}
              </div>
            )}
          </div>

          {/* Right Invoice Crest Box */}
          <div
            className="w-full sm:w-auto sm:min-w-[230px] rounded-2xl overflow-hidden bg-white"
            style={{
              border: '1px solid #E3D9C1',
              boxShadow: '0 6px 18px -8px rgba(15, 23, 42, 0.12)',
            }}
          >
            <CmykBar height={4} />
            <div className="px-4 py-3 text-left sm:text-right">
              <div className="inline-flex items-center gap-1.5 text-[10px] font-extrabold tracking-[0.14em] uppercase" style={{ color: '#0E7490' }}>
                <CmykDots size={5} />
                <span data-pdf-text-fix="1">{showGst ? 'GST Tax Invoice' : 'Classic Invoice'}</span>
              </div>
              <div
                className="font-mono font-extrabold text-[21px] leading-tight tracking-tight mt-1"
                style={{ color: '#0F172A' }}
              >
                {String(sale.invoice_number)}
              </div>
              <div
                className="mt-2 pt-2 space-y-0.5 text-[11px] text-slate-600"
                style={{ borderTop: '1px dashed #E5DEC9' }}
              >
                <div className="flex justify-between gap-4 sm:justify-end">
                  <span className="text-slate-400">Date</span>
                  <strong className="font-medium text-slate-800">{formatDateTimeIST(String(sale.sale_date))}</strong>
                </div>
                <div className="flex justify-between gap-4 sm:justify-end">
                  <span className="text-slate-400">Branch</span>
                  <strong className="font-medium text-slate-800">{String(sale.branch_name || 'Barhi HO')}</strong>
                </div>
                <div className="flex justify-between gap-4 sm:justify-end">
                  <span className="text-slate-400">Billed By</span>
                  <strong className="font-medium text-slate-800">{String(sale.salesperson_name || 'Staff')}</strong>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content Body on Crisp Ivory White */}
      <div className={isA5 ? 'p-5 space-y-4' : 'px-6 sm:px-9 py-6 space-y-5'} style={{ backgroundColor: '#FFFEFA' }}>
        {/* Bill To (Cyan accent) & Payment Summary (Magenta accent) */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
          <div
            className="sm:col-span-7 rounded-xl p-4"
            style={{
              backgroundColor: '#FAF6EC',
              border: '1px solid #EAE1CC',
              borderLeft: '4px solid #06B6D4',
            }}
          >
            <div className="text-[10px] font-extrabold uppercase tracking-[0.12em]" style={{ color: '#0E7490' }}>
              Bill To
            </div>
            <div className="font-display font-bold text-base mt-1" style={{ color: '#0F172A' }}>
              {String(sale.customer_name)}
            </div>
            <div className="mt-1 space-y-0.5 text-xs text-slate-700">
              {Boolean(sale.customer_mobile) && (
                <div>
                  Mob: <strong className="font-mono font-semibold text-slate-900">{String(sale.customer_mobile)}</strong>
                </div>
              )}
              {Boolean(sale.customer_address) && <div className="text-slate-600">{String(sale.customer_address)}</div>}
              {Boolean(sale.customer_gstin) && (
                <div className="font-mono text-[11px] font-semibold" style={{ color: '#0E7490' }}>
                  GSTIN: {String(sale.customer_gstin)}
                </div>
              )}
            </div>
          </div>

          <div
            className="sm:col-span-5 rounded-xl p-4 flex flex-col justify-between"
            style={{
              backgroundColor: '#FAF6EC',
              border: '1px solid #EAE1CC',
              borderLeft: '4px solid #EC4899',
            }}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="text-[10px] font-extrabold uppercase tracking-[0.12em]" style={{ color: '#BE185D' }}>
                Payment Status
              </div>
              <span
                className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider"
                style={
                  isPaid
                    ? { backgroundColor: '#ECFDF5', color: '#047857', border: '1px solid #6EE7B7' }
                    : { backgroundColor: '#FFF1F2', color: '#BE123C', border: '1px solid #FDA4AF' }
                }
              >
                <span data-pdf-text-fix="1">{isPaid ? `${statusStr} ✓` : statusStr}</span>
              </span>
            </div>
            <div className="mt-2 space-y-1 text-xs tabular-nums">
              <div className="flex justify-between text-slate-600">
                <span>Received</span>
                <strong className="font-mono" style={{ color: '#047857' }}>{formatINR(paidPaise, true)}</strong>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Balance Due</span>
                <strong className="font-mono" style={{ color: duePaise > 0 ? '#BE123C' : '#0F172A' }}>
                  {formatINR(duePaise, true)}
                </strong>
              </div>
            </div>
          </div>
        </div>

        {/* Structured Corporate Items Table */}
        <div
          className="overflow-x-auto rounded-2xl bg-white"
          style={{ border: '1px solid #E5DCC6' }}
        >
          <table className="w-full border-collapse">
            <thead>
              <tr
                className="text-[10.5px] uppercase tracking-[0.09em] font-extrabold"
                style={{ backgroundColor: '#F5EFE0', color: '#0F172A' }}
              >
                <th className="py-3 px-3 text-left w-10">#</th>
                <th className="py-3 px-3 text-left">Item / Service Description</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Size / Qty</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Rate</th>
                {showGst && <th className="py-3 px-3 text-right whitespace-nowrap">GST</th>}
                <th className="py-3 px-3 text-right whitespace-nowrap">Amount</th>
              </tr>
              {/* Seamless CMYK accent underline under table header */}
              <tr>
                <th colSpan={showGst ? 6 : 5} className="p-0">
                  <CmykBar height={3} />
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((it, idx) => (
                <tr
                  key={idx}
                  style={{
                    backgroundColor: idx % 2 === 0 ? '#FFFFFF' : '#FCF9F0',
                    borderBottom: idx === items.length - 1 ? 'none' : '1px solid #EFE8D8',
                    color: '#0F172A',
                  }}
                >
                  <td className="py-3 px-3 align-top">
                    <span
                      className="inline-flex h-5 w-5 items-center justify-center rounded-md font-mono text-[10px] font-bold"
                      style={{ backgroundColor: '#F5EFE0', color: '#475569' }}
                    >
                      <span data-pdf-text-fix="1">{idx + 1}</span>
                    </span>
                  </td>
                  <td className="py-3 px-3 align-top">
                    <div className="font-semibold text-[13px] leading-snug" style={{ color: '#0F172A' }}>
                      {String(it.item_name)}
                    </div>
                    {Boolean(it.hsn_sac) && (
                      <div className="text-[10px] font-mono text-slate-500 mt-0.5">HSN/SAC: {String(it.hsn_sac)}</div>
                    )}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-xs align-top whitespace-nowrap text-slate-700">
                    {it.area_sqft ? `${it.area_sqft} sq.ft` : `${it.qty} ${it.pricing_unit || ''}`}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-xs align-top whitespace-nowrap text-slate-700">
                    {formatINR(Number(it.unit_price_paise), true)}
                  </td>
                  {showGst && (
                    <td className="py-3 px-3 text-right font-mono text-xs align-top whitespace-nowrap text-slate-700">
                      {Number(it.tax_rate || 0)}%
                    </td>
                  )}
                  <td className="py-3 px-3 text-right font-mono font-bold text-[13px] align-top whitespace-nowrap" style={{ color: '#0F172A' }}>
                    {formatINR(Number(it.line_total_paise), true)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Lower Split: Words + UPI + Bank | Totals + Signatory */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 pt-1 items-start">
          {/* Left Column */}
          <div className="sm:col-span-6 space-y-3">
            {/* Amount in Words (Warm Yellow/Gold press accent) */}
            <div
              className="rounded-xl p-3.5"
              style={{
                backgroundColor: '#FAF6EC',
                border: '1px solid #EAE1CC',
                borderLeft: '4px solid #EAB308',
              }}
            >
              <div className="text-[10px] font-extrabold uppercase tracking-[0.11em]" style={{ color: '#A16207' }}>
                Amount in Words
              </div>
              <div className="text-xs font-semibold leading-snug mt-1" style={{ color: '#0F172A' }}>
                {amountInIndianWords(grandTotalPaise)}
              </div>
            </div>

            {/* UPI Scan & Pay */}
            {upi && Boolean(preferences?.showUpiQr !== false) && (
              <div
                className="flex items-center gap-3.5 p-3 rounded-xl bg-white"
                style={{
                  border: '1px solid #E5DCC6',
                  boxShadow: '0 4px 14px -8px rgba(15, 23, 42, 0.1)',
                }}
              >
                <div
                  className="p-1.5 rounded-lg shrink-0 bg-white"
                  style={{ border: '1.5px solid #06B6D4' }}
                >
                  <QrCodeImage value={upiUri} size={82} />
                </div>
                <div className="text-[11px] min-w-0 space-y-0.5">
                  <div className="text-[10px] font-extrabold uppercase tracking-wider" style={{ color: '#0E7490' }}>
                    Instant UPI Payment
                  </div>
                  <div className="font-bold text-xs" style={{ color: '#0F172A' }}>Scan &amp; Pay via any UPI App</div>
                  <div className="font-mono text-[10px] text-slate-600 break-all">{String(upi.upi_id)}</div>
                  <div
                    className="inline-block mt-1 px-2 py-0.5 rounded-md font-mono text-[10.5px] font-bold"
                    style={{ backgroundColor: '#FAF6EC', color: '#0F172A', border: '1px solid #E5DCC6' }}
                  >
                    Payable: {formatINR(upiAmount)}
                  </div>
                </div>
              </div>
            )}

            {/* Bank Details */}
            {bank && Boolean(preferences?.showBankDetails !== false) && (
              <div
                className="rounded-xl p-3 text-[11px] leading-relaxed"
                style={{ backgroundColor: '#FAF6EC', border: '1px solid #EAE1CC', color: '#334155' }}
              >
                <div className="text-[10px] font-extrabold uppercase tracking-[0.11em] mb-1" style={{ color: '#0F172A' }}>
                  Bank Account Details
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-0.5">
                  <div><span className="text-slate-500">Bank:</span> <strong style={{ color: '#0F172A' }}>{String(bank.bank_name)}</strong></div>
                  <div><span className="text-slate-500">Holder:</span> <strong style={{ color: '#0F172A' }}>{String(bank.holder_name)}</strong></div>
                  <div className="font-mono"><span className="font-sans text-slate-500">A/C:</span> <strong style={{ color: '#0F172A' }}>{String(bank.account_number)}</strong></div>
                  <div className="font-mono"><span className="font-sans text-slate-500">IFSC:</span> <strong style={{ color: '#0F172A' }}>{String(bank.ifsc_code)}</strong></div>
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Totals Summary Card + Signatory */}
          <div className="sm:col-span-6 space-y-3">
            <div
              className="rounded-2xl overflow-hidden"
              style={{
                backgroundColor: '#FAF6EC',
                border: '1px solid #E3D9C1',
                boxShadow: '0 8px 22px -12px rgba(15, 23, 42, 0.14)',
              }}
            >
              <CmykBar height={4} />
              <div className="p-4 space-y-2 text-[13px] tabular-nums" style={{ color: '#334155' }}>
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span className="font-mono font-medium" style={{ color: '#0F172A' }}>
                    {formatINR(Number(sale.subtotal_paise), true)}
                  </span>
                </div>
                {discountPaise > 0 && (
                  <div className="flex justify-between" style={{ color: '#047857' }}>
                    <span>Discount</span>
                    <span className="font-mono font-semibold">- {formatINR(discountPaise, true)}</span>
                  </div>
                )}
                {Number(sale.design_charge_paise) > 0 && (
                  <div className="flex justify-between">
                    <span>Design Charges</span>
                    <span className="font-mono">{formatINR(Number(sale.design_charge_paise), true)}</span>
                  </div>
                )}
                {Number(sale.delivery_charge_paise) > 0 && (
                  <div className="flex justify-between">
                    <span>Delivery Charges</span>
                    <span className="font-mono">{formatINR(Number(sale.delivery_charge_paise), true)}</span>
                  </div>
                )}
                {Number(sale.installation_charge_paise) > 0 && (
                  <div className="flex justify-between">
                    <span>Installation</span>
                    <span className="font-mono">{formatINR(Number(sale.installation_charge_paise), true)}</span>
                  </div>
                )}
                {Number(sale.cgst_paise) > 0 && (
                  <div className="flex justify-between">
                    <span>CGST</span>
                    <span className="font-mono">{formatINR(Number(sale.cgst_paise), true)}</span>
                  </div>
                )}
                {Number(sale.sgst_paise) > 0 && (
                  <div className="flex justify-between">
                    <span>SGST</span>
                    <span className="font-mono">{formatINR(Number(sale.sgst_paise), true)}</span>
                  </div>
                )}
                {Number(sale.round_off_paise) !== 0 && (
                  <div className="flex justify-between">
                    <span>Round Off</span>
                    <span className="font-mono">{formatINR(Number(sale.round_off_paise), true)}</span>
                  </div>
                )}

                {/* Highlighted Ivory-CMYK Grand Total Box */}
                <div
                  className="mt-2 rounded-xl px-3.5 py-2.5 flex justify-between items-center"
                  style={{
                    background: 'linear-gradient(90deg, #FFFFFF 0%, #ECFEFF 60%, #FDF2F8 100%)',
                    border: '1px solid #C8E7EE',
                  }}
                >
                  <span className="font-display font-extrabold text-sm uppercase tracking-wider" style={{ color: '#0F172A' }}>
                    Grand Total
                  </span>
                  <span className="font-display font-extrabold text-xl" style={{ color: '#0E7490' }}>
                    {formatINR(grandTotalPaise, true)}
                  </span>
                </div>

                <div className="flex justify-between text-xs pt-1 px-1 text-slate-700">
                  <span>Paid Amount</span>
                  <strong className="font-mono" style={{ color: '#047857' }}>{formatINR(paidPaise, true)}</strong>
                </div>
                {duePaise > 0 && (
                  <div className="flex justify-between text-xs font-bold px-1" style={{ color: '#BE123C' }}>
                    <span>Remaining Due</span>
                    <span className="font-mono">{formatINR(duePaise, true)}</span>
                  </div>
                )}
              </div>
            </div>

            {preferences?.showSignature !== false && (
              <div className="flex justify-end pt-3">
                <div
                  className="min-w-[230px] text-center rounded-xl px-5 pt-2.5 pb-2.5"
                  style={{
                    backgroundColor: '#FFFFFF',
                    border: '1px dashed #D6CCB2',
                  }}
                >
                  <div className="relative h-[58px] flex items-center justify-center overflow-visible">
                    <img
                      src="/images/printhub-stamp.png"
                      alt="PRINT HUB Stamp"
                      className="h-[54px] w-[54px] object-contain opacity-90 -rotate-6 select-none pointer-events-none shrink-0"
                    />
                    <img
                      src={String(business?.signature_url || '/images/authorized-signature.png')}
                      alt="Authorized Signature"
                      className="h-[46px] w-auto max-w-[160px] object-contain relative z-10 -ml-3 select-none pointer-events-none"
                    />
                  </div>
                  <div
                    className="pt-1 text-[10.5px] font-bold"
                    style={{ borderTop: '1px solid #475569', color: '#0F172A' }}
                  >
                    Authorized Signatory
                  </div>
                  <div className="text-[9.5px] text-slate-500 mt-0.5">{String(business?.name || BRAND.name)}</div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Warm Ivory Corporate Footer Strip */}
      <div
        className={`flex flex-col sm:flex-row justify-between gap-3 items-start sm:items-end text-[10px] ${
          isA5 ? 'px-5 py-3.5' : 'px-6 sm:px-9 py-4'
        }`}
        style={{
          backgroundColor: '#F7F2E6',
          borderTop: '1px solid #E5DCC6',
          color: '#475569',
        }}
      >
        <div className="whitespace-pre-line leading-relaxed max-w-md">
          <strong className="uppercase tracking-wider text-[9.5px]" style={{ color: '#0F172A' }}>
            Terms &amp; Conditions
          </strong>
          {'\n'}
          {String(preferences?.terms || 'Goods/prints once prepared as per approved design cannot be returned.')}
        </div>
        <div className="sm:text-right shrink-0 space-y-1">
          <div className="flex sm:justify-end">
            <CmykDots size={6} />
          </div>
          <div className="font-bold text-[10.5px]" style={{ color: '#0F172A' }}>
            {String(preferences?.thankYouMessage || 'Thank you for printing with PRINT HUB!')}
          </div>
          <div className="text-[9.5px] text-slate-500">
            Powered by <strong style={{ color: '#0F172A' }}>{BRAND.poweredBy}</strong> · {BRAND.poweredTagline}
          </div>
        </div>
      </div>

      {/* Bottom CMYK Finishing Edge */}
      <CmykBar height={6} />
    </div>
  );
}
