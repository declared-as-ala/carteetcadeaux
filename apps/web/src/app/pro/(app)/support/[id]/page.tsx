'use client';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { use, useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useRealtime } from '@/lib/realtime';
import { Msg, PRIORITY, SupportThread, TICKET_STATUS } from '@/components/SupportThread';
import { Badge, Loading, Notice, PageHeader, Skeleton } from '@/components/ui';

export default function Ticket({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [t, setT] = useState<{ number: number; subject: string; status: string; priority: string; messages: Msg[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => api<NonNullable<typeof t>>(`/v1/pro/support/tickets/${id}`).then(setT).catch(() => setErr('Demande introuvable.')), [id]);
  useEffect(() => { load(); }, [load]);
  useRealtime({ 'support.reply': (e) => { if (e.ticketId === id) load(); } });
  if (err) return <Notice tone="danger">{err}</Notice>;
  if (!t) return <Loading><Skeleton className="h-64" /></Loading>;
  return (
    <div className="max-w-3xl">
      <Link href="/pro/support" className="mb-3 inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink"><ArrowLeft aria-hidden className="h-4 w-4 rtl:rotate-180" />Support</Link>
      <PageHeader title={t.subject} eyebrow={`Demande #${t.number}`} subtitle={<span className="flex gap-1.5"><Badge tone={TICKET_STATUS[t.status].tone} dot>{TICKET_STATUS[t.status].label}</Badge><Badge>{PRIORITY[t.priority]}</Badge></span>} />
      <SupportThread messages={t.messages} postUrl={`/v1/pro/support/tickets/${id}/messages`} onSent={load} />
    </div>
  );
}
