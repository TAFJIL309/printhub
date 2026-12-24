'use client';

import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight } from 'lucide-react';
import { FlexCalculator, type FlexOrderQuote } from '@/components/pos/FlexCalculator';
import { Button, PageHeader } from '@/components/ui/primitives';

export default function FlexCalculatorPage() {
  const router = useRouter();

  const handleCreatePrintOrder = (quote: FlexOrderQuote) => {
    const params = new URLSearchParams({
      new: '1',
      w: String(quote.widthFt),
      h: String(quote.heightFt),
      qty: String(quote.qty),
      rate: String(quote.ratePerSqFt),
      amt: String(quote.finalAmountRupees),
      material: quote.material,
      quality: quote.quality,
      service: 'Flex Banner Printing',
      plan: quote.paymentPlan,
      adv: String(quote.advanceRupees),
      payMode: quote.paymentMode,
      note: quote.customNote || quote.notesSummary,
    });
    router.push(`/orders?${params.toString()}`);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Automatic Flex & Banner Calculator"
        subtitle="Real-time square-foot conversion (ft, in, cm, m), visual preview & 1-click Print Order creation"
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <Link href="/orders?tab=studio">
              <Button size="sm" className="bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-white border-0">
                Print Order + Calculator Studio <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
            <Link href="/pos">
              <Button size="sm" variant="outline">Open in POS Billing</Button>
            </Link>
          </div>
        }
      />
      <FlexCalculator
        onApplyToOrder={handleCreatePrintOrder}
        applyLabel="Create Print Order with This Quote"
      />
    </div>
  );
}
