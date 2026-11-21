'use client';
import { BarChart3, ClipboardList, History, ScanLine, Settings, UserCog, Users } from 'lucide-react';
import { api, setCsrf } from '@/lib/api';
import { AppShell, NavItem } from '@/components/AppShell';
import { Loading, Notice, Skeleton, StatusBadge } from '@/components/ui';
import { MeCtx } from '@/lib/proContext';
import { useMe } from '@/lib/useMe';

export default function ProLayout({ children }: { children: React.ReactNode }) {
  const { me, error } = useMe('PRO', '/pro/connexion');
  if (error) return <main id="contenu" className="mx-auto max-w-xl px-4 pt-safe"><Notice tone="danger" className="mt-8">{error}</Notice></main>;
  if (!me) return <main id="contenu" className="mx-auto max-w-xl px-4 pt-safe"><Loading><Skeleton className="mt-8 h-64" /></Loading></main>;

  const ic = 'h-5 w-5';
  const nav: NavItem[] = [
    { href: '/pro/scanner', label: 'Scanner', icon: <ScanLine className={ic} /> },
    ...(me.role === 'MANAGER' ? [
      { href: '/pro/statistiques', label: 'Tableau de bord', short: 'Tableau', icon: <BarChart3 className={ic} /> },
      { href: '/pro/clients', label: 'Clients', icon: <Users className={ic} /> },
      { href: '/pro/operations', label: 'Opérations', icon: <ClipboardList className={ic} /> },
      { href: '/pro/equipe', label: 'Équipe', icon: <UserCog className={ic} /> },
    ] : []),
    { href: '/pro/historique', label: 'Historique', icon: <History className={ic} />, primary: me.role !== 'MANAGER' },
    ...(me.role === 'MANAGER' ? [{ href: '/pro/parametres', label: 'Paramètres', icon: <Settings className={ic} /> }] : []),
  ];
  async function logout() { await api('/v1/auth/logout', { method: 'POST' }).catch(() => undefined); setCsrf(null); location.href = '/pro/connexion'; }

  const m = me.merchant!;
  return (
    <MeCtx.Provider value={me}>
      <AppShell brand={m.name} sub={me.role === 'MANAGER' ? 'Espace gérant' : 'Espace salarié'} accent={m.primaryColor}
                badge={m.status !== 'ACTIVE' ? <StatusBadge status={m.status} /> : undefined} nav={nav} onLogout={logout}>
        {m.status !== 'ACTIVE' && (
          <Notice tone="warn" className="mb-4">
            <strong>Commerce {m.status === 'SUSPENDED' ? 'suspendu' : m.status === 'CLOSED' ? 'fermé' : 'en préparation'}.</strong> Consultation uniquement : aucune écriture n’est possible. Les soldes sont conservés.
          </Notice>
        )}
        {children}
      </AppShell>
    </MeCtx.Provider>
  );
}
