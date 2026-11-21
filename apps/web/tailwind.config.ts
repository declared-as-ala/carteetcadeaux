import type { Config } from 'tailwindcss';

// Design system : les couleurs sont des variables CSS (theme commerce surchargeable via --brand / --accent),
// avec support des modificateurs d opacite (bg-ok/10) grace a color-mix.
const v = (n: string) => `color-mix(in srgb, var(--${n}) calc(<alpha-value> * 100%), transparent)`;
const names = ['paper', 'card', 'ink', 'muted', 'gray', 'line', 'navy', 'brand', 'brand-ink', 'brand-soft', 'accent', 'accent-soft', 'accent-text', 'danger', 'danger-soft', 'ok', 'ok-soft', 'warn', 'warn-soft'];

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: Object.fromEntries(names.map((n) => [n, v(n)])),
      fontFamily: {
        display: ['var(--font-display)', 'system-ui', 'sans-serif'],
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
      },
      borderRadius: { xl2: '1.25rem' },
      boxShadow: { card: 'var(--shadow)', lift: 'var(--shadow-lg)' },
    },
  },
  plugins: [],
};
export default config;
