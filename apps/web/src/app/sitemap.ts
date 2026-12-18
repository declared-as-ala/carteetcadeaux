import type { MetadataRoute } from 'next';
import { SECTORS } from '@/lib/i18n';
import { SITE_URL } from '@/lib/i18n-server';

/** Pages publiques uniquement (jamais d'espace prive, de compte client ni d'administration). */
export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  const page = (p: string, priority: number, changeFrequency: 'weekly' | 'monthly' = 'monthly') => ({ url: `${SITE_URL}${p}`, lastModified: now, changeFrequency, priority });
  return [
    page('/', 1, 'weekly'), page('/tarifs', 0.9, 'weekly'), page('/demo', 0.8), page('/inscription', 0.8), page('/secteurs', 0.8),
    ...SECTORS.map((s) => page(`/secteurs/${s}`, 0.7)),
    page('/faq', 0.6), page('/contact', 0.6), page('/aide', 0.5), page('/confidentialite', 0.3), page('/legal/cgu', 0.3), page('/legal/mentions', 0.3),
  ];
}
