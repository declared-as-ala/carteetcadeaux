'use client';
import { LogOut, MoreHorizontal } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ReactNode, useState } from 'react';
import { BrandLogo, BrandMark } from './PublicShell';
import { Dialog, LiveIndicator, cx } from './ui';

export interface NavItem { href: string; label: string; short?: string; icon: ReactNode; primary?: boolean }

/**
 * Coque commune Pro et Admin (charte Carte et Cadeaux).
 * - >= lg : barre laterale claire : signature de la marque, encart « contexte » (commerce + espace), navigation,
 *           puis etat temps reel et deconnexion SEPARES (ui-ux-pro-max : destructive-nav-separation).
 * - < lg  : en-tete translucide (symbole + commerce) et barre basse dans la zone du pouce (<= 5 entrees + « Plus »).
 */
export function AppShell({ brand, sub, logo, badge, nav, onLogout, accent, children }: {
  brand: string; sub: string; logo?: string; badge?: ReactNode; nav: NavItem[]; onLogout: () => void; accent?: string; children: ReactNode;
}) {
  const path = usePathname();
  const [more, setMore] = useState(false);
  const primary = nav.filter((n) => n.primary !== false).slice(0, nav.length > 5 ? 4 : 5);
  const secondary = nav.filter((n) => !primary.includes(n));
  const active = (h: string) => path === h || path.startsWith(h + '/');
  const initial = brand.trim().slice(0, 1).toUpperCase();
  const avatar = (sz: 'sm' | 'md') => logo
    ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={logo} alt="" aria-hidden width={sz === 'md' ? 40 : 32} height={sz === 'md' ? 40 : 32} className={cx('shrink-0 rounded-xl bg-white object-contain', sz === 'md' ? 'h-10 w-10' : 'h-8 w-8')} />
    : <span aria-hidden className={cx('grid shrink-0 place-items-center rounded-xl font-bold text-white', sz === 'md' ? 'h-10 w-10 text-lg' : 'h-8 w-8 text-sm')} style={{ background: accent ?? 'var(--brand)' }}>{initial}</span>;

  return (
    <div className="min-h-dvh bg-paper lg:pl-[17rem]">
      {/* Barre laterale bureau */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[17rem] flex-col border-r border-line bg-white lg:flex" aria-label="Navigation principale">
        <div className="px-5 pb-4 pt-6"><BrandLogo width={150} /></div>
        <div className="mx-4 flex items-center gap-3 rounded-2xl bg-paper p-3 ring-1 ring-inset ring-line">
          {avatar('md')}
          <div className="min-w-0">
            <p className="truncate text-[15px] font-bold leading-tight text-ink">{brand}</p>
            <p className="truncate text-xs font-semibold text-muted">{sub}</p>
          </div>
        </div>
        <nav className="mt-4 flex-1 space-y-1 overflow-y-auto px-3">
          {nav.map((n) => (
            <Link key={n.href} href={n.href} aria-current={active(n.href) ? 'page' : undefined}
                  className={cx('relative flex min-h-[44px] items-center gap-3 rounded-xl px-3 text-[15px] font-semibold transition-colors',
                    active(n.href) ? 'bg-brand-soft text-brand' : 'text-muted hover:bg-paper hover:text-ink')}>
              {active(n.href) && <span aria-hidden className="absolute -left-3 top-2 bottom-2 w-1 rounded-r-full bg-accent" />}
              <span aria-hidden className="shrink-0">{n.icon}</span>{n.label}
            </Link>
          ))}
        </nav>
        <div className="border-t border-line p-3">
          <div className="mb-2 flex items-center justify-between gap-2 px-2"><LiveIndicator />{badge}</div>
          <button onClick={onLogout} className="flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 text-sm font-semibold text-muted transition-colors hover:bg-danger-soft hover:text-danger">
            <LogOut aria-hidden className="h-[18px] w-[18px]" />Se déconnecter
          </button>
        </div>
      </aside>

      {/* En-tete mobile (matiere translucide) */}
      <header className="material sticky top-0 z-20 border-b border-line/80 pt-[var(--safe-top)] lg:hidden">
        <div className="mx-auto flex h-14 max-w-3xl items-center gap-3 px-4">
          {avatar('sm')}
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-bold leading-tight text-ink">{brand}</p>
            <p className="truncate text-xs font-semibold text-muted">{sub}</p>
          </div>
          <LiveIndicator />
          {badge}
          <BrandMark size={28} />
        </div>
      </header>

      <main id="contenu" className="mx-auto w-full max-w-6xl px-4 pb-[calc(88px+var(--safe-bottom))] pt-5 lg:px-10 lg:pb-12 lg:pt-9">{children}</main>

      {/* Navigation basse mobile : zone du pouce */}
      <nav aria-label="Navigation principale" className="material material-bottom fixed inset-x-0 bottom-0 z-20 pb-[var(--safe-bottom)] lg:hidden">
        <ul className="mx-auto flex max-w-3xl">
          {primary.map((n) => (
            <li key={n.href} className="flex-1">
              <Link href={n.href} aria-current={active(n.href) ? 'page' : undefined}
                    className={cx('flex min-h-[60px] flex-col items-center justify-center gap-1 px-1 text-[11px] font-bold', active(n.href) ? 'text-brand' : 'text-muted')}>
                <span aria-hidden className={cx('grid h-7 w-12 place-items-center rounded-full transition-colors', active(n.href) && 'bg-brand-soft')}>{n.icon}</span>
                {n.short ?? n.label}
              </Link>
            </li>
          ))}
          <li className="flex-1">
            <button onClick={() => setMore(true)} aria-haspopup="dialog" className="flex min-h-[60px] w-full flex-col items-center justify-center gap-1 px-1 text-[11px] font-bold text-muted">
              <span aria-hidden className="grid h-7 w-12 place-items-center"><MoreHorizontal className="h-5 w-5" /></span>Plus
            </button>
          </li>
        </ul>
      </nav>

      <Dialog open={more} onClose={() => setMore(false)} title="Menu"
              footer={<button className="btn btn-ghost !text-danger" onClick={() => { setMore(false); onLogout(); }}><LogOut aria-hidden className="h-4 w-4" />Se déconnecter</button>}>
        <ul className="grid gap-1">
          {[...secondary, ...primary].map((n) => (
            <li key={n.href}>
              <Link href={n.href} onClick={() => setMore(false)} aria-current={active(n.href) ? 'page' : undefined}
                    className={cx('flex min-h-[48px] items-center gap-3 rounded-xl px-3 text-[15px] font-semibold', active(n.href) ? 'bg-brand-soft text-brand' : 'hover:bg-paper')}>
                <span aria-hidden>{n.icon}</span>{n.label}
              </Link>
            </li>
          ))}
        </ul>
      </Dialog>
    </div>
  );
}
