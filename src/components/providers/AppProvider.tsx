'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { readOfflineQueue, syncOfflineQueue } from '@/lib/offline-queue';
import {
  clearOfflineUnlockedFlag,
  OFFLINE_SESSION_KEY,
  readOfflineCounterMeta,
  readOfflineUnlockedFlag,
  saveOfflineCounterMeta,
  saveOfflineUnlockedFlag,
  saveOfflineVerifierLocal,
} from '@/lib/offline-auth';
import type { Language } from '@/lib/i18n';

export type ThemeMode = 'light' | 'dark' | 'system';
export type AccentMode = 'cmyk' | 'ivory' | 'emerald' | 'violet' | 'rose';
export type DensityMode = 'comfortable' | 'compact';
export type CardStyleMode = 'elevated' | 'flat';
export type SidebarStyleMode = 'match' | 'dark';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  mobile: string | null;
  isOwner: boolean;
  defaultBranchId: string | null;
  roles: string[];
  permissions: string[];
}

export interface BranchInfo {
  id: string;
  code: string;
  name: string;
  city: string;
  invoice_prefix: string;
  is_head_office: number;
  is_active: number;
}

export interface BusinessInfo {
  id: string;
  name: string;
  tagline: string;
  mobile: string;
  email: string;
  address: string;
  gstin: string | null;
  gst_enabled: number;
  logo_url: string | null;
  signature_url: string | null;
  default_language: string;
  workspace_mode: 'demo' | 'production';
}

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  tone?: 'success' | 'error' | 'info' | 'warning';
}

interface AppContextValue {
  user: AuthUser | null;
  business: BusinessInfo | null;
  branches: BranchInfo[];
  selectedBranchId: string;
  setSelectedBranchId: (id: string) => void;
  workspaceMode: 'demo' | 'production';
  unreadNotifications: number;
  loadingAuth: boolean;
  backendStatus: Record<string, unknown>;
  language: Language;
  setLanguage: (l: Language) => void;
  theme: ThemeMode;
  setTheme: (t: ThemeMode) => void;
  accent: AccentMode;
  setAccent: (a: AccentMode) => void;
  density: DensityMode;
  setDensity: (d: DensityMode) => void;
  cardStyle: CardStyleMode;
  setCardStyle: (c: CardStyleMode) => void;
  sidebarStyle: SidebarStyleMode;
  setSidebarStyle: (s: SidebarStyleMode) => void;
  resetAppearance: () => void;
  refreshSession: () => Promise<boolean>;
  unlockOfflineSession: (loginDisplayId: string) => void;
  isOffline: boolean;
  toast: (t: Omit<ToastMessage, 'id'>) => void;
  hasPerm: (perm: string) => boolean;
}

function saveOfflineSessionSnapshot(snapshot: {
  user: AuthUser;
  business: BusinessInfo | null;
  branches: BranchInfo[];
  workspaceMode: 'demo' | 'production';
}) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(OFFLINE_SESSION_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore quota errors
  }
}

function clearOfflineSessionSnapshot() {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(OFFLINE_SESSION_KEY);
  } catch {
    // ignore
  }
}

function readOfflineSessionSnapshot(): {
  user: AuthUser;
  business: BusinessInfo | null;
  branches: BranchInfo[];
  workspaceMode: 'demo' | 'production';
} | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(OFFLINE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.user?.id ? parsed : null;
  } catch {
    return null;
  }
}

function syncOfflineVerifierFromServer() {
  if (typeof window === 'undefined' || !navigator.onLine) return;
  fetch('/api/auth/offline-verifier', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      if (d && 'verifier' in d) {
        saveOfflineVerifierLocal(d.verifier || null);
      }
    })
    .catch(() => undefined);
}

function buildOfflineCounterUser(loginId: string, defaultBranchId: string | null): AuthUser {
  return {
    id: 'offline-counter',
    name: `${loginId} (Offline)`,
    email: `${loginId}@offline.local`,
    mobile: null,
    isOwner: false,
    defaultBranchId,
    roles: ['Offline Counter'],
    permissions: ['create_sale', 'view_products', 'view_customers'],
  };
}

function warmServiceWorkerOfflineCache() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !navigator.onLine) return;
  navigator.serviceWorker.ready
    .then((reg) => {
      const target = navigator.serviceWorker.controller || reg.active;
      target?.postMessage({ type: 'WARM_OFFLINE_CACHE' });
    })
    .catch(() => undefined);
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [business, setBusiness] = useState<BusinessInfo | null>(null);
  const [branches, setBranches] = useState<BranchInfo[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [workspaceMode, setWorkspaceMode] = useState<'demo' | 'production'>('production');
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [backendStatus, setBackendStatus] = useState<Record<string, unknown>>({});
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [language, setLanguageState] = useState<Language>('en');
  const [theme, setThemeState] = useState<ThemeMode>('light');
  const [accent, setAccentState] = useState<AccentMode>('cmyk');
  const [density, setDensityState] = useState<DensityMode>('comfortable');
  const [cardStyle, setCardStyleState] = useState<CardStyleMode>('elevated');
  const [sidebarStyle, setSidebarStyleState] = useState<SidebarStyleMode>('match');
  const [isOffline, setIsOffline] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const toast = useCallback((msg: Omit<ToastMessage, 'id'>) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev.slice(-3), { ...msg, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((x) => x.id !== id));
    }, 3800);
  }, []);

  const applyTheme = useCallback((mode: ThemeMode) => {
    if (typeof window === 'undefined') return;
    const isDark =
      mode === 'dark' ||
      (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', isDark);
    document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
  }, []);

  const setTheme = useCallback(
    (mode: ThemeMode) => {
      setThemeState(mode);
      if (typeof window !== 'undefined') window.localStorage.setItem('ph_theme', mode);
      applyTheme(mode);
    },
    [applyTheme]
  );

  const setAccent = useCallback((mode: AccentMode) => {
    setAccentState(mode);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('ph_accent', mode);
      document.documentElement.setAttribute('data-accent', mode);
    }
  }, []);

  const setDensity = useCallback((mode: DensityMode) => {
    setDensityState(mode);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('ph_density', mode);
      document.documentElement.setAttribute('data-density', mode);
    }
  }, []);

  const setCardStyle = useCallback((mode: CardStyleMode) => {
    setCardStyleState(mode);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('ph_cards', mode);
      document.documentElement.setAttribute('data-cards', mode);
    }
  }, []);

  const setSidebarStyle = useCallback((mode: SidebarStyleMode) => {
    setSidebarStyleState(mode);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('ph_sidebar_style', mode);
      document.documentElement.setAttribute('data-sidebar', mode);
    }
  }, []);

  const resetAppearance = useCallback(() => {
    setTheme('light');
    setAccent('cmyk');
    setDensity('comfortable');
    setCardStyle('elevated');
    setSidebarStyle('match');
  }, [setTheme, setAccent, setDensity, setCardStyle, setSidebarStyle]);

  const setLanguage = useCallback((lang: Language) => {
    setLanguageState(lang);
    if (typeof window !== 'undefined') window.localStorage.setItem('ph_lang', lang);
  }, []);

  const unlockOfflineSession = useCallback((loginDisplayId: string) => {
    const meta = readOfflineCounterMeta();
    saveOfflineUnlockedFlag(loginDisplayId);
    const offlineUser = buildOfflineCounterUser(loginDisplayId, meta?.defaultBranchId || null);
    setUser(offlineUser);
    if (meta) {
      setBusiness({
        id: meta.businessId,
        name: meta.businessName || 'PRINT HUB',
        tagline: 'All Types of Printing Solutions',
        mobile: '',
        email: '',
        address: '',
        gstin: null,
        gst_enabled: 0,
        logo_url: null,
        signature_url: null,
        default_language: 'en',
        workspace_mode: 'production',
      });
      setBranches(meta.branches || []);
    }
    setWorkspaceMode('production');
    setLoadingAuth(false);
  }, []);

  const refreshSession = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch('/api/auth/me', { cache: 'no-store' });
      // Keep current logged-in state intact on transient server errors (503/5xx)
      if (!res.ok) {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setIsOffline(true);
          const cached = readOfflineSessionSnapshot();
          if (cached) {
            setUser(cached.user);
            setBusiness(cached.business);
            setBranches(cached.branches || []);
            setWorkspaceMode(cached.workspaceMode || 'production');
            return true;
          }
          const unlocked = readOfflineUnlockedFlag();
          if (unlocked) {
            unlockOfflineSession(unlocked.loginId);
            return true;
          }
        }
        return false;
      }
      setIsOffline(false);
      const data = await res.json();
      setBackendStatus(data.backend || {});
      if (data.authenticated) {
        clearOfflineUnlockedFlag();
        setUser(data.user);
        setBusiness(data.business);
        setBranches(data.branches || []);
        setWorkspaceMode(data.workspaceMode || 'production');
        setUnreadNotifications(Number(data.unreadNotifications || 0));
        setSelectedBranchId((prev) =>
          prev && (data.branches || []).some((b: BranchInfo) => b.id === prev)
            ? prev
            : ''
        );
        saveOfflineSessionSnapshot({
          user: data.user,
          business: data.business,
          branches: data.branches || [],
          workspaceMode: data.workspaceMode || 'production',
        });
        if (data.business?.id) {
          saveOfflineCounterMeta({
            businessId: data.business.id,
            businessName: data.business.name || 'PRINT HUB',
            defaultBranchId: data.user?.defaultBranchId || data.branches?.[0]?.id || null,
            branches: data.branches || [],
          });
        }
        syncOfflineVerifierFromServer();
        warmServiceWorkerOfflineCache();
        return true;
      } else if (!data.transientError) {
        const hadOfflineUnlock = Boolean(readOfflineUnlockedFlag());
        clearOfflineUnlockedFlag();
        setUser(null);
        clearOfflineSessionSnapshot();
        if (hadOfflineUnlock) {
          toast({
            title: 'Internet Connected!',
            description: 'Live sync aur queued bills bhejne ke liye online Google/Password login karein.',
            tone: 'info',
          });
        }
        return false;
      }
      return false;
    } catch {
      // Offline / server unreachable (catches Wi-Fi ON with no real internet too!)
      setIsOffline(true);
      const cached = readOfflineSessionSnapshot();
      if (cached) {
        setUser(cached.user);
        setBusiness(cached.business);
        setBranches(cached.branches || []);
        setWorkspaceMode(cached.workspaceMode || 'production');
        return true;
      }
      const unlocked = readOfflineUnlockedFlag();
      if (unlocked) {
        unlockOfflineSession(unlocked.loginId);
        return true;
      }
      return false;
    } finally {
      setLoadingAuth(false);
    }
  }, [toast, unlockOfflineSession]);

  useEffect(() => {
    const savedTheme = (window.localStorage.getItem('ph_theme') as ThemeMode) || 'light';
    const savedAccent = (window.localStorage.getItem('ph_accent') as AccentMode) || 'cmyk';
    const savedDensity = (window.localStorage.getItem('ph_density') as DensityMode) || 'comfortable';
    const savedCards = (window.localStorage.getItem('ph_cards') as CardStyleMode) || 'elevated';
    const savedSidebar = (window.localStorage.getItem('ph_sidebar_style') as SidebarStyleMode) || 'match';
    const savedLang = (window.localStorage.getItem('ph_lang') as Language) || 'en';
    setThemeState(savedTheme);
    setAccentState(savedAccent);
    setDensityState(savedDensity);
    setCardStyleState(savedCards);
    setSidebarStyleState(savedSidebar);
    setLanguageState(savedLang);
    applyTheme(savedTheme);
    document.documentElement.setAttribute('data-accent', savedAccent);
    document.documentElement.setAttribute('data-density', savedDensity);
    document.documentElement.setAttribute('data-cards', savedCards);
    document.documentElement.setAttribute('data-sidebar', savedSidebar);
    refreshSession();

    // Auto-update PWA Service Worker whenever a new deployment goes live
    let swInterval: number | undefined;
    let refreshing = false;
    const onControllerChange = () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    };
    const checkSwUpdate = () => {
      if (!('serviceWorker' in navigator)) return;
      navigator.serviceWorker.getRegistration().then((reg) => {
        reg?.update().catch(() => undefined);
      }).catch(() => undefined);
    };

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
      navigator.serviceWorker.register('/sw.js').then((reg) => {
        reg.update().catch(() => undefined);
      }).catch(() => undefined);
      swInterval = window.setInterval(checkSwUpdate, 15 * 60 * 1000);
    }

    // Keep persistent session sliding-renewed & check for app updates on tab return
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        refreshSession();
        checkSwUpdate();
      }
    };
    document.addEventListener('visibilitychange', onVisible);

    // Auto-sync queued offline bills the instant internet returns (plus silent 15s reconnect check)
    let syncInFlight = false;
    const runAutoSync = async (silentCheck = false) => {
      if (syncInFlight || !navigator.onLine) return;
      if (readOfflineQueue().length === 0) return;
      syncInFlight = true;
      try {
        const res = await syncOfflineQueue();
        if (res.synced > 0) {
          toast({
            title: `${res.synced} Offline Bill(s) Synced!`,
            description: res.failed > 0 ? `${res.failed} pending — retrying automatically.` : 'All queued bills saved to database.',
            tone: 'success',
          });
        }
      } catch {
        // ignore transient errors
      } finally {
        syncInFlight = false;
        if (!silentCheck) refreshSession();
      }
    };

    const onOnline = async () => {
      setIsOffline(false);
      await runAutoSync(false);
      checkSwUpdate();
    };
    const onOffline = () => {
      setIsOffline(true);
    };
    const autoSyncInterval = window.setInterval(() => {
      if (navigator.onLine && readOfflineQueue().length > 0) {
        runAutoSync(true);
      }
    }, 15000);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      if (swInterval) window.clearInterval(swInterval);
      window.clearInterval(autoSyncInterval);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisible);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      }
    };
  }, [applyTheme, refreshSession, toast]);

  // Keep System Theme live-synced with OS light/dark changes
  useEffect(() => {
    if (theme !== 'system' || typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = () => applyTheme('system');
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, [theme, applyTheme]);

  const hasPerm = useCallback(
    (perm: string) => Boolean(user?.isOwner || user?.permissions?.includes(perm)),
    [user]
  );

  return (
    <AppContext.Provider
      value={{
        user,
        business,
        branches,
        selectedBranchId,
        setSelectedBranchId,
        workspaceMode,
        unreadNotifications,
        loadingAuth,
        backendStatus,
        language,
        setLanguage,
        theme,
        setTheme,
        accent,
        setAccent,
        density,
        setDensity,
        cardStyle,
        setCardStyle,
        sidebarStyle,
        setSidebarStyle,
        resetAppearance,
        refreshSession,
        unlockOfflineSession,
        isOffline,
        toast,
        hasPerm,
      }}
    >
      {children}

      {/* Global Toast Stack */}
      <div className="fixed bottom-20 lg:bottom-5 right-4 z-[9999] flex flex-col gap-2 max-w-sm w-full pointer-events-none no-print">
        {toasts.map((item) => (
          <div
            key={item.id}
            className={`pointer-events-auto rounded-xl border px-4 py-3 shadow-card-hover backdrop-blur-md text-sm animate-fade-up ${
              item.tone === 'error'
                ? 'bg-red-50/95 dark:bg-red-950/90 border-red-200 dark:border-red-800 text-red-900 dark:text-red-100'
                : item.tone === 'warning'
                ? 'bg-amber-50/95 dark:bg-amber-950/90 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-100'
                : item.tone === 'info'
                ? 'bg-blue-50/95 dark:bg-blue-950/90 border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-100'
                : 'bg-emerald-50/95 dark:bg-emerald-950/90 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-100'
            }`}
          >
            <div className="font-semibold">{item.title}</div>
            {item.description && <div className="text-xs opacity-85 mt-0.5">{item.description}</div>}
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
