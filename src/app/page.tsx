'use client';

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowRight, MessageSquareText } from 'lucide-react';
import { PrintHubLogo } from '@/components/brand/PrintHubLogo';
import { useApp } from '@/components/providers/AppProvider';
import { Button } from '@/components/ui/primitives';

export default function SplashPage() {
  const router = useRouter();
  const { user, loadingAuth } = useApp();

  useEffect(() => {
    if (!loadingAuth && user) {
      const online = typeof navigator === 'undefined' ? true : navigator.onLine;
      const t = setTimeout(() => router.replace(online ? '/dashboard' : '/pos'), 250);
      return () => clearTimeout(t);
    }
  }, [user, loadingAuth, router]);

  return (
    <div className="min-h-screen relative overflow-hidden bg-[#101215] text-zinc-100 flex flex-col justify-between">
      <div className="cmyk-bar w-full shrink-0" />

      <div className="relative z-10 p-6 sm:p-10 flex items-center justify-between gap-4 border-b border-zinc-800">
        <PrintHubLogo darkText showSubline />
        <Link href="/login">
          <Button size="sm" variant="primary" className="min-w-[96px]">Sign In</Button>
        </Link>
      </div>

      <div className="relative z-10 max-w-6xl mx-auto px-6 py-12 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        <div className="lg:col-span-6 space-y-5 animate-fade-up">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-[5px] bg-zinc-900 border border-zinc-700 text-[11px] font-mono text-zinc-300">
            <MessageSquareText className="h-3.5 w-3.5 text-zinc-400" />
            Smart ERP · Barhi, Jharkhand
          </div>
          <h1 className="font-display font-semibold text-3xl sm:text-5xl leading-[1.1] tracking-[-0.025em] text-white">
            One workspace for Printing, POS &amp; Retail
          </h1>
          <p className="text-zinc-400 text-sm sm:text-base leading-relaxed max-w-xl">
            Manage flex square-foot billing, GST invoicing, print order tracking, roll inventory, customer khata, double-entry accounting, and payroll in English, Hindi &amp; Hinglish.
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <Link href="/login">
              <Button size="lg">
                Open Workspace <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
          </div>
        </div>
        <div className="lg:col-span-6">
          <div className="rounded-[10px] overflow-hidden border border-zinc-800 bg-[#0E131B]">
            <img
              src="/images/print-hub-hero-banner.jpg"
              alt="PRINT HUB — All Types of Printing Solutions | Barhi, Jharkhand"
              className="w-full h-auto block object-cover aspect-[3/1]"
              loading="eager"
              fetchPriority="high"
            />
          </div>
        </div>
      </div>

      <div className="relative z-10 p-6 sm:px-10 border-t border-zinc-800 flex flex-col sm:flex-row justify-between gap-2 text-xs text-zinc-500">
        <span>PRINT HUB · Dhanbad Road, Opposite N.H. Office, Barhi – 825405, Jharkhand · +91 7250016902</span>
        <span>Powered by <strong className="text-zinc-300">OrinaTech</strong></span>
      </div>
    </div>
  );
}
