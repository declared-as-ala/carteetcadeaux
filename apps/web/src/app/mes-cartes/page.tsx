'use client';
import { ChevronRight, CreditCard, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useRealtime } from '@/lib/realtime';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { CardView, LoyaltyCardFace } from '@/components/LoyaltyCard';
import { PublicShell } from '@/components/PublicShell';
import { EmptyState, Loading, Notice, Skeleton } from '@/components/ui';
import { InboxLink } from '@/components/ClientBits';

export default function MyCards() {
  const { me, error } = useMe('CLIENT', '/connexion');
  const [cards, setCards] = useState<CardView[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => api<CardView[]>('/v1/me/cards').then((c) => { setCards(c); setErr(null); }).catch(() => setErr('Impossible de charger vos cartes. Vérifiez votre connexion.')), []);
  useEffect(() => { if (me) load(); }, [me, load]);
  useRealtime({ 'card.updated': () => load() }, () => { if (me) load(); });

  return (
    <PublicShell>
      <div className="mb-5 flex items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Mes cartes</p>
          <h1 className="text-[2rem] font-bold leading-tight text-brand">{me?.user.firstName ? `Bonjour ${me.user.firstName}` : 'Bonjour'}</h1>
        </div>
        <span className="flex gap-2"><InboxLink /><Link href="/compte" className="btn btn-ghost btn-sm"><UserRound aria-hidden className="h-4 w-4" />Mon compte</Link></span>
      </div>
      {(err || error) && <Notice tone="danger">{err ?? error}</Notice>}
      {!cards && !err && <Loading><Skeleton className="h-64 !rounded-3xl" /></Loading>}
      {cards?.length === 0 && (
        <EmptyState icon={<CreditCard className="h-5 w-5" />} title="Aucune carte pour l’instant">Scannez le QR code affiché chez votre commerçant pour créer votre première carte.</EmptyState>
      )}
      <ul className="space-y-6">
        {cards?.map((c, i) => (
          <li key={c.id} className={`rise ${i ? 'rise-2' : ''}`}>
            <Link href={`/mes-cartes/${c.id}`} className="group block rounded-[26px] focus-visible:outline-offset-4">
              <LoyaltyCardFace card={c} compact />
              <span className="mt-2 flex min-h-[44px] items-center justify-end gap-1 pr-1 text-sm font-semibold text-brand">Ouvrir ma carte et mon QR<ChevronRight aria-hidden className="h-4 w-4 transition-transform group-hover:translate-x-0.5" /></span>
            </Link>
            {c.merchant.status !== 'ACTIVE' && <Notice tone="warn" className="mt-1">Service {c.merchant.status === 'SUSPENDED' ? 'suspendu' : c.merchant.status === 'CLOSED' ? 'fermé' : 'en préparation'} : consultation uniquement.</Notice>}
          </li>
        ))}
      </ul>
    </PublicShell>
  );
}
