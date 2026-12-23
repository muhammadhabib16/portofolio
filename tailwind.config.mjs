import typography from '@tailwindcss/typography';

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./src/**/*.{astro,html,js,jsx,md,mdx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ice: '#f7faff',
        'sky-wash': '#eaf3fd',
        'silver-wash': '#dfeaf6',
        'ink-primary': '#0b1324',
        'ink-secondary': '#334155',
        'ink-muted': '#64748b',
        cobalt: '#1d5bff',
        aqua: '#0ea5e9',
        'aqua-light': '#38bdf8',
        mint: '#14b8a6',
        'swatch-1': '#0b2a6b',
        'swatch-2': '#1d5bff',
        'swatch-3': '#4f8dff',
        'swatch-4': '#8ab8ff',
        'swatch-5': '#c8e1ff',
        'swatch-6': '#eef6ff',
      },
      fontFamily: {
        display: [
          '"EVA-Matisse-Local"',
          '"Shippori Mincho"',
          '"Hiragino Mincho ProN"',
          'Georgia',
          'serif',
        ],
        sans: [
          '"Plus Jakarta Sans"',
          '-apple-system',
          'BlinkMacSystemFont',
          'sans-serif',
        ],
        mono: [
          '"IBM Plex Mono"',
          'ui-monospace',
          'SFMono-Regular',
          'monospace',
        ],
      },
      maxWidth: {
        container: '1120px',
      },
    },
  },
  plugins: [typography],
};
