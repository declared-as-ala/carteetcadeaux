import Link from 'next/link';
import { ReactNode } from 'react';
import { APP_NAME } from '@/lib/brand';
import { SiteShell } from './SiteChrome';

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

/** Coque des pages publiques et client : en-tete du site (langue, navigation) et pied de page. */
export function PublicShell({ children, narrow = true, nav = true, clientFlow }: { children: ReactNode; narrow?: boolean; nav?: boolean; clientFlow?: boolean }) {
  return <SiteShell narrow={narrow} minimal={!nav} clientFlow={clientFlow}>{children}</SiteShell>;
}
