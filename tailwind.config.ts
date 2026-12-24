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
        'deep-navy': '#18181B',
        'electric-blue': '#1D4ED8',
        cyan: {
          ...colors.cyan,
          DEFAULT: '#0284C7',
        },
        magenta: '#BE185D',
        'golden-yellow': '#CA8A04',
        'emerald-green': '#047857',
        purple: {
          ...colors.purple,
          DEFAULT: '#4F46E5',
        },
        danger: '#DC2626',
        'canvas-bg': '#F4F3EF',
        success: '#047857',
        warning: '#B45309',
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
        display: ['"IBM Plex Sans"', '"Noto Sans Devanagari"', 'system-ui', 'sans-serif'],
        sans: ['"IBM Plex Sans"', '"Noto Sans Devanagari"', 'system-ui', 'sans-serif'],
        hindi: ['"Noto Sans Devanagari"', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      borderRadius: {
        sm: '4px',
        md: '6px',
        DEFAULT: '6px',
        lg: '8px',
        card: '10px',
        xl: '9px',
        '2xl': '10px',
      },
      boxShadow: {
        card: '0 1px 2px rgba(24, 24, 27, 0.04)',
        'card-hover': '0 2px 6px rgba(24, 24, 27, 0.07)',
        glass: '0 8px 28px -6px rgba(24, 24, 27, 0.16), 0 1px 3px rgba(24, 24, 27, 0.06)',
        glow: '0 1px 3px rgba(24, 24, 27, 0.12)',
      },
      keyframes: {
        'fade-up': {
          '0%': { opacity: '0', transform: 'translateY(4px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
      },
      animation: {
        'fade-up': 'fade-up 0.18s ease-out',
        shimmer: 'shimmer 1.8s infinite linear',
      },
    },
  },
  plugins: [],
};

export default config;
