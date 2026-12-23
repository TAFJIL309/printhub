'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Sun,
  WifiOff,
} from 'lucide-react';
import { PrintHubLogo } from '@/components/brand/PrintHubLogo';
import { useApp } from '@/components/providers/AppProvider';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import {
  readOfflineVerifierLocal,
  saveOfflineCounterMeta,
  saveOfflineVerifierLocal,
  verifyOfflineLogin,
  type OfflineLoginVerifier,
} from '@/lib/offline-auth';
import { Button, Input, Label } from '@/components/ui/primitives';

function GoogleIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

const ERROR_MESSAGES: Record<string, string> = {
  unauthorized: 'Ye Google account PRINT HUB ke authorized list me nahi hai. Owner email se login karein.',
  inactive: 'Ye account disabled hai. Kripya Owner se contact karein.',
  no_business: 'Shop setup pending hai. Pehle Setup complete karein.',
  google_disabled: 'Google Sign-In abhi server par activate nahi hua hai.',
  oauth_failed: 'Google Sign-In complete nahi ho paya. Kripya dobara try karein.',
};

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, loadingAuth, refreshSession, unlockOfflineSession, isOffline: ctxOffline, toast, theme, setTheme } = useApp();

  const [googleLoading, setGoogleLoading] = useState(false);
  const [googleEnabled, setGoogleEnabled] = useState<boolean | null>(null);
  const [setupRequired, setSetupRequired] = useState(false);
  const [error, setError] = useState('');
  const [localOffline, setLocalOffline] = useState(false);
  const [cachedUserName, setCachedUserName] = useState<string | null>(null);
  const [offlineVerifier, setOfflineVerifier] = useState<OfflineLoginVerifier | null>(null);

  // Simple Offline Login ID & Password form state (auto-shown whenever internet is offline)
  const [offlineId, setOfflineId] = useState('');
  const [offlinePass, setOfflinePass] = useState('');
  const [showOfflinePass, setShowOfflinePass] = useState(false);
  const [offlineLoading, setOfflineLoading] = useState(false);
  const [offlineFails, setOfflineFails] = useState(0);
  const [offlineLockUntil, setOfflineLockUntil] = useState(0);
  const [showManualOffline, setShowManualOffline] = useState(false);

  // Optional backup password drawer (hidden by default so login screen stays 1-button Google)
  const [showBackup, setShowBackup] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);

  const isOffline = localOffline || ctxOffline;
  const showOfflinePanel = isOffline || showManualOffline;

  useEffect(() => {
    const syncNet = () => {
      setLocalOffline(!navigator.onLine);
      setOfflineVerifier(readOfflineVerifierLocal());
      try {
        const raw = window.localStorage.getItem('ph_offline_session_cache_v1');
        if (raw) {
          const parsed = JSON.parse(raw);
          setCachedUserName(parsed?.user?.name || null);
        } else {
          setCachedUserName(null);
        }
      } catch {
        setCachedUserName(null);
      }
    };
    syncNet();
    window.addEventListener('online', syncNet);
    window.addEventListener('offline', syncNet);
    return () => {
      window.removeEventListener('online', syncNet);
      window.removeEventListener('offline', syncNet);
    };
  }, []);

  useEffect(() => {
    if (!loadingAuth && user) {
      const online = typeof navigator === 'undefined' ? true : navigator.onLine;
      router.replace(online && !isOffline ? '/dashboard' : '/pos');
    }
  }, [loadingAuth, user, router, isOffline]);

  useEffect(() => {
    const errKey = searchParams.get('error');
    if (errKey) {
      const badEmail = searchParams.get('email');
      const base = ERROR_MESSAGES[errKey] || 'Sign-in failed. Please try again.';
      setError(badEmail ? `${base} (${badEmail})` : base);
    }
    if (searchParams.get('mode') === 'offline') {
      setShowManualOffline(true);
      setOfflineVerifier(readOfflineVerifierLocal());
    }
  }, [searchParams]);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/me', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (!active) return;
        setLocalOffline(false);
        setSetupRequired(Boolean(d.setupRequired));
        setGoogleEnabled(Boolean(d.googleAuthEnabled));
      })
      .catch(() => {
        if (!active) return;
        setLocalOffline(true);
        setGoogleEnabled(null);
        setOfflineVerifier(readOfflineVerifierLocal());
      });
    return () => {
      active = false;
    };
  }, []);

  const handleOfflineLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const now = Date.now();
    if (offlineLockUntil > now) {
      const secs = Math.ceil((offlineLockUntil - now) / 1000);
      setError(`Bahut zyada galat attempts. ${secs} second baad dubara try karein.`);
      return;
    }

    setOfflineLoading(true);
    try {
      // 1. If encrypted verifier is already cached locally, verify offline in ~50ms
      if (offlineVerifier) {
        const ok = await verifyOfflineLogin(offlineId, offlinePass, offlineVerifier);
        if (ok) {
          setOfflineFails(0);
          setOfflinePass('');
          unlockOfflineSession(offlineVerifier.displayId || offlineId.trim());
          toast({
            title: `Offline Mode Unlocked (${offlineVerifier.displayId})`,
            description: 'Bills local save honge aur internet aate hi auto-sync honge.',
            tone: 'success',
          });
          router.replace('/pos');
          return;
        }
        // If online, fall through to server once in case Owner changed password recently
        if (!navigator.onLine) {
          const nextFails = offlineFails + 1;
          setOfflineFails(nextFails);
          if (nextFails >= 5) {
            setOfflineLockUntil(Date.now() + 15000);
            setOfflineFails(0);
            setError('5 baar galat ID/Password — 15 second wait karein.');
          } else {
            setError('Galat Offline Login ID ya Password.');
          }
          return;
        }
      }

      // 2. No local cache yet (or password changed remotely) -> try server bootstrap if internet works
      if (navigator.onLine) {
        const res = await fetch('/api/auth/offline-login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ loginId: offlineId.trim(), password: offlinePass }),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(d.error || 'Galat Offline Login ID ya Password.');
          return;
        }
        if (d.verifier) {
          saveOfflineVerifierLocal(d.verifier);
          setOfflineVerifier(d.verifier);
        }
        if (d.meta) saveOfflineCounterMeta(d.meta);
        if (d.catalog) {
          try {
            window.localStorage.setItem('ph_offline_pos_catalog_v1', JSON.stringify(d.catalog));
          } catch {
            // ignore quota errors
          }
        }
        setOfflineFails(0);
        setOfflinePass('');
        unlockOfflineSession(d.verifier?.displayId || offlineId.trim());
        toast({
          title: `Counter Ready (${d.verifier?.displayId || offlineId.trim()})`,
          description: 'Offline ID, Password & catalog is device par save ho gaye! Ab net band hone par bhi chalega.',
          tone: 'success',
        });
        router.replace('/pos');
        return;
      }

      // 3. Truly offline on a brand-new device with zero prior sync
      setError('Is device par abhi first-time sync pending hai. Sirf 1 baar internet ON karke login karein — uske baad hamesha offline chalega.');
    } catch {
      setError('Server reachable nahi hai aur is device par offline login abhi sync nahi hua. 1 baar net ON karke try karein.');
    } finally {
      setOfflineLoading(false);
    }
  };

  const isDark = theme === 'dark';

  const handleGoogleLogin = async () => {
    setError('');
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setLocalOffline(true);
      setError('Internet band hai. Google Sign-In ke liye internet ON karein.');
      return;
    }
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setError('Google Sign-In configuration missing on server.');
      return;
    }
    setGoogleLoading(true);
    try {
      const redirectTo = `${window.location.origin}/auth/callback`;
      const { error: oauthErr } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo,
          queryParams: {
            prompt: 'select_account',
          },
        },
      });
      if (oauthErr) {
        setError(
          oauthErr.message?.toLowerCase().includes('provider')
            ? 'Google Sign-In abhi enable nahi hua hai. Neeche Backup Password Login use karein ya Admin se Google Sign-In enable karwayein.'
            : oauthErr.message || 'Unable to start Google Sign-In.'
        );
        setGoogleLoading(false);
      }
    } catch {
      setError('Unable to reach authentication server. Please try again.');
      setGoogleLoading(false);
    }
  };

  const handleBackupLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setLocalOffline(true);
      setError('Internet band hai. Password login server verification ke liye internet ON karein.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          password,
          rememberMe: true,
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
        setError('Login succeeded, but your browser did not save the session cookie. Please refresh and try again.');
        setLoading(false);
        return;
      }
      toast({
        title: `Welcome back, ${data.user.name}!`,
        description: 'Signed in permanently until you logout',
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
              <ShieldCheck className="h-3.5 w-3.5" /> One-Tap Google Login · Auto-Update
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
              <div className="font-display font-bold text-xl text-cyan">44+</div>
              <div className="text-[11px] text-slate-300 mt-0.5">Print Services</div>
            </div>
            <div className="rounded-2xl bg-white/[0.06] border border-white/10 p-3.5 backdrop-blur-sm">
              <div className="font-display font-bold text-xl text-magenta">Always</div>
              <div className="text-[11px] text-slate-300 mt-0.5">Stay Logged In</div>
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
              Sign in once with your authorized Google account — aap jab tak Logout nahi karenge, logged in rahenge.
            </p>
          </div>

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

          {error && (
            <div
              role="alert"
              className="rounded-xl bg-red-500/10 border border-red-500/30 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300"
            >
              {error}
            </div>
          )}

          {showOfflinePanel ? (
            /* Offline Login Panel — auto-shown when offline OR opened manually via Offline Login button */
            <div className="rounded-2xl bg-surface-card border-2 border-cyan/40 p-5 shadow-card space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <div className="h-9 w-9 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                    <WifiOff className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="font-display font-bold text-sm text-ink">
                      {isOffline ? 'Offline Mode Detected' : 'Offline Login (ID & Password)'}
                    </div>
                    <p className="text-[11px] text-ink-subtle mt-0.5 leading-relaxed">
                      Apni Offline Login ID aur Password daalein — POS seedha khulega aur bills internet aate hi auto-sync honge.
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => window.location.reload()}
                  title="Check internet connection"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </Button>
              </div>

              {cachedUserName && (
                <Button
                  type="button"
                  size="md"
                  variant="emerald"
                  className="w-full font-bold"
                  onClick={() => router.replace('/pos')}
                >
                  Continue Offline as {cachedUserName} → POS
                </Button>
              )}

              <form onSubmit={handleOfflineLoginSubmit} className="space-y-3 pt-1">
                <div>
                  <Label htmlFor="offline-id">Offline Login ID</Label>
                  <div className="relative">
                    <Mail className="h-4 w-4 text-ink-subtle absolute left-3.5 top-3" />
                    <Input
                      id="offline-id"
                      type="text"
                      autoComplete="username"
                      required
                      value={offlineId}
                      onChange={(e) => setOfflineId(e.target.value)}
                      className="pl-10 h-10 font-mono"
                      placeholder="e.g. PRINTHUB"
                    />
                  </div>
                </div>
                <div>
                  <Label htmlFor="offline-password">Offline Password</Label>
                  <div className="relative">
                    <Lock className="h-4 w-4 text-ink-subtle absolute left-3.5 top-3" />
                    <Input
                      id="offline-password"
                      type={showOfflinePass ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      value={offlinePass}
                      onChange={(e) => setOfflinePass(e.target.value)}
                      className="pl-10 pr-10 h-10"
                      placeholder="Enter Offline Password"
                    />
                    <button
                      type="button"
                      onClick={() => setShowOfflinePass((s) => !s)}
                      aria-label={showOfflinePass ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-2.5 text-ink-subtle hover:text-ink"
                    >
                      {showOfflinePass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
                <Button type="submit" size="lg" className="w-full font-bold" disabled={offlineLoading}>
                  {offlineLoading ? 'Checking...' : 'Login → Open POS Billing'} <ArrowRight className="h-4 w-4" />
                </Button>
              </form>

              {!offlineVerifier && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-3 py-2 text-[10.5px] text-amber-800 dark:text-amber-200 leading-relaxed">
                  {isOffline
                    ? 'Pehli baar is device par sync ke liye 1 baar internet ON karke upar ID & Password se login kar lein.'
                    : 'Login karte hi ye device offline ke liye ready ho jayega (ID & Password Permissions me badal sakte hain).'}
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-1 border-t border-surface-border text-[10.5px] text-ink-subtle">
                <span>
                  {isOffline
                    ? 'Internet wapas aate hi Google Login auto-enable ho jayega.'
                    : 'Offline mode ke liye saved ID & Password.'}
                </span>
                {!isOffline && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowManualOffline(false);
                      setError('');
                    }}
                    className="font-semibold text-electric-blue hover:underline whitespace-nowrap"
                  >
                    ← Google Login
                  </button>
                )}
              </div>
            </div>
          ) : (
            /* Online Primary Google Sign-In Button + Direct Offline Login Option Underneath */
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={googleLoading}
                className="w-full h-12 rounded-2xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border-2 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white font-semibold text-sm flex items-center justify-center gap-3 shadow-sm hover:shadow-md transition-all disabled:opacity-55"
              >
                <GoogleIcon className="h-5 w-5 shrink-0" />
                <span>{googleLoading ? 'Opening Google Sign-In...' : 'Continue with Google'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setError('');
                  setOfflineVerifier(readOfflineVerifierLocal());
                  setShowManualOffline(true);
                }}
                className="w-full h-10 rounded-xl bg-surface-low hover:bg-surface-high border border-surface-border text-ink font-semibold text-xs flex items-center justify-center gap-2 transition-colors"
              >
                <WifiOff className="h-3.5 w-3.5 text-cyan-700 dark:text-cyan" />
                <span>Offline Login (ID &amp; Password)</span>
              </button>

              {googleEnabled === false && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-3.5 py-2.5 text-[11px] text-amber-800 dark:text-amber-200 leading-relaxed">
                  <strong>One-time setup pending:</strong> Google Sign-In activate karne ke liye Auth dashboard me Google provider enable karein. Tab tak neeche backup login open kar sakte hain.
                </div>
              )}
            </div>
          )}

          <div className="rounded-2xl bg-surface-low border border-surface-border p-3.5 text-[11px] text-ink-subtle leading-relaxed flex items-start gap-2.5">
            <ShieldCheck className="h-4 w-4 text-emerald-green shrink-0 mt-0.5" />
            <div>
              <strong className="text-ink">Always Stay Signed In &amp; Protected</strong> — Sirf authorized PRINT HUB email accounts hi login kar sakte hain. Ek baar login ke baad automatic logout nahi hoga (jab tak aap Logout button na dabayein).
            </div>
          </div>

          {/* Discrete collapsed backup password drawer (only when online and not in Offline Login panel) */}
          {!showOfflinePanel && (
          <div className="pt-1 border-t border-surface-border">
            <button
              type="button"
              onClick={() => setShowBackup((s) => !s)}
              className="w-full flex items-center justify-center gap-1.5 text-[11px] font-medium text-ink-subtle hover:text-ink py-1 transition-colors"
            >
              <span>{showBackup ? 'Hide backup password login' : 'Owner backup password login'}</span>
              {showBackup ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>

            {showBackup && (
              <form onSubmit={handleBackupLogin} className="space-y-3.5 pt-3">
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
                      className="pl-10 h-10"
                      placeholder="printhub725@gmail.com"
                    />
                  </div>
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <Label htmlFor="login-password" className="mb-0">Password</Label>
                    <Link href="/forgot-password" className="text-[11px] font-semibold text-electric-blue hover:underline">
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
                      className="pl-10 pr-10 h-10"
                      placeholder="Enter your password"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((s) => !s)}
                      aria-label={showPass ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-2.5 text-ink-subtle hover:text-ink transition-colors"
                    >
                      {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
                <Button type="submit" size="md" className="w-full" disabled={loading}>
                  {loading ? 'Signing in...' : 'Sign In with Password'} <ArrowRight className="h-4 w-4" />
                </Button>
              </form>
            )}
          </div>
          )}

          <div className="lg:hidden text-center text-[11px] text-ink-subtle">
            Barhi – 825405, Jharkhand · Powered by OrinaTech
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-surface" />}>
      <LoginContent />
    </Suspense>
  );
}
