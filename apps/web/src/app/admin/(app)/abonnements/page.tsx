'use client';
import { Plus, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { ExportLink, SUB_STATUS, Tabs, day, fromMinor, money, toMinor } from '@/components/kit';
import { Badge, Dialog, EmptyState, Loading, Notice, PageHeader, Skeleton, Spinner } from '@/components/ui';

interface Sub { id: string; status: string; interval: string; priceCents: number; discountCents: number; currency: string; renewAt: string | null; endAt: string | null; merchant: { id: string; name: string; country: string; status: string }; plan: { name: string } | null }
interface Plan { id: string; code: string; name: string; description: string | null; interval: 'MONTHLY' | 'YEARLY'; priceCents: number; currency: 'EUR' | 'TND'; trialDays: number; features: string[]; isPublic: boolean; active: boolean; sortOrder: number; promoLabel: string | null }
const EMPTY = { code: '', name: '', description: '', interval: 'MONTHLY', price: '', currency: 'EUR', trialDays: '3', features: '', isPublic: true, active: true, sortOrder: '0', promoLabel: '' };

function Inner() {
  const q = useSearchParams();
  const [tab, setTab] = useState<'subs' | 'plans'>('subs');
  const [filter, setFilter] = useState({ status: q.get('status') ?? '', expiring: q.get('expiring') ?? '', currency: '', q: '' });
  const [subs, setSubs] = useState<Sub[] | null>(null);
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [edit, setEdit] = useState<{ id?: string; f: typeof EMPTY } | null>(null);
  const [busy, setBusy] = useState(false);
  const loadSubs = useCallback(() => { const p = new URLSearchParams(Object.entries(filter).filter(([, v]) => v)); api<Sub[]>(`/v1/admin/subscriptions?${p}`).then(setSubs).catch(() => setSubs([])); }, [filter]);
  const loadPlans = useCallback(() => api<Plan[]>('/v1/admin/plans').then(setPlans).catch(() => setPlans([])), []);
  useEffect(() => { const h = setTimeout(loadSubs, 200); return () => clearTimeout(h); }, [loadSubs]);
  useEffect(() => { loadPlans(); }, [loadPlans]);

  async function savePlan(e: React.FormEvent) {
    e.preventDefault(); if (!edit) return; setBusy(true); setMsg(null);
    const f = edit.f;
    const body = { name: f.name, description: f.description || null, interval: f.interval, priceCents: toMinor(f.price, f.currency), currency: f.currency, trialDays: Number(f.trialDays) || 0,
      features: f.features.split('\n').map((x) => x.trim()).filter(Boolean), isPublic: f.isPublic, active: f.active, sortOrder: Number(f.sortOrder) || 0, promoLabel: f.promoLabel || null };
    try {
      if (edit.id) await api(`/v1/admin/plans/${edit.id}`, { method: 'PATCH', body }); else await api('/v1/admin/plans', { method: 'POST', body: { ...body, code: f.code } });
      setEdit(null); setMsg({ ok: true, t: 'Offre enregistrée. Les abonnements existants conservent leur prix.' }); loadPlans();
    } catch (x) { setMsg({ ok: false, t: x instanceof ApiError ? x.message : 'Erreur' }); } finally { setBusy(false); }
  }
  const ef = (k: keyof typeof EMPTY) => ({ value: String(edit?.f[k] ?? ''), onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setEdit((x) => x && { ...x, f: { ...x.f, [k]: e.target.value } }) });

  return (
    <div>
      <PageHeader title="Abonnements" subtitle="Suivi des abonnements, offres commerciales, paiements manuels et exports. Aucun prélèvement automatique n’est activé."
        actions={<><ExportLink href="/api/v1/admin/exports/subscriptions.csv">Abonnements CSV</ExportLink><ExportLink href="/api/v1/admin/exports/payments.csv">Paiements CSV</ExportLink><ExportLink href="/api/v1/admin/exports/invoices.csv">Factures CSV</ExportLink></>} />
      {msg && <Notice tone={msg.ok ? 'ok' : 'danger'} className="mb-4">{msg.t}</Notice>}
      <Tabs label="Abonnements" value={tab} onChange={setTab} tabs={[['subs', 'Abonnements'], ['plans', 'Offres et tarifs']]} />
      {tab === 'subs' && (
        <>
          <div className="panel mb-4 grid gap-3 !p-4 sm:grid-cols-2 lg:grid-cols-5">
            <input className="field lg:col-span-2" type="search" placeholder="Rechercher un commerce…" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} aria-label="Rechercher" />
            <select className="field" aria-label="Statut" value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value, expiring: '' })}><option value="">Tous les statuts</option>{Object.entries(SUB_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
            <select className="field" aria-label="Devise" value={filter.currency} onChange={(e) => setFilter({ ...filter, currency: e.target.value })}><option value="">Toutes devises</option><option value="EUR">EUR</option><option value="TND">TND</option></select>
            <label className="flex min-h-[44px] items-center gap-2 text-sm font-semibold"><input type="checkbox" className="h-5 w-5 accent-[var(--brand)]" checked={filter.expiring === '1'} onChange={(e) => setFilter({ ...filter, expiring: e.target.checked ? '1' : '', status: '' })} />Échéance sous 30 jours</label>
          </div>
          <div className="mb-3 flex justify-end"><button className="btn btn-ghost btn-sm" disabled={busy} onClick={async () => { setBusy(true); try { const r = await api<{ changed: number; reminders: number }>('/v1/admin/billing/run', { method: 'POST' }); setMsg({ ok: true, t: `Cycle exécuté : ${r.changed} changement(s) de statut, ${r.reminders} rappel(s) envoyé(s).` }); loadSubs(); } finally { setBusy(false); } }}><RefreshCw aria-hidden className="h-4 w-4" />Vérifier les échéances maintenant</button></div>
          {!subs ? <Loading><Skeleton className="h-48" /></Loading> : subs.length === 0 ? <EmptyState title="Aucun abonnement">Aucun abonnement ne correspond aux filtres.</EmptyState> : (
            <div className="panel-flush"><table className="tbl tbl-stack"><thead><tr><th>Commerce</th><th>Offre</th><th>Statut</th><th>Montant</th><th>Échéance</th></tr></thead>
              <tbody>{subs.map((s) => <tr key={s.id}>
                <td data-label="Commerce"><Link className="font-semibold text-ink hover:text-brand" href={`/admin/commerces/${s.merchant.id}`}>{s.merchant.name}</Link><span className="block text-xs text-muted">{s.merchant.country}</span></td>
                <td data-label="Offre">{s.plan?.name ?? 'Personnalisé'}<span className="block text-xs text-muted">{s.interval === 'YEARLY' ? 'Annuel' : 'Mensuel'}</span></td>
                <td data-label="Statut"><Badge tone={SUB_STATUS[s.status]?.tone}>{SUB_STATUS[s.status]?.label}</Badge></td>
                <td data-label="Montant" className="ltr-keep">{money(Math.max(0, s.priceCents - s.discountCents), s.currency)}
                  {s.currency !== (s.merchant.country === 'TN' ? 'TND' : 'EUR') && <span className="block text-xs font-bold text-accent-text">Devise historique à vérifier ({s.currency} · {s.merchant.country})</span>}
                </td>
                <td data-label="Échéance">{day(s.renewAt ?? s.endAt)}</td></tr>)}</tbody></table></div>
          )}
        </>
      )}
      {tab === 'plans' && (
        <>
          <div className="mb-4 flex justify-end"><button className="btn btn-primary" onClick={() => setEdit({ f: EMPTY })}><Plus aria-hidden className="h-4 w-4" />Nouvelle offre</button></div>
          {!plans ? <Loading><Skeleton className="h-48" /></Loading> : plans.length === 0 ? <EmptyState title="Aucune offre">Créez vos offres : elles apparaîtront sur la page Tarifs si elles sont publiques et actives. Aucun prix n’est affiché tant qu’aucune offre n’existe.</EmptyState> : (
            <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{plans.map((p) => (
              <li key={p.id} className="panel">
                <div className="flex items-start justify-between gap-2"><h3 className="text-lg font-bold">{p.name}</h3><span className="flex gap-1">{!p.active && <Badge tone="danger">Inactive</Badge>}{!p.isPublic && <Badge>Privée</Badge>}{p.promoLabel && <Badge tone="cyan">{p.promoLabel}</Badge>}</span></div>
                <p className="mt-1 text-2xl font-extrabold ltr-keep">{money(p.priceCents, p.currency)} <span className="text-sm font-semibold text-muted">/ {p.interval === 'YEARLY' ? 'an' : 'mois'}</span></p>
                <p className="text-sm text-muted">Code {p.code} · {p.trialDays} j d’essai</p>
                <button className="btn btn-ghost btn-sm mt-3" onClick={() => setEdit({ id: p.id, f: { code: p.code, name: p.name, description: p.description ?? '', interval: p.interval, price: fromMinor(p.priceCents, p.currency), currency: p.currency, trialDays: String(p.trialDays), features: p.features.join('\n'), isPublic: p.isPublic, active: p.active, sortOrder: String(p.sortOrder), promoLabel: p.promoLabel ?? '' } })}>Modifier</button>
              </li>))}</ul>
          )}
        </>
      )}
      <Dialog wide open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Modifier l’offre' : 'Nouvelle offre'} description="Prix saisi dans la devise de l’offre (aucune conversion). Modifier une offre n’affecte pas les abonnements existants.">
        {edit && <form className="grid gap-3 sm:grid-cols-2" onSubmit={savePlan}>
          <div><label className="label" htmlFor="o1">Code (unique)</label><input id="o1" className="field ltr-keep" required disabled={!!edit.id} pattern="[a-z0-9-]{2,40}" {...ef('code')} /></div>
          <div><label className="label" htmlFor="o2">Nom</label><input id="o2" className="field" required maxLength={60} {...ef('name')} /></div>
          <div className="sm:col-span-2"><label className="label" htmlFor="o3">Description</label><input id="o3" className="field" maxLength={400} {...ef('description')} /></div>
          <div><label className="label" htmlFor="o4">Périodicité</label><select id="o4" className="field" {...ef('interval')}><option value="MONTHLY">Mensuel</option><option value="YEARLY">Annuel</option></select></div>
          <div><label className="label" htmlFor="o5">Devise</label><select id="o5" className="field" {...ef('currency')}><option value="EUR">EUR</option><option value="TND">TND</option></select></div>
          <div><label className="label" htmlFor="o6">Prix</label><input id="o6" inputMode="decimal" className="field" required {...ef('price')} /></div>
          <div><label className="label" htmlFor="o7">Jours d’essai</label><input id="o7" type="number" min={0} max={365} className="field" {...ef('trialDays')} /></div>
          <div><label className="label" htmlFor="o8">Ordre d’affichage</label><input id="o8" type="number" min={0} className="field" {...ef('sortOrder')} /></div>
          <div><label className="label" htmlFor="o9">Bandeau promotionnel</label><input id="o9" className="field" maxLength={60} placeholder="Ex. : -20 % la 1re année" {...ef('promoLabel')} /></div>
          <div className="sm:col-span-2"><label className="label" htmlFor="o10">Fonctionnalités (une par ligne)</label><textarea id="o10" className="field !min-h-[110px] py-3" {...ef('features')} /></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5 accent-[var(--brand)]" checked={edit.f.isPublic} onChange={(e) => setEdit({ ...edit, f: { ...edit.f, isPublic: e.target.checked } })} />Visible sur la page Tarifs</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5 accent-[var(--brand)]" checked={edit.f.active} onChange={(e) => setEdit({ ...edit, f: { ...edit.f, active: e.target.checked } })} />Active</label>
          <button className="btn btn-primary sm:col-span-2" disabled={busy}>{busy ? <Spinner /> : null}Enregistrer</button>
        </form>}
      </Dialog>
    </div>
  );
}
export default function Page() { return <Suspense><Inner /></Suspense>; }
