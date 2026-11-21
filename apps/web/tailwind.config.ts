import type { Config } from 'tailwindcss';

// Design system neutre et adaptable : les couleurs de marque d'un commerce surchargent --brand / --accent.
// Couleurs a base de variables CSS, avec support des modificateurs d opacite (bg-ok/10) via color-mix.
const v = (n: string) => `color-mix(in srgb, var(--${n}) calc(<alpha-value> * 100%), transparent)`;
const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        paper: v('paper'),
        card: v('card'),
        ink: v('ink'),
        muted: v('muted'),
        line: v('line'),
        brand: v('brand'),
        'brand-ink': v('brand-ink'),
        accent: v('accent'),
        'accent-text': v('accent-text'),
        danger: v('danger'),
        ok: v('ok'),
        warn: v('warn'),
      },
      fontFamily: {
        display: ['var(--font-display)', 'Georgia', 'serif'],
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
      },
      borderRadius: { xl2: '1.25rem' },
      boxShadow: { card: '0 1px 0 rgba(255,255,255,.5) inset, 0 18px 40px -18px rgba(15,52,40,.45)' },
    },
  },
  plugins: [],
};
export default config;
