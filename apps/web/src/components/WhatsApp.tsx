'use client';
import { MessageCircle } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { createContext, useContext } from 'react';
import { useI18n } from '@/lib/i18n-client';

const fallback = '+216 53 506 014';
const NumberContext = createContext(fallback);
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
