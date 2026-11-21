'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, api, setCsrf } from '@/lib/api';
import { useMe } from '@/lib/useMe';

interface Row { id: string; slug: string; name: string; status: string; subscriptionStatus: string; cards: number; threshold?: number }
const ST: Record<string, string> = { PREPARATION: 'En préparation', ACTIVE: 'Actif', SUSPENDED: 'Suspendu', CLOSED: 'Fermé' };
const tone: Record<string, string> = { PREPARATION: 'bg-line text-ink', ACTIVE: 'bg-ok/15 text-ok', SUSPENDED: 'bg-warn/15 text-warn', CLOSED: 'bg-danger/15 text-danger' };

export default function Commerces() {
  const { me, error } = useMe('ADMIN', '/admin/connexion');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [f, setF] = useState({ slug: '', name: '', offerText: '', termsText: '', rewardLabel: '', eligibilityText: 'Un achat éligible payé', threshold: 10, managerEmail: '', timezone: 'Europe/Paris' });
  const load = useCallback(() => api<Row[]>('/v1/admin/merchants').then(setRows).catch((e) => setErr(e instanceof ApiError ? e.message : 'Erreur')), []);
  useEffect(() => { if (me) { if (!me.mfaVerified) location.href = '/admin/connexion'; else load(); } }, [me, load]);

  async function create(e: React.FormEvent) {
    e.preventDefault(); setErr(null);
    try { await api('/v1/admin/merchants', { method: 'POST', body: { ...f, managerEmail: f.managerEmail || undefined } }); setOpen(false); load(); }
    catch (x) { setErr(x instanceof ApiError ? x.message : 'Erreur'); }
  }
  async function logout() { await api('/v1/auth/logout', { method: 'POST' }).catch(() => undefined); setCsrf(null); location.href = '/admin/connexion'; }
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: k === 'threshold' ? Number(e.target.value) : e.target.value });

  return (
    <main className="mx-auto max-w-5xl px-4 pt-safe pb-safe">
      <header className="flex items-end justify-between py-5">
        <div><p className="eyebrow">Art Vision · Administration</p><h1 className="font-display text-3xl">Commerces</h1></div>
        <button onClick={logout} className="min-h-[44px] px-2 text-sm text-muted underline underline-offset-4">Déconnexion</button>
      </header>
      {(error || err) && <p role="alert" className="panel text-danger">{error ?? err}</p>}
      <button className="btn btn-primary mb-4" onClick={() => setOpen((v) => !v)} aria-expanded={open}>{open ? 'Fermer' : 'Nouveau commerce'}</button>
      {open && (
        <form onSubmit={create} className="panel mb-5 grid gap-3 sm:grid-cols-2">
          <div><label className="label" htmlFor="s">Slug (URL stable)</label><input id="s" className="field" required pattern="[a-z0-9]([a-z0-9\-]*[a-z0-9])?" value={f.slug} onChange={set('slug')} placeholder="cafe-jasmin" /></div>
          <div><label className="label" htmlFor="n">Nom</label><input id="n" className="field" required value={f.name} onChange={set('name')} /></div>
          <div className="sm:col-span-2"><label className="label" htmlFor="o">Offre affichée</label><input id="o" className="field" required value={f.offerText} onChange={set('offerText')} placeholder="Dix cafés payés = un café offert" /></div>
          <div><label className="label" htmlFor="r">Libellé du cadeau</label><input id="r" className="field" required value={f.rewardLabel} onChange={set('rewardLabel')} /></div>
          <div><label className="label" htmlFor="t">Seuil (fixé avant activation)</label><input id="t" type="number" min={1} max={50} className="field" value={f.threshold} onChange={set('threshold')} /></div>
          <div><label className="label" htmlFor="e">Éligibilité d’un tampon</label><input id="e" className="field" required value={f.eligibilityText} onChange={set('eligibilityText')} /></div>
          <div><label className="label" htmlFor="m">E-mail du gérant (invitation)</label><input id="m" type="email" className="field" value={f.managerEmail} onChange={set('managerEmail')} /></div>
          <div className="sm:col-span-2"><label className="label" htmlFor="c">Conditions du programme</label><textarea id="c" className="field !min-h-[110px] py-3" required value={f.termsText} onChange={set('termsText')} /></div>
          <button className="btn btn-primary sm:col-span-2">Créer (en préparation)</button>
        </form>
      )}
      {!rows && !err && <div className="h-40 animate-pulse rounded-xl2 bg-line/50" aria-busy="true" aria-label="Chargement" />}
      {rows?.length === 0 && <p className="panel text-muted">Aucun commerce. Créez le premier.</p>}
      <ul className="grid gap-3 sm:grid-cols-2">
        {rows?.map((r) => (
          <li key={r.id}><Link href={`/admin/commerces/${r.id}`} className="panel block !p-4 hover:bg-white">
            <div className="flex items-start justify-between gap-2"><h2 className="font-display text-xl">{r.name}</h2><span className={`rounded-full px-3 py-1 text-xs font-bold ${tone[r.status]}`}>{ST[r.status]}</span></div>
            <p className="mt-1 text-sm text-muted">/c/{r.slug} · seuil {r.threshold} · {r.cards} carte{r.cards > 1 ? 's' : ''} · abonnement : {r.subscriptionStatus}</p>
          </Link></li>
        ))}
      </ul>
    </main>
  );
}
