import type { Metadata, Viewport } from 'next';
import { Noto_Sans, Noto_Sans_Arabic } from 'next/font/google';
import { LangProvider } from '@/lib/i18n-client';
import { dirOf } from '@/lib/i18n';
import { SITE_URL, getLang } from '@/lib/i18n-server';
import { WhatsAppProvider } from '@/components/WhatsApp';
import { publicGet, type PublicSite } from '@/lib/server-api';
import './globals.css';

// Charte : Noto Sans pour les ecrans ; Noto Sans Arabic pour l'interface en arabe (meme famille, RTL).
const sans = Noto_Sans({ subsets: ['latin'], variable: '--font-sans', display: 'swap', weight: ['400', '500', '600', '700', '800'] });
const arabic = Noto_Sans_Arabic({ subsets: ['arabic'], variable: '--font-arabic', display: 'swap', weight: ['400', '600', '700', '800'] });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: 'Carte et Cadeaux — la carte de fidélité digitale des commerces', template: '%s · Carte et Cadeaux' },
  description: 'Carte de fidélité digitale par QR code pour cafés, restaurants, boulangeries, salons et commerces de proximité. Sans application, prête en quelques minutes.',
  manifest: '/manifest.webmanifest',
  applicationName: 'Carte et Cadeaux',
  appleWebApp: { capable: true, title: 'Carte et Cadeaux', statusBarStyle: 'default' },
  icons: { icon: [{ url: '/favicon.png', sizes: '64x64', type: 'image/png' }], apple: '/apple-touch-icon.png' },
  openGraph: { type: 'website', siteName: 'Carte et Cadeaux', locale: 'fr_FR' },
  twitter: { card: 'summary_large_image' },
  robots: { index: true, follow: true },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#0b5743' };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [lang, site] = await Promise.all([getLang(), publicGet<PublicSite>("/v1/public/site", 60)]);
  return (
    <html lang={lang} dir={dirOf(lang)} className={`${sans.variable} ${arabic.variable}`}>
      <body className="font-sans antialiased">
        <a href="#contenu" className="skip-link">{lang === 'en' ? 'Skip to content' : lang === 'ar' ? 'انتقل إلى المحتوى' : 'Aller au contenu'}</a>
        <LangProvider initial={lang}><WhatsAppProvider number={site?.contact.whatsapp}>{children}</WhatsAppProvider></LangProvider>
      </body>
    </html>
  );
}
