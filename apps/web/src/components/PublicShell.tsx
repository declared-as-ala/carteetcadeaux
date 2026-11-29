import Link from 'next/link';
import { ReactNode } from 'react';
import { APP_NAME } from '@/lib/brand';

/** Symbole souriant seul (charte : avatar, favicon, tampon ; 24 px minimum a l ecran). Decoratif. */
export function BrandMark({ size = 36 }: { size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/logo-mark.png" alt="" aria-hidden width={size} height={size} className="shrink-0" />;
}

/**
 * Signature complete officielle (symbole + lettrage vectorise, proportions fixes 960 x 304).
 * Charte : a privilegier en en-tete ; 140 px de large minimum a l ecran.
 */
export function BrandLogo({ width = 150, priority }: { width?: number; priority?: boolean }) {
  const w = Math.max(140, width);
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/logo.png" alt={APP_NAME} width={w} height={Math.round((w * 304) / 960)} fetchPriority={priority ? 'high' : undefined} className="h-auto shrink-0" style={{ width: w }} />;
}

/** Coque des pages publiques et client : en-tete translucide avec la signature + pied de page legal. */
export function PublicShell({ children, narrow = true, nav = true }: { children: ReactNode; narrow?: boolean; nav?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="material sticky top-0 z-20 border-b border-line/80 pt-[var(--safe-top)]">
        <div className={`mx-auto flex h-16 items-center justify-between gap-3 px-4 ${narrow ? 'max-w-2xl' : 'max-w-6xl lg:px-8'}`}>
          <Link href="/" aria-label={`${APP_NAME} — accueil`} className="flex min-h-[44px] items-center"><BrandLogo width={140} priority /></Link>
          {nav && (
            <nav aria-label="Navigation" className="flex items-center gap-1 text-sm font-bold">
              <Link href="/aide" className="flex min-h-[44px] items-center rounded-lg px-3 text-muted hover:bg-paper hover:text-ink">Aide</Link>
              <Link href="/mes-cartes" className="flex min-h-[44px] items-center rounded-lg px-3 text-brand hover:bg-brand-soft">Mes cartes</Link>
            </nav>
          )}
        </div>
      </header>
      <main id="contenu" className={`mx-auto w-full flex-1 px-4 pb-10 pt-6 ${narrow ? 'max-w-2xl' : 'max-w-6xl lg:px-8'}`}>{children}</main>
      <footer className="border-t border-line bg-white pb-[max(1rem,var(--safe-bottom))]">
        <div className={`mx-auto flex flex-wrap items-center gap-x-5 gap-y-1 px-4 py-2 text-sm text-muted ${narrow ? 'max-w-2xl' : 'max-w-6xl lg:px-8'}`}>
          <span className="mr-auto flex min-h-[44px] items-center gap-2 font-bold text-brand"><BrandMark size={24} />{APP_NAME}</span>
          <Link className="flex min-h-[44px] items-center underline-offset-4 hover:underline" href="/confidentialite">Confidentialité</Link>
          <Link className="flex min-h-[44px] items-center underline-offset-4 hover:underline" href="/aide">Aide</Link>
          <Link className="flex min-h-[44px] items-center underline-offset-4 hover:underline" href="/pro/connexion">Espace professionnel</Link>
          <Link className="flex min-h-[44px] items-center underline-offset-4 hover:underline" href="/admin/connexion">Administration</Link>
        </div>
      </footer>
    </div>
  );
}
