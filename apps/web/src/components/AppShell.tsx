'use client';
import { LogOut, MoreHorizontal } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ReactNode, useState } from 'react';
import { Dialog, LiveIndicator, cx } from './ui';

export interface NavItem { href: string; label: string; short?: string; icon: ReactNode; primary?: boolean }

/**
 * Coque commune Pro et Admin.
 * - >= lg : barre laterale marine fixe (navigation complete, identite en haut, deconnexion en bas)
 * - < lg  : en-tete compact + barre de navigation basse (zone du pouce) ; les entrees secondaires dans « Plus »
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

  return (
    <div className="min-h-dvh lg:pl-64">
      {/* Sidebar bureau */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col bg-navy text-white lg:flex" aria-label="Navigation principale">
        <div className="flex items-center gap-3 px-5 pb-5 pt-6">
          {logo ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={logo} alt="" aria-hidden width={40} height={40} className="h-10 w-10 shrink-0 rounded-xl bg-white" /> : <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-lg font-bold" style={{ background: accent ?? 'var(--brand)' }}>{initial}</span>}
          <div className="min-w-0">
            <p className="truncate font-display text-[15px] font-bold leading-tight">{brand}</p>
            <p className="truncate text-xs text-white/60">{sub}</p>
          </div>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-2">
          {nav.map((n) => (
            <Link key={n.href} href={n.href} aria-current={active(n.href) ? 'page' : undefined}
                  className={cx('flex min-h-[44px] items-center gap-3 rounded-xl px-3 text-sm font-semibold transition-colors',
                    active(n.href) ? 'bg-white/12 text-white shadow-[inset_3px_0_0_var(--accent)]' : 'text-white/70 hover:bg-white/8 hover:text-white')}>
              <span aria-hidden className="shrink-0">{n.icon}</span>{n.label}
            </Link>
          ))}
        </nav>
        <div className="border-t border-white/10 p-3">
          <div className="mb-2 flex items-center justify-between gap-2 px-2"><LiveIndicator dark />{badge}</div>
          <button onClick={onLogout} className="flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 text-sm font-semibold text-white/70 transition-colors hover:bg-white/8 hover:text-white">
            <LogOut aria-hidden className="h-[18px] w-[18px]" />Se déconnecter
          </button>
        </div>
      </aside>

      {/* En-tete mobile */}
      <header className="sticky top-0 z-20 border-b border-line bg-card/95 pt-[var(--safe-top)] backdrop-blur lg:hidden">
        <div className="mx-auto flex h-14 max-w-3xl items-center gap-3 px-4">
          {logo ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={logo} alt="" aria-hidden width={32} height={32} className="h-8 w-8 shrink-0 rounded-lg" /> : <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-sm font-bold text-white" style={{ background: accent ?? 'var(--brand)' }}>{initial}</span>}
          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-[15px] font-bold leading-tight">{brand}</p>
            <p className="truncate text-xs text-muted">{sub}</p>
          </div>
          <LiveIndicator />
          {badge}
        </div>
      </header>

      <main id="contenu" className="mx-auto w-full max-w-6xl px-4 pb-[calc(88px+var(--safe-bottom))] pt-5 lg:px-8 lg:pb-10 lg:pt-8">{children}</main>

      {/* Navigation basse mobile */}
      <nav aria-label="Navigation principale" className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-card/95 pb-[var(--safe-bottom)] backdrop-blur lg:hidden">
        <ul className="mx-auto flex max-w-3xl">
          {primary.map((n) => (
            <li key={n.href} className="flex-1">
              <Link href={n.href} aria-current={active(n.href) ? 'page' : undefined}
                    className={cx('flex min-h-[60px] flex-col items-center justify-center gap-1 px-1 text-[11px] font-semibold', active(n.href) ? 'text-brand' : 'text-muted')}>
                <span aria-hidden className={cx('grid h-7 w-12 place-items-center rounded-full transition-colors', active(n.href) && 'bg-brand-soft')}>{n.icon}</span>
                {n.short ?? n.label}
              </Link>
            </li>
          ))}
          <li className="flex-1">
            <button onClick={() => setMore(true)} aria-haspopup="dialog" className="flex min-h-[60px] w-full flex-col items-center justify-center gap-1 px-1 text-[11px] font-semibold text-muted">
              <span aria-hidden className="grid h-7 w-12 place-items-center"><MoreHorizontal className="h-5 w-5" /></span>Plus
            </button>
          </li>
        </ul>
      </nav>

      <Dialog open={more} onClose={() => setMore(false)} title="Menu"
              footer={<button className="btn btn-ghost" onClick={() => { setMore(false); onLogout(); }}><LogOut aria-hidden className="h-4 w-4" />Se déconnecter</button>}>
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
