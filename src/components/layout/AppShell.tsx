'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import * as Icons from 'lucide-react';
import {
  Bell,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Globe,
  Keyboard,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Palette,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Sun,
  User,
  WifiOff,
  X,
  RefreshCw,
} from 'lucide-react';
import { NAV_GROUPS } from '@/lib/constants';
import { t, type Language } from '@/lib/i18n';
import { useApp, type AccentMode, type ThemeMode } from '@/components/providers/AppProvider';
import { PrintHubLogo } from '@/components/brand/PrintHubLogo';
import { Badge, Button, cn, Modal } from '@/components/ui/primitives';
import { readOfflineQueue, syncOfflineQueue } from '@/lib/offline-queue';

function NavIcon({ name, className }: { name: string; className?: string }) {
  const IconComp = (Icons as unknown as Record<string, React.ComponentType<{ className?: string }>>)[name];
  if (!IconComp) return <Icons.Circle className={className} />;
  return <IconComp className={className} />;
}

const GROUP_ICON_STYLES: Record<string, { idle: string; darkIdle: string; active: string }> = {
  core: {
    idle: 'bg-blue-500/15 dark:bg-blue-500/20 text-electric-blue dark:text-blue-300',
    darkIdle: 'bg-blue-500/20 text-blue-300',
    active: 'bg-gradient-to-br from-electric-blue to-cyan text-white shadow-sm shadow-blue-500/40',
  },
  production: {
    idle: 'bg-pink-500/15 dark:bg-pink-500/20 text-magenta dark:text-pink-300',
    darkIdle: 'bg-pink-500/20 text-pink-300',
    active: 'bg-gradient-to-br from-magenta to-purple text-white shadow-sm shadow-pink-500/40',
  },
  catalog: {
    idle: 'bg-cyan-500/15 dark:bg-cyan-500/20 text-cyan-700 dark:text-cyan-300',
    darkIdle: 'bg-cyan-500/20 text-cyan-300',
    active: 'bg-gradient-to-br from-cyan to-electric-blue text-white shadow-sm shadow-cyan-500/40',
  },
  parties: {
    idle: 'bg-emerald-500/15 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300',
    darkIdle: 'bg-emerald-500/20 text-emerald-300',
    active: 'bg-gradient-to-br from-emerald-green to-teal-500 text-white shadow-sm shadow-emerald-500/40',
  },
  finance: {
    idle: 'bg-amber-500/15 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300',
    darkIdle: 'bg-amber-500/20 text-amber-300',
    active: 'bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-sm shadow-amber-500/40',
  },
  team: {
    idle: 'bg-indigo-500/15 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300',
    darkIdle: 'bg-indigo-500/20 text-indigo-300',
    active: 'bg-gradient-to-br from-indigo-500 to-blue-600 text-white shadow-sm shadow-indigo-500/40',
  },
  intel: {
    idle: 'bg-purple-500/15 dark:bg-purple-500/20 text-purple-700 dark:text-purple-300',
    darkIdle: 'bg-purple-500/20 text-purple-300',
    active: 'bg-gradient-to-br from-purple to-magenta text-white shadow-sm shadow-purple-500/40',
  },
  system: {
    idle: 'bg-slate-500/15 dark:bg-slate-500/20 text-slate-600 dark:text-slate-300',
    darkIdle: 'bg-slate-500/25 text-slate-300',
    active: 'bg-gradient-to-br from-slate-700 to-slate-900 dark:from-blue-500 dark:to-indigo-600 text-white shadow-sm',
  },
};

const ACCENT_PRESETS: Array<{ id: AccentMode; name: string; swatch: string; ring: string }> = [
  { id: 'cmyk', name: 'Royal CMYK', swatch: '#2563EB', ring: 'rgba(37, 99, 235, 0.35)' },
  { id: 'ivory', name: 'Ivory Teal', swatch: '#0E7490', ring: 'rgba(14, 116, 144, 0.35)' },
  { id: 'emerald', name: 'Emerald', swatch: '#059669', ring: 'rgba(5, 150, 105, 0.35)' },
  { id: 'violet', name: 'Violet', swatch: '#7C3AED', ring: 'rgba(124, 58, 237, 0.35)' },
  { id: 'rose', name: 'Magenta', swatch: '#DB2777', ring: 'rgba(219, 39, 119, 0.35)' },
];

const SIMPLE_HREFS = [
  '/dashboard',
  '/pos',
  '/orders',
  '/flex-calculator',
  '/invoices',
  '/customers',
  '/khata',
  '/services',
  '/products',
  '/inventory',
  '/expenses',
  '/reports',
] as const;

const GLOBAL_SHORTCUTS = [
  { keys: 'Ctrl + K', label: 'Global Search (Any page)' },
  { keys: '? / F1', label: 'Keyboard Shortcuts Guide' },
  { keys: 'Alt + H', label: 'Dashboard (Home)' },
  { keys: 'Alt + B', label: 'POS Billing Counter' },
  { keys: 'Alt + O', label: 'Print Orders & Calc' },
  { keys: 'Alt + F', label: 'Flex Calculator' },
  { keys: 'Alt + I', label: 'Invoices / Bills' },
  { keys: 'Alt + C', label: 'Customers List' },
  { keys: 'Alt + K', label: 'Customer Khata' },
  { keys: 'Alt + S', label: 'Services & Master Rates' },
  { keys: 'Alt + P', label: 'Products Catalog' },
  { keys: 'Alt + E', label: 'Expenses' },
  { keys: 'Alt + R', label: 'Reports Center' },
  { keys: 'Alt + A', label: 'PRINT HUB AI Assistant' },
  { keys: 'Alt + N', label: 'New Print Order (on Orders)' },
  { keys: 'F2 / F4 / F7 / F9', label: 'POS: Search / Flex / Hold / Pay' },
] as const;

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    user,
    business,
    branches,
    selectedBranchId,
    setSelectedBranchId,
    unreadNotifications,
    loadingAuth,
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
    toast,
  } = useApp();

  const [collapsed, setCollapsed] = useState(false);
  const [simpleSidebar, setSimpleSidebar] = useState(true);
  const [moreNavOpen, setMoreNavOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const langMenuRef = useRef<HTMLDivElement>(null);
  const themeMenuRef = useRef<HTMLDivElement>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Array<{ id: string; title: string; kind: string; href: string }>>([]);
  const [istClock, setIstClock] = useState('');
  const [isOnline, setIsOnline] = useState(true);
  const [queuedCount, setQueuedCount] = useState(0);

  // Redirect to login if unauthenticated (never kick offline user with cached/unlocked session out of POS)
  useEffect(() => {
    if (!loadingAuth && !user) {
      if (
        typeof window !== 'undefined' &&
        !navigator.onLine &&
        (window.localStorage.getItem('ph_offline_session_cache_v1') ||
          window.localStorage.getItem('ph_offline_unlocked_v1'))
      ) {
        return;
      }
      router.replace('/login');
    }
  }, [loadingAuth, user, router]);

  // Live IST clock
  useEffect(() => {
    const tick = () => {
      const now = new Date();
      setIstClock(
        new Intl.DateTimeFormat('en-IN', {
          timeZone: 'Asia/Kolkata',
          day: '2-digit',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
        }).format(now)
      );
    };
    tick();
    const id = window.setInterval(tick, 30000);
    return () => window.clearInterval(id);
  }, []);

  // Online / Offline monitor + queue count
  useEffect(() => {
    const updateNet = () => {
      setIsOnline(navigator.onLine);
      setQueuedCount(readOfflineQueue().length);
    };
    updateNet();
    window.addEventListener('online', updateNet);
    window.addEventListener('offline', updateNet);
    return () => {
      window.removeEventListener('online', updateNet);
      window.removeEventListener('offline', updateNet);
    };
  }, [pathname]);

  // Load saved Simple Mode sidebar preference
  useEffect(() => {
    const saved = window.localStorage.getItem('ph_sidebar_simple');
    if (saved === '0') setSimpleSidebar(false);
  }, []);

  const toggleSimpleSidebar = () => {
    setSimpleSidebar((prev) => {
      const next = !prev;
      window.localStorage.setItem('ph_sidebar_simple', next ? '1' : '0');
      return next;
    });
  };

  // Auto-expand "More / Admin" when current route lives outside Simple list
  useEffect(() => {
    if (
      simpleSidebar &&
      !SIMPLE_HREFS.some((h) => pathname === h || pathname.startsWith(h + '/'))
    ) {
      setMoreNavOpen(true);
    }
  }, [pathname, simpleSidebar]);

  // Global Keyboard Shortcuts (Ctrl+K, ?, F1, Alt+<letter>)
  useEffect(() => {
    const isTypingTarget = (el: EventTarget | null) => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName.toLowerCase();
      return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
    };

    const routeMap: Record<string, string> = {
      h: '/dashboard',
      b: '/pos',
      o: '/orders',
      f: '/flex-calculator',
      i: '/invoices',
      c: '/customers',
      k: '/khata',
      s: '/services',
      p: '/products',
      e: '/expenses',
      r: '/reports',
      a: '/ai',
    };

    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
        return;
      }
      if (e.key === 'Escape') {
        setSearchOpen(false);
        setQuickAddOpen(false);
        setLangMenuOpen(false);
        setThemeMenuOpen(false);
        setShortcutsOpen(false);
        return;
      }
      if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey && !isTypingTarget(e.target)) {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
        return;
      }
      if (e.key === 'F1' && pathname !== '/pos') {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        const dest = routeMap[e.key.toLowerCase()];
        if (dest) {
          e.preventDefault();
          router.push(dest);
        }
      }
    };
    const onClickOutside = (e: MouseEvent) => {
      if (langMenuRef.current && !langMenuRef.current.contains(e.target as Node)) {
        setLangMenuOpen(false);
      }
      if (themeMenuRef.current && !themeMenuRef.current.contains(e.target as Node)) {
        setThemeMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onClickOutside);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onClickOutside);
    };
  }, [pathname, router]);

  useEffect(() => {
    if (!searchQuery.trim()) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/admin?section=search&q=${encodeURIComponent(searchQuery)}`);
        const data = await res.json();
        setSearchResults(data.results || []);
      } catch {
        setSearchResults([]);
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const handleLogout = async () => {
    try {
      window.localStorage.removeItem('ph_offline_session_cache_v1');
      window.localStorage.removeItem('ph_offline_unlocked_v1');
      if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_OFFLINE_CACHE' });
      }
    } catch {
      // ignore
    }
    if (navigator.onLine) {
      await fetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
      await refreshSession();
    } else {
      window.location.href = '/login';
      return;
    }
    router.push('/login');
  };

  const handleSyncOffline = async () => {
    const res = await syncOfflineQueue();
    setQueuedCount(readOfflineQueue().length);
    toast({
      title: `Offline Sync Complete`,
      description: `Synced: ${res.synced} · Failed: ${res.failed}`,
      tone: res.failed > 0 ? 'warning' : 'success',
    });
  };

  const quickItems = useMemo(
    () => [
      { label: 'New POS Bill', href: '/pos', icon: 'ShoppingCart', color: 'bg-gradient-to-br from-electric-blue to-cyan text-white shadow-sm' },
      { label: 'New Print Order', href: '/orders?new=1', icon: 'Printer', color: 'bg-gradient-to-br from-emerald-500 to-teal-500 text-white shadow-sm' },
      { label: 'Flex Calculator', href: '/flex-calculator', icon: 'Ruler', color: 'bg-cyan-500/15 text-cyan' },
      { label: 'Add Product', href: '/products/new', icon: 'PackagePlus', color: 'bg-emerald-500/15 text-emerald-green' },
      { label: 'Import / Bulk Stock', href: '/inventory/import', icon: 'Upload', color: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300' },
      { label: 'Add Customer', href: '/customers?new=1', icon: 'UserPlus', color: 'bg-purple-500/15 text-purple' },
      { label: 'New Purchase', href: '/purchases/new', icon: 'ShoppingBag', color: 'bg-amber-500/15 text-amber-500' },
      { label: 'Add Expense', href: '/expenses?new=1', icon: 'TrendingDown', color: 'bg-red-500/15 text-danger' },
      { label: 'Daily Cash Closing', href: '/cash-closing', icon: 'Calculator', color: 'bg-slate-500/15 text-slate-500 dark:text-slate-300' },
    ],
    []
  );

  const allNavItems = useMemo(
    () => NAV_GROUPS.flatMap((g) => g.items.map((it) => ({ ...it, groupId: g.id }))),
    []
  );
  const simplePrimaryItems = useMemo(
    () =>
      SIMPLE_HREFS.map((h) => allNavItems.find((it) => it.href === h)).filter(
        Boolean
      ) as Array<(typeof allNavItems)[number]>,
    [allNavItems]
  );
  const simpleMoreItems = useMemo(
    () => allNavItems.filter((it) => !SIMPLE_HREFS.includes(it.href as (typeof SIMPLE_HREFS)[number])),
    [allNavItems]
  );

  const isDarkSidebar = sidebarStyle === 'dark';
  const activeAccentMeta = ACCENT_PRESETS.find((p) => p.id === accent) || ACCENT_PRESETS[0];

  const renderSidebarLink = (item: (typeof allNavItems)[number], compactMode: boolean, closeDrawer?: () => void) => {
    const active =
      pathname === item.href ||
      (item.href !== '/dashboard' && pathname.startsWith(item.href + '/'));
    const styleSet =
      item.href === '/orders'
        ? GROUP_ICON_STYLES.parties
        : GROUP_ICON_STYLES[item.groupId] || GROUP_ICON_STYLES.core;
    return (
      <Link
        key={item.href}
        href={item.href}
        title={t(item.labelKey, language)}
        onClick={closeDrawer}
        className={cn(
          'group flex items-center gap-2.5 px-2 py-1.5 rounded-[12px] text-[13px] font-medium transition-all duration-150 border border-transparent',
          active
            ? 'sidebar-active-item text-ink font-semibold shadow-sm'
            : 'text-ink-muted hover:bg-surface-high/70 hover:text-ink',
          compactMode && 'justify-center px-0'
        )}
      >
        <span
          className={cn(
            'h-7 w-7 rounded-[9px] flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105',
            active ? styleSet.active : isDarkSidebar ? styleSet.darkIdle : styleSet.idle
          )}
        >
          <NavIcon name={item.icon} className="h-[15px] w-[15px]" />
        </span>
        {!compactMode && <span className="truncate flex-1">{t(item.labelKey, language)}</span>}
        {!compactMode && 'badge' in item && item.badge && (
          <span
            className={cn(
              'text-[9px] font-bold px-1.5 py-0.5 rounded-full',
              item.badge === 'AI'
                ? isDarkSidebar
                  ? 'bg-purple-500/25 text-purple-200'
                  : 'bg-purple-500/15 text-purple-600 dark:text-purple-300'
                : item.badge === 'FAST'
                ? 'bg-gradient-to-r from-electric-blue to-cyan text-white'
                : isDarkSidebar
                ? 'bg-cyan-500/25 text-cyan-200'
                : 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
            )}
          >
            {item.badge}
          </span>
        )}
      </Link>
    );
  };

  if (loadingAuth || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface">
        <div className="flex flex-col items-center gap-4">
          <PrintHubLogo showSubline />
          <div className="w-40 h-1 rounded-full overflow-hidden bg-surface-high">
            <div className="h-full w-1/2 bg-electric-blue animate-pulse rounded-full" />
          </div>
          <p className="text-xs text-ink-subtle">Loading PRINT HUB Smart ERP Pro...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-surface">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          'hidden lg:flex flex-col shrink-0 bg-surface-card border-r border-surface-border sticky top-0 h-screen transition-all duration-200 z-30 no-print',
          isDarkSidebar && 'sidebar-studio-dark',
          collapsed ? 'w-[74px]' : 'w-[258px]'
        )}
      >
        <div className="cmyk-bar w-full shrink-0" />
        <div className="h-[61px] px-4 flex items-center justify-between border-b border-surface-border shrink-0">
          <Link href="/dashboard" className="overflow-hidden">
            <PrintHubLogo compact={collapsed} darkText={isDarkSidebar} />
          </Link>
          <button
            onClick={() => setCollapsed((c) => !c)}
            className="h-7 w-7 rounded-lg hover:bg-surface-high flex items-center justify-center text-ink-subtle"
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-3">
          {!collapsed && (
            <div className="px-1 flex items-center justify-between gap-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-ink-subtle">
                {simpleSidebar ? 'Daily Essentials' : 'All Modules'}
              </span>
              <button
                type="button"
                onClick={toggleSimpleSidebar}
                className="text-[10px] font-bold px-2 py-0.5 rounded-full border border-surface-border bg-surface-low hover:bg-surface-high accent-text transition-colors"
                title="Switch between Simple daily menu and full module list"
              >
                {simpleSidebar ? 'Show All' : 'Simple'}
              </button>
            </div>
          )}

          {simpleSidebar ? (
            <div className="space-y-0.5">
              {simplePrimaryItems.map((item) => renderSidebarLink(item, collapsed))}
              <div className="pt-2 mt-2 border-t border-surface-border">
                <button
                  type="button"
                  onClick={() => setMoreNavOpen((o) => !o)}
                  className={cn(
                    'w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-[12px] text-[12px] font-semibold text-ink-subtle hover:text-ink hover:bg-surface-high/70 transition-colors',
                    collapsed && 'justify-center px-0'
                  )}
                  title="More / Admin Modules"
                >
                  <span className="flex items-center gap-2">
                    <span className="h-7 w-7 rounded-[9px] bg-surface-high flex items-center justify-center shrink-0">
                      <Icons.LayoutGrid className="h-[15px] w-[15px]" />
                    </span>
                    {!collapsed && <span>More &amp; Admin ({simpleMoreItems.length})</span>}
                  </span>
                  {!collapsed && (
                    <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', moreNavOpen && 'rotate-180')} />
                  )}
                </button>
                {moreNavOpen && (
                  <div className="mt-1 space-y-0.5">
                    {simpleMoreItems.map((item) => renderSidebarLink(item, collapsed))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            NAV_GROUPS.map((group) => (
              <div key={group.id}>
                {!collapsed && (
                  <div className="px-2.5 mb-1.5 text-[10.5px] font-bold uppercase tracking-wider text-ink-subtle">
                    {t(group.labelKey, language)}
                  </div>
                )}
                <div className="space-y-0.5">
                  {group.items.map((item) => renderSidebarLink({ ...item, groupId: group.id }, collapsed))}
                </div>
              </div>
            ))
          )}
        </nav>

        <div className="p-3 border-t border-surface-border shrink-0">
          <div className="cmyk-bar rounded-full mb-2.5" />
          {!collapsed ? (
            <div className="text-[11px] text-ink-subtle leading-tight space-y-0.5">
              <div className="font-semibold text-ink truncate">{business?.name || 'PRINT HUB'} · Barhi</div>
              <div className="font-mono text-[10px] opacity-85">{istClock} IST</div>
              <div className="opacity-75">Powered by OrinaTech</div>
            </div>
          ) : (
            <div className="text-[9px] text-center font-bold text-ink-subtle">PH</div>
          )}
        </div>
      </aside>

      {/* Mobile Slide-out Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden no-print">
          <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm" onClick={() => setMobileMenuOpen(false)} />
          <div className={cn('relative w-[285px] max-w-[85vw] h-full bg-surface-card border-r border-surface-border flex flex-col z-10', isDarkSidebar && 'sidebar-studio-dark')}>
            <div className="cmyk-bar w-full shrink-0" />
            <div className="h-[61px] px-4 flex items-center justify-between border-b border-surface-border">
              <PrintHubLogo darkText={isDarkSidebar} />
              <button onClick={() => setMobileMenuOpen(false)} className="h-8 w-8 rounded-full hover:bg-surface-high flex items-center justify-center text-ink-muted">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-4">
              {NAV_GROUPS.map((group) => (
                <div key={group.id}>
                  <div className="px-2.5 mb-1 text-[10px] font-bold uppercase tracking-wider text-ink-subtle">
                    {t(group.labelKey, language)}
                  </div>
                  {group.items.map((item) => {
                    const styleSet =
                      item.href === '/orders'
                        ? GROUP_ICON_STYLES.parties
                        : GROUP_ICON_STYLES[group.id] || GROUP_ICON_STYLES.core;
                    const active = pathname === item.href;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={() => setMobileMenuOpen(false)}
                        className={cn(
                          'flex items-center gap-3 px-2.5 py-2 rounded-xl text-sm font-medium border border-transparent',
                          active ? 'sidebar-active-item text-ink font-semibold' : 'text-ink-muted'
                        )}
                      >
                        <span className={cn('h-7 w-7 rounded-[9px] flex items-center justify-center shrink-0', active ? styleSet.active : isDarkSidebar ? styleSet.darkIdle : styleSet.idle)}>
                          <NavIcon name={item.icon} className="h-4 w-4" />
                        </span>
                        <span>{t(item.labelKey, language)}</span>
                      </Link>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Sticky Header — Optimized to prevent clipping & wrapping on 1024px–1440px & mobile */}
        <header className="sticky top-0 z-20 h-16 bg-surface-card/90 backdrop-blur-md border-b border-surface-border px-3 sm:px-5 flex items-center gap-2 sm:gap-2.5 no-print">
          <div className="cmyk-bar-subtle absolute bottom-0 left-0 right-0 pointer-events-none" />
          <button
            onClick={() => setMobileMenuOpen(true)}
            className="lg:hidden h-9 w-9 shrink-0 rounded-xl border border-surface-border flex items-center justify-center text-ink"
            aria-label="Open navigation menu"
          >
            <Menu className="h-4 w-4" />
          </button>

          {/* Global Search Trigger — Spacious now that Branch Selector is removed */}
          <button
            onClick={() => setSearchOpen(true)}
            className="flex items-center gap-2 h-9 px-3 rounded-xl bg-surface-low border border-surface-border text-xs text-ink-subtle hover:border-[var(--accent-border)] transition-colors flex-1 min-w-[140px] max-w-md lg:min-w-[240px]"
          >
            <Search className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Search invoices, customers, products... (Ctrl+K)</span>
          </button>

          <div className="flex items-center gap-1.5 sm:gap-2 ml-auto shrink-0">
            {/* Clean Live Online / Offline Status Pill */}
            <div
              className={cn(
                'hidden md:inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-[11px] font-semibold border whitespace-nowrap shrink-0',
                isOnline
                  ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                  : 'bg-amber-500/15 border-amber-500/35 text-amber-800 dark:text-amber-200'
              )}
              title={isOnline ? 'Connected — Auto-sync active' : 'Offline — Bills saved locally & auto-sync when internet returns'}
            >
              <span className={cn('h-1.5 w-1.5 rounded-full', isOnline ? 'bg-emerald-500' : 'bg-amber-500 animate-pulse')} />
              {isOnline ? 'Online' : 'Offline'}
            </div>

            <div className="hidden 2xl:block text-[11px] font-mono text-ink-subtle px-1.5 whitespace-nowrap shrink-0">
              {istClock} IST
            </div>

            {/* Language Switcher — Custom Dark/Light-safe popover */}
            <div ref={langMenuRef} className="relative hidden sm:block shrink-0">
              <button
                type="button"
                onClick={() => setLangMenuOpen((o) => !o)}
                aria-label="Switch language"
                aria-expanded={langMenuOpen}
                className="flex items-center gap-1.5 h-9 px-2.5 rounded-xl border border-surface-border bg-surface-low hover:bg-surface-high text-xs font-semibold text-ink transition-colors"
              >
                <Globe className="h-3.5 w-3.5 text-ink-subtle shrink-0" />
                <span>{language === 'en' ? 'EN' : language === 'hi' ? 'हिं' : 'HG'}</span>
                <ChevronDown className={cn('h-3.5 w-3.5 text-ink-subtle transition-transform', langMenuOpen && 'rotate-180')} />
              </button>
              {langMenuOpen && (
                <div className="absolute right-0 mt-1.5 w-36 rounded-xl border border-surface-border bg-surface-card shadow-glass p-1 z-50 animate-fade-up">
                  {(
                    [
                      { code: 'en', short: 'EN', label: 'English' },
                      { code: 'hi', short: 'हिं', label: 'हिन्दी' },
                      { code: 'hinglish', short: 'HG', label: 'Hinglish' },
                    ] as Array<{ code: Language; short: string; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.code}
                      type="button"
                      onClick={() => {
                        setLanguage(opt.code);
                        setLangMenuOpen(false);
                      }}
                      className={cn(
                        'w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-semibold transition-colors',
                        language === opt.code
                          ? 'bg-electric-blue text-white'
                          : 'text-ink hover:bg-surface-high'
                      )}
                    >
                      <span>{opt.label}</span>
                      <span className={cn('text-[10px]', language === opt.code ? 'text-white/90' : 'text-ink-subtle')}>
                        {language === opt.code ? <Check className="h-3.5 w-3.5" /> : opt.short}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Keyboard Shortcuts Guide */}
            <button
              type="button"
              onClick={() => setShortcutsOpen(true)}
              title="Keyboard Shortcuts (?)"
              aria-label="Keyboard Shortcuts"
              className="hidden xl:flex h-9 w-9 shrink-0 rounded-xl border border-surface-border bg-surface-low items-center justify-center text-ink-muted hover:text-electric-blue transition-colors"
            >
              <Keyboard className="h-4 w-4" />
            </button>

            {/* Studio UI Customizer (Theme + Accent + Sidebar + Density + Cards) */}
            <div ref={themeMenuRef} className="relative shrink-0">
              <button
                type="button"
                onClick={() => setThemeMenuOpen((o) => !o)}
                title="Customize UI Theme & Colors"
                aria-label="Customize UI Theme & Colors"
                aria-expanded={themeMenuOpen}
                className={cn(
                  'relative h-9 px-2.5 rounded-xl border bg-surface-low hover:bg-surface-high flex items-center gap-1.5 text-ink transition-all',
                  themeMenuOpen ? 'border-[var(--accent-border)] ring-2 ring-[var(--accent-ring)]' : 'border-surface-border'
                )}
              >
                <Palette className="h-4 w-4 shrink-0" style={{ color: activeAccentMeta.swatch }} />
                <span
                  className="hidden sm:inline-block h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: activeAccentMeta.swatch }}
                />
              </button>

              {themeMenuOpen && (
                <div className="absolute right-0 mt-2 w-[276px] max-w-[92vw] rounded-2xl border border-surface-border bg-surface-card shadow-glass overflow-hidden z-50 animate-fade-up">
                  <div className="cmyk-bar w-full" />
                  <div className="p-3.5 space-y-3.5">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="font-display font-bold text-xs text-ink">UI Studio Customizer</div>
                        <div className="text-[10.5px] text-ink-subtle">Live save — applies instantly</div>
                      </div>
                      <button
                        type="button"
                        onClick={resetAppearance}
                        className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-ink-subtle hover:text-ink px-2 py-1 rounded-lg hover:bg-surface-high transition-colors"
                        title="Reset appearance to default"
                      >
                        <RotateCcw className="h-3 w-3" /> Reset
                      </button>
                    </div>

                    {/* Light / Dark / System */}
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-ink-subtle mb-1.5">Appearance Mode</div>
                      <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-surface-low border border-surface-border">
                        {(
                          [
                            { id: 'light', label: 'Ivory', Icon: Sun },
                            { id: 'dark', label: 'Dark', Icon: Moon },
                            { id: 'system', label: 'Auto', Icon: Monitor },
                          ] as Array<{ id: ThemeMode; label: string; Icon: React.ComponentType<{ className?: string }> }>
                        ).map(({ id, label, Icon }) => {
                          const active = theme === id;
                          return (
                            <button
                              key={id}
                              type="button"
                              onClick={() => setTheme(id)}
                              className={cn(
                                'flex items-center justify-center gap-1 h-7 rounded-lg text-[11px] font-semibold transition-all',
                                active
                                  ? 'bg-surface-card text-ink shadow-sm border border-surface-border'
                                  : 'text-ink-subtle hover:text-ink'
                              )}
                            >
                              <Icon className="h-3 w-3" /> {label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* 5 Accent Color Skins */}
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-ink-subtle">Accent Color</span>
                        <span className="text-[10.5px] font-semibold" style={{ color: activeAccentMeta.swatch }}>
                          {activeAccentMeta.name}
                        </span>
                      </div>
                      <div className="grid grid-cols-5 gap-2">
                        {ACCENT_PRESETS.map((preset) => {
                          const active = accent === preset.id;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => setAccent(preset.id)}
                              title={preset.name}
                              aria-label={`Accent ${preset.name}`}
                              className={cn(
                                'h-9 rounded-xl flex items-center justify-center transition-transform hover:scale-105',
                                active ? 'scale-105' : 'opacity-90 hover:opacity-100'
                              )}
                              style={{
                                backgroundColor: preset.swatch,
                                boxShadow: active ? `0 0 0 2px var(--surface-card), 0 0 0 4px ${preset.swatch}` : undefined,
                              }}
                            >
                              {active && <Check className="h-4 w-4 text-white drop-shadow-sm" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Sidebar Style */}
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-ink-subtle mb-1.5">Sidebar Style</div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSidebarStyle('match')}
                          className={cn(
                            'h-8 rounded-xl border text-[11px] font-semibold transition-all',
                            sidebarStyle === 'match'
                              ? 'accent-soft-bg border-[var(--accent-border)]'
                              : 'bg-surface-low border-surface-border text-ink-muted hover:text-ink'
                          )}
                        >
                          Match Theme
                        </button>
                        <button
                          type="button"
                          onClick={() => setSidebarStyle('dark')}
                          className={cn(
                            'h-8 rounded-xl border text-[11px] font-semibold transition-all flex items-center justify-center gap-1.5',
                            sidebarStyle === 'dark'
                              ? 'bg-[#0C1428] text-white border-[#334155] ring-2 ring-[var(--accent-ring)]'
                              : 'bg-surface-low border-surface-border text-ink-muted hover:text-ink'
                          )}
                        >
                          <span className="h-2 w-2 rounded-full bg-cyan" /> Midnight Navy
                        </button>
                      </div>
                    </div>

                    {/* Density & Cards */}
                    <div className="grid grid-cols-2 gap-2.5 pt-0.5">
                      <div>
                        <div className="text-[10px] font-bold uppercase tracking-wider text-ink-subtle mb-1">Density</div>
                        <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-surface-low border border-surface-border">
                          <button
                            type="button"
                            onClick={() => setDensity('comfortable')}
                            className={cn(
                              'h-6 rounded-md text-[10px] font-semibold transition-all',
                              density === 'comfortable' ? 'bg-surface-card text-ink shadow-sm' : 'text-ink-subtle'
                            )}
                          >
                            Airy
                          </button>
                          <button
                            type="button"
                            onClick={() => setDensity('compact')}
                            className={cn(
                              'h-6 rounded-md text-[10px] font-semibold transition-all',
                              density === 'compact' ? 'bg-surface-card text-ink shadow-sm' : 'text-ink-subtle'
                            )}
                          >
                            Compact
                          </button>
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-bold uppercase tracking-wider text-ink-subtle mb-1">Cards</div>
                        <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-surface-low border border-surface-border">
                          <button
                            type="button"
                            onClick={() => setCardStyle('elevated')}
                            className={cn(
                              'h-6 rounded-md text-[10px] font-semibold transition-all',
                              cardStyle === 'elevated' ? 'bg-surface-card text-ink shadow-sm' : 'text-ink-subtle'
                            )}
                          >
                            Soft
                          </button>
                          <button
                            type="button"
                            onClick={() => setCardStyle('flat')}
                            className={cn(
                              'h-6 rounded-md text-[10px] font-semibold transition-all',
                              cardStyle === 'flat' ? 'bg-surface-card text-ink shadow-sm' : 'text-ink-subtle'
                            )}
                          >
                            Flat
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Notifications */}
            <Link
              href="/notifications"
              className="relative h-9 w-9 shrink-0 rounded-xl border border-surface-border bg-surface-low flex items-center justify-center text-ink-muted hover:text-ink"
              title="Notifications"
            >
              <Bell className="h-4 w-4" />
              {unreadNotifications > 0 && (
                <span className="absolute -top-1 -right-1 h-4 min-w-[16px] px-1 rounded-full bg-danger text-white text-[9px] font-bold flex items-center justify-center">
                  {unreadNotifications > 9 ? '9+' : unreadNotifications}
                </span>
              )}
            </Link>

            {/* AI Shortcut */}
            <Link
              href="/ai"
              className="hidden sm:inline-flex h-9 w-9 shrink-0 rounded-xl bg-gradient-to-br from-purple to-electric-blue text-white items-center justify-center shadow-sm hover:opacity-90"
              title="PRINT HUB AI"
            >
              <Sparkles className="h-4 w-4" />
            </Link>

            {/* Profile */}
            <Link
              href="/profile"
              className="h-9 px-2 shrink-0 rounded-xl border border-surface-border bg-surface-low flex items-center gap-1.5 hover:bg-surface-high"
              title={user.name}
            >
              <div className="h-6 w-6 rounded-full bg-gradient-to-br from-electric-blue to-cyan text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                {user.name?.[0]?.toUpperCase() || <User className="h-3.5 w-3.5" />}
              </div>
              <span className="hidden 2xl:block text-xs font-semibold text-ink max-w-[90px] truncate">{user.name}</span>
            </Link>
            <button
              onClick={handleLogout}
              title="Log out"
              className="hidden sm:flex h-9 w-9 shrink-0 rounded-xl border border-surface-border bg-surface-low items-center justify-center text-ink-muted hover:text-danger"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Offline / Pending Sync Banner */}
        {(!isOnline || queuedCount > 0) && (
          <div className="bg-amber-500/15 border-b border-amber-500/30 px-4 py-2 flex items-center justify-between text-xs text-amber-900 dark:text-amber-200 no-print">
            <div className="flex items-center gap-2">
              <WifiOff className="h-3.5 w-3.5" />
              <span>
                {!isOnline
                  ? 'Offline mode active — new POS bills will be safely queued locally.'
                  : `${queuedCount} offline bill(s) waiting to sync to server database.`}
              </span>
            </div>
            {isOnline && queuedCount > 0 && (
              <Button size="sm" variant="outline" onClick={handleSyncOffline} className="h-7 text-[11px]">
                <RefreshCw className="h-3 w-3" /> Sync Now
              </Button>
            )}
          </div>
        )}

        {/* Workspace Content */}
        <main className="erp-main flex-1 p-3.5 sm:p-6 pb-24 lg:pb-8 max-w-[1480px] w-full mx-auto print:p-0 print:max-w-none print:m-0">
          {children}
        </main>
      </div>

      {/* Android-Style Mobile Bottom Navigation (Home / Billing / Quick Add / Manage / More) */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-16 bg-surface-card/95 backdrop-blur-lg border-t border-surface-border flex items-center justify-around px-2 no-print">
        <Link
          href="/dashboard"
          className={cn('flex flex-col items-center gap-0.5 text-[10px] font-semibold px-3 py-1 rounded-xl', pathname === '/dashboard' ? 'accent-text' : 'text-ink-subtle')}
        >
          <Icons.Home className="h-5 w-5" />
          Home
        </Link>
        <Link
          href="/pos"
          className={cn('flex flex-col items-center gap-0.5 text-[10px] font-semibold px-3 py-1 rounded-xl', pathname.startsWith('/pos') ? 'accent-text' : 'text-ink-subtle')}
        >
          <Icons.ScanBarcode className="h-5 w-5" />
          Billing
        </Link>
        <button
          onClick={() => setQuickAddOpen(true)}
          className="-mt-6 h-14 w-14 rounded-2xl bg-gradient-to-br from-electric-blue via-cyan to-magenta text-white shadow-glow flex items-center justify-center active:scale-95 transition-transform"
          aria-label="Quick Add"
        >
          <Plus className="h-6 w-6" />
        </button>
        <Link
          href="/orders"
          className={cn('flex flex-col items-center gap-0.5 text-[10px] font-semibold px-3 py-1 rounded-xl', pathname.startsWith('/orders') || pathname.startsWith('/jobs') ? 'accent-text' : 'text-ink-subtle')}
        >
          <Icons.ClipboardList className="h-5 w-5" />
          Manage
        </Link>
        <button
          onClick={() => setMobileMenuOpen(true)}
          className="flex flex-col items-center gap-0.5 text-[10px] font-semibold px-3 py-1 rounded-xl text-ink-subtle"
        >
          <Icons.LayoutGrid className="h-5 w-5" />
          More
        </button>
      </nav>

      {/* Global Search Modal (Ctrl+K) */}
      <Modal open={searchOpen} onClose={() => setSearchOpen(false)} title="Global Search" subtitle="Find invoices, customers, products or print orders instantly">
        <div className="space-y-3">
          <input
            autoFocus
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Type invoice no., customer name, SKU, or order ID..."
            className="w-full h-11 px-4 rounded-xl bg-surface-low border border-surface-border text-sm focus:outline-none focus:ring-2 focus:ring-electric-blue/30"
          />
          <div className="divide-y divide-surface-border max-h-72 overflow-y-auto">
            {searchResults.length === 0 ? (
              <p className="text-xs text-ink-subtle py-6 text-center">
                {searchQuery.trim() ? 'No matching records found.' : 'Start typing to search across PRINT HUB...'}
              </p>
            ) : (
              searchResults.map((r) => (
                <Link
                  key={`${r.kind}-${r.id}`}
                  href={r.href}
                  onClick={() => setSearchOpen(false)}
                  className="flex items-center justify-between py-2.5 px-2 hover:bg-surface-high rounded-lg"
                >
                  <span className="text-sm font-medium text-ink">{r.title}</span>
                  <Badge tone="blue">{r.kind}</Badge>
                </Link>
              ))
            )}
          </div>
        </div>
      </Modal>

      {/* Quick Actions Modal */}
      <Modal open={quickAddOpen} onClose={() => setQuickAddOpen(false)} title="Quick Actions" subtitle="Jump straight into daily counter workflows">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {quickItems.map((qi) => (
            <Link
              key={qi.href}
              href={qi.href}
              onClick={() => setQuickAddOpen(false)}
              className="flex flex-col items-center text-center gap-2 p-3.5 rounded-2xl border border-surface-border bg-surface-low hover:border-electric-blue/50 hover:shadow-card transition-all"
            >
              <div className={cn('h-10 w-10 rounded-xl flex items-center justify-center', qi.color)}>
                <NavIcon name={qi.icon} className="h-5 w-5" />
              </div>
              <span className="text-xs font-semibold text-ink">{qi.label}</span>
            </Link>
          ))}
        </div>
      </Modal>

      {/* Global Keyboard Shortcuts Guide Modal (? or F1) */}
      <Modal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
        title="Keyboard Shortcuts Guide"
        subtitle="Fast counter navigation anywhere in PRINT HUB (press ? anytime)"
        maxWidth="max-w-lg"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
          {GLOBAL_SHORTCUTS.map((sc) => (
            <div
              key={sc.keys}
              className="p-2.5 rounded-xl bg-surface-low border border-surface-border flex items-center justify-between gap-2"
            >
              <span className="text-ink-muted truncate">{sc.label}</span>
              <kbd className="px-2 py-0.5 rounded bg-surface-card border border-surface-border font-mono font-bold text-electric-blue text-[10.5px] shrink-0">
                {sc.keys}
              </kbd>
            </div>
          ))}
        </div>
      </Modal>
    </div>
  );
}
