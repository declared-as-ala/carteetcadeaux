'use client';
import { Download, Gift, PackageCheck, ShoppingBag, UserPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { BarChart, KpiCard, Loading, Notice, PageHeader, Skeleton } from '@/components/ui';

interface Stats { from: string; to: string; timezone: string; signups: number; purchasesValidated: number; purchasesReversed: number; rewardsEarned: number; rewardsRedeemed: number }
interface Day { day: string; purchases: number; signups: number; rewardsEarned: number; rewardsRedeemed: number }
// Jour calendaire du navigateur (et non UTC) pour ne pas exclure les operations du soir.
const iso = (d: Date) => new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const SERIES = [
  { k: 'purchases', label: 'Achats validés' }, { k: 'signups', label: 'Inscriptions' },
  { k: 'rewardsEarned', label: 'Cadeaux gagnés' }, { k: 'rewardsRedeemed', label: 'Cadeaux utilisés' },
] as const;
const PRESETS = [{ label: '7 jours', d: 6 }, { label: '30 jours', d: 29 }, { label: '90 jours', d: 89 }];

export default function Dashboard() {
  const [from, setFrom] = useState(iso(new Date(Date.now() - 29 * 86400000)));
  const [to, setTo] = useState(iso(new Date()));
  const [s, setS] = useState<Stats | null>(null);
  const [days, setDays] = useState<Day[] | null>(null);
  const [serie, setSerie] = useState<(typeof SERIES)[number]['k']>('purchases');
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setErr(null); setS(null); setDays(null);
    Promise.all([api<Stats>(`/v1/manager/stats?from=${from}&to=${to}`), api<Day[]>(`/v1/manager/stats/daily?from=${from}&to=${to}`)])
      .then(([a, b]) => { setS(a); setDays(b); }).catch((e) => setErr(e instanceof ApiError ? e.message : 'Erreur'));
  }, [from, to]);
  const fmt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
  const cur = SERIES.find((x) => x.k === serie)!;

  return (
    <div>
      <PageHeader title="Tableau de bord" subtitle="Quatre indicateurs distincts sur la période choisie. Jours calculés dans le fuseau du commerce."
        actions={<a className="btn btn-ghost" href={`/api/v1/manager/export.csv?from=${from}&to=${to}`}><Download aria-hidden className="h-4 w-4" />Exporter (CSV)</a>} />

      <form className="panel mb-5 flex flex-wrap items-end gap-3" onSubmit={(e) => e.preventDefault()} aria-label="Période">
        <div className="min-w-[9.5rem] flex-1"><label className="label" htmlFor="f">Du</label><input id="f" type="date" className="field" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></div>
        <div className="min-w-[9.5rem] flex-1"><label className="label" htmlFor="t">Au (inclus)</label><input id="t" type="date" className="field" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></div>
        <div className="flex gap-2" role="group" aria-label="Périodes rapides">
          {PRESETS.map((p) => <button key={p.d} type="button" className="btn btn-ghost btn-sm" onClick={() => { setFrom(iso(new Date(Date.now() - p.d * 86400000))); setTo(iso(new Date())); }}>{p.label}</button>)}
        </div>
      </form>

      {err && <Notice tone="danger" className="mb-4">{err}</Notice>}

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {!s ? [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[118px]" />) : (<>
          <KpiCard label="Inscriptions" value={s.signups} icon={<UserPlus className="h-4 w-4" />} hint="Cartes créées sur la période." />
          <KpiCard label="Achats validés" value={s.purchasesValidated} icon={<ShoppingBag className="h-4 w-4" />} tone="cyan" hint="Achats confirmés par le personnel et non annulés." />
          <KpiCard label="Cadeaux gagnés" value={s.rewardsEarned} icon={<Gift className="h-4 w-4" />} tone="warn" hint="Cadeaux créés au seuil (hors annulés par correction)." />
          <KpiCard label="Cadeaux utilisés" value={s.rewardsRedeemed} icon={<PackageCheck className="h-4 w-4" />} tone="ok" hint="Cadeaux consommés au comptoir." />
        </>)}
      </dl>
      {s && s.purchasesReversed > 0 && <p className="mt-3 text-sm text-muted">{s.purchasesReversed} correction{s.purchasesReversed > 1 ? 's' : ''} d’achat sur la période (déjà exclue{s.purchasesReversed > 1 ? 's' : ''} des achats validés).</p>}

      <section className="panel mt-5" aria-labelledby="chart-t">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="chart-t" className="font-display text-lg font-bold">Activité par jour</h2>
          <div role="group" aria-label="Série affichée" className="flex flex-wrap gap-1.5">
            {SERIES.map((x) => (
              <button key={x.k} type="button" aria-pressed={serie === x.k} onClick={() => setSerie(x.k)}
                      className={`btn btn-sm !min-h-[44px] ${serie === x.k ? 'btn-dark' : 'btn-ghost'}`}>{x.label}</button>
            ))}
          </div>
        </div>
        <div className="mt-4">
          {!days ? <Loading><Skeleton className="h-40" /></Loading> : (
            <BarChart label={`${cur.label} par jour, du ${fmt.format(new Date(from))} au ${fmt.format(new Date(to))}`} unit="" height={176}
                      data={days.map((d) => ({ label: fmt.format(new Date(d.day)), value: d[serie] }))} />
          )}
        </div>
      </section>
      <p className="mt-3 text-xs text-muted">L’export ne contient que les données de votre commerce ; il est tracé. Les cellules sont protégées contre l’injection de formules.</p>
    </div>
  );
}
