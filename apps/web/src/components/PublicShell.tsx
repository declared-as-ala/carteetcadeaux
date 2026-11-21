import Link from 'next/link';
import { ReactNode } from 'react';

export function BrandMark({ size = 36 }: { size?: number }) {
  return (
    <span aria-hidden className="grid shrink-0 place-items-center rounded-[10px] bg-navy" style={{ width: size, height: size }}>
      <svg viewBox="0 0 24 24" width={size * 0.62} height={size * 0.62} fill="none"><circle cx="12" cy="12" r="8" stroke="#06b6d4" strokeWidth="2.4" /><circle cx="12" cy="12" r="3.2" fill="#2563eb" /></svg>
    </span>
  );
}

/** Coque des pages publiques et client : en-tete sobre + pied de page legal. `narrow` : colonne de lecture. */
export function PublicShell({ children, narrow = true, nav = true }: { children: ReactNode; narrow?: boolean; nav?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b border-line bg-card/90 pt-[var(--safe-top)] backdrop-blur">
        <div className={`mx-auto flex h-14 items-center justify-between gap-3 px-4 ${narrow ? 'max-w-2xl' : 'max-w-6xl lg:px-8'}`}>
          {/* Nom d attente : Art Vision n a pas encore arrete son nom commercial. */}
          <Link href="/" className="flex min-h-[44px] items-center gap-2.5 font-display text-[17px] font-bold"><BrandMark />Art Vision</Link>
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
