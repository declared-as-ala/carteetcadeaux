'use client';
import { AlertTriangle } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api, fmtDate } from '@/lib/api';
import { useRealtime } from '@/lib/realtime';
import { ExportLink } from '@/components/kit';
import { Badge, EmptyState, Loading, PageHeader, Skeleton } from '@/components/ui';

interface Row { id: string; action: string; createdAt: string; actor: string | null; merchant: string | null; targetType: string | null; metadata: Record<string, unknown> | null; summary: string | null; ref: string | null; link: string | null }
const GROUPS: [string, string][] = [['', 'Toutes les actions'], ['auth.', 'Connexions et comptes'], ['merchant.', 'Commerces'], ['access.', 'Accès créés par l’admin'], ['membership.', 'Révocations'], ['invitation.', 'Invitations'], ['operation.', 'Corrections de tampons'], ['card.', 'Créations de cartes'], ['subscription.', 'Abonnements'], ['payment.', 'Paiements'], ['export.', 'Exports sensibles'], ['privacy.', 'Données personnelles'], ['alert.', 'Alertes de sécurité']];
const LABEL: Record<string, string> = {
  'auth.login_failed': 'Échec de connexion', 'auth.account_locked': 'Compte verrouillé', 'auth.admin_login': 'Connexion admin', 'auth.pro_login': 'Connexion pro', 'auth.admin_denied': 'Accès admin refusé',
  'alert.card_velocity': 'Volume anormal sur une carte', 'alert.staff_volume': 'Volume anormal d’un salarié', 'operation.reversed': 'Achat annulé (correction)',
};

export default function Audit() {
  const [f, setF] = useState({ action: '', alerts: '', from: '', to: '' });
  const [rows, setRows] = useState<Row[] | null>(null);
  const qs = new URLSearchParams(Object.entries({ ...f, limit: '300' }).filter(([, v]) => v)).toString();
  const load = useCallback(() => api<Row[]>(`/v1/admin/audit?${qs}`).then(setRows).catch(() => setRows([])), [qs]);
  useEffect(() => { load(); }, [load]);
  useRealtime({ 'security.alert': () => load() });
  return (
    <div>
      <PageHeader title="Audit & alertes" subtitle="Journal immuable des événements sensibles : connexions, échecs, modifications, corrections, paiements, exports et alertes d’activité inhabituelle."
        actions={<ExportLink href={`/api/v1/admin/audit.csv?${qs}`}>Exporter CSV</ExportLink>} />
      <div className="panel mb-4 grid gap-3 !p-4 sm:grid-cols-2 lg:grid-cols-4">
        <select className="field" aria-label="Type d’action" value={f.action} onChange={(e) => setF({ ...f, action: e.target.value })}>{GROUPS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <label className="flex min-h-[44px] items-center gap-2 text-sm font-semibold"><input type="checkbox" className="h-5 w-5 accent-[var(--brand)]" checked={f.alerts === '1'} onChange={(e) => setF({ ...f, alerts: e.target.checked ? '1' : '' })} /><AlertTriangle aria-hidden className="h-4 w-4 text-warn" />Alertes uniquement</label>
        <label className="text-xs font-bold text-muted">Du<input type="date" className="field !min-h-[40px]" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></label>
        <label className="text-xs font-bold text-muted">Au<input type="date" className="field !min-h-[40px]" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></label>
      </div>
      {!rows ? <Loading><Skeleton className="h-64" /></Loading> : rows.length === 0 ? <EmptyState title="Aucun événement" /> : (
        <div className="panel-flush"><table className="tbl tbl-stack"><thead><tr><th>Date</th><th>Événement</th><th>Acteur</th><th>Commerce</th><th>Détails</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.id}>
            <td data-label="Date" className="whitespace-nowrap text-sm">{fmtDate(r.createdAt)}</td>
            <td data-label="Événement">{r.action.startsWith('alert.') || r.action === 'auth.account_locked' ? <Badge tone="warn" dot>{LABEL[r.action] ?? r.action}</Badge> : <span>{LABEL[r.action] ?? <code className="text-[13px]">{r.action}</code>}</span>}</td>
            <td data-label="Acteur" className="text-sm [overflow-wrap:anywhere]">{r.actor ?? '—'}</td>
            <td data-label="Commerce" className="text-sm">{r.merchant ?? '—'}</td>
            <td data-label="Détails" className="max-w-[22rem] text-sm">{r.summary ? <span className="text-ink">{r.summary}</span> : r.ref ? <span className="text-muted">Réf. {r.ref}</span> : <span className="text-muted">—</span>}
              {r.link && <a className="ms-2 font-semibold text-brand underline" href={r.link}>Voir les opérations</a>}</td></tr>)}</tbody></table></div>
      )}
    </div>
  );
}
