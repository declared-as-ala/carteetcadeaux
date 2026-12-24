'use client';
import { BellRing, Gift, Package, BarChart3, ClipboardList, CreditCard, History, LifeBuoy, Megaphone, Palette, Printer, Rocket, ScanLine, Settings, UserCog, Users } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, setCsrf } from '@/lib/api';
import { AppShell, NavItem } from '@/components/AppShell';
import { ForcePasswordChange } from '@/components/ForcePasswordChange';
import { Loading, Notice, Skeleton, StatusBadge } from '@/components/ui';
import { MeCtx } from '@/lib/proContext';
import { useMe } from '@/lib/useMe';

export default function ProLayout({ children }: { children: React.ReactNode }) {
  const { me, error } = useMe('PRO', '/pro/connexion');
  const path = usePathname();
  const [onb, setOnb] = useState<{ setup: 'OPEN' | 'PREPARING' | 'SUSPENDED' | 'CLOSED'; signupSource: string } | null>(null);
  // Meme regle que le serveur ; relue a chaque navigation et apres l ouverture (evenement cc:onboarding).
  useEffect(() => {
    if (me?.role !== 'MANAGER' || me.mustChangePassword) return;
    const load = () => api<{ setup: 'OPEN' | 'PREPARING' | 'SUSPENDED' | 'CLOSED'; signupSource: string }>('/v1/manager/onboarding').then(setOnb).catch(() => undefined);
    load(); window.addEventListener('cc:onboarding', load); return () => window.removeEventListener('cc:onboarding', load);
  }, [me, path]);
  if (error) return <main id="contenu" className="mx-auto max-w-xl px-4 pt-safe"><Notice tone="danger" className="mt-8">{error}</Notice></main>;
  if (!me) return <main id="contenu" className="mx-auto max-w-xl px-4 pt-safe"><Loading><Skeleton className="mt-8 h-64" /></Loading></main>;
  if (me.mustChangePassword) return <ForcePasswordChange />;

  const ic = 'h-5 w-5';
  const manager = me.role === 'MANAGER';
  const nav: NavItem[] = [
    { href: '/pro/scanner', label: 'Scanner', icon: <ScanLine className={ic} /> },
    ...(manager ? [
      { href: '/pro/statistiques', label: 'Tableau de bord', short: 'Tableau', icon: <BarChart3 className={ic} /> },
      { href: '/pro/clients', label: 'Clients', icon: <Users className={ic} /> },

      { href: '/pro/carte', label: 'Ma carte', icon: <Palette className={ic} />, primary: false },
      { href: '/pro/supports', label: 'QR & affiches', icon: <Printer className={ic} />, primary: false },
      { href: '/pro/commandes', label: 'Mes commandes', icon: <Package className={ic} />, primary: false },
      { href: '/pro/operations', label: 'Opérations', icon: <ClipboardList className={ic} /> },
      { href: '/pro/marketing', label: 'Marketing', icon: <Megaphone className={ic} />, primary: false },
      { href: '/pro/relance', label: 'Relance inactifs', icon: <BellRing className={ic} />, primary: false },
      { href: '/pro/equipe', label: 'Équipe', icon: <UserCog className={ic} />, primary: false },
      { href: '/pro/abonnement', label: 'Abonnement', icon: <CreditCard className={ic} />, primary: false },
      { href: '/pro/parrainage', label: 'Parrainage', icon: <Gift className={ic} />, primary: false },
    ] : []),
    { href: '/pro/historique', label: 'Historique', icon: <History className={ic} />, primary: !manager },
    { href: '/pro/support', label: 'Support', icon: <LifeBuoy className={ic} />, primary: false },
    { href: '/pro/parametres', label: manager ? 'Paramètres' : 'Mon compte', icon: <Settings className={ic} />, primary: false },
  ];
  async function logout() { await api('/v1/auth/logout', { method: 'POST' }).catch(() => undefined); setCsrf(null); location.href = '/pro/connexion'; }
  const m = me.merchant!;
  const showOnb = manager && onb?.setup === 'PREPARING' && onb.signupSource === 'SELF' && path !== '/pro/demarrage';
  return (
    <MeCtx.Provider value={me}>
      <AppShell brand={m.name} sub={manager ? 'Espace gérant' : 'Espace salarié'} accent={m.primaryColor}
                badge={m.status !== 'ACTIVE' ? <StatusBadge status={m.status} /> : undefined} nav={nav} onLogout={logout}>
        {showOnb && (
          <Notice tone="info" className="mb-4"><span className="flex flex-wrap items-center justify-between gap-3"><span><strong>Terminez la mise en place de votre programme.</strong> Quelques étapes pour configurer votre carte et ouvrir les inscriptions.</span>
            <Link href="/pro/demarrage" className="btn btn-primary btn-sm"><Rocket aria-hidden className="h-4 w-4" />Continuer</Link></span></Notice>
        )}
        {m.status !== 'ACTIVE' && onb?.setup !== 'OPEN' && !showOnb && (
          <Notice tone="warn" className="mb-4">
            <strong>Commerce {m.status === 'SUSPENDED' ? 'suspendu' : m.status === 'CLOSED' ? 'fermé' : 'en préparation'}.</strong> Consultation uniquement : aucun tampon ne peut être ajouté. Les soldes sont conservés.
          </Notice>
        )}
        {children}
      </AppShell>
    </MeCtx.Provider>
  );
}
