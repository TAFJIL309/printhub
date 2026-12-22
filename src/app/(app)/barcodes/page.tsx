'use client';

import React, { useEffect, useState } from 'react';
import { Printer } from 'lucide-react';
import { formatINR } from '@/lib/format';
import { Code39Barcode } from '@/components/common/Code39Barcode';
import { Button, Card, Label, NumericInput, PageHeader, Select } from '@/components/ui/primitives';

export default function BarcodesPage() {
  const [products, setProducts] = useState<Array<Record<string, unknown>>>([]);
  const [selectedId, setSelectedId] = useState('');
  const [copies, setCopies] = useState(8);

  useEffect(() => {
    fetch('/api/products').then((r) => r.json()).then((d) => {
      setProducts(d.products || []);
      if (d.products?.[0]) setSelectedId(String(d.products[0].id));
    });
  }, []);

  const prod = products.find((p) => p.id === selectedId);

  return (
    <div className="space-y-4">
      <div className="no-print">
        <PageHeader
          title="Barcode & Price Label Generator"
          subtitle="Generate printable product barcode sticker sheets for retail shelves & counter scanning"
          actions={<Button size="sm" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print Labels</Button>}
        />
        <Card className="p-4 flex flex-col sm:flex-row gap-3 mb-4">
          <div className="flex-1"><Label>Select Product</Label><Select value={selectedId} onChange={(e) => setSelectedId(e.target.value)}>{products.map((p) => <option key={String(p.id)} value={String(p.id)}>{String(p.name)} ({String(p.barcode || p.sku)})</option>)}</Select></div>
          <div className="w-32"><Label>Copies</Label><NumericInput min={1} max={48} allowDecimal={false} value={copies} onValueChange={(v) => setCopies(Math.min(48, Math.max(1, v)))} /></div>
        </Card>
      </div>

      {prod && (
        <div className="print-only-area grid grid-cols-2 sm:grid-cols-4 gap-3">
          {Array.from({ length: copies }).map((_, idx) => (
            <div key={idx} className="bg-white text-black border border-dashed border-slate-400 rounded-xl p-3 text-center">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-600">PRINT HUB · BARHI</div>
              <div className="text-xs font-bold truncate mt-0.5">{String(prod.name)}</div>
              <div className="my-1.5 flex justify-center">
                <Code39Barcode value={String(prod.barcode || prod.sku)} height={38} />
              </div>
              <div className="text-xs font-mono font-bold">
                MRP {formatINR(Number(prod.mrp_paise))} · <span className="text-blue-700">{formatINR(Number(prod.selling_price_paise))}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
