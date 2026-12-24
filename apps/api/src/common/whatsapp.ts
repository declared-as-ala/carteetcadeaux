import { PrismaService } from '../prisma.service';

/** Le reglement d'un abonnement se fait HORS SITE : le commercant contacte l'equipe sur WhatsApp (numero centralise dans les coordonnees publiques). */
export const DEFAULT_WA_DISPLAY = '+216 53 506 014';
export const DEFAULT_WA_DIGITS = '21653506014';
export type Lang = 'fr' | 'en' | 'ar';

/** Numero WhatsApp commercial : parametre `contact.whatsapp` normalise, sinon valeur validee par le proprietaire. */
export async function waContact(prisma: PrismaService) {
  const s = await prisma.platformSetting.findUnique({ where: { key: 'contact.whatsapp' } });
  const raw = typeof s?.value === 'string' ? s.value.trim() : '';
  const digits = raw.replace(/\D/g, '');
  return /^[1-9]\d{7,14}$/.test(digits) ? { display: raw, digits } : { display: DEFAULT_WA_DISPLAY, digits: DEFAULT_WA_DIGITS };
}

const COUNTRY: Record<string, Record<Lang, string>> = {
  TN: { fr: 'en Tunisie', en: 'in Tunisia', ar: 'في تونس' }, FR: { fr: 'en France', en: 'in France', ar: 'في فرنسا' }, BE: { fr: 'en Belgique', en: 'in Belgium', ar: 'في بلجيكا' }, EU: { fr: 'en Europe', en: 'in Europe', ar: 'في أوروبا' },
};
/** Message prerempli ; precise la formule seulement si le pays et la duree sont connus (sinon message generique). Aucune donnee client. */
export function payMessage(lang: Lang, o: { months?: number | null; country?: string | null } = {}) {
  const months = o.months === 3 || o.months === 12 ? o.months : null;
  const where = o.country && COUNTRY[o.country] ? COUNTRY[o.country][lang] : null;
  if (months && where) {
    return {
      fr: `Bonjour, je souhaite régler mon abonnement Carte et Cadeaux pour ${months} mois ${where}. Pouvez-vous m’indiquer la marche à suivre ?`,
      en: `Hello, I would like to pay for my Carte et Cadeaux subscription for ${months} months ${where}. Could you tell me how to proceed?`,
      ar: `مرحبًا، أودّ تسديد اشتراكي في Carte et Cadeaux لمدة ${months} أشهر ${where}. هل يمكنكم إرشادي إلى الخطوات؟`,
    }[lang];
  }
  return {
    fr: 'Bonjour, je souhaite régler mon abonnement Carte et Cadeaux. Pouvez-vous m’indiquer la marche à suivre ?',
    en: 'Hello, I would like to pay for my Carte et Cadeaux subscription. Could you tell me how to proceed?',
    ar: 'مرحبًا، أودّ تسديد اشتراكي في Carte et Cadeaux. هل يمكنكم إرشادي إلى الخطوات؟',
  }[lang];
}
/** Lien standard : le message est encode UNE seule fois ; l'utilisateur appuie lui-meme sur Envoyer dans WhatsApp. */
export const waUrl = (digits: string, text: string) => `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
