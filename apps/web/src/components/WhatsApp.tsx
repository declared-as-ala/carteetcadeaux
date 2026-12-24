'use client';
import { Copy, MessageCircle } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { createContext, useContext, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';

const fallback = '+216 53 506 014';
export const NumberContext = createContext(fallback);
const messages = {
  fr: 'Bonjour, je souhaite essayer Carte & Cadeaux pour mon commerce. Pouvez-vous m’aider à démarrer ?',
  en: 'Hello, I’d like to try Carte & Cadeaux for my business. Could you help me get started?',
  ar: 'مرحبًا، أودّ تجربة Carte & Cadeaux لمتجري. هل يمكنكم مساعدتي في البدء؟',
};
const labels = { fr: 'Nous contacter sur WhatsApp', en: 'Contact us on WhatsApp', ar: 'تواصل معنا عبر واتساب' };

export function WhatsAppProvider({ number, children }: { number?: string | null; children: React.ReactNode }) {
  const digits = number?.replace(/[\s().-]/g, '').replace(/^\+/, '');
  const value = digits && /^[1-9]\d{7,14}$/.test(digits) ? number! : fallback;
  return <NumberContext.Provider value={value}>{children}<WhatsApp floating /></NumberContext.Provider>;
}

export function WhatsApp({ floating = false }: { floating?: boolean }) {
  const number = useContext(NumberContext);
  const path = usePathname();
  const { lang } = useI18n();
  if (floating && !/^\/(?:$|(?:tarifs|demo|secteurs|faq|contact)(?:\/|$))/.test(path)) return null;
  return <a href={`https://wa.me/${number.replace(/\D/g, '')}?text=${encodeURIComponent(messages[lang])}`}
    target="_blank" rel="noopener noreferrer" aria-label={labels[lang]}
    className={floating ? 'fixed end-4 bottom-[calc(1rem+var(--safe-bottom))] z-20 grid h-11 w-11 place-items-center rounded-full bg-brand text-white shadow-lg' : 'btn btn-ghost'}>
    <MessageCircle aria-hidden className="h-5 w-5" />
    {!floating && <>{labels[lang]} <bdi>{number}</bdi></>}
  </a>;
}

/** Pays et duree connus => formule precisee dans le message ; sinon message generique. Aucune donnee client, aucune reference interne. */
const PAY_COUNTRY: Record<string, { fr: string; en: string; ar: string }> = {
  TN: { fr: 'en Tunisie', en: 'in Tunisia', ar: 'في تونس' }, FR: { fr: 'en France', en: 'in France', ar: 'في فرنسا' }, BE: { fr: 'en Belgique', en: 'in Belgium', ar: 'في بلجيكا' }, EU: { fr: 'en Europe', en: 'in Europe', ar: 'في أوروبا' },
};
export function payMessage(lang: 'fr' | 'en' | 'ar', o: { months?: number | null; country?: string | null } = {}) {
  const months = o.months === 3 || o.months === 12 ? o.months : null;
  const where = o.country && PAY_COUNTRY[o.country] ? PAY_COUNTRY[o.country][lang] : null;
  if (months && where) return { fr: `Bonjour, je souhaite régler mon abonnement Carte et Cadeaux pour ${months} mois ${where}. Pouvez-vous m’indiquer la marche à suivre ?`, en: `Hello, I would like to pay for my Carte et Cadeaux subscription for ${months} months ${where}. Could you tell me how to proceed?`, ar: `مرحبًا، أودّ تسديد اشتراكي في Carte et Cadeaux لمدة ${months} أشهر ${where}. هل يمكنكم إرشادي إلى الخطوات؟` }[lang];
  return { fr: 'Bonjour, je souhaite régler mon abonnement Carte et Cadeaux. Pouvez-vous m’indiquer la marche à suivre ?', en: 'Hello, I would like to pay for my Carte et Cadeaux subscription. Could you tell me how to proceed?', ar: 'مرحبًا، أودّ تسديد اشتراكي في Carte et Cadeaux. هل يمكنكم إرشادي إلى الخطوات؟' }[lang];
}
const PAY_TXT = {
  fr: { btn: 'Contacter l’équipe sur WhatsApp', copy: 'Copier le numéro', copied: 'Numéro copié' },
  en: { btn: 'Contact the team on WhatsApp', copy: 'Copy the number', copied: 'Number copied' },
  ar: { btn: 'التواصل مع الفريق عبر واتساب', copy: 'نسخ الرقم', copied: 'تم نسخ الرقم' },
};
/** Bouton de REGLEMENT : ouvre WhatsApp au clic uniquement (aucun paiement sur le site, aucune donnee enregistree) + numero copiable. */
export function PayWhatsApp({ months, country, className }: { months?: number | null; country?: string | null; className?: string }) {
  const number = useContext(NumberContext);
  const { lang } = useI18n();
  const t = PAY_TXT[lang];
  const [ok, setOk] = useState(false);
  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-3">
        <a data-testid="pay-whatsapp" href={`https://wa.me/${number.replace(/\D/g, '')}?text=${encodeURIComponent(payMessage(lang, { months, country }))}`} target="_blank" rel="noopener noreferrer" className="btn btn-primary btn-lg"><MessageCircle aria-hidden className="h-5 w-5" />{t.btn}</a>
        <span className="flex items-center gap-2"><bdi className="ltr-keep whitespace-nowrap text-lg font-bold text-ink select-all" data-testid="pay-number">{number}</bdi>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => { navigator.clipboard?.writeText(number).then(() => { setOk(true); setTimeout(() => setOk(false), 1500); }).catch(() => undefined); }}><Copy aria-hidden className="h-4 w-4" />{ok ? t.copied : t.copy}</button></span>
      </div>
    </div>
  );
}
