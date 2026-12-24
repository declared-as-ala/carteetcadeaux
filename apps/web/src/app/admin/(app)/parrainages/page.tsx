'use client';
import { useEffect, useState } from 'react';
import { api, fmtDate } from '@/lib/api';
import { Badge, EmptyState, Loading, PageHeader, Skeleton } from '@/components/ui';

interface R { id: string; referrer: string; referee: string; status: string; flagReason: string | null; createdAt: string; rewardedAt: string | null; credit: { status: string; months: number; appliedUntil: string | null } | null; paymentReference: string | null }
const ST: Record<string, [string, 'warn' | 'ok' | 'danger']> = { PENDING: ['En attente du premier règlement', 'warn'], REWARDED: ['Mois accordé', 'ok'], FLAGGED: ['À régulariser', 'danger'] };

/** Suivi des parrainages : statut, date, lien vers le reglement a l'origine de l'attribution. Aucun droit n'est retire en silence. */
export default function Parrainages() {
  const [rows, setRows] = useState<R[] | null>(null);
  const [status, setStatus] = useState('');
  useEffect(() => { api<R[]>(`/v1/admin/referrals${status ? `?status=${status}` : ''}`).then(setRows).catch(() => setRows([])); }, [status]);
  return (
    <div className="max-w-5xl">
      <PageHeader title="Parrainages" subtitle="Un mois offert au parrain au premier règlement validé du filleul. Un remboursement ou un litige signale le dossier : la régularisation reste une décision tracée." />
      <div className="panel mb-4 !p-4"><select className="field max-w-xs" aria-label="Statut" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Tous</option>{Object.entries(ST).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}</select></div>
      {!rows ? <Loading><Skeleton className="h-40" /></Loading> : rows.length === 0 ? <EmptyState title="Aucun parrainage" /> : (
        <div className="panel-flush"><table className="tbl tbl-stack"><thead><tr><th>Date</th><th>Parrain</th><th>Filleul</th><th>Statut</th><th>Mois</th><th>Règlement</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.id}><td data-label="Date" className="text-sm">{fmtDate(r.createdAt)}</td><td data-label="Parrain">{r.referrer}</td><td data-label="Filleul">{r.referee}</td>
            <td data-label="Statut"><Badge tone={ST[r.status]?.[1]}>{ST[r.status]?.[0] ?? r.status}</Badge>{r.flagReason && <span className="block text-xs text-danger">{r.flagReason}</span>}</td>
            <td data-label="Mois" className="text-sm">{r.credit ? `${r.credit.months} · ${r.credit.status === 'APPLIED' ? `appliqué jusqu’au ${fmtDate(r.credit.appliedUntil!)}` : 'en attente'}` : '—'}</td>
            <td data-label="Règlement" className="font-mono text-xs">{r.paymentReference ?? '—'}</td></tr>)}</tbody></table></div>)}
    </div>
  );
}
