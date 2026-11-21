'use client';
import { useEffect, useState } from 'react';
import { api, fmtDate } from '@/lib/api';
import { useProMe } from '@/lib/proContext';

interface Row { id: string; type: string; at: string; cardRef: string; stampsAfter: number; actor?: string; reason?: string | null }
const L: Record<string, string> = { PURCHASE: 'Achat validé', REWARD_REDEMPTION: 'Cadeau utilisé', PURCHASE_REVERSAL: 'Correction (annulation)' };

export default function Historique() {
  const me = useProMe();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api<Row[]>('/v1/pro/history?limit=50').then(setRows).catch(() => setErr('Chargement impossible. Vérifiez votre connexion.')); }, []);
  return (
    <section aria-labelledby="h-t">
      <h2 id="h-t" className="font-display text-3xl">Historique récent</h2>
      {err && <p role="alert" className="panel mt-3 text-danger">{err}</p>}
      {!rows && !err && <div className="mt-3 h-40 animate-pulse rounded-xl2 bg-line/50" aria-busy="true" aria-label="Chargement" />}
      {rows?.length === 0 && <p className="panel mt-3 text-muted">Aucune opération pour l’instant.</p>}
      <ul className="mt-3 space-y-2">
        {rows?.map((r) => (
          <li key={r.id} className="panel flex items-baseline justify-between gap-3 !p-4 text-sm">
            <span><strong>{L[r.type]}</strong> · carte …{r.cardRef}<br /><span className="text-muted">{fmtDate(r.at, me.merchant!.timezone)} · {r.actor}{r.reason ? ` · ${r.reason}` : ''}</span></span>
            <span className="font-display text-xl">{r.stampsAfter}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
