'use client';
import { Banknote, Gift, LineChart, Printer, CreditCard, FileText, Inbox, LayoutDashboard, LifeBuoy, Mails, ScrollText, Settings, ShieldCheck, Store, Ticket } from 'lucide-react';
import { api, setCsrf } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { AppShell, NavItem } from '@/components/AppShell';
import { Loading, Notice, Skeleton } from '@/components/ui';
import { MeCtx } from '@/lib/proContext';
import { ForcePasswordChange } from '@/components/ForcePasswordChange';

/** Coque Super Admin : session ADMIN (e-mail + mot de passe), sinon retour a la connexion. */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { me, error } = useMe('ADMIN', '/admin/connexion');
  if (error) return <main id="contenu" className="mx-auto max-w-xl px-4 pt-safe"><Notice tone="danger" className="mt-8">{error}</Notice></main>;
  if (!me) return <main id="contenu" className="mx-auto max-w-xl px-4 pt-safe"><Loading><Skeleton className="mt-8 h-64" /></Loading></main>;
  if (me.mustChangePassword) return <ForcePasswordChange privileged />;
  async function logout() { await api('/v1/auth/logout', { method: 'POST' }).catch(() => undefined); setCsrf(null); location.href = '/admin/connexion'; }
  const ic = 'h-5 w-5';
  const nav: NavItem[] = [
    { href: '/admin/tableau-de-bord', label: 'Tableau de bord', short: 'Tableau', icon: <LayoutDashboard className={ic} /> },
    { href: '/admin/commerces', label: 'Commerces', icon: <Store className={ic} /> },
    { href: '/admin/abonnements', label: 'Abonnements', icon: <CreditCard className={ic} /> },
    { href: '/admin/support', label: 'Support', icon: <LifeBuoy className={ic} /> },
    { href: '/admin/paiements', label: 'Paiements', icon: <Banknote className={ic} /> },
    { href: '/admin/revenus', label: 'Revenus', icon: <LineChart className={ic} />, primary: false },
    { href: '/admin/parrainages', label: 'Parrainages', icon: <Gift className={ic} />, primary: false },
    { href: '/admin/codes-promo', label: 'Codes promo', icon: <Ticket className={ic} />, primary: false },
    { href: '/admin/modeles-email', label: 'Modèles d’e-mails', icon: <Mails className={ic} />, primary: false },
    { href: '/admin/textes-juridiques', label: 'Textes juridiques', icon: <FileText className={ic} />, primary: false },
    { href: '/admin/impressions', label: 'Impressions', icon: <Printer className={ic} />, primary: false },
    { href: '/admin/demandes', label: 'Demandes', icon: <Inbox className={ic} />, primary: false },
    { href: '/admin/audit', label: 'Audit & alertes', icon: <ScrollText className={ic} />, primary: false },
    { href: '/admin/parametres', label: 'Paramètres', icon: <Settings className={ic} />, primary: false },
    { href: '/admin/securite', label: 'Mon compte', icon: <ShieldCheck className={ic} />, primary: false },
  ];
  return (
    <MeCtx.Provider value={me}>
      <AppShell brand="Carte et Cadeaux" sub="Super Admin" logo="/logo-mark.png" onLogout={logout} nav={nav}>{children}</AppShell>
    </MeCtx.Provider>
  );
}
