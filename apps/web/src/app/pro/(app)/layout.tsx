'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Me, api, setCsrf } from '@/lib/api';
import { useMe } from '@/lib/useMe';

import { MeCtx } from '@/lib/proContext';

export default function ProLayout({ children }: { children: React.ReactNode }) {
  const { me, error } = useMe('PRO', '/pro/connexion');
  const path = usePathname();
  if (error) return <main className="mx-auto max-w-xl px-4 pt-safe"><p role="alert" className="panel mt-8 text-danger">{error}</p></main>;
  if (!me) return <main className="mx-auto max-w-xl px-4 pt-safe"><div className="mt-8 h-64 animate-pulse rounded-xl2 bg-line/50" aria-busy="true" aria-label="Chargement" /></main>;

  const tabs = [
    { href: '/pro/scanner', label: 'Scanner' },
    { href: '/pro/historique', label: 'Historique' },
    ...(me.role === 'MANAGER' ? [{ href: '/pro/operations', label: 'Opérations' }, { href: '/pro/statistiques', label: 'Stats' }, { href: '/pro/equipe', label: 'Équipe' }] : []),
  ];
  async function logout() { await api('/v1/auth/logout', { method: 'POST' }).catch(() => undefined); setCsrf(null); location.href = '/pro/connexion'; }

  const m = me.merchant!;
  return (
    <MeCtx.Provider value={me}>
      <div style={{ ['--brand' as string]: m.primaryColor, ['--accent' as string]: m.accentColor }} className="min-h-dvh pb-[calc(76px+var(--safe-bottom))]">
        <header className="pt-safe mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 pb-2">
          <div className="min-w-0">
            <p className="eyebrow">{me.role === 'MANAGER' ? 'Gérant' : 'Salarié'}</p>
            <h1 className="truncate font-display text-2xl leading-tight">{m.name}</h1>
          </div>
          <button onClick={logout} className="min-h-[44px] shrink-0 px-2 text-sm text-muted underline underline-offset-4">Déconnexion</button>
        </header>
        {m.status !== 'ACTIVE' && (
          <p role="status" className="mx-auto mb-2 max-w-3xl rounded-xl border border-warn/50 bg-card px-4 py-3 text-sm text-warn" style={{ marginInline: 'max(1rem, calc((100vw - 48rem)/2 + 1rem))' }}>
            Commerce {m.status === 'SUSPENDED' ? 'suspendu' : m.status === 'CLOSED' ? 'fermé' : 'en préparation'} : consultation uniquement, aucune écriture possible.
          </p>
        )}
        <main className="mx-auto max-w-3xl px-4">{children}</main>
        <nav aria-label="Navigation professionnelle" className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-card/95 backdrop-blur pb-[var(--safe-bottom)]">
          <ul className="mx-auto flex max-w-3xl">
            {tabs.map((t) => {
              const on = path.startsWith(t.href);
              return (
                <li key={t.href} className="flex-1">
                  <Link href={t.href} aria-current={on ? 'page' : undefined}
                        className={`flex min-h-[60px] items-center justify-center px-1 text-sm font-semibold ${on ? 'text-brand' : 'text-muted'}`}>
                    <span className={on ? 'border-b-2 border-accent pb-0.5' : ''}>{t.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>
    </MeCtx.Provider>
  );
}
