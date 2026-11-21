'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api, setCsrf } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { CardView, LoyaltyCardFace } from '@/components/LoyaltyCard';

export default function MyCards() {
  const { me, error } = useMe('CLIENT', '/connexion');
  const [cards, setCards] = useState<CardView[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (me) api<CardView[]>('/v1/me/cards').then(setCards).catch(() => setErr('Impossible de charger vos cartes. Vérifiez votre connexion.')); }, [me]);

  async function logout() { await api('/v1/auth/logout', { method: 'POST' }).catch(() => undefined); setCsrf(null); location.href = '/'; }

  return (
    <main className="mx-auto max-w-xl px-4 pt-safe pb-safe">
      <header className="flex items-end justify-between py-5">
        <div>
          <p className="eyebrow">Mes cartes</p>
          <h1 className="font-display text-3xl">{me?.user.firstName ? `Bonjour ${me.user.firstName}` : 'Bonjour'}</h1>
        </div>
        <button onClick={logout} className="min-h-[44px] px-2 text-sm text-muted underline underline-offset-4">Se déconnecter</button>
      </header>
      {(err || error) && <p role="alert" className="panel text-danger">{err ?? error}</p>}
      {!cards && !err && <div className="h-56 animate-pulse rounded-xl2 bg-line/50" aria-busy="true" aria-label="Chargement" />}
      {cards?.length === 0 && (
        <div className="panel text-center">
          <p className="font-display text-2xl">Aucune carte pour l’instant</p>
          <p className="mt-2 text-muted">Scannez le QR code affiché chez votre commerçant pour créer votre première carte.</p>
        </div>
      )}
      <ul className="space-y-5">
        {cards?.map((c, i) => (
          <li key={c.id} className={`rise ${i ? 'rise-2' : ''}`}>
            <Link href={`/mes-cartes/${c.id}`} className="block rounded-[1.6rem] focus-visible:outline-offset-4" aria-label={`Ouvrir la carte ${c.merchant.name}`}>
              <LoyaltyCardFace card={c} compact />
            </Link>
            {c.merchant.status !== 'ACTIVE' && <p className="mt-2 text-sm text-warn">Service {c.merchant.status === 'SUSPENDED' ? 'suspendu' : c.merchant.status === 'CLOSED' ? 'fermé' : 'en préparation'} : consultation uniquement.</p>}
          </li>
        ))}
      </ul>
      <p className="mt-8 text-center text-sm text-muted"><Link className="underline underline-offset-4" href="/aide">Aide et installation sur l’écran d’accueil</Link></p>
    </main>
  );
}
