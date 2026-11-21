'use client';
import { ScrollText, Store } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { api, setCsrf } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { AppShell } from '@/components/AppShell';
import { Badge, Loading, Notice, Skeleton } from '@/components/ui';
import { MeCtx } from '@/lib/proContext';

/** Coque Super Admin : session ADMIN + MFA verifie, sinon retour a la connexion renforcee. */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { me, error } = useMe('ADMIN', '/admin/connexion');
  const router = useRouter();
  useEffect(() => { if (me && !me.mfaVerified) router.replace('/admin/connexion'); }, [me, router]);
  if (error) return <main id="contenu" className="mx-auto max-w-xl px-4 pt-safe"><Notice tone="danger" className="mt-8">{error}</Notice></main>;
  if (!me || !me.mfaVerified) return <main id="contenu" className="mx-auto max-w-xl px-4 pt-safe"><Loading><Skeleton className="mt-8 h-64" /></Loading></main>;
  async function logout() { await api('/v1/auth/logout', { method: 'POST' }).catch(() => undefined); setCsrf(null); location.href = '/admin/connexion'; }
  return (
    <MeCtx.Provider value={me}>
      <AppShell brand="Carte Fidélité" sub="Administration" logo="/logo-mark.png" badge={<Badge tone="cyan">MFA ✓</Badge>} onLogout={logout}
                nav={[{ href: '/admin/commerces', label: 'Commerces', icon: <Store className="h-5 w-5" /> }, { href: '/admin/audit', label: 'Audit & support', icon: <ScrollText className="h-5 w-5" /> }]}>
        {children}
      </AppShell>
    </MeCtx.Provider>
  );
}
