'use client';

import React from 'react';
import Link from 'next/link';
import { BRAND, SCREEN_REGISTRY } from '@/lib/constants';
import { Badge, Card, PageHeader } from '@/components/ui/primitives';

export default function HelpPage() {
  return (
    <div className="space-y-5">
      <PageHeader title="Help, Support & Complete Screen Directory" subtitle="Quick support contacts, keyboard shortcuts & links to all 65 application screens" />
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="p-5 space-y-1.5 text-sm">
          <h3 className="font-display font-bold text-base text-electric-blue">PRINT HUB Support</h3>
          <p className="text-xs text-ink-muted">{BRAND.address}</p>
          <p className="text-xs font-mono">Mobile: {BRAND.mobile}</p>
          <p className="text-xs font-mono">Email: {BRAND.email}</p>
        </Card>
        <Card className="p-5 space-y-1.5 text-xs">
          <h3 className="font-display font-bold text-base text-ink">Keyboard Shortcuts</h3>
          <div className="flex justify-between"><span>Global Search</span><kbd className="px-2 py-0.5 bg-surface-high rounded font-mono">Ctrl + K</kbd></div>
          <div className="flex justify-between"><span>Close Modal / Drawer</span><kbd className="px-2 py-0.5 bg-surface-high rounded font-mono">Esc</kbd></div>
          <div className="flex justify-between"><span>POS Barcode Scan</span><kbd className="px-2 py-0.5 bg-surface-high rounded font-mono">Enter</kbd></div>
        </Card>
        <Card className="p-5 space-y-1.5 text-xs">
          <h3 className="font-display font-bold text-base text-ink">हिंदी एडमिन गाइड</h3>
          <p className="text-ink-muted">संपूर्ण हिंदी उपयोगकर्ता मार्गदर्शिका प्रोजेक्ट फ़ोल्डर में <code className="font-mono">docs/ADMIN_GUIDE_HINDI.md</code> में उपलब्ध है।</p>
          <Badge tone="purple">Powered by {BRAND.poweredBy}</Badge>
        </Card>
      </div>
      <Card className="p-5">
        <h3 className="font-display font-bold text-base mb-3">All 65 Connected Application Screens</h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2">
          {SCREEN_REGISTRY.map((s) => (
            <Link key={`${s.num}-${s.name}`} href={s.href} className="p-2 rounded-xl border border-surface-border bg-surface-low hover:border-electric-blue/50 text-xs flex items-center gap-2">
              <span className="font-mono text-[10px] font-bold text-electric-blue">{s.num}</span>
              <span className="truncate text-ink">{s.name}</span>
            </Link>
          ))}
        </div>
      </Card>
    </div>
  );
}
