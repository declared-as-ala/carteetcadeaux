'use client';
import { FileText, Plus, Receipt } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, api, fmtDate } from '@/lib/api';
import { SUB_STATUS, day, fromMinor, money, toMinor, today } from '@/components/kit';
import { Badge, Dialog, EmptyState, Loading, Notice, Skeleton, Spinner } from '@/components/ui';

interface Plan { id: string; name: string; interval: string; priceCents: number; currency: string; trialDays: number; active: boolean }
interface Sub {
  id: string; status: string; interval: string; priceCents: number; currency: string; discountCents: number; discountNote: string | null;
  trialEndsAt: string | null; startAt: string | null; endAt: string | null; renewAt: string | null; plan: Plan | null;
  events: { id: string; kind: string; fromStatus: string | null; toStatus: string | null; createdAt: string; metadata: Record<string, unknown> | null }[];
  payments: { id: string; amountCents: number; currency: string; method: string; reference: string | null; paidAt: string }[];
  invoices: { id: string; number: string; amountCents: number; currency: string; issuedAt: string; dueAt: string; status: string }[];
}
const NEXT: Record<string, string[]> = {
  PREPARATION: ['TRIAL', 'ACTIVE', 'PENDING_PAYMENT', 'CANCELLED'], TRIAL: ['ACTIVE', 'PENDING_PAYMENT', 'SUSPENDED', 'CANCELLED'],
  ACTIVE: ['PENDING_PAYMENT', 'SUSPENDED', 'CANCELLED'], PENDING_PAYMENT: ['ACTIVE', 'EXPIRED', 'SUSPENDED', 'CANCELLED'],
  EXPIRED: ['ACTIVE', 'PENDING_PAYMENT', 'CANCELLED'], SUSPENDED: ['ACTIVE', 'PENDING_PAYMENT', 'CANCELLED'], CANCELLED: ['TRIAL', 'ACTIVE'],
};
const METHOD: Record<string, string> = { CASH: 'Espèces', TRANSFER: 'Virement', CHEQUE: 'Chèque', CARD_MANUAL: 'Carte (TPE)', OTHER: 'Autre' };
const EVENT: Record<string, string> = { created: 'Création', status_changed: 'Changement de statut', payment_recorded: 'Paiement enregistré', invoice_issued: 'Facture émise', reminder_sent: 'Rappel envoyé', updated: 'Modification' };

/** Abonnement d'un commerce : statut, offre, remises, paiements manuels, factures et historique. Aucun prelevement automatique. */
export function SubscriptionPanel({ merchantId }: { merchantId: string }) {
  const [data, setData] = useState<{ current: Sub | null; history: Sub[] } | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [dlg, setDlg] = useState<null | 'create' | 'pay' | 'edit'>(null);
  const [c, setC] = useState({ planId: '', status: 'TRIAL', interval: 'MONTHLY', price: '', currency: 'EUR', trialDays: '14', discount: '0', discountNote: '' });
  const [p, setP] = useState({ amount: '', method: 'TRANSFER', paidAt: today(), reference: '', note: '', extendPeriod: true });
  const [e, setE] = useState({ price: '', discount: '', discountNote: '', renewAt: '', endAt: '' });
  const load = useCallback(() => api<NonNullable<typeof data>>(`/v1/admin/merchants/${merchantId}/subscription`).then(setData).catch((x) => setMsg({ ok: false, t: x instanceof ApiError ? x.message : 'Erreur' })), [merchantId]);
  useEffect(() => { load(); api<Plan[]>('/v1/admin/plans').then((x) => setPlans(x.filter((y) => y.active))).catch(() => undefined); }, [load]);
  async function act(fn: () => Promise<unknown>, ok: string) { setBusy(true); setMsg(null); try { await fn(); setMsg({ ok: true, t: ok }); setDlg(null); await load(); } catch (x) { setMsg({ ok: false, t: x instanceof Error ? x.message : 'Erreur' }); } finally { setBusy(false); } }
  if (!data) return <Loading><Skeleton className="h-64" /></Loading>;
  const s = data.current;
  const open = s && !['CANCELLED', 'EXPIRED'].includes(s.status);
  const pickPlan = (id: string) => { const pl = plans.find((x) => x.id === id); setC((v) => ({ ...v, planId: id, ...(pl ? { interval: pl.interval, price: fromMinor(pl.priceCents, pl.currency), currency: pl.currency, trialDays: String(pl.trialDays) } : {}) })); };

  return (
    <div className="space-y-5">
      {msg && <Notice tone={msg.ok ? 'ok' : 'danger'}>{msg.t}</Notice>}
      {!s ? <EmptyState title="Aucun abonnement" action={<button className="btn btn-primary mt-2" onClick={() => setDlg('create')}><Plus aria-hidden className="h-4 w-4" />Créer un abonnement</button>}>Créez un abonnement (essai, mensuel ou annuel) pour ce commerce.</EmptyState> : (
        <section className="panel" aria-labelledby="sc">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><h2 id="sc" className="text-lg font-bold">{s.plan?.name ?? 'Abonnement personnalisé'}</h2>
              <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted"><Badge tone={SUB_STATUS[s.status]?.tone}>{SUB_STATUS[s.status]?.label}</Badge>
                <span className="ltr-keep font-semibold text-ink">{money(Math.max(0, s.priceCents - s.discountCents), s.currency)}</span> / {s.interval === 'YEARLY' ? 'an' : 'mois'}{s.discountCents > 0 && <span>(remise {money(s.discountCents, s.currency)}{s.discountNote ? ` : ${s.discountNote}` : ''})</span>}</p></div>
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-primary btn-sm" onClick={() => { setP({ amount: fromMinor(Math.max(0, s.priceCents - s.discountCents), s.currency), method: 'TRANSFER', paidAt: today(), reference: '', note: '', extendPeriod: true }); setDlg('pay'); }}><Receipt aria-hidden className="h-4 w-4" />Enregistrer un paiement</button>
              <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => act(() => api(`/v1/admin/subscriptions/${s.id}/invoices`, { method: 'POST' }), 'Facture émise.')}><FileText aria-hidden className="h-4 w-4" />Émettre une facture</button>
              <button className="btn btn-ghost btn-sm" onClick={() => { setE({ price: fromMinor(s.priceCents, s.currency), discount: fromMinor(s.discountCents, s.currency), discountNote: s.discountNote ?? '', renewAt: s.renewAt?.slice(0, 10) ?? '', endAt: s.endAt?.slice(0, 10) ?? '' }); setDlg('edit'); }}>Modifier</button>
              {!open && <button className="btn btn-ghost btn-sm" onClick={() => setDlg('create')}><Plus aria-hidden className="h-4 w-4" />Nouvel abonnement</button>}
            </div>
          </div>
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-4">
            <div><dt className="text-muted">Début</dt><dd className="font-semibold">{day(s.startAt)}</dd></div>
            <div><dt className="text-muted">Fin d’essai</dt><dd className="font-semibold">{day(s.trialEndsAt)}</dd></div>
            <div><dt className="text-muted">Fin de période</dt><dd className="font-semibold">{day(s.endAt)}</dd></div>
            <div><dt className="text-muted">Renouvellement</dt><dd className="font-semibold">{day(s.renewAt)}</dd></div>
          </dl>
          <div className="mt-4"><p className="label">Changer le statut</p><div className="flex flex-wrap gap-2">
            {(NEXT[s.status] ?? []).map((to) => <button key={to} className={`btn btn-sm ${['CANCELLED', 'SUSPENDED', 'EXPIRED'].includes(to) ? 'btn-ghost !text-danger' : 'btn-ghost'}`} disabled={busy} onClick={() => act(() => api(`/v1/admin/subscriptions/${s.id}/status`, { method: 'POST', body: { status: to } }), `Statut : ${SUB_STATUS[to].label}.`)}>{SUB_STATUS[to].label}</button>)}
          </div><p className="hint">La suspension ou la résiliation n’efface aucune carte, aucun tampon ni aucun cadeau. Pour bloquer le service du commerce, utilisez l’état « Suspendu » dans l’aperçu.</p></div>
        </section>
      )}

      {s && (
        <div className="grid gap-5 xl:grid-cols-2">
          <section className="panel-flush" aria-label="Factures"><h3 className="px-5 pt-4 text-base font-bold">Factures</h3>
            {s.invoices.length === 0 ? <p className="px-5 pb-4 pt-2 text-sm text-muted">Aucune facture.</p> : (
              <table className="tbl tbl-stack"><thead><tr><th>N°</th><th>Montant</th><th>Échéance</th><th>Statut</th><th /></tr></thead>
                <tbody>{s.invoices.map((i) => <tr key={i.id}><td data-label="N°" className="font-mono text-sm">{i.number}</td><td data-label="Montant" className="ltr-keep">{money(i.amountCents, i.currency)}</td><td data-label="Échéance">{day(i.dueAt)}</td>
                  <td data-label="Statut"><Badge tone={i.status === 'PAID' ? 'ok' : i.status === 'VOID' ? 'danger' : 'warn'}>{i.status === 'PAID' ? 'Payée' : i.status === 'VOID' ? 'Annulée' : 'À régler'}</Badge></td>
                  <td className="md:text-end"><a className="btn btn-ghost btn-sm" href={`/api/v1/billing/invoices/${i.id}/print`} target="_blank" rel="noreferrer">Imprimer / PDF</a>{i.status === 'ISSUED' && <button className="btn btn-ghost btn-sm !text-danger" disabled={busy} onClick={() => act(() => api(`/v1/admin/invoices/${i.id}/void`, { method: 'POST' }), 'Facture annulée.')}>Annuler</button>}</td></tr>)}</tbody></table>)}
          </section>
          <section className="panel-flush" aria-label="Paiements"><h3 className="px-5 pt-4 text-base font-bold">Paiements encaissés</h3>
            {s.payments.length === 0 ? <p className="px-5 pb-4 pt-2 text-sm text-muted">Aucun paiement enregistré.</p> : (
              <table className="tbl tbl-stack"><thead><tr><th>Date</th><th>Montant</th><th>Moyen</th><th>Référence</th></tr></thead>
                <tbody>{s.payments.map((x) => <tr key={x.id}><td data-label="Date">{day(x.paidAt)}</td><td data-label="Montant" className="ltr-keep font-semibold">{money(x.amountCents, x.currency)}</td><td data-label="Moyen">{METHOD[x.method]}</td><td data-label="Référence" className="text-sm text-muted">{x.reference ?? '—'}</td></tr>)}</tbody></table>)}
          </section>
          <section className="panel xl:col-span-2" aria-label="Historique"><h3 className="text-base font-bold">Historique des changements</h3>
            <ul className="mt-2 divide-y divide-line text-sm">{s.events.map((ev) => <li key={ev.id} className="flex flex-wrap justify-between gap-2 py-2"><span>{EVENT[ev.kind] ?? ev.kind}{ev.toStatus ? ` → ${SUB_STATUS[ev.toStatus]?.label}` : ''}{ev.metadata && typeof ev.metadata.reason === 'string' ? ` (${ev.metadata.reason})` : ''}</span><span className="text-muted">{fmtDate(ev.createdAt)}</span></li>)}</ul></section>
        </div>
      )}

      <Dialog wide open={dlg === 'create'} onClose={() => setDlg(null)} title="Créer un abonnement" description="Les tarifs proviennent des offres configurées ; vous pouvez ajuster le prix et accorder une remise.">
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={(ev) => { ev.preventDefault(); act(() => api(`/v1/admin/merchants/${merchantId}/subscriptions`, { method: 'POST', body: { planId: c.planId || null, status: c.status, interval: c.interval, priceCents: toMinor(c.price || '0', c.currency), currency: c.currency, trialDays: Number(c.trialDays) || 0, discountCents: toMinor(c.discount || '0', c.currency), discountNote: c.discountNote || null } }), 'Abonnement créé.'); }}>
          <div className="sm:col-span-2"><label className="label" htmlFor="c1">Offre</label><select id="c1" className="field" value={c.planId} onChange={(ev) => pickPlan(ev.target.value)}><option value="">Personnalisé</option>{plans.map((pl) => <option key={pl.id} value={pl.id}>{pl.name} — {money(pl.priceCents, pl.currency)} / {pl.interval === 'YEARLY' ? 'an' : 'mois'}</option>)}</select></div>
          <div><label className="label" htmlFor="c2">Statut initial</label><select id="c2" className="field" value={c.status} onChange={(ev) => setC({ ...c, status: ev.target.value })}>{['PREPARATION', 'TRIAL', 'ACTIVE', 'PENDING_PAYMENT'].map((k) => <option key={k} value={k}>{SUB_STATUS[k].label}</option>)}</select></div>
          <div><label className="label" htmlFor="c3">Périodicité</label><select id="c3" className="field" value={c.interval} onChange={(ev) => setC({ ...c, interval: ev.target.value })}><option value="MONTHLY">Mensuel</option><option value="YEARLY">Annuel</option></select></div>
          <div><label className="label" htmlFor="c4">Prix</label><input id="c4" inputMode="decimal" className="field" required value={c.price} onChange={(ev) => setC({ ...c, price: ev.target.value })} /></div>
          <div><label className="label" htmlFor="c5">Devise</label><select id="c5" className="field" value={c.currency} onChange={(ev) => setC({ ...c, currency: ev.target.value })}><option value="EUR">EUR</option><option value="TND">TND</option></select></div>
          <div><label className="label" htmlFor="c6">Jours d’essai</label><input id="c6" type="number" min={0} max={365} className="field" value={c.trialDays} onChange={(ev) => setC({ ...c, trialDays: ev.target.value })} /></div>
          <div><label className="label" htmlFor="c7">Remise</label><input id="c7" inputMode="decimal" className="field" value={c.discount} onChange={(ev) => setC({ ...c, discount: ev.target.value })} /></div>
          <div className="sm:col-span-2"><label className="label" htmlFor="c8">Motif de la remise</label><input id="c8" className="field" maxLength={200} value={c.discountNote} onChange={(ev) => setC({ ...c, discountNote: ev.target.value })} /></div>
          <button className="btn btn-primary sm:col-span-2" disabled={busy}>{busy ? <Spinner /> : null}Créer</button>
        </form>
      </Dialog>
      <Dialog open={dlg === 'pay'} onClose={() => setDlg(null)} title="Enregistrer un paiement" description="Paiement réellement encaissé (aucun prélèvement automatique). Il solde la facture ouverte ou en crée une.">
        {s && <form className="grid gap-3" onSubmit={(ev) => { ev.preventDefault(); act(() => api(`/v1/admin/subscriptions/${s.id}/payments`, { method: 'POST', body: { amountCents: toMinor(p.amount, s.currency), method: p.method, paidAt: p.paidAt, reference: p.reference || null, note: p.note || null, extendPeriod: p.extendPeriod } }), 'Paiement enregistré.'); }}>
          <div className="grid grid-cols-2 gap-3"><div><label className="label" htmlFor="y1">Montant ({s.currency})</label><input id="y1" inputMode="decimal" className="field" required value={p.amount} onChange={(ev) => setP({ ...p, amount: ev.target.value })} /></div>
            <div><label className="label" htmlFor="y2">Date d’encaissement</label><input id="y2" type="date" max={today()} className="field" required value={p.paidAt} onChange={(ev) => setP({ ...p, paidAt: ev.target.value })} /></div></div>
          <div><label className="label" htmlFor="y3">Moyen de paiement</label><select id="y3" className="field" value={p.method} onChange={(ev) => setP({ ...p, method: ev.target.value })}>{Object.entries(METHOD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          <div><label className="label" htmlFor="y4">Référence (n° de virement, de chèque…)</label><input id="y4" className="field" maxLength={80} value={p.reference} onChange={(ev) => setP({ ...p, reference: ev.target.value })} /></div>
          <div><label className="label" htmlFor="y5">Note</label><input id="y5" className="field" maxLength={300} value={p.note} onChange={(ev) => setP({ ...p, note: ev.target.value })} /></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5 accent-[var(--brand)]" checked={p.extendPeriod} onChange={(ev) => setP({ ...p, extendPeriod: ev.target.checked })} />Prolonger la période et activer l’abonnement</label>
          <button className="btn btn-primary" disabled={busy}>{busy ? <Spinner /> : null}Enregistrer</button>
        </form>}
      </Dialog>
      <Dialog open={dlg === 'edit'} onClose={() => setDlg(null)} title="Modifier l’abonnement" description="Le prix modifié s’applique aux prochaines factures ; les factures émises ne changent pas.">
        {s && <form className="grid gap-3" onSubmit={(ev) => { ev.preventDefault(); act(() => api(`/v1/admin/subscriptions/${s.id}`, { method: 'PATCH', body: { priceCents: toMinor(e.price, s.currency), discountCents: toMinor(e.discount || '0', s.currency), discountNote: e.discountNote || null, renewAt: e.renewAt ? new Date(`${e.renewAt}T12:00:00Z`).toISOString() : null, endAt: e.endAt ? new Date(`${e.endAt}T12:00:00Z`).toISOString() : null } }), 'Abonnement modifié.'); }}>
          <div className="grid grid-cols-2 gap-3"><div><label className="label" htmlFor="z1">Prix ({s.currency})</label><input id="z1" inputMode="decimal" className="field" value={e.price} onChange={(ev) => setE({ ...e, price: ev.target.value })} /></div>
            <div><label className="label" htmlFor="z2">Remise</label><input id="z2" inputMode="decimal" className="field" value={e.discount} onChange={(ev) => setE({ ...e, discount: ev.target.value })} /></div></div>
          <div><label className="label" htmlFor="z3">Motif de la remise</label><input id="z3" className="field" maxLength={200} value={e.discountNote} onChange={(ev) => setE({ ...e, discountNote: ev.target.value })} /></div>
          <div className="grid grid-cols-2 gap-3"><div><label className="label" htmlFor="z4">Renouvellement</label><input id="z4" type="date" className="field" value={e.renewAt} onChange={(ev) => setE({ ...e, renewAt: ev.target.value })} /></div>
            <div><label className="label" htmlFor="z5">Fin de période</label><input id="z5" type="date" className="field" value={e.endAt} onChange={(ev) => setE({ ...e, endAt: ev.target.value })} /></div></div>
          <button className="btn btn-primary" disabled={busy}>Enregistrer</button>
        </form>}
      </Dialog>
    </div>
  );
}
