'use client';
import { LifeBuoy } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api, fmtDate } from '@/lib/api';
import { useRealtime } from '@/lib/realtime';
import { PRIORITY, TICKET_STATUS } from '@/components/SupportThread';
import { Badge, EmptyState, Loading, PageHeader, Skeleton } from '@/components/ui';

interface T { id: string; number: number; subject: string; status: string; priority: string; updatedAt: string; merchant: { id: string; name: string }; messages: number }

export default function AdminSupport() {
  const [f, setF] = useState({ status: '', priority: '', q: '' });
  const [rows, setRows] = useState<T[] | null>(null);
  const load = useCallback(() => { const p = new URLSearchParams(Object.entries(f).filter(([, v]) => v)); api<T[]>(`/v1/admin/support/tickets?${p}`).then(setRows).catch(() => setRows([])); }, [f]);
  useEffect(() => { const h = setTimeout(load, 200); return () => clearTimeout(h); }, [load]);
  useRealtime({ 'support.ticket': () => load(), 'support.message': () => load() });
  return (
    <div>
      <PageHeader title="Support" subtitle="Demandes des commerçants : réponse, priorité et statut. Les nouvelles demandes apparaissent en temps réel." />
      <div className="panel mb-4 grid gap-3 !p-4 sm:grid-cols-3">
        <input className="field" type="search" placeholder="Objet, commerce ou n°…" aria-label="Rechercher" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
        <select className="field" aria-label="Statut" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="">Tous les statuts</option>{Object.entries(TICKET_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
        <select className="field" aria-label="Priorité" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}><option value="">Toutes priorités</option>{Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      </div>
      {!rows ? <Loading><Skeleton className="h-48" /></Loading> : rows.length === 0 ? <EmptyState icon={<LifeBuoy className="h-5 w-5" />} title="Aucune demande">Aucune demande ne correspond aux filtres.</EmptyState> : (
        <div className="panel-flush"><table className="tbl tbl-stack"><thead><tr><th>N°</th><th>Objet</th><th>Commerce</th><th>Priorité</th><th>Statut</th><th>Mis à jour</th></tr></thead>
          <tbody>{rows.map((t) => <tr key={t.id}>
            <td data-label="N°" className="font-mono">#{t.number}</td>
            <td data-label="Objet"><Link className="font-semibold text-ink hover:text-brand" href={`/admin/support/${t.id}`}>{t.subject}</Link><span className="block text-xs text-muted">{t.messages} message(s)</span></td>
            <td data-label="Commerce">{t.merchant.name}</td>
            <td data-label="Priorité"><Badge tone={t.priority === 'URGENT' ? 'danger' : t.priority === 'HIGH' ? 'warn' : 'neutral'}>{PRIORITY[t.priority]}</Badge></td>
            <td data-label="Statut"><Badge tone={TICKET_STATUS[t.status].tone} dot>{TICKET_STATUS[t.status].label}</Badge></td>
            <td data-label="Mis à jour" className="text-sm text-muted">{fmtDate(t.updatedAt)}</td></tr>)}</tbody></table></div>
      )}
    </div>
  );
}
