/** Lecture cote serveur (rendu des pages publiques) des routes publiques de l'API. Jamais de donnee privee. */
const API_URL = (process.env.API_URL ?? 'http://localhost:4000').replace(/\/$/, '');

export async function publicGet<T>(path: string, revalidate = 300): Promise<T | null> {
  try {
    const r = await fetch(`${API_URL}${path}`, revalidate === 0 ? { cache: "no-store" } : { next: { revalidate } });
    return r.ok ? ((await r.json()) as T) : null;
  } catch { return null; }
}

export interface PublicPlan { id: string; code: string; name: string; description: string | null; interval: 'MONTHLY' | 'YEARLY'; periodMonths: number; priceCents: number; currency: 'EUR' | 'TND'; trialDays: number; features: string[]; promoLabel: string | null }
export interface PublicSite { legal: { cgu: string | null; privacy: string | null; mentions: string | null }; contact: { email: string | null; phone: string | null; whatsapp?: string | null; address: string | null }; trialDays: number | null }

/** Montant en unite mineure (centimes EUR, millimes TND) formate dans la devise de l'offre, sans conversion. */
export function formatMoney(cents: number, currency: 'EUR' | 'TND', lang = 'fr') {
  const loc = lang === 'ar' ? 'ar-TN' : lang === 'en' ? 'en-GB' : currency === 'TND' ? 'fr-TN' : 'fr-FR';
  return new Intl.NumberFormat(loc, { style: 'currency', currency, minimumFractionDigits: currency === 'TND' ? 3 : 2 }).format(cents / (currency === 'TND' ? 1000 : 100));
}
