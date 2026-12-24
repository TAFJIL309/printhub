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
    secondary: 'bg-ink text-surface-card hover:opacity-90',
    emerald: 'bg-emerald-green hover:bg-emerald-800 text-white',
    outline: 'bg-surface-card border border-surface-border hover:bg-surface-high text-ink',
    ghost: 'hover:bg-surface-high text-ink-muted hover:text-ink',
    danger: 'bg-danger hover:bg-red-700 text-white',
  };
  const sizes: Record<string, string> = {
    sm: 'h-8 px-3 text-xs rounded-[6px]',
    md: 'h-9 px-3.5 text-[13px] rounded-[7px]',
    lg: 'h-11 px-4 text-sm font-semibold rounded-[7px]',
    icon: 'h-8 w-8 p-0 rounded-[6px]',
  };
  return (
    <button
      className={cn(
        'inline-flex items-center justify-center gap-1.5 font-medium transition-colors duration-100 active:translate-y-[0.5px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)] disabled:opacity-50 disabled:pointer-events-none select-none',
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
        'bg-surface-card border border-surface-border rounded-card studio-card transition-shadow duration-150',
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
        'w-full h-9 px-3 rounded-[7px] bg-surface-card border border-surface-border text-[13px] text-ink placeholder:text-ink-subtle focus:outline-none accent-focus transition-colors',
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
        'w-full h-9 px-2.5 rounded-[7px] bg-surface-card border border-surface-border text-[13px] text-ink focus:outline-none accent-focus transition-colors',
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
        'w-full p-2.5 rounded-[7px] bg-surface-card border border-surface-border text-[13px] text-ink placeholder:text-ink-subtle focus:outline-none accent-focus transition-colors',
        className
      )}
      {...props}
    />
  );
}

export function Label({ className, children, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label className={cn('block text-[11.5px] font-medium text-ink-muted mb-1', className)} {...props}>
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
    blue: 'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30',
    cyan: 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30',
    magenta: 'bg-pink-50 text-pink-800 border-pink-200 dark:bg-pink-500/15 dark:text-pink-300 dark:border-pink-500/30',
    yellow: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
    green: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
    red: 'bg-red-50 text-red-800 border-red-200 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/30',
    purple: 'bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30',
    slate: 'bg-surface-high text-ink-muted border-surface-border',
  };
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] text-[10.5px] font-medium border whitespace-nowrap leading-tight',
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
      <div className="fixed inset-0 bg-black/45" onClick={onClose} />
      <div
        className={cn(
          'relative w-full bg-surface-card border border-surface-border rounded-t-[14px] sm:rounded-[10px] shadow-glass max-h-[92vh] flex flex-col animate-fade-up z-10',
          maxWidth
        )}
      >
        <div className="flex items-start justify-between px-5 py-3.5 border-b border-surface-border shrink-0">
          <div>
            <h3 className="font-display font-semibold text-base text-ink tracking-tight">{title}</h3>
            {subtitle && <p className="text-xs text-ink-subtle mt-0.5">{subtitle}</p>}
          </div>
          <button
            onClick={onClose}
            aria-label="Close modal"
            className="h-7 w-7 rounded-[6px] flex items-center justify-center hover:bg-surface-high text-ink-muted"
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
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 mb-5 border-b border-surface-border">
      <div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <h1 className="font-display font-semibold text-xl sm:text-[22px] tracking-[-0.02em] text-ink leading-tight">
            {title}
          </h1>
          {badge}
        </div>
        {subtitle && <p className="text-[13px] text-ink-subtle mt-1">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-1.5 flex-wrap">{actions}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton rounded-[7px] h-6 w-full', className)} />;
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
    <div className="flex flex-col items-center justify-center text-center py-10 px-6 bg-surface-card border border-dashed border-surface-border rounded-card">
      <div className="h-10 w-10 rounded-[8px] bg-surface-low border border-surface-border text-ink-subtle flex items-center justify-center mb-3">
        {icon}
      </div>
      <h4 className="font-display font-semibold text-sm text-ink">{title}</h4>
      <p className="text-xs text-ink-subtle max-w-sm mt-1">{description}</p>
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
