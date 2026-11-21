'use client';
import { LifeBuoy, ScrollText } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiError, api, fmtDate } from '@/lib/api';
import { Badge, EmptyState, Loading, Notice, PageHeader, Skeleton } from '@/components/ui';

interface Entry { id: string; action: string; createdAt: string; merchantId: string | null; actorUserId: string | null; targetType: string | null; metadata?: unknown }
interface Merchant { id: string; name: string }
const tone = (a: string) => (a.startsWith('merchant.status') || a.includes('revoked') ? 'warn' : a.startsWith('export') || a.startsWith('qr') ? 'cyan' : a.startsWith('operation') ? 'danger' : 'brand') as 'warn' | 'cyan' | 'danger' | 'brand';

export default function AuditPage() {
  const [rows, setRows] = useState<Entry[] | null>(null);
  const [merchants, setMerchants] = useState<Merchant[]>([]);
  const [mid, setMid] = useState('');
  const [filter, setFilter] = useState('');
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api<Merchant[]>('/v1/admin/merchants').then(setMerchants).catch(() => undefined); }, []);
  useEffect(() => { setRows(null); api<Entry[]>(`/v1/admin/audit?limit=200${mid ? `&merchantId=${mid}` : ''}`).then(setRows).catch((e) => setErr(e instanceof ApiError ? e.message : 'Erreur')); }, [mid]);
  const name = (id: string | null) => merchants.find((m) => m.id === id)?.name ?? '—';
  const shown = rows?.filter((r) => !filter || r.action.includes(filter.trim()));

  return (
    <div>
      <PageHeader title="Audit & support" subtitle="Toute intervention sensible est tracée. Ce journal ne contient ni e-mail, ni code, ni secret." />
      <Notice tone="info" className="mb-4"><LifeBuoy aria-hidden className="mr-1 inline h-4 w-4" />Corrections anciennes, cadeaux déjà utilisés, changement d’e-mail, demandes RGPD : suivre les procédures du runbook (jamais de modification directe en base). Les accès support sont limités au besoin réel.</Notice>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:max-w-2xl">
        <div><label className="label" htmlFor="am">Commerce</label><select id="am" className="field" value={mid} onChange={(e) => setMid(e.target.value)}><option value="">Tous les commerces</option>{merchants.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></div>
        <div><label className="label" htmlFor="af">Filtrer par action</label><input id="af" className="field" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="ex. merchant.status…" autoComplete="off" spellCheck={false} /></div>
      </div>
      {err && <Notice tone="danger">{err}</Notice>}
      {!rows && !err && <Loading><Skeleton className="h-48" /></Loading>}
      {shown?.length === 0 && <EmptyState icon={<ScrollText className="h-5 w-5" />} title="Aucune entrée" />}
      {shown && shown.length > 0 && (
        <div className="panel-flush">
          <table className="tbl tbl-stack">
            <thead><tr><th scope="col">Date</th><th scope="col">Action</th><th scope="col">Commerce</th></tr></thead>
            <tbody>{shown.map((r) => (
              <tr key={r.id}><td data-label="Date" className="whitespace-nowrap text-muted">{fmtDate(r.createdAt)}</td><td data-label="Action"><Badge tone={tone(r.action)}>{r.action}</Badge></td><td data-label="Commerce">{name(r.merchantId)}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}
