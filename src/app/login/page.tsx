'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
} from 'lucide-react';
import { PrintHubLogo } from '@/components/brand/PrintHubLogo';
import { useApp } from '@/components/providers/AppProvider';
import { Button, Input, Label } from '@/components/ui/primitives';

export default function LoginPage() {
  const router = useRouter();
  const { user, loadingAuth, refreshSession, toast, theme, setTheme } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [setupRequired, setSetupRequired] = useState(false);

  const emailTypoFix = /@((gamil|gmial|gmal|gmai)\.com|gmail\.con)$/i.test(email.trim())
    ? email.trim().replace(/@.+$/, '@gmail.com')
    : null;

  useEffect(() => {
    if (!loadingAuth && user) {
      router.replace('/dashboard');
    }
  }, [loadingAuth, user, router]);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/me', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (!active) return;
        setSetupRequired(Boolean(d.setupRequired));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const isDark = theme === 'dark';

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          password,
          rememberMe,
          workspaceMode: 'production',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Invalid email or password.');
        setLoading(false);
        return;
      }
      const ok = await refreshSession();
      if (!ok) {
        setError('Login succeeded, but your browser did not save the session cookie. Please refresh (Ctrl+F5) and try again.');
        setLoading(false);
        return;
      }
      toast({
        title: `Welcome back, ${data.user.name}!`,
        description: 'Signed in to PRINT HUB Workspace',
        tone: 'success',
      });
      router.replace('/dashboard');
    } catch {
      setError('Unable to reach server. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-surface">
      {/* Left Brand Showcase Panel */}
      <div className="hidden lg:flex lg:col-span-6 relative bg-[#020B24] text-white flex-col justify-between p-10 overflow-hidden">
        {/* Subtle CMYK ambient glow */}
        <div className="absolute -top-24 -left-24 h-80 w-80 rounded-full bg-cyan-500/20 blur-3xl pointer-events-none" />
        <div className="absolute bottom-10 -right-20 h-96 w-96 rounded-full bg-magenta/20 blur-3xl pointer-events-none" />
        <div className="absolute top-1/2 left-1/3 h-64 w-64 rounded-full bg-electric-blue/15 blur-3xl pointer-events-none" />

        <div className="relative z-10 flex items-center justify-between">
          <PrintHubLogo darkText showSubline />
        </div>

        <div className="relative z-10 space-y-6 my-auto py-8">
          <div className="rounded-[20px] overflow-hidden border border-white/15 bg-[#020B24] shadow-[0_24px_60px_rgba(0,0,0,0.45)]">
            <img
              src="/images/print-hub-hero-banner.jpg"
              alt="PRINT HUB — All Types of Printing Solutions | Barhi, Jharkhand"
              className="w-full h-auto block object-cover aspect-[3/1]"
              loading="eager"
              fetchPriority="high"
            />
          </div>

          <div className="space-y-3">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-500/15 border border-cyan-400/25 text-xs font-semibold text-cyan-200">
              <ShieldCheck className="h-3.5 w-3.5" /> Enterprise RBAC &amp; ACID Transactions
            </div>
            <h2 className="font-display font-extrabold text-3xl leading-tight tracking-tight">
              Your Complete Print Shop Command Center
            </h2>
            <p className="text-sm text-slate-300 max-w-lg leading-relaxed">
              Flex sq.ft POS billing, GST invoicing, print order workflow, roll inventory, digital khata, and double-entry accounting — synced securely in real time.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3 max-w-lg">
            <div className="rounded-2xl bg-white/[0.06] border border-white/10 p-3.5 backdrop-blur-sm">
              <div className="font-display font-bold text-xl text-cyan">36+</div>
              <div className="text-[11px] text-slate-300 mt-0.5">Print Services</div>
            </div>
            <div className="rounded-2xl bg-white/[0.06] border border-white/10 p-3.5 backdrop-blur-sm">
              <div className="font-display font-bold text-xl text-magenta">100%</div>
              <div className="text-[11px] text-slate-300 mt-0.5">Cloud Backed</div>
            </div>
            <div className="rounded-2xl bg-white/[0.06] border border-white/10 p-3.5 backdrop-blur-sm">
              <div className="font-display font-bold text-xl text-golden-yellow">3</div>
              <div className="text-[11px] text-slate-300 mt-0.5">EN / हिं / Hinglish</div>
            </div>
          </div>
        </div>

        <div className="relative z-10 flex items-center justify-between text-xs text-slate-400 border-t border-white/10 pt-4">
          <span>Dhanbad Road, Opp. N.H. Office, Barhi – 825405</span>
          <span className="text-slate-300 font-medium">Powered by OrinaTech</span>
        </div>
      </div>

      {/* Right Sign-In Panel */}
      <div className="lg:col-span-6 relative flex flex-col justify-center items-center p-5 sm:p-10">
        {/* Top-right Theme Toggle */}
        <button
          type="button"
          onClick={() => setTheme(isDark ? 'light' : 'dark')}
          aria-label="Toggle color theme"
          className="absolute top-5 right-5 h-9 w-9 rounded-xl border border-surface-border bg-surface-card hover:bg-surface-high flex items-center justify-center text-ink-subtle hover:text-ink transition-colors"
        >
          {isDark ? <Sun className="h-4 w-4 text-golden-yellow" /> : <Moon className="h-4 w-4" />}
        </button>

        <div className="w-full max-w-md space-y-6">
          {/* Mobile Brand Header */}
          <div className="lg:hidden space-y-4">
            <div className="flex items-center justify-between">
              <PrintHubLogo showSubline />
            </div>
            <div className="rounded-2xl overflow-hidden border border-surface-border bg-[#020B24] shadow-md">
              <img
                src="/images/print-hub-hero-banner.jpg"
                alt="PRINT HUB Barhi"
                className="w-full h-auto block object-cover aspect-[3/1]"
                loading="eager"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-500/10 border border-blue-500/20 text-[11px] font-semibold text-electric-blue dark:text-cyan">
              <ShieldCheck className="h-3.5 w-3.5" />
              PRINT HUB · Barhi Shop
            </div>
            <h1 className="font-display font-extrabold text-2xl sm:text-3xl text-ink tracking-tight">
              Welcome back
            </h1>
            <p className="text-sm text-ink-subtle">
              Sign in with your PRINT HUB account to open your dashboard.
            </p>
          </div>

          {/* First-Time Setup Callout when database has zero businesses */}
          {setupRequired && (
            <Link
              href="/setup"
              className="flex items-center justify-between gap-3 p-4 rounded-2xl bg-gradient-to-r from-emerald-500/15 to-teal-500/10 border border-emerald-500/30 hover:border-emerald-500/50 transition-all group"
            >
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-500 flex items-center justify-center text-white shrink-0">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div>
                  <div className="text-xs font-bold text-ink">First-time setup required</div>
                  <div className="text-[11px] text-ink-subtle">Create your Owner account to initialize your shop</div>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 text-emerald-600 dark:text-emerald-400 group-hover:translate-x-0.5 transition-transform shrink-0" />
            </Link>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <Label htmlFor="login-email">Email Address</Label>
              <div className="relative">
                <Mail className="h-4 w-4 text-ink-subtle absolute left-3.5 top-3" />
                <Input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="pl-10 h-11"
                  placeholder="printhub725@gmail.com"
                />
              </div>
              {emailTypoFix && (
                <button
                  type="button"
                  onClick={() => setEmail(emailTypoFix)}
                  className="mt-1.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300 hover:underline"
                >
                  Spelling check: Use {emailTypoFix}?
                </button>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <Label htmlFor="login-password" className="mb-0">Password</Label>
                <Link href="/forgot-password" className="text-xs font-semibold text-electric-blue hover:underline">
                  Forgot password?
                </Link>
              </div>
              <div className="relative">
                <Lock className="h-4 w-4 text-ink-subtle absolute left-3.5 top-3" />
                <Input
                  id="login-password"
                  type={showPass ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pl-10 pr-10 h-11"
                  placeholder="Enter your password"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((s) => !s)}
                  aria-label={showPass ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-3 text-ink-subtle hover:text-ink transition-colors"
                >
                  {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs pt-0.5">
              <label className="flex items-center gap-2 text-ink-muted cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="rounded accent-electric-blue"
                />
                Keep me signed in (30 days)
              </label>
              <Link href="/setup" className="font-semibold text-emerald-600 dark:text-emerald-400 hover:underline">
                Setup account →
              </Link>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl bg-red-500/10 border border-red-500/30 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300"
              >
                {error}
              </div>
            )}

            <Button type="submit" size="lg" className="w-full h-11 shadow-sm" disabled={loading}>
              {loading ? 'Signing in...' : 'Sign In'} <ArrowRight className="h-4 w-4" />
            </Button>
          </form>

          <div className="rounded-2xl bg-surface-low border border-surface-border p-3.5 text-[11px] text-ink-subtle leading-relaxed flex items-start gap-2.5">
            <ShieldCheck className="h-4 w-4 text-emerald-green shrink-0 mt-0.5" />
            <div>
              <strong className="text-ink">Protected Workspace</strong>{' '}
              with scrypt password hashing, httpOnly sessions, and server-side RBAC. Google Login &amp; Mobile OTP activate automatically when configured.
            </div>
          </div>

          <div className="lg:hidden text-center text-[11px] text-ink-subtle">
            Barhi – 825405, Jharkhand · Powered by OrinaTech
          </div>
        </div>
      </div>
    </div>
  );
}
