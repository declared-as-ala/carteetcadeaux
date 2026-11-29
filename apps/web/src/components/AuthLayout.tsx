import { Gift, ScanLine, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { ReactNode } from 'react';
import { APP_NAME } from '@/lib/brand';
import { BrandLogo, BrandMark } from './PublicShell';

type Space = 'client' | 'pro' | 'admin';
const ASIDE: Record<Space, { label: string; title: string; text: string; icon: ReactNode }> = {
  client: { label: 'Ma carte de fidélité', title: 'Encore deux visites !', text: 'Votre prochain café vous attend.', icon: <Gift className="h-5 w-5" /> },
  pro: { label: 'Au comptoir', title: 'Un scan, une visite.', text: 'Validez les achats et les cadeaux en quelques secondes.', icon: <ScanLine className="h-5 w-5" /> },
  admin: { label: 'Administration', title: 'Vos commerces, en un coup d’œil.', text: 'Créez, activez et suivez chaque programme de fidélité.', icon: <ShieldCheck className="h-5 w-5" /> },
};

/**
 * Mise en page des ecrans d authentification (charte p. 5 : bloc creme, libelle en capitales, titre Bold, bouton vert).
 * Mobile : formulaire seul (contenu prioritaire). Bureau : panneau de marque a gauche, formulaire a droite.
 */
export function AuthLayout({ space, children }: { space: Space; children: ReactNode }) {
  const a = ASIDE[space];
  return (
    <div className="grid min-h-dvh bg-white lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <aside className="relative hidden overflow-hidden bg-paper lg:flex lg:flex-col lg:justify-between lg:p-12" aria-hidden>
        <Link href="/" tabIndex={-1}><BrandLogo width={200} /></Link>
        <div className="max-w-md">
          <div className="rounded-[22px] border border-line bg-white p-7 shadow-card">
            <p className="text-xs font-bold uppercase tracking-[.06em] text-brand">{a.label}</p>
            <p className="mt-3 text-[2rem] font-bold leading-tight text-brand">{a.title}</p>
            <p className="mt-2 text-base text-ink">{a.text}</p>
            <div className="mt-5 grid grid-cols-5 gap-2.5" style={{ maxWidth: 260 }}>
              {Array.from({ length: 10 }, (_, i) => i < 8
                ? <span key={i} className="stamp-mark h-10 w-10" />
                : <span key={i} className={`grid h-10 w-10 place-items-center rounded-full border-2 ${i === 9 ? 'border-accent text-accent' : 'border-brand/70'}`}>{i === 9 && <Gift className="h-4 w-4" />}</span>)}
            </div>
          </div>
          <p className="mt-6 flex items-center gap-2 text-sm font-semibold text-muted"><span className="grid h-8 w-8 place-items-center rounded-full bg-white text-brand ring-1 ring-line">{a.icon}</span>{APP_NAME} · fidélité de proximité</p>
        </div>
        <div className="pointer-events-none absolute -bottom-16 -right-16 opacity-[.07]"><BrandMark size={320} /></div>
      </aside>
      <main id="contenu" className="flex min-w-0 flex-col">
        <header className="flex h-16 items-center justify-between px-5 pt-[var(--safe-top)] lg:hidden">
          <Link href="/" aria-label={`${APP_NAME} — accueil`} className="flex min-h-[44px] items-center"><BrandLogo width={140} priority /></Link>
        </header>
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-5 pb-10 pt-4 lg:py-16">{children}</div>
        <footer className="flex flex-wrap justify-center gap-x-5 px-5 pb-[max(1rem,var(--safe-bottom))] text-sm text-muted">
          <Link className="flex min-h-[44px] items-center underline-offset-4 hover:underline" href="/confidentialite">Confidentialité</Link>
          <Link className="flex min-h-[44px] items-center underline-offset-4 hover:underline" href="/aide">Aide</Link>
        </footer>
      </main>
    </div>
  );
}
