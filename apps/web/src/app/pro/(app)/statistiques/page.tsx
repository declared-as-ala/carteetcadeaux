'use client';
import { useEffect, useState } from 'react';
import { ApiError, api } from '@/lib/api';

interface Stats { from: string; to: string; timezone: string; signups: number; purchasesValidated: number; purchasesReversed: number; rewardsEarned: number; rewardsRedeemed: number }
const iso = (d: Date) => d.toISOString().slice(0, 10);

const KPIS: { k: keyof Stats; label: string; def: string }[] = [
  { k: 'signups', label: 'Inscriptions', def: 'Cartes créées sur la période.' },
  { k: 'purchasesValidated', label: 'Achats validés', def: 'Achats confirmés par le personnel et non annulés.' },
  { k: 'rewardsEarned', label: 'Cadeaux gagnés', def: 'Cadeaux créés au seuil (hors cadeaux annulés par correction).' },
  { k: 'rewardsRedeemed', label: 'Cadeaux utilisés', def: 'Cadeaux consommés au comptoir.' },
];

export default function Statistiques() {
  const [from, setFrom] = useState(iso(new Date(Date.now() - 29 * 86400000)));
  const [to, setTo] = useState(iso(new Date()));
  const [s, setS] = useState<Stats | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setErr(null);
    api<Stats>(`/v1/manager/stats?from=${from}&to=${to}`).then(setS).catch((e) => setErr(e instanceof ApiError ? e.message : 'Erreur'));
  }, [from, to]);

  return (
    <section>
      <h2 className="font-display text-3xl">Statistiques</h2>
      <form className="mt-3 grid grid-cols-2 gap-3" onSubmit={(e) => e.preventDefault()}>
        <div><label className="label" htmlFor="f">Du</label><input id="f" type="date" className="field" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></div>
        <div><label className="label" htmlFor="t">Au (inclus)</label><input id="t" type="date" className="field" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></div>
      </form>
      {err && <p role="alert" className="panel mt-3 text-danger">{err}</p>}
      <dl className="mt-4 grid grid-cols-2 gap-3">
        {KPIS.map((k) => (
          <div key={k.k} className="panel !p-4">
            <dt className="text-sm font-semibold">{k.label}</dt>
            <dd className="mt-1 font-display text-4xl">{s ? (s[k.k] as number) : '—'}</dd>
            <dd className="mt-1 text-xs text-muted">{k.def}</dd>
          </div>
        ))}
      </dl>
      {s && s.purchasesReversed > 0 && <p className="mt-3 text-sm text-muted">{s.purchasesReversed} correction{s.purchasesReversed > 1 ? 's' : ''} d’achat sur la période (déjà exclue{s.purchasesReversed > 1 ? 's' : ''} des achats validés).</p>}
      <p className="mt-2 text-xs text-muted">Jours calculés dans le fuseau du commerce{s ? ` (${s.timezone})` : ''}.</p>
      <a className="btn btn-ghost mt-5 w-full" href={`/api/v1/manager/export.csv?from=${from}&to=${to}`}>Exporter les opérations (CSV)</a>
      <p className="mt-2 text-xs text-muted">L’export ne contient que les données de votre commerce ; il est tracé. Les cellules sont protégées contre l’injection de formules.</p>
    </section>
  );
}
