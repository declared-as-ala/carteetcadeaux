'use client';
import { useRouter } from 'next/navigation';
import { createContext, ReactNode, useCallback, useContext, useState } from 'react';
import { DICTS, Dict, Lang, dirOf } from './i18n';

const Ctx = createContext<{ lang: Lang; t: Dict; setLang: (l: Lang) => void }>({ lang: 'fr', t: DICTS.fr, setLang: () => undefined });

/** Fournit la langue a l'interface ; un changement met a jour le cookie, <html lang/dir> et le rendu serveur. */
export function LangProvider({ initial, children }: { initial: Lang; children: ReactNode }) {
  const router = useRouter();
  const [lang, set] = useState<Lang>(initial);
  const setLang = useCallback((l: Lang) => {
    document.cookie = `cc_lang=${l}; path=/; max-age=31536000; samesite=lax`;
    document.documentElement.lang = l; document.documentElement.dir = dirOf(l);
    set(l); router.refresh();
  }, [router]);
  return <Ctx.Provider value={{ lang, t: DICTS[lang], setLang }}>{children}</Ctx.Provider>;
}
export const useI18n = () => useContext(Ctx);
