import type { Config } from 'tailwindcss';
import colors from 'tailwindcss/colors';

const config: Config = {
  darkMode: 'class',
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        'deep-navy': '#0F172A',
        'electric-blue': '#2563EB',
        cyan: {
          ...colors.cyan,
          DEFAULT: '#06B6D4',
        },
        magenta: '#EC4899',
        'golden-yellow': '#FACC15',
        'emerald-green': '#10B981',
        purple: {
          ...colors.purple,
          DEFAULT: '#8B5CF6',
        },
        danger: '#EF4444',
        'canvas-bg': '#F5F7FC',
        success: '#059669',
        warning: '#D97706',
        surface: {
          DEFAULT: 'var(--surface)',
          card: 'var(--surface-card)',
          low: 'var(--surface-low)',
          high: 'var(--surface-high)',
          border: 'var(--surface-border)',
        },
        ink: {
          DEFAULT: 'var(--ink)',
          muted: 'var(--ink-muted)',
          subtle: 'var(--ink-subtle)',
        },
      },
      fontFamily: {
        display: ['"Plus Jakarta Sans"', '"Noto Sans Devanagari"', 'system-ui', 'sans-serif'],
        sans: ['Inter', '"Noto Sans Devanagari"', 'system-ui', 'sans-serif'],
        hindi: ['"Noto Sans Devanagari"', 'sans-serif'],
        mono: ['"Red Hat Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      borderRadius: {
        sm: '8px',
        md: '12px',
        DEFAULT: '12px',
        lg: '18px',
        card: '18px',
        xl: '24px',
      },
      boxShadow: {
        card: '0 4px 20px -2px rgba(15, 23, 42, 0.06), 0 1px 3px rgba(15, 23, 42, 0.04)',
        'card-hover': '0 12px 32px -4px rgba(15, 23, 42, 0.10), 0 2px 6px rgba(15, 23, 42, 0.05)',
        glass: '0 8px 32px rgba(15, 23, 42, 0.08)',
        glow: '0 10px 28px -6px rgba(37, 99, 235, 0.42)',
      },
      keyframes: {
        'fade-up': {
          '0%': { opacity: '0', transform: 'translateY(8px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
      },
      animation: {
        'fade-up': 'fade-up 0.25s ease-out',
        shimmer: 'shimmer 1.8s infinite linear',
      },
    },
  },
  plugins: [],
};

export default config;
