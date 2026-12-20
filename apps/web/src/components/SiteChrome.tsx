'use client';
import { Globe, Menu, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { LANGS, LANG_LABEL } from '@/lib/i18n';
import { useI18n } from '@/lib/i18n-client';
import { APP_NAME } from '@/lib/brand';
import { cx } from './ui';

export function Logo({ width = 150, priority }: { width?: number; priority?: boolean }) {
  const w = Math.max(140, width);
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/logo.png" alt={APP_NAME} width={w} height={Math.round((w * 304) / 960)} fetchPriority={priority ? 'high' : undefined} className="h-auto shrink-0" style={{ width: w }} />;
}

export function LangSwitch({ compact }: { compact?: boolean }) {
  const { lang, setLang, t } = useI18n();
  return (
    <label className="relative inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-2 text-sm font-bold text-muted hover:bg-paper">
      <Globe aria-hidden className="h-4 w-4" />
      <span className="sr-only">{t.nav.language}</span>
      <select value={lang} onChange={(e) => setLang(e.target.value as typeof lang)} className="min-h-[44px] cursor-pointer appearance-none bg-transparent pe-1 font-bold text-ink outline-none" aria-label={t.nav.language}>
        {LANGS.map((l) => <option key={l} value={l}>{compact ? l.toUpperCase() : LANG_LABEL[l]}</option>)}
      </select>
    </label>
  );
}

/** En-tete du site public : navigation, langue, connexion, essai. Menu plein ecran sur mobile. */
export function SiteHeader({ minimal, clientFlow }: { minimal?: boolean; clientFlow?: boolean }) {
  const { t } = useI18n();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => { setOpen(false); trigger.current?.focus(); };
  useEffect(() => { setOpen(false); }, [path]);
  useEffect(() => { document.body.style.overflow = open ? 'hidden' : ''; return () => { document.body.style.overflow = ''; }; }, [open]);
  const links: [string, string][] = [['/#fonctionnalites', t.nav.features], ['/tarifs', t.nav.pricing], ['/demo', t.nav.demo], ['/secteurs', t.nav.sectors], ['/faq', t.nav.faq], ['/contact', t.nav.contact]];
  return (
    <header onKeyDown={(e) => { if (open && e.key === "Escape") close(); }} className="material sticky top-0 z-30 border-b border-line/80 pt-[var(--safe-top)]">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 lg:px-8">
        <Link href="/" aria-label={`${APP_NAME} — ${t.nav.home}`} className="flex min-h-[44px] items-center"><Logo width={146} priority /></Link>
        {!minimal && (
          <nav aria-label="Navigation principale" className="hidden items-center gap-0.5 text-[15px] font-bold lg:flex">
            {links.map(([h, l]) => <Link key={h} href={h} aria-current={path === h ? 'page' : undefined} className={cx('flex min-h-[44px] items-center rounded-lg px-3 hover:bg-paper', path === h ? 'text-brand' : 'text-muted hover:text-ink')}>{l}</Link>)}
          </nav>
        )}
        <div className="flex items-center gap-1">
          <span className="hidden lg:inline-flex"><LangSwitch compact /></span>
          <Link href="/connexion" className="hidden min-h-[44px] items-center rounded-lg px-3 text-[15px] font-bold text-brand hover:bg-brand-soft lg:inline-flex">{t.nav.myCards}</Link>
          {!clientFlow && <Link href="/pro/connexion" className="hidden min-h-[44px] items-center whitespace-nowrap rounded-lg px-3 text-[15px] font-bold text-ink hover:bg-paper lg:inline-flex">{t.nav.pro}</Link>}
          {!minimal && !clientFlow && <Link href="/inscription" className="cta-pill !hidden whitespace-nowrap lg:!inline-flex"><span>{t.nav.start}</span><svg aria-hidden viewBox="0 0 16 16" className="h-3.5 w-3.5 rtl:rotate-180"><path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg></Link>}
          {!minimal && (
            <button ref={trigger} type="button" className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-ink hover:bg-paper lg:hidden" aria-expanded={open} aria-controls="menu-mobile" onClick={() => setOpen((o) => !o)}>
              {open ? <X aria-hidden className="h-6 w-6" /> : <Menu aria-hidden className="h-6 w-6" />}<span className="sr-only">{t.nav.menu}</span>
            </button>
          )}
        </div>
      </div>
      {open && (
        <div id="menu-mobile" className="absolute inset-x-0 top-full h-[calc(100dvh-4rem-var(--safe-top))] z-30 overflow-y-auto bg-white px-4 pb-10 pt-4 lg:hidden">
          <nav aria-label="Menu" className="grid gap-1 text-lg font-bold">
            {links.map(([h, l]) => <Link key={h} href={h} onClick={close} className="flex min-h-[52px] items-center rounded-xl px-3 hover:bg-paper">{l}</Link>)}
            <Link href="/connexion" onClick={close} className="flex min-h-[52px] items-center rounded-xl px-3 text-brand hover:bg-brand-soft">{t.nav.myCards}</Link>
            <Link href="/pro/connexion" onClick={close} className="flex min-h-[52px] items-center rounded-xl px-3 text-brand hover:bg-brand-soft">{t.nav.pro}</Link>
          </nav>
          <div className="mt-6 grid gap-3">{!clientFlow && <Link href="/inscription" onClick={close} className="cta-pill cta-pill-lg justify-center">{t.nav.start}</Link>}<LangSwitch /></div>
        </div>
      )}
    </header>
  );
}

export function SiteFooter() {
  const { t } = useI18n();
  const col = (title: string, items: [string, string][]) => (
    <div><p className="text-sm font-extrabold uppercase tracking-[.08em] text-white/60">{title}</p>
      <ul className="mt-3 space-y-1">{items.map(([h, l]) => <li key={h}><Link href={h} className="inline-flex min-h-[44px] items-center text-white/85 hover:text-white hover:underline">{l}</Link></li>)}</ul></div>
  );
  return (
    <footer className="bg-navy pb-[max(1.5rem,var(--safe-bottom))] text-white">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 sm:grid-cols-2 lg:grid-cols-4 lg:px-8">
        <div>
          <span className="inline-flex rounded-2xl bg-white p-2"><Logo width={150} /></span>
          <p className="mt-4 max-w-xs text-sm leading-relaxed text-white/75">{t.footer.tagline}</p>
        </div>
        {col(t.footer.product, [['/#fonctionnalites', t.nav.features], ['/tarifs', t.nav.pricing], ['/demo', t.nav.demo], ['/secteurs', t.nav.sectors]])}
        {col(t.footer.company, [['/contact', t.nav.contact], ['/faq', t.nav.faq], ['/aide', t.nav.help], ['/pro/connexion', t.nav.pro]])}
        {col(t.footer.legal, [['/legal/cgu', t.footer.cgu], ['/confidentialite', t.footer.privacy], ['/legal/mentions', t.footer.mentions], ['/admin/connexion', t.footer.admin]])}
      </div>
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 border-t border-white/10 px-4 pt-5 text-sm text-white/60 lg:px-8">
        <span>© {new Date().getFullYear()} {APP_NAME}. {t.footer.rights}</span>
        <span className="[&_select]:text-white [&_label]:text-white/80 [&_option]:text-ink"><LangSwitch /></span>
      </div>
    </footer>
  );
}

/** Coque des pages publiques et client (compatibilite : meme API que l'ancien PublicShell). */
export function SiteShell({ children, narrow, minimal, clientFlow }: { children: React.ReactNode; narrow?: boolean; minimal?: boolean; clientFlow?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col bg-paper">
      <SiteHeader minimal={minimal} clientFlow={clientFlow} />
      <main id="contenu" className={cx('mx-auto w-full flex-1 px-4 pb-12 pt-6', narrow ? 'max-w-2xl' : 'max-w-6xl lg:px-8')}>{children}</main>
      <SiteFooter />
    </div>
  );
}
