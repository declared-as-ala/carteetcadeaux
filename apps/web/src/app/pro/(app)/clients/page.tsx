'use client';
import { Gift, Search, Users } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useRealtime } from '@/lib/realtime';
import { ApiError, api, fmtDate } from '@/lib/api';
import { Badge, EmptyState, Loading, Notice, PageHeader, Skeleton } from '@/components/ui';
import { useProMe } from '@/lib/proContext';

interface Row { cardRef: string; firstName: string | null; stampCount: number; rewardsAvailable: number; purchases: number; joinedAt: string; lastActivityAt: string | null }

export default function Clients() {
  const me = useProMe();
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [threshold, setThreshold] = useState(10);
  const load = useCallback(() => {
    setErr(null);
    return api<Row[]>(`/v1/manager/customers?q=${encodeURIComponent(q)}`).then(setRows).catch((e) => setErr(e instanceof ApiError ? e.message : 'Erreur'));
  }, [q]);
  useEffect(() => { const t = setTimeout(() => { load(); }, q ? 250 : 0); return () => clearTimeout(t); }, [q, load]);
  useRealtime({ 'ops.created': () => { load(); } }, () => { load(); });
  useEffect(() => { api<{ threshold?: number }>(`/v1/public/merchants/${me.merchant!.slug}`).then((m) => m.threshold && setThreshold(m.threshold)).catch(() => undefined); }, [me.merchant]);
  const tz = me.merchant!.timezone;

  return (
    <div>
      <PageHeader title="Clients" subtitle="Les clients inscrits à votre programme. Aucune adresse e-mail n’est affichée." />
      <div className="relative mb-4 max-w-md">
        <label htmlFor="cq" className="sr-only">Rechercher par prénom</label>
        <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray" />
        <input id="cq" className="field !pl-10" type="search" placeholder="Rechercher par prénom…" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" spellCheck={false} />
      </div>
      {err && <Notice tone="danger">{err}</Notice>}
      {!rows && !err && <Loading><Skeleton className="h-48" /></Loading>}
      {rows?.length === 0 && <EmptyState icon={<Users className="h-5 w-5" />} title={q ? 'Aucun résultat' : 'Pas encore de client'}>{q ? 'Essayez un autre prénom.' : 'Les clients apparaissent ici dès qu’ils créent leur carte via le QR de l’affiche.'}</EmptyState>}
      {rows && rows.length > 0 && (
        <div className="panel-flush">
          <table className="tbl tbl-stack">
            <thead><tr><th scope="col">Client</th><th scope="col">Progression</th><th scope="col">Cadeaux</th><th scope="col">Achats</th><th scope="col">Dernier passage</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.cardRef}>
                  <td data-label="Client"><span className="font-semibold">{r.firstName ?? `Carte …${r.cardRef.slice(-4)}`}</span></td>
                  <td data-label="Progression"><span className="tnum font-semibold">{r.stampCount}</span><span className="text-muted tnum"> / {threshold}</span></td>
                  <td data-label="Cadeaux">{r.rewardsAvailable > 0 ? <Badge tone="cyan"><Gift aria-hidden className="h-3 w-3" />{r.rewardsAvailable} dispo.</Badge> : <span className="text-muted">—</span>}</td>
                  <td data-label="Achats" className="tnum">{r.purchases}</td>
                  <td data-label="Dernier passage" className="text-muted">{r.lastActivityAt ? fmtDate(r.lastActivityAt, tz) : `Inscrit le ${fmtDate(r.joinedAt, tz)}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
