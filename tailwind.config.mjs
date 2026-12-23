import typography from '@tailwindcss/typography';

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./src/**/*.{astro,html,js,jsx,md,mdx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ice: '#f6faff',
        'sky-wash': '#e8f2fc',
        'silver-wash': '#dce8f6',
        'ink-primary': '#0b1324',
        'ink-secondary': '#334155',
        'ink-muted': '#64748b',
        cobalt: '#1d5bff',
        'cobalt-deep': '#0052cc',
        aqua: '#0ea5e9',
        'aqua-light': '#38bdf8',
        mint: '#14b8a6',
        orchid: '#a855f7',
      },
      fontFamily: {
        sans: [
          '"Plus Jakarta Sans"',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'sans-serif',
        ],
        mono: [
          '"IBM Plex Mono"',
          'ui-monospace',
          'SFMono-Regular',
          'Menlo',
          'Monaco',
          'Consolas',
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
