import Link from 'next/link';
import { ReactNode } from 'react';

export function BrandMark({ size = 36 }: { size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/logo-mark.png" alt="" aria-hidden width={size} height={size} className="shrink-0" />;
}

/** Coque des pages publiques et client : en-tete sobre + pied de page legal. `narrow` : colonne de lecture. */
export function PublicShell({ children, narrow = true, nav = true }: { children: ReactNode; narrow?: boolean; nav?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b border-line bg-card/90 pt-[var(--safe-top)] backdrop-blur">
        <div className={`mx-auto flex h-14 items-center justify-between gap-3 px-4 ${narrow ? 'max-w-2xl' : 'max-w-6xl lg:px-8'}`}>
          
          <Link href="/" className="flex min-h-[44px] items-center gap-2.5 font-display text-[17px] font-bold"><BrandMark size={40} /><span>Carte Fidélité</span></Link>
          {nav && (
            <nav aria-label="Navigation" className="flex items-center gap-1 text-sm font-semibold">
              <Link href="/aide" className="flex min-h-[44px] items-center rounded-lg px-3 text-muted hover:bg-paper hover:text-ink">Aide</Link>
              <Link href="/mes-cartes" className="flex min-h-[44px] items-center rounded-lg px-3 text-brand hover:bg-brand-soft">Mes cartes</Link>
            </nav>
          )}
        </div>
      </header>
      <main id="contenu" className={`mx-auto w-full flex-1 px-4 pb-10 pt-6 ${narrow ? 'max-w-2xl' : 'max-w-6xl lg:px-8'}`}>{children}</main>
      <footer className="border-t border-line bg-card pb-[max(1rem,var(--safe-bottom))]">
        <div className={`mx-auto flex flex-wrap items-center gap-x-5 gap-y-1 px-4 py-2 text-sm text-muted ${narrow ? 'max-w-2xl' : 'max-w-6xl lg:px-8'}`}>
          <Link className="flex min-h-[44px] items-center underline-offset-4 hover:underline" href="/confidentialite">Confidentialité</Link>
          <Link className="flex min-h-[44px] items-center underline-offset-4 hover:underline" href="/aide">Aide</Link>
          <Link className="flex min-h-[44px] items-center underline-offset-4 hover:underline" href="/pro/connexion">Espace professionnel</Link>
          <Link className="flex min-h-[44px] items-center underline-offset-4 hover:underline" href="/admin/connexion">Administration</Link>
        </div>
      </footer>
    </div>
  );
}
