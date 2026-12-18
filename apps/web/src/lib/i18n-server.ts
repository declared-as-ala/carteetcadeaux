import { cookies } from 'next/headers';
import { DICTS, Lang, isLang } from './i18n';

/** Langue de la requete (cookie `cc_lang`), francais par defaut. */
export async function getLang(): Promise<Lang> {
  const v = (await cookies()).get('cc_lang')?.value;
  return isLang(v) ? v : 'fr';
}
export async function getDict() { const lang = await getLang(); return { lang, t: DICTS[lang] }; }

export const SITE_URL = (process.env.PUBLIC_BASE_URL ?? 'https://carteetcadeaux.com').replace(/\/$/, '');
