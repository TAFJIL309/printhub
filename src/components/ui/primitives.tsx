'use client';

import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'emerald';
  size?: 'sm' | 'md' | 'lg' | 'icon';
}

export function Button({
  className,
  variant = 'primary',
  size = 'md',
  ...props
}: ButtonProps) {
  const variants: Record<string, string> = {
    primary: 'accent-btn',
    secondary: 'bg-deep-navy dark:bg-slate-700 hover:bg-slate-800 text-white shadow-sm',
    emerald: 'bg-emerald-green hover:bg-emerald-600 text-white shadow-sm shadow-emerald-500/20',
    outline: 'bg-surface-card border border-surface-border hover:bg-surface-high text-ink',
    ghost: 'hover:bg-surface-high text-ink-muted hover:text-ink',
    danger: 'bg-danger hover:bg-red-600 text-white shadow-sm shadow-red-500/20',
  };
  const sizes: Record<string, string> = {
    sm: 'h-8 px-3 text-xs rounded-[10px]',
    md: 'h-10 px-4 text-sm rounded-[12px]',
    lg: 'h-12 px-5 text-sm font-semibold rounded-[14px]',
    icon: 'h-9 w-9 p-0 rounded-[10px]',
  };
  return (
    <button
      className={cn(
        'inline-flex items-center justify-center gap-2 font-medium transition-all duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)] disabled:opacity-50 disabled:pointer-events-none select-none',
        variants[variant],
        sizes[size],
        className
      )}
      {...props}
    />
  );
}

export function Card({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'bg-surface-card border border-surface-border dark:border-slate-700/65 rounded-card studio-card transition-all duration-200',
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export function Input({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        'w-full h-10 px-3.5 rounded-[12px] bg-surface-card border border-surface-border text-sm text-ink placeholder:text-ink-subtle focus:outline-none accent-focus transition-all',
        className
      )}
      {...props}
    />
  );
}

/**
 * Number input that lets users backspace leading "0" to empty cleanly
 * instead of snapping back to "0" while typing.
 */
export function NumericInput({
  value,
  onValueChange,
  min,
  max,
  step = 'any',
  allowDecimal = true,
  className,
  placeholder = '0',
  onBlur,
  onFocus,
  ...props
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
  value: number;
  onValueChange: (val: number) => void;
  min?: number;
  max?: number;
  step?: number | string;
  allowDecimal?: boolean;
}) {
  const [draft, setDraft] = useState<string>(value === 0 ? '' : String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(value === 0 ? '' : String(value));
    }
  }, [value, focused]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const regex = allowDecimal ? /^\d*\.?\d*$/ : /^\d*$/;
    if (!regex.test(raw)) return;
    setDraft(raw);
    if (raw === '' || raw === '.') {
      onValueChange(min !== undefined && min > 0 ? min : 0);
      return;
    }
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) {
      const clamped =
        max !== undefined && parsed > max ? max : parsed;
      onValueChange(clamped);
    }
  };

  return (
    <Input
      {...props}
      type="text"
      inputMode={allowDecimal ? 'decimal' : 'numeric'}
      value={focused ? draft : value === 0 ? '' : String(value)}
      placeholder={placeholder}
      step={step}
      className={cn('font-mono tabular-nums', className)}
      onFocus={(e) => {
        setFocused(true);
        setDraft(value === 0 ? '' : String(value));
        onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        const raw = draft.trim();
        let next = raw === '' || raw === '.' ? 0 : Number(raw);
        if (!Number.isFinite(next)) next = 0;
        if (min !== undefined && next < min) next = min;
        if (max !== undefined && next > max) next = max;
        setDraft(next === 0 ? '' : String(next));
        onValueChange(next);
        onBlur?.(e);
      }}
      onChange={handleChange}
    />
  );
}

export function Select({ className, children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        'w-full h-10 px-3 rounded-[12px] bg-surface-card border border-surface-border text-sm text-ink focus:outline-none accent-focus transition-all',
        className
      )}
      {...props}
    >
      {children}
    </select>
  );
}

export function Textarea({ className, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        'w-full p-3 rounded-[12px] bg-surface-card border border-surface-border text-sm text-ink placeholder:text-ink-subtle focus:outline-none accent-focus transition-all',
        className
      )}
      {...props}
    />
  );
}

export function Label({ className, children, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label className={cn('block text-xs font-semibold text-ink-muted mb-1.5', className)} {...props}>
      {children}
    </label>
  );
}

export function Badge({
  children,
  tone = 'blue',
  className,
}: {
  children: React.ReactNode;
  tone?: 'blue' | 'cyan' | 'magenta' | 'yellow' | 'green' | 'red' | 'purple' | 'slate';
  className?: string;
}) {
  const tones: Record<string, string> = {
    blue: 'bg-blue-500/15 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300 border-blue-500/25',
    cyan: 'bg-cyan-500/15 dark:bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 border-cyan-500/25',
    magenta: 'bg-pink-500/15 dark:bg-pink-500/20 text-pink-700 dark:text-pink-300 border-pink-500/25',
    yellow: 'bg-amber-500/15 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-500/25',
    green: 'bg-emerald-500/15 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
    red: 'bg-red-500/15 dark:bg-red-500/20 text-red-700 dark:text-red-300 border-red-500/25',
    purple: 'bg-purple-500/15 dark:bg-purple-500/20 text-purple-700 dark:text-purple-300 border-purple-500/25',
    slate: 'bg-slate-500/15 dark:bg-slate-500/20 text-slate-700 dark:text-slate-300 border-slate-500/25',
  };
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap',
        tones[tone],
        className
      )}
    >
      {children}
    </span>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  maxWidth = 'max-w-xl',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: string;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 no-print">
      <div className="fixed inset-0 bg-slate-950/55 backdrop-blur-sm" onClick={onClose} />
      <div
        className={cn(
          'relative w-full bg-surface-card border border-surface-border rounded-t-[24px] sm:rounded-[20px] shadow-glass max-h-[92vh] flex flex-col animate-fade-up z-10',
          maxWidth
        )}
      >
        <div className="flex items-start justify-between p-5 border-b border-surface-border shrink-0">
          <div>
            <h3 className="font-display font-bold text-lg text-ink">{title}</h3>
            {subtitle && <p className="text-xs text-ink-subtle mt-0.5">{subtitle}</p>}
          </div>
          <button
            onClick={onClose}
            aria-label="Close modal"
            className="h-8 w-8 rounded-full flex items-center justify-center hover:bg-surface-high text-ink-muted"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto flex-1">{children}</div>
      </div>
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
  badge,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  badge?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
      <div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <span
            aria-hidden="true"
            className="hidden sm:grid grid-cols-2 gap-[2.5px] shrink-0 mt-0.5"
            title="CMYK Studio"
          >
            <span className="h-[6px] w-[6px] rounded-[2px] bg-cyan" />
            <span className="h-[6px] w-[6px] rounded-[2px] bg-magenta" />
            <span className="h-[6px] w-[6px] rounded-[2px] bg-amber-400" />
            <span className="h-[6px] w-[6px] rounded-[2px]" style={{ backgroundColor: 'var(--accent)' }} />
          </span>
          <h1 className="font-display font-bold text-2xl sm:text-[26px] tracking-tight text-ink">
            {title}
          </h1>
          {badge}
        </div>
        {subtitle && <p className="text-sm text-ink-subtle mt-0.5 sm:pl-[24px]">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton rounded-xl h-6 w-full', className)} />;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-12 px-6 bg-surface-card border border-dashed border-surface-border rounded-card">
      <div className="h-14 w-14 rounded-2xl bg-gradient-to-br from-blue-500/15 via-cyan-500/10 to-purple-500/15 border border-electric-blue/20 text-electric-blue dark:text-cyan-300 flex items-center justify-center mb-4">
        {icon}
      </div>
      <h4 className="font-display font-bold text-base text-ink">{title}</h4>
      <p className="text-sm text-ink-subtle max-w-sm mt-1">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function AnimatedValue({ value, prefix = '', suffix = '' }: { value: number; prefix?: string; suffix?: string }) {
  const [display, setDisplay] = useState(value);
  useEffect(() => {
    const start = display;
    const diff = value - start;
    if (Math.abs(diff) < 1) {
      setDisplay(value);
      return;
    }
    const frames = 18;
    let step = 0;
    const id = window.setInterval(() => {
      step += 1;
      const eased = 1 - Math.pow(1 - step / frames, 3);
      setDisplay(Math.round(start + diff * eased));
      if (step >= frames) window.clearInterval(id);
    }, 16);
    return () => window.clearInterval(id);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <span className="tabular-nums">
      {prefix}
      {display.toLocaleString('en-IN')}
      {suffix}
    </span>
  );
}
