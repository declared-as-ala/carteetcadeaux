'use client';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { use, useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useRealtime } from '@/lib/realtime';
import { Msg, PRIORITY, SupportThread, TICKET_STATUS } from '@/components/SupportThread';
import { Loading, Notice, PageHeader, Skeleton } from '@/components/ui';

interface T { id: string; number: number; subject: string; status: string; priority: string; merchant: { id: string; name: string }; messages: Msg[] }

export default function AdminTicket({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [t, setT] = useState<T | null>(null);
  const [nextStatus, setNextStatus] = useState('IN_PROGRESS');
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => api<T>(`/v1/admin/support/tickets/${id}`).then((x) => { setT(x); setNextStatus(x.status === 'OPEN' ? 'IN_PROGRESS' : x.status); }).catch(() => setErr('Demande introuvable.')), [id]);
  useEffect(() => { load(); }, [load]);
  useRealtime({ 'support.message': (e) => { if (e.ticketId === id) load(); } });
  const set = (body: Record<string, string>) => api(`/v1/admin/support/tickets/${id}/status`, { method: 'POST', body }).then(load);
  if (err) return <Notice tone="danger">{err}</Notice>;
  if (!t) return <Loading><Skeleton className="h-64" /></Loading>;
  return (
    <div className="max-w-3xl">
      <Link href="/admin/support" className="mb-3 inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink"><ArrowLeft aria-hidden className="h-4 w-4 rtl:rotate-180" />Support</Link>
      <PageHeader title={t.subject} eyebrow={`#${t.number} · ${t.merchant.name}`} subtitle={<Link className="underline" href={`/admin/commerces/${t.merchant.id}`}>Fiche du commerce</Link>} />
      <div className="panel mb-5 flex flex-wrap items-end gap-3 !p-4">
        <label className="text-xs font-bold text-muted">Statut<select className="field !min-h-[40px]" value={t.status} onChange={(e) => set({ status: e.target.value })}>{Object.entries(TICKET_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></label>
        <label className="text-xs font-bold text-muted">Priorité<select className="field !min-h-[40px]" value={t.priority} onChange={(e) => set({ priority: e.target.value })}>{Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="text-xs font-bold text-muted">Statut après réponse<select className="field !min-h-[40px]" value={nextStatus} onChange={(e) => setNextStatus(e.target.value)}>{Object.entries(TICKET_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></label>
      </div>
      <SupportThread messages={t.messages} postUrl={`/v1/admin/support/tickets/${id}/messages`} onSent={load} extra={(b) => ({ ...b, status: nextStatus })} />
    </div>
  );
}
