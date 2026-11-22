'use client';
import { Gift, History, RotateCcw, ShoppingBag } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useRealtime } from '@/lib/realtime';
import { api, fmtDate } from '@/lib/api';
import { EmptyState, Loading, Notice, PageHeader, Skeleton } from '@/components/ui';
import { useProMe } from '@/lib/proContext';

interface Row { id: string; type: string; at: string; cardRef: string; stampsAfter: number; actor?: string; reason?: string | null }
const L: Record<string, { t: string; icon: React.ReactNode; cls: string }> = {
  PURCHASE: { t: 'Achat validé', icon: <ShoppingBag className="h-4 w-4" />, cls: 'bg-brand-soft text-brand' },
  REWARD_REDEMPTION: { t: 'Cadeau utilisé', icon: <Gift className="h-4 w-4" />, cls: 'bg-ok-soft text-ok' },
  PURCHASE_REVERSAL: { t: 'Correction (annulation)', icon: <RotateCcw className="h-4 w-4" />, cls: 'bg-warn-soft text-warn' },
};

export default function Historique() {
  const me = useProMe();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => api<Row[]>('/v1/pro/history?limit=50').then((r) => { setRows(r); setErr(null); }).catch(() => setErr('Chargement impossible. Vérifiez votre connexion.')), []);
  useEffect(() => { load(); }, [load]);
  useRealtime({ 'ops.created': () => { load(); } }, () => { load(); });
  return (
    <section aria-labelledby="h-t">
      <PageHeader title="Historique récent" subtitle="Les 50 dernières opérations de votre commerce." />
      {err && <Notice tone="danger">{err}</Notice>}
      {!rows && !err && <Loading><div className="space-y-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-16" />)}</div></Loading>}
      {rows?.length === 0 && <EmptyState icon={<History className="h-5 w-5" />} title="Aucune opération">Les achats et cadeaux validés apparaîtront ici.</EmptyState>}
      <ul className="space-y-2">
        {rows?.map((r) => {
          const k = L[r.type];
          return (
            <li key={r.id} className="panel flex items-center gap-3 !p-3.5">
              <span aria-hidden className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${k.cls}`}>{k.icon}</span>
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-semibold">{k.t} <span className="font-normal text-muted">· carte …{r.cardRef}</span></p>
                <p className="truncate text-muted">{fmtDate(r.at, me.merchant!.timezone)} · {r.actor}{r.reason ? ` · ${r.reason}` : ''}</p>
              </div>
              <span className="tnum font-display text-xl font-bold" aria-label={`${r.stampsAfter} tampons`}>{r.stampsAfter}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
