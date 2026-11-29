import type { Metadata, Viewport } from 'next';
import { Noto_Sans } from 'next/font/google';
import './globals.css';

// Charte : Noto Sans pour les ecrans (titres Bold 32 px, corps Regular 16 px, boutons Bold 16 px, libelles Bold 12 px).
const sans = Noto_Sans({ subsets: ['latin'], variable: '--font-sans', display: 'swap', weight: ['400', '500', '600', '700', '800'] });

export const metadata: Metadata = {
  title: { default: 'Carte et Cadeaux', template: '%s · Carte et Cadeaux' },
  description: 'Votre carte de fidélité dans le navigateur, chez vos commerces de proximité.',
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'Carte et Cadeaux', statusBarStyle: 'default' },
  icons: { icon: [{ url: '/favicon.png', sizes: '64x64', type: 'image/png' }], apple: '/apple-touch-icon.png' },
  robots: { index: true, follow: true },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#0b5743' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" className={sans.variable}>
      <body className="font-sans antialiased">
        <a href="#contenu" className="skip-link">Aller au contenu</a>
        {children}
      </body>
    </html>
  );
}
