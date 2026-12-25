'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { Language } from '@/lib/i18n';

export type ThemeMode = 'light' | 'dark';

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

interface CachedSessionSnapshot {
  user: AuthUser;
  business: BusinessInfo | null;
  branches: BranchInfo[];
  workspaceMode: 'demo' | 'production';
}

const CACHED_SESSION_KEY = 'ph_last_profile';

function readCachedProfile(): CachedSessionSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CACHED_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedSessionSnapshot;
    if (!parsed?.user?.id || !parsed?.user?.email) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCachedProfile(snapshot: CachedSessionSnapshot | null) {
  if (typeof window === 'undefined') return;
  try {
    if (!snapshot) {
      window.localStorage.removeItem(CACHED_SESSION_KEY);
    } else {
      window.localStorage.setItem(CACHED_SESSION_KEY, JSON.stringify(snapshot));
    }
  } catch {
    // Ignore storage quota errors
  }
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
  refreshSession: () => Promise<boolean>;
  clearCachedSession: () => void;
  toast: (t: Omit<ToastMessage, 'id'>) => void;
  hasPerm: (perm: string) => boolean;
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
    const isDark = mode === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
  }, []);

  const setTheme = useCallback(
    (mode: ThemeMode) => {
      const normalized: ThemeMode = mode === 'dark' ? 'dark' : 'light';
      setThemeState(normalized);
      if (typeof window !== 'undefined') window.localStorage.setItem('ph_theme', normalized);
      applyTheme(normalized);
    },
    [applyTheme]
  );

  const setLanguage = useCallback((lang: Language) => {
    setLanguageState(lang);
    if (typeof window !== 'undefined') window.localStorage.setItem('ph_lang', lang);
  }, []);

  const clearCachedSession = useCallback(() => {
    writeCachedProfile(null);
    setUser(null);
  }, []);

  const refreshSession = useCallback(async (): Promise<boolean> => {
    const retryDelaysMs = [0, 700, 1600];
    try {
      for (let attempt = 0; attempt < retryDelaysMs.length; attempt++) {
        if (retryDelaysMs[attempt] > 0) {
          await new Promise((r) => setTimeout(r, retryDelaysMs[attempt]));
        }
        try {
          const res = await fetch('/api/auth/me', { cache: 'no-store' });
          if (!res.ok) {
            // Transient 5xx / cold DB wakeup: retry before falling back
            if (attempt < retryDelaysMs.length - 1) continue;
            const cached = readCachedProfile();
            if (cached) {
              setUser((prev) => prev ?? cached.user);
              setBusiness((prev) => prev ?? cached.business);
              setBranches((prev) => (prev.length > 0 ? prev : cached.branches));
              setWorkspaceMode(cached.workspaceMode || 'production');
              return true;
            }
            return false;
          }

          const data = await res.json();
          setBackendStatus(data.backend || {});

          if (data.authenticated) {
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
            writeCachedProfile({
              user: data.user,
              business: data.business ?? null,
              branches: data.branches || [],
              workspaceMode: data.workspaceMode || 'production',
            });
            return true;
          }

          if (data.transientError) {
            if (attempt < retryDelaysMs.length - 1) continue;
            const cached = readCachedProfile();
            if (cached) {
              setUser((prev) => prev ?? cached.user);
              setBusiness((prev) => prev ?? cached.business);
              setBranches((prev) => (prev.length > 0 ? prev : cached.branches));
              setWorkspaceMode(cached.workspaceMode || 'production');
              return true;
            }
            return false;
          }

          // Server explicitly confirmed unauthenticated (cookie absent, expired, or logged out)
          writeCachedProfile(null);
          setUser(null);
          return false;
        } catch {
          if (attempt < retryDelaysMs.length - 1) continue;
          // Network offline / hiccup: never log out an existing user
          const cached = readCachedProfile();
          if (cached) {
            setUser((prev) => prev ?? cached.user);
            setBusiness((prev) => prev ?? cached.business);
            setBranches((prev) => (prev.length > 0 ? prev : cached.branches));
            setWorkspaceMode(cached.workspaceMode || 'production');
            return true;
          }
          return false;
        }
      }
      return false;
    } finally {
      setLoadingAuth(false);
    }
  }, []);

  useEffect(() => {
    const rawTheme = window.localStorage.getItem('ph_theme');
    const savedTheme: ThemeMode =
      rawTheme === 'dark'
        ? 'dark'
        : rawTheme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light';
    if (rawTheme !== savedTheme) {
      window.localStorage.setItem('ph_theme', savedTheme);
    }
    const savedLang = (window.localStorage.getItem('ph_lang') as Language) || 'en';
    setThemeState(savedTheme);
    setLanguageState(savedLang);
    applyTheme(savedTheme);

    // Clear old theme studio storage keys cleanly
    ['ph_accent', 'ph_density', 'ph_cards', 'ph_sidebar_style'].forEach((k) => {
      window.localStorage.removeItem(k);
    });
    ['data-accent', 'data-density', 'data-cards', 'data-sidebar'].forEach((attr) => {
      document.documentElement.removeAttribute(attr);
    });

    // Fix finally timing: ensure loadingAuth resolves after refreshSession completes
    refreshSession().finally(() => setLoadingAuth(false));

    // Only clean up legacy service workers if any are already registered
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => {
          regs.forEach((reg) => reg.unregister().catch(() => undefined));
        })
        .catch(() => undefined);
    }

    // Re-verify & sliding-renew session whenever tab/internet comes back
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        refreshSession();
      }
    };
    const onOnline = () => {
      refreshSession();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);

    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
    };
  }, [applyTheme, refreshSession]);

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
        refreshSession,
        clearCachedSession,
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
