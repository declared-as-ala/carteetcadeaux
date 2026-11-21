import type { Metadata, Viewport } from 'next';
import { Figtree, Manrope } from 'next/font/google';
import './globals.css';

const display = Manrope({ subsets: ['latin'], variable: '--font-display', display: 'swap', weight: ['600', '700', '800'] });
const sans = Figtree({ subsets: ['latin'], variable: '--font-sans', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'Carte Fidélité', template: '%s · Carte Fidélité' },
  description: 'Votre carte de fidélité dans le navigateur, chez vos commerces de proximité.',
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'Fidélité', statusBarStyle: 'default' },
  icons: { icon: [{ url: '/favicon.png', sizes: '32x32', type: 'image/png' }], apple: '/apple-touch-icon.png' },
  robots: { index: true, follow: true },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#0b2545' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" className={`${display.variable} ${sans.variable}`}>
      <body className="font-sans antialiased">
        <a href="#contenu" className="skip-link">Aller au contenu</a>
        {children}
      </body>
    </html>
  );
}
