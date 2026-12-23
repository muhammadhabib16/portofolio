import typography from '@tailwindcss/typography';

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./src/**/*.{astro,html,js,jsx,md,mdx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: '#f5f7ff',
        ice: '#eef2ff',
        'sky-wash': '#e0e7ff',
        'silver-wash': '#c7d2fe',
        'indigo-brand': '#2b2da8',
        'indigo-deep': '#1c1e7a',
        'indigo-bright': '#4346d9',
        cobalt: '#2b2da8',
        'cobalt-deep': '#181a6b',
        'ink-primary': '#0c1033',
        'ink-secondary': '#2b3363',
        'ink-muted': '#5b6494',
        aqua: '#0ea5e9',
        'aqua-light': '#28c4ff',
        'signal-yellow': '#facc15',
        'signal-green': '#22c55e',
        mint: '#14b8a6',
        'swatch-1': '#181a6b',
        'swatch-2': '#2b2da8',
        'swatch-3': '#4346d9',
        'swatch-4': '#28c4ff',
        'swatch-5': '#22c55e',
        'swatch-6': '#facc15',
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
