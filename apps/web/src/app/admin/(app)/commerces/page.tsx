'use client';
import { ChevronRight, Plus, Store } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useRealtime } from '@/lib/realtime';
import { ApiError, api } from '@/lib/api';
import { Dialog, EmptyState, KpiCard, Loading, Notice, PageHeader, Skeleton, Spinner, StatusBadge } from '@/components/ui';

interface Row { id: string; slug: string; name: string; status: string; subscriptionStatus: string; cards: number; threshold?: number; isDemo?: boolean }
const SUB: Record<string, string> = { NONE: 'Aucun', TRIAL: 'Essai', ACTIVE: 'Actif', PAST_DUE: 'Impayé', CANCELLED: 'Résilié' };
const INIT = { slug: '', name: '', offerText: '', termsText: '', rewardLabel: '', eligibilityText: 'Un achat éligible payé', threshold: 10, managerEmail: '', timezone: 'Europe/Paris', primaryColor: '#2563eb', accentColor: '#06b6d4' };

export default function Commerces() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [formErr, setFormErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState(INIT);
  const load = useCallback(() => api<Row[]>('/v1/admin/merchants').then(setRows).catch((e) => setErr(e instanceof ApiError ? e.message : 'Erreur')), []);
  useEffect(() => { load(); }, [load]);
  useRealtime({ 'merchant.created': () => { load(); }, 'merchant.status_changed': () => { load(); } }, () => { load(); });

  async function create(e: React.FormEvent) {
    e.preventDefault(); setFormErr(null); setBusy(true);
    try { await api('/v1/admin/merchants', { method: 'POST', body: { ...f, managerEmail: f.managerEmail || undefined } }); setOpen(false); setF(INIT); load(); }
    catch (x) { setFormErr(x instanceof ApiError ? x.message : 'Erreur'); } finally { setBusy(false); }
  }
  const set = (k: keyof typeof INIT) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: k === 'threshold' ? Number(e.target.value) : e.target.value });
  const count = (s: string) => rows?.filter((r) => r.status === s).length ?? '—';

  return (
    <div>
      <PageHeader title="Commerces" subtitle="Créez et suivez les établissements, leur état de service et leur accès."
        actions={<button className="btn btn-primary" onClick={() => { setOpen(true); setFormErr(null); }}><Plus aria-hidden className="h-4 w-4" />Nouveau commerce</button>} />
      {err && <Notice tone="danger" className="mb-4">{err}</Notice>}
      <dl className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Commerces" value={rows?.length ?? '—'} icon={<Store className="h-4 w-4" />} />
        <KpiCard label="Actifs" value={count('ACTIVE')} tone="ok" />
        <KpiCard label="En préparation" value={count('PREPARATION')} tone="cyan" />
        <KpiCard label="Suspendus / fermés" value={rows ? rows.filter((r) => r.status === 'SUSPENDED' || r.status === 'CLOSED').length : '—'} tone="warn" />
      </dl>

      {!rows && !err && <Loading><Skeleton className="h-48" /></Loading>}
      {rows?.length === 0 && <EmptyState icon={<Store className="h-5 w-5" />} title="Aucun commerce" action={<button className="btn btn-primary mt-2" onClick={() => setOpen(true)}>Créer le premier</button>}>Un commerce est créé « en préparation » puis activé quand son programme est prêt.</EmptyState>}
      {rows && rows.length > 0 && (
        <div className="panel-flush">
          <table className="tbl tbl-stack">
            <thead><tr><th scope="col">Commerce</th><th scope="col">État</th><th scope="col">Cartes</th><th scope="col">Seuil</th><th scope="col">Abonnement (manuel)</th><th scope="col"><span className="sr-only">Ouvrir</span></th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td data-label="Commerce"><Link href={`/admin/commerces/${r.id}`} className="inline-flex min-h-[44px] items-center font-semibold text-ink hover:text-brand md:min-h-0">{r.name}</Link><span className="block text-xs text-muted">/c/{r.slug}{r.isDemo && <span className="ml-2 badge badge-cyan !py-0.5">Démo</span>}</span></td>
                  <td data-label="État"><StatusBadge status={r.status} /></td>
                  <td data-label="Cartes" className="tnum">{r.cards}</td>
                  <td data-label="Seuil" className="tnum">{r.threshold}</td>
                  <td data-label="Abonnement (manuel)" className="text-muted">{SUB[r.subscriptionStatus] ?? r.subscriptionStatus}</td>
                  <td className="md:text-right"><Link href={`/admin/commerces/${r.id}`} className="btn btn-ghost btn-sm">Ouvrir<ChevronRight aria-hidden className="h-4 w-4" /></Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={open} onClose={() => !busy && setOpen(false)} title="Nouveau commerce" description="Créé en préparation : aucune inscription réelle tant qu’il n’est pas activé. Le seuil est fixé avant l’activation.">
        <form onSubmit={create} className="grid gap-3">
          <div><label className="label" htmlFor="s">Slug (URL stable)</label><input id="s" className="field" required pattern="[a-z0-9]([a-z0-9\-]*[a-z0-9])?" value={f.slug} onChange={set('slug')} placeholder="cafe-jasmin" autoComplete="off" spellCheck={false} /></div>
          <div><label className="label" htmlFor="n">Nom</label><input id="n" className="field" required value={f.name} onChange={set('name')} autoComplete="off" /></div>
          <div><label className="label" htmlFor="o">Offre affichée</label><input id="o" className="field" required value={f.offerText} onChange={set('offerText')} placeholder="Dix cafés payés = un café offert" autoComplete="off" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label" htmlFor="r">Libellé du cadeau</label><input id="r" className="field" required value={f.rewardLabel} onChange={set('rewardLabel')} autoComplete="off" /></div>
            <div><label className="label" htmlFor="t">Seuil</label><input id="t" type="number" min={1} max={50} className="field" value={f.threshold} onChange={set('threshold')} /></div>
          </div>
          <div><label className="label" htmlFor="e">Éligibilité d’un tampon</label><input id="e" className="field" required value={f.eligibilityText} onChange={set('eligibilityText')} autoComplete="off" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label" htmlFor="pc">Couleur principale</label><input id="pc" type="color" className="field !p-1.5" value={f.primaryColor} onChange={set('primaryColor')} /></div>
            <div><label className="label" htmlFor="ac">Couleur d’accent</label><input id="ac" type="color" className="field !p-1.5" value={f.accentColor} onChange={set('accentColor')} /></div>
          </div>
          <div><label className="label" htmlFor="m">E-mail du gérant (invitation)</label><input id="m" type="email" className="field" value={f.managerEmail} onChange={set('managerEmail')} autoComplete="off" spellCheck={false} /></div>
          <div><label className="label" htmlFor="c">Conditions du programme</label><textarea id="c" className="field !min-h-[96px] py-3" required value={f.termsText} onChange={set('termsText')} /></div>
          {formErr && <Notice tone="danger">{formErr}</Notice>}
          <button className="btn btn-primary btn-lg" disabled={busy}>{busy ? <><Spinner />Création…</> : 'Créer (en préparation)'}</button>
          <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)} disabled={busy}>Annuler</button>
        </form>
      </Dialog>
    </div>
  );
}
