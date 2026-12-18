'use client';
import { LifeBuoy, Paperclip, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, api, fmtDate } from '@/lib/api';
import { useRealtime } from '@/lib/realtime';
import { fileToBase64 } from '@/components/kit';
import { PRIORITY, TICKET_STATUS } from '@/components/SupportThread';
import { Badge, Dialog, EmptyState, Loading, Notice, PageHeader, Skeleton, Spinner } from '@/components/ui';

interface T { id: string; number: number; subject: string; status: string; priority: string; updatedAt: string }

export default function Support() {
  const router = useRouter();
  const [rows, setRows] = useState<T[] | null>(null);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ subject: '', body: '', priority: 'NORMAL' });
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => api<T[]>('/v1/pro/support/tickets').then(setRows).catch(() => setRows([])), []);
  useEffect(() => { load(); }, [load]);
  useRealtime({ 'support.reply': () => load() });
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(null);
    if (files.some((x) => x.size > 2 * 1024 * 1024)) { setErr('Chaque pièce jointe doit faire 2 Mo maximum.'); return; }
    setBusy(true);
    try {
      const attachments = await Promise.all(files.map(async (x) => ({ filename: x.name, data: await fileToBase64(x) })));
      const t = await api<T>('/v1/pro/support/tickets', { method: 'POST', body: { ...f, attachments }, timeoutMs: 30000 });
      router.push(`/pro/support/${t.id}`);
    } catch (x) { setErr(x instanceof ApiError ? x.message : 'Erreur'); } finally { setBusy(false); }
  }
  return (
    <div>
      <PageHeader title="Support" subtitle="Une question, un problème ? Ouvrez une demande : l’équipe Carte & Cadeaux vous répond ici et par e-mail."
        actions={<button className="btn btn-primary" onClick={() => setOpen(true)}><Plus aria-hidden className="h-4 w-4" />Nouvelle demande</button>} />
      {!rows ? <Loading><Skeleton className="h-40" /></Loading> : rows.length === 0 ? <EmptyState icon={<LifeBuoy className="h-5 w-5" />} title="Aucune demande" action={<button className="btn btn-primary mt-2" onClick={() => setOpen(true)}>Ouvrir une demande</button>} /> : (
        <ul className="space-y-2">{rows.map((t) => (
          <li key={t.id}><Link href={`/pro/support/${t.id}`} className="panel lift flex flex-wrap items-center justify-between gap-3 !py-4">
            <span><span className="font-mono text-sm text-muted">#{t.number}</span> <span className="font-semibold text-ink">{t.subject}</span><span className="block text-xs text-muted">Mis à jour {fmtDate(t.updatedAt)}</span></span>
            <span className="flex gap-1.5"><Badge tone={t.priority === 'URGENT' ? 'danger' : t.priority === 'HIGH' ? 'warn' : 'neutral'}>{PRIORITY[t.priority]}</Badge><Badge tone={TICKET_STATUS[t.status].tone} dot>{TICKET_STATUS[t.status].label}</Badge></span></Link></li>
        ))}</ul>
      )}
      <Dialog wide open={open} onClose={() => !busy && setOpen(false)} title="Nouvelle demande de support">
        <form onSubmit={submit} className="grid gap-3">
          <div><label className="label" htmlFor="s1">Objet</label><input id="s1" className="field" required minLength={3} maxLength={140} value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></div>
          <div><label className="label" htmlFor="s2">Priorité</label><select id="s2" className="field" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}>{Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          <div><label className="label" htmlFor="s3">Description</label><textarea id="s3" className="field !min-h-[140px] py-3" required minLength={5} maxLength={8000} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></div>
          <label className="btn btn-ghost cursor-pointer justify-self-start"><Paperclip aria-hidden className="h-4 w-4" />Pièces jointes ({files.length}/3)<input type="file" multiple accept="image/png,image/jpeg,image/webp,application/pdf" className="sr-only" onChange={(e) => setFiles([...(e.target.files ?? [])].slice(0, 3))} /></label>
          {files.length > 0 && <p className="text-xs text-muted">{files.map((x) => x.name).join(', ')} — PNG, JPEG, WebP ou PDF, 2 Mo maximum chacun.</p>}
          {err && <Notice tone="danger">{err}</Notice>}
          <button className="btn btn-primary" disabled={busy}>{busy ? <Spinner /> : null}Envoyer la demande</button>
        </form>
      </Dialog>
    </div>
  );
}
