'use client';
import { ArrowLeft, Inbox } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api, fmtDate } from '@/lib/api';
import { useRealtime } from '@/lib/realtime';
import { useMe } from '@/lib/useMe';
import { PublicShell } from '@/components/PublicShell';
import { Badge, EmptyState, Loading, Skeleton, cx } from '@/components/ui';

interface Item { id: string; kind: 'SERVICE' | 'MARKETING'; title: string; body: string; createdAt: string; readAt: string | null; merchant: { name: string; logoUrl: string | null; primaryColor: string } | null }

/** Messagerie client : notifications de service et offres des commerces (separees), marquees lues a l'ouverture. */
export default function Messages() {
  const { me } = useMe('CLIENT', '/connexion');
  const [items, setItems] = useState<Item[] | null>(null);
  const [filter, setFilter] = useState<'ALL' | 'SERVICE' | 'MARKETING'>('ALL');
  const load = useCallback(() => api<{ items: Item[] }>('/v1/me/inbox').then((r) => {
    setItems(r.items);
    if (r.items.some((i) => !i.readAt)) api('/v1/me/inbox/read', { method: 'POST', body: {} }).catch(() => undefined);
  }).catch(() => setItems([])), []);
  useEffect(() => { if (me) load(); }, [me, load]);
  useRealtime({ 'inbox.new': () => load() });
  const shown = items?.filter((i) => filter === 'ALL' || i.kind === filter);
  return (
    <PublicShell>
      <Link href="/mes-cartes" className="mb-2 inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink"><ArrowLeft aria-hidden className="h-4 w-4 rtl:rotate-180" />Mes cartes</Link>
      <h1 className="text-[2rem] font-bold leading-tight text-brand">Messages</h1>
      <div role="tablist" aria-label="Filtre" className="mt-4 flex gap-1">
        {([['ALL', 'Tous'], ['SERVICE', 'Service'], ['MARKETING', 'Offres']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)} className={cx('min-h-[44px] rounded-xl px-4 text-sm font-bold', filter === k ? 'bg-brand text-white' : 'bg-white text-muted ring-1 ring-inset ring-line')}>{l}</button>)}
      </div>
      {!shown ? <Loading><Skeleton className="mt-4 h-40" /></Loading> : shown.length === 0 ? <div className="mt-4"><EmptyState icon={<Inbox className="h-5 w-5" />} title="Aucun message">Les messages de vos commerces apparaîtront ici. Vous choisissez, commerce par commerce, de recevoir ou non leurs offres.</EmptyState></div> : (
        <ul className="mt-4 space-y-3">{shown.map((i) => (
          <li key={i.id} className={cx('panel', !i.readAt && 'ring-2 ring-accent/40')}>
            <p className="flex flex-wrap items-center gap-2 text-xs text-muted"><strong className="text-ink">{i.merchant?.name ?? 'Carte & Cadeaux'}</strong><Badge tone={i.kind === 'SERVICE' ? 'brand' : 'cyan'}>{i.kind === 'SERVICE' ? 'Service' : 'Offre'}</Badge>{fmtDate(i.createdAt)}</p>
            <p className="mt-1.5 font-bold text-ink">{i.title}</p><p className="mt-1 whitespace-pre-line text-[15px] text-ink">{i.body}</p>
          </li>))}</ul>
      )}
    </PublicShell>
  );
}
