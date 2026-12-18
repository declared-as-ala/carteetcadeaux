'use client';
import { Bell, BellOff, Inbox } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { useRealtime } from '@/lib/realtime';
import { Notice } from './ui';

/** Consentement aux offres d'UN commerce (historise cote serveur, desactivable a tout moment). */
export function ConsentToggle({ cardId, initial, merchant }: { cardId: string; initial: boolean; merchant: string }) {
  const [on, setOn] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => setOn(initial), [initial]);
  async function toggle(v: boolean) {
    setBusy(true); setErr(null);
    try { await api(`/v1/me/cards/${cardId}/consent`, { method: 'PATCH', body: { granted: v } }); setOn(v); }
    catch (e) { setErr(e instanceof ApiError ? e.message : 'Erreur'); } finally { setBusy(false); }
  }
  return (
    <section className="panel" aria-labelledby={`cs-${cardId}`}>
      <h2 id={`cs-${cardId}`} className="flex items-center gap-2 font-display text-lg font-bold">{on ? <Bell aria-hidden className="h-5 w-5 text-brand" /> : <BellOff aria-hidden className="h-5 w-5 text-gray" />}Offres de {merchant}</h2>
      <label className="mt-2 flex min-h-[48px] cursor-pointer items-start gap-3 text-[15px]">
        <input type="checkbox" className="mt-0.5 h-6 w-6 shrink-0 accent-[var(--brand)]" checked={on} disabled={busy} onChange={(e) => toggle(e.target.checked)} />
        <span>J’accepte de recevoir les offres et nouveautés de ce commerce. <span className="text-muted">Les messages de service (cadeau disponible) restent toujours visibles. Vos données ne sont jamais partagées avec un autre commerce.</span></span>
      </label>
      {err && <Notice tone="danger" className="mt-2">{err}</Notice>}
    </section>
  );
}

/** Lien vers la messagerie avec le nombre de messages non lus. */
export function InboxLink() {
  const [n, setN] = useState(0);
  const load = () => api<{ unread: number }>('/v1/me/inbox').then((r) => setN(r.unread)).catch(() => undefined);
  useEffect(() => { load(); }, []);
  useRealtime({ 'inbox.new': () => load() });
  return (
    <Link href="/messages" className="btn btn-ghost btn-sm relative"><Inbox aria-hidden className="h-4 w-4" />Messages
      {n > 0 && <span className="absolute -end-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1 text-[11px] font-bold text-white">{n}<span className="sr-only"> non lus</span></span>}</Link>
  );
}
