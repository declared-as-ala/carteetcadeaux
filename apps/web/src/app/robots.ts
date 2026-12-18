import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/i18n-server';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/admin', '/pro', '/api', '/mes-cartes', '/compte', '/messages', '/connexion', '/reinitialiser', '/mot-de-passe-oublie', '/verifier-email', '/desinscription'] }],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
