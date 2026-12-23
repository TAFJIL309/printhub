'use client';

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowRight, Sparkles, WifiOff } from 'lucide-react';
import { PrintHubLogo } from '@/components/brand/PrintHubLogo';
import { useApp } from '@/components/providers/AppProvider';
import { Button } from '@/components/ui/primitives';

export default function SplashPage() {
  const router = useRouter();
  const { user, loadingAuth } = useApp();

  useEffect(() => {
    if (!loadingAuth && user) {
      const online = typeof navigator === 'undefined' ? true : navigator.onLine;
      const t = setTimeout(() => router.replace(online ? '/dashboard' : '/pos'), online ? 900 : 100);
      return () => clearTimeout(t);
    }
  }, [user, loadingAuth, router]);

  return (
    <div className="min-h-screen relative overflow-hidden bg-[#020B24] text-white flex flex-col justify-between">
      <div className="absolute -top-28 -left-28 h-96 w-96 rounded-full bg-cyan-500/20 blur-3xl pointer-events-none" />
      <div className="absolute bottom-0 right-0 h-[28rem] w-[28rem] rounded-full bg-magenta/20 blur-3xl pointer-events-none" />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-80 w-80 rounded-full bg-electric-blue/15 blur-3xl pointer-events-none" />

      <div className="relative z-10 p-6 sm:p-10 flex items-start justify-between gap-4">
        <PrintHubLogo darkText showSubline />
        <div className="flex flex-col items-end gap-1.5 shrink-0">
          <Link href="/login">
            <Button size="sm" variant="primary" className="min-w-[108px]">Sign In</Button>
          </Link>
          <Link
            href="/login?mode=offline"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-[11px] font-semibold text-cyan transition-colors"
          >
            <WifiOff className="h-3 w-3" /> Offline Login
          </Link>
        </div>
      </div>

      <div className="relative z-10 max-w-6xl mx-auto px-6 py-12 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        <div className="lg:col-span-6 space-y-6 animate-fade-up">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-xs font-semibold text-cyan">
            <Sparkles className="h-3.5 w-3.5" />
            Smart ERP Pro · Barhi, Jharkhand
          </div>
          <h1 className="font-display font-extrabold text-4xl sm:text-5xl leading-[1.1] tracking-tight">
            One Command Center for{' '}
            <span className="bg-gradient-to-r from-cyan via-blue-400 to-magenta bg-clip-text text-transparent">
              Printing, POS & Retail
            </span>
          </h1>
          <p className="text-slate-300 text-base leading-relaxed max-w-xl">
            Manage flex square-foot billing, GST invoicing, print order tracking, raw material rolls, customer khata, double-entry accounting, and payroll in English, Hindi & Hinglish.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link href="/login">
              <Button size="lg" className="shadow-glow">
                Launch Smart ERP <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
          </div>
        </div>
        <div className="lg:col-span-6">
          <div className="rounded-[24px] overflow-hidden border border-white/15 shadow-2xl bg-[#020B24] backdrop-blur-md">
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

      <div className="relative z-10 p-6 sm:px-10 border-t border-white/10 flex flex-col sm:flex-row justify-between gap-2 text-xs text-slate-400">
        <span>PRINT HUB · Dhanbad Road, Opposite N.H. Office, Barhi – 825405, Jharkhand · +91 7250016902</span>
        <span>Powered by <strong className="text-white">OrinaTech</strong> · Technology Beyond Tomorrow</span>
      </div>
    </div>
  );
}
