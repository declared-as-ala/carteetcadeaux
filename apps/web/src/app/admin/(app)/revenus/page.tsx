'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, fmtDate } from '@/lib/api';
import { daysAgo, money, today } from '@/components/kit';
import { Badge, Loading, PageHeader, Skeleton } from '@/components/ui';

interface Cur { invoiced: number; collected: number; refunds: number; net: number; pendingVerification: { amount: number; count: number }; paidActive: number; trialsRunning: number; newSubscribers: number; renewalsDone: number; renewalsUpcoming: { count: number; expectedAmount: number }; unpaid: number; series: { k: string; v: number }[]; byMethod: { k: string; v: number }[] }
interface Rev { from: string; to: string; granularity: string; perCurrency: Record<string, Cur>; lines: { id: string; paidAt: string; amountCents: number; currency: string; method: string; reference: string | null; merchant: string; country: string; plan: string | null; periodMonths: number; refunded: boolean }[]; definitions: Record<string, string> }
const CUR: Record<string, string> = { TND: 'Dinars tunisiens (DT)', EUR: 'Euros (€)' };

function Kpi({ label, value, def, tone }: { label: string; value: string | number; def?: string; tone?: string }) {
  return <div className="kpi"><dt className="kpi-label">{label}</dt><dd className={`kpi-value ltr-keep ${tone ?? ''}`}>{value}</dd>{def && <dd className="mt-1 text-xs leading-snug text-muted">{def}</dd>}</div>;
}

/** Revenus (Super Admin) : DT et euros ventiles separement, sans addition ni conversion ; abonnements uniquement, demonstrations exclues. */
export default function Revenus() {
  const [f, setF] = useState({ from: daysAgo(365), to: today(), country: '', currency: '', plan: '', method: '', granularity: 'month' });
  const [d, setD] = useState<Rev | null>(null);
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const load = useCallback(() => api<Rev>(`/v1/admin/revenue?${qs}`).then(setD).catch(() => setD(null)), [qs]);
  useEffect(() => { load(); }, [load]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const preset = (m: number) => setF({ ...f, from: daysAgo(m), to: today() });
  return (
    <div className="max-w-6xl">
      <PageHeader title="Revenus" subtitle="Abonnements uniquement : les impressions sont suivies séparément. Les montants en DT et en euros ne sont jamais additionnés ni convertis."
        actions={<a className="btn btn-ghost" href={`/api/v1/admin/revenue.csv?${qs}`}>Exporter CSV</a>} />
      <div className="panel mb-4 grid gap-3 !p-4 sm:grid-cols-3 lg:grid-cols-6">
        <label className="text-xs font-bold text-muted">Du<input type="date" className="field !min-h-[40px]" value={f.from} onChange={set('from')} /></label>
        <label className="text-xs font-bold text-muted">Au<input type="date" className="field !min-h-[40px]" value={f.to} onChange={set('to')} /></label>
        <label className="text-xs font-bold text-muted">Pays<select className="field !min-h-[40px]" value={f.country} onChange={set('country')}><option value="">Tous</option><option value="TN">Tunisie</option><option value="FR">France</option><option value="BE">Belgique</option></select></label>
        <label className="text-xs font-bold text-muted">Devise<select className="field !min-h-[40px]" value={f.currency} onChange={set('currency')}><option value="">DT et €</option><option value="TND">DT</option><option value="EUR">€</option></select></label>
        <label className="text-xs font-bold text-muted">Formule<select className="field !min-h-[40px]" value={f.plan} onChange={set('plan')}><option value="">Toutes</option><option value="trimestriel-tn">Trimestriel DT</option><option value="annuel-tn">Annuel DT</option><option value="trimestriel-eu">Trimestriel €</option><option value="annuel-eu">Annuel €</option></select></label>
        <label className="text-xs font-bold text-muted">Moyen<select className="field !min-h-[40px]" value={f.method} onChange={set('method')}><option value="">Tous</option>{['D17', 'TRANSFER', 'BANK_DEPOSIT', 'MONEY_ORDER', 'PAYPAL', 'CASH', 'CHEQUE', 'OTHER'].map((m) => <option key={m}>{m}</option>)}</select></label>
        <div className="flex flex-wrap gap-2 sm:col-span-3 lg:col-span-6">{[['Ce mois', 31], ['Trimestre', 92], ['Année', 365]].map(([l, n]) => <button key={l} type="button" className="btn btn-ghost btn-sm" onClick={() => preset(n as number)}>{l}</button>)}
          <label className="flex items-center gap-2 text-sm font-semibold">Vue<select className="field !min-h-[36px] w-auto" aria-label="Granularité" value={f.granularity} onChange={set('granularity')}><option value="month">Mois</option><option value="quarter">Trimestre</option><option value="year">Année</option></select></label></div>
      </div>
      {!d ? <Loading><Skeleton className="h-96" /></Loading> : (
        <div className="space-y-6">
          {Object.entries(d.perCurrency).map(([c, v]) => (
            <section key={c} aria-labelledby={`c-${c}`} data-testid={`rev-${c}`}>
              <h2 id={`c-${c}`} className="mb-2 text-lg font-extrabold text-brand">{CUR[c]}</h2>
              <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Kpi label="Chiffre d’affaires facturé" value={money(v.invoiced, c)} def={d.definitions.invoiced} />
                <Kpi label="Encaissements confirmés" value={money(v.collected, c)} def={d.definitions.collected} tone="text-ok" />
                <Kpi label="Remboursements" value={money(v.refunds, c)} def={d.definitions.refunds} />
                <Kpi label="Encaissements nets" value={money(v.net, c)} def={d.definitions.net} />
                <Kpi label="À vérifier (non reçu)" value={`${money(v.pendingVerification.amount, c)} · ${v.pendingVerification.count}`} def={d.definitions.pendingVerification} tone="text-warn" />
                <Kpi label="Abonnements payants actifs" value={v.paidActive} /><Kpi label="Essais en cours" value={v.trialsRunning} />
                <Kpi label="Nouveaux abonnés" value={v.newSubscribers} /><Kpi label="Renouvellements effectués" value={v.renewalsDone} />
                <Kpi label="Renouvellements à venir (30 j)" value={`${v.renewalsUpcoming.count} · ${money(v.renewalsUpcoming.expectedAmount, c)}`} />
                <Kpi label="Impayés échus" value={v.unpaid} def={d.definitions.unpaid} tone="text-danger" />
              </dl>
              {v.series.length > 0 && (
                <div className="panel mt-3"><h3 className="font-bold">Évolution des encaissements nets</h3>
                  <ul className="mt-2 grid gap-1 text-sm">{v.series.map((p) => { const max = Math.max(...v.series.map((x) => x.v), 1); return (
                    <li key={p.k} className="grid grid-cols-[5.5rem_1fr_auto] items-center gap-2"><span className="text-muted">{p.k}</span><span aria-hidden className="h-3 rounded bg-brand" style={{ width: `${Math.max(2, (p.v / max) * 100)}%` }} /><span className="ltr-keep font-semibold">{money(p.v, c)}</span></li>); })}</ul></div>)}
            </section>))}
          <section className="panel-flush" aria-labelledby="rl"><h2 id="rl" className="px-5 pt-4 text-lg font-bold">Règlements ({d.lines.length})</h2>
            <p className="px-5 text-xs text-muted">{d.definitions.access} {d.definitions.scope}</p>
            <table className="tbl tbl-stack"><thead><tr><th>Date de règlement</th><th>Commerce</th><th>Formule</th><th>Moyen</th><th>Montant</th></tr></thead>
              <tbody>{d.lines.map((l) => <tr key={l.id}><td data-label="Date" className="text-sm">{fmtDate(l.paidAt)}</td><td data-label="Commerce">{l.merchant}<span className="block text-xs text-muted">{l.country}</span></td><td data-label="Formule" className="text-sm">{l.plan ?? '—'} · {l.periodMonths} mois</td><td data-label="Moyen" className="text-sm">{l.method}{l.reference && <span className="block font-mono text-xs text-muted">{l.reference}</span>}</td>
                <td data-label="Montant" className="ltr-keep font-semibold">{money(l.amountCents, l.currency)}{l.refunded && <Badge tone="danger">Remboursé</Badge>}</td></tr>)}</tbody></table>
          </section>
        </div>)}
    </div>
  );
}
