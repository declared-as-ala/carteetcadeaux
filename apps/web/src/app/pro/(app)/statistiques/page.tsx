'use client';
import { FileSpreadsheet, Info, Printer } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, api, fmtDate } from '@/lib/api';
import { useRealtime } from '@/lib/realtime';
import { ExportLink, HBars, LineChart, PeriodPicker, Tabs, daysAgo, today } from '@/components/kit';
import { Badge, KpiCard, LiveIndicator, Loading, Notice, PageHeader, Skeleton } from '@/components/ui';

interface Summary {
  from: string; to: string; previous: Record<string, number | string>; totalClients: number; totalCards: number; inactiveClients: number; rewardsAvailable: number;
  newClients: number; stamps: number; activeClients: number; regularClients: number; rewardsEarned: number; rewardsRedeemed: number;
  avgVisits: number | null; returnRate: number | null; returnRateBase?: { returning: number; active: number; from: string; to: string }; multiPurchaseRate?: number | null; multiPurchaseClients?: number; purchases?: number; visitDays?: number; neverPurchased?: number; retentionRate: number | null; redemptionRate: number | null; avgDaysToReward: number | null; definitions: Record<string, string>;
}
interface Charts { weekday: { k: number; n: number }[]; hour: { k: number; n: number }[]; recurrence: { k: string; n: number }[]; daily: { day: string; stamps: number; signups: number; rewardsEarned: number; rewardsRedeemed: number }[] }
interface Op { id: string; at: string; type: string; client: string | null; actor: string | null; stampsAfter: number }
interface Staff { userId: string; name: string; role: string; status: string; stamps: number; rewardsValidated: number; corrections: number; lastActivityAt: string | null }
const DAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

function Delta({ cur, prev }: { cur: number; prev: unknown }) {
  const p = Number(prev);
  if (!Number.isFinite(p)) return null;
  const d = cur - p;
  return <span className={d > 0 ? 'text-ok' : d < 0 ? 'text-danger' : 'text-muted'}>{d > 0 ? '▲' : d < 0 ? '▼' : '='} {Math.abs(d)} vs période précédente ({p})</span>;
}

export default function Stats() {
  const [p, setP] = useState({ from: daysAgo(29), to: today() });
  const [tab, setTab] = useState<'kpi' | 'charts' | 'staff' | 'export'>('kpi');
  const [s, setS] = useState<Summary | null>(null);
  const [c, setC] = useState<Charts | null>(null);
  const [staff, setStaff] = useState<Staff[] | null>(null);
  const [recent, setRecent] = useState<Op[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const qs = `from=${p.from}&to=${p.to}`;
  const load = useCallback(() => {
    setErr(null);
    Promise.all([api<Summary>(`/v1/manager/insights/summary?${qs}`), api<Charts>(`/v1/manager/insights/charts?${qs}`), api<Staff[]>(`/v1/manager/insights/staff?${qs}`)])
      .then(([a, b, d]) => { setS(a); setC(b); setStaff(d); }).catch((e) => setErr(e instanceof ApiError ? e.message : 'Erreur'));
    api<Op[]>('/v1/manager/operations?limit=8').then(setRecent).catch(() => undefined);
  }, [qs]);
  useEffect(() => { load(); }, [load]);
  useRealtime({ 'ops.created': () => load() });
  const pct = (v: number | null) => (v === null ? '—' : `${v} %`);
  const def = (k: string) => s?.definitions[k];

  return (
    <div>
      <PageHeader title="Tableau de bord" subtitle="Calculées sur vos opérations réelles, dans le fuseau horaire du commerce. Chaque indicateur indique sa méthode de calcul."
        actions={<ExportLink href={`/api/v1/manager/export.csv?${qs}`}>Exporter les opérations (CSV)</ExportLink>} />
      <div className="panel mb-4 !p-4 no-print"><PeriodPicker from={p.from} to={p.to} onChange={setP} /></div>
      {err && <Notice tone="danger" className="mb-4">{err}</Notice>}
      <div className="no-print"><Tabs label="Statistiques" value={tab} onChange={setTab} tabs={[['kpi', 'Indicateurs'], ['charts', 'Graphiques'], ['staff', 'Salariés'], ['export', 'Exports']]} /></div>
      {!s || !c ? <Loading><Skeleton className="h-96" /></Loading> : (
        <>
          {tab === 'kpi' && (
            <div className="space-y-5">
              <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
                <section className="panel" aria-labelledby="apj"><h2 id="apj" className="text-lg font-bold">Activité par jour</h2>
                  <div className="mt-3"><LineChart title="Activité par jour" labels={c.daily.map((x) => x.day)} series={[{ name: 'Achats validés (tampons distribués)', color: 'var(--brand)', values: c.daily.map((x) => x.stamps) }, { name: 'Inscriptions', color: '#2563eb', values: c.daily.map((x) => x.signups) }]} /></div></section>
                <section className="panel" aria-labelledby="arc"><h2 id="arc" className="flex items-center gap-2 text-lg font-bold">Activité récente <LiveIndicator /></h2>
                  {recent.length === 0 ? <p className="mt-2 text-sm text-muted">Aucune opération pour l’instant.</p> : (
                    <ul aria-live="polite" className="mt-2 divide-y divide-line text-sm">{recent.map((o) => <li key={o.id} className="flex items-center justify-between gap-2 py-2"><span className="min-w-0 truncate"><Badge tone={o.type === 'PURCHASE' ? 'brand' : o.type === 'REWARD_REDEMPTION' ? 'ok' : 'warn'}>{o.type === 'PURCHASE' ? 'Achat' : o.type === 'REWARD_REDEMPTION' ? 'Cadeau' : 'Correction'}</Badge> {o.client ?? 'Client'}</span><span className="shrink-0 text-muted">{fmtDate(o.at)}</span></li>)}</ul>
                  )}</section>
              </div>
              <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <KpiCard label="Clients (total)" value={s.totalClients} hint={def('totalClients')} />
                <KpiCard label="Nouveaux clients" value={s.newClients} tone="cyan" hint={def('newClients')} />
                <KpiCard label="Clients actifs" value={s.activeClients} tone="ok" hint={def('activeClients')} />
                <KpiCard label="Clients réguliers" value={s.regularClients} tone="ok" hint={def('regularClients')} />
                <KpiCard label="Clients inactifs (30 j)" value={s.inactiveClients} tone="warn" hint={def('inactiveClients')} />
                <KpiCard label="Jamais d’achat" value={s.neverPurchased ?? 0} hint={def('neverPurchased')} />
                <KpiCard label="Achats de la période" value={s.purchases ?? s.stamps} hint={def('purchases')} />
                <KpiCard label="Tampons distribués" value={s.stamps} hint={def('stamps')} />
                <KpiCard label="Jours de visite" value={s.visitDays ?? 0} hint={def('visitDays')} />
                <KpiCard label="Cadeaux gagnés" value={s.rewardsEarned} tone="cyan" hint={def('rewardsEarned')} />
                <KpiCard label="Cadeaux utilisés" value={s.rewardsRedeemed} tone="ok" hint={def('rewardsRedeemed')} />
                <KpiCard label="Cadeaux disponibles" value={s.rewardsAvailable} hint={def('rewardsAvailable')} />
                <KpiCard label="Fréquence moyenne" value={s.avgVisits ?? '—'} hint={def('avgVisits')} />
                <KpiCard label="Taux de retour sur la période" value={s.returnRate === null ? 'Aucune donnée' : pct(s.returnRate)} hint={`${s.returnRateBase ? `${s.returnRateBase.returning} client(s) revenu(s) un autre jour sur ${s.returnRateBase.active} client(s) actif(s), du ${s.returnRateBase.from} au ${s.returnRateBase.to}. ` : ''}${def('returnRate')}`} />
                <KpiCard label="Clients avec plusieurs achats" value={s.multiPurchaseClients ?? '—'} hint={def('multiPurchaseClients')} />
                <KpiCard label="Taux de fidélisation" value={pct(s.retentionRate)} hint={def('retentionRate')} />
                <KpiCard label="Utilisation des cadeaux" value={pct(s.redemptionRate)} hint={def('redemptionRate')} />
                <KpiCard label="Délai moyen avant cadeau" value={s.avgDaysToReward === null ? '—' : `${s.avgDaysToReward} j`} hint={def('avgDaysToReward')} />
              </dl>
              <section className="panel" aria-labelledby="cmp"><h2 id="cmp" className="text-lg font-bold">Comparaison avec la période précédente</h2>
                <p className="text-sm text-muted">Du {String(s.previous.from)} au {String(s.previous.to)} (même durée).</p>
                <ul className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                  {([['Nouveaux clients', s.newClients, 'newClients'], ['Tampons distribués', s.stamps, 'stamps'], ['Clients actifs', s.activeClients, 'activeClients'], ['Cadeaux utilisés', s.rewardsRedeemed, 'rewardsRedeemed']] as const).map(([l, v, k]) => (
                    <li key={k} className="rounded-xl bg-paper px-3 py-2"><strong className="text-ink">{l} : {v}</strong><br /><Delta cur={v} prev={s.previous[k]} /></li>
                  ))}
                </ul></section>
            </div>
          )}
          {tab === 'charts' && (
            <div className="grid gap-5 xl:grid-cols-2">
              <section className="panel xl:col-span-2" aria-labelledby="c1"><h2 id="c1" className="text-lg font-bold">Évolution quotidienne</h2>
                <div className="mt-3"><LineChart title="Évolution quotidienne" labels={c.daily.map((x) => x.day)} series={[
                  { name: 'Achats validés (tampons distribués)', color: 'var(--brand)', values: c.daily.map((x) => x.stamps) },
                  { name: 'Inscriptions', color: '#2563eb', values: c.daily.map((x) => x.signups) },
                  { name: 'Cadeaux gagnés', color: 'var(--accent)', values: c.daily.map((x) => x.rewardsEarned) },
                  { name: 'Cadeaux utilisés', color: '#7c3aed', values: c.daily.map((x) => x.rewardsRedeemed) }]} /></div></section>
              <section className="panel" aria-labelledby="c2"><h2 id="c2" className="text-lg font-bold">Visites par jour de la semaine</h2><div className="mt-3"><HBars rows={c.weekday.map((w) => ({ label: DAYS[w.k - 1], value: w.n }))} /></div></section>
              <section className="panel" aria-labelledby="c3"><h2 id="c3" className="text-lg font-bold">Récurrence des visites</h2><p className="text-xs text-muted">Nombre de clients selon leur nombre de visites sur la période.</p><div className="mt-3"><HBars rows={c.recurrence.map((r) => ({ label: `${r.k} vis.`, value: r.n }))} /></div></section>
              <section className="panel xl:col-span-2" aria-labelledby="c4"><h2 id="c4" className="text-lg font-bold">Heures les plus fréquentées</h2>
                {(() => { const top = [...c.hour].sort((a, b) => b.n - a.n)[0]; return top?.n ? <p className="text-sm text-muted">Pic d’affluence : <strong className="text-ink">{top.k} h – {top.k + 1} h</strong> ({top.n} visites).</p> : <p className="text-sm text-muted">Pas encore de visite sur la période.</p>; })()}
                <div className="mt-3 grid gap-x-8 sm:grid-cols-2"><HBars rows={c.hour.slice(6, 15).map((h) => ({ label: `${h.k} h`, value: h.n }))} /><HBars rows={c.hour.slice(15, 24).map((h) => ({ label: `${h.k} h`, value: h.n }))} /></div></section>
            </div>
          )}
          {tab === 'staff' && staff && (
            <div className="panel-flush"><table className="tbl tbl-stack"><thead><tr><th>Membre</th><th>Tampons</th><th>Cadeaux validés</th><th>Corrections</th><th>Dernière activité</th></tr></thead>
              <tbody>{staff.map((m) => <tr key={m.userId}><td data-label="Membre" className="font-semibold">{m.name} <Badge tone={m.role === 'MANAGER' ? 'brand' : 'neutral'}>{m.role === 'MANAGER' ? 'Gérant' : 'Salarié'}</Badge>{m.status !== 'ACTIVE' && <Badge tone="danger">Révoqué</Badge>}</td>
                <td data-label="Tampons" className="tnum">{m.stamps}</td><td data-label="Cadeaux validés" className="tnum">{m.rewardsValidated}</td><td data-label="Corrections" className="tnum">{m.corrections}</td><td data-label="Dernière activité" className="text-sm text-muted">{m.lastActivityAt ? fmtDate(m.lastActivityAt) : '—'}</td></tr>)}</tbody></table>
              <p className="px-5 py-3 text-xs text-muted">Suivi des opérations de fidélité de la période. L’historique détaillé est disponible dans « Opérations ».</p></div>
          )}
          {tab === 'export' && (
            <section className="panel" aria-labelledby="ex"><h2 id="ex" className="text-lg font-bold">Exporter les statistiques</h2>
              <p className="mt-1 text-sm text-muted">Exports de votre seul commerce, tracés dans le journal d’audit. Les listes clients ne contiennent que le prénom (jamais l’e-mail).</p>
              <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                {([['summary', 'Indicateurs et définitions'], ['daily', 'Évolution quotidienne'], ['customers', 'Analyse des clients'], ['staff', 'Activité des salariés']] as const).map(([k, l]) => (
                  <li key={k} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-paper p-3"><span className="font-semibold">{l}</span>
                    <span className="flex gap-1"><ExportLink href={`/api/v1/manager/insights/export?dataset=${k}&format=csv&${qs}`}>CSV</ExportLink><a className="btn btn-ghost btn-sm" href={`/api/v1/manager/insights/export?dataset=${k}&format=xls&${qs}`}><FileSpreadsheet aria-hidden className="h-4 w-4" />Excel</a></span></li>
                ))}
              </ul>
              <button className="btn btn-primary mt-4" onClick={() => { setTab('kpi'); setTimeout(() => window.print(), 300); }}><Printer aria-hidden className="h-4 w-4" />Exporter en PDF (impression)</button>
              <p className="hint flex items-center gap-1"><Info aria-hidden className="h-3.5 w-3.5" />Le PDF utilise l’impression du navigateur : choisissez « Enregistrer au format PDF ».</p>
            </section>
          )}
        </>
      )}
    </div>
  );
}
