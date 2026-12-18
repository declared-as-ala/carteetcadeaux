'use client';
import { Paperclip, Send } from 'lucide-react';
import { useState } from 'react';
import { ApiError, api, fmtDate } from '@/lib/api';
import { fileToBase64 } from './kit';
import { Badge, Notice, Spinner, cx } from './ui';

export interface Msg { id: string; body: string; fromSupport: boolean; author: string; createdAt: string; attachments: { id: string; filename: string; mime: string; size: number }[] }
export const TICKET_STATUS: Record<string, { label: string; tone: 'ok' | 'warn' | 'cyan' }> = { OPEN: { label: 'Ouvert', tone: 'warn' }, IN_PROGRESS: { label: 'En cours', tone: 'cyan' }, RESOLVED: { label: 'Résolu', tone: 'ok' } };
export const PRIORITY: Record<string, string> = { LOW: 'Basse', NORMAL: 'Normale', HIGH: 'Haute', URGENT: 'Urgente' };

/** Fil d'echanges + formulaire de reponse avec pieces jointes (PNG, JPEG, WebP, PDF ; 3 x 2 Mo). */
export function SupportThread({ messages, postUrl, onSent, extra }: { messages: Msg[]; postUrl: string; onSent: () => void; extra?: (body: Record<string, unknown>) => Record<string, unknown> }) {
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function send(e: React.FormEvent) {
    e.preventDefault(); setErr(null);
    if (files.some((f) => f.size > 2 * 1024 * 1024)) { setErr('Chaque pièce jointe doit faire 2 Mo maximum.'); return; }
    setBusy(true);
    try {
      const attachments = await Promise.all(files.map(async (f) => ({ filename: f.name, data: await fileToBase64(f) })));
      await api(postUrl, { method: 'POST', body: extra ? extra({ body, attachments }) : { body, attachments }, timeoutMs: 30000 });
      setBody(''); setFiles([]); onSent();
    } catch (x) { setErr(x instanceof ApiError ? x.message : 'Erreur'); } finally { setBusy(false); }
  }
  return (
    <div>
      <ol className="space-y-3">
        {messages.map((m) => (
          <li key={m.id} className={cx('max-w-[85%] rounded-2xl p-4', m.fromSupport ? 'ms-auto bg-brand-soft' : 'bg-white ring-1 ring-inset ring-line')}>
            <p className="flex flex-wrap items-center gap-2 text-xs text-muted"><strong className="text-ink">{m.author}</strong>{m.fromSupport && <Badge tone="brand">Support</Badge>}{fmtDate(m.createdAt)}</p>
            <p className="mt-1.5 whitespace-pre-line text-[15px] text-ink">{m.body}</p>
            {m.attachments.length > 0 && <ul className="mt-2 flex flex-wrap gap-2">{m.attachments.map((a) => <li key={a.id}><a className="badge badge-neutral !py-1.5 hover:underline" href={`/api/v1/support/attachments/${a.id}`}><Paperclip aria-hidden className="h-3.5 w-3.5" />{a.filename} ({Math.round(a.size / 1024)} Ko)</a></li>)}</ul>}
          </li>
        ))}
      </ol>
      <form onSubmit={send} className="panel mt-5 grid gap-3 !p-4">
        <label className="label" htmlFor="rb">Votre réponse</label>
        <textarea id="rb" className="field !min-h-[110px] py-3" required maxLength={8000} value={body} onChange={(e) => setBody(e.target.value)} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="btn btn-ghost btn-sm cursor-pointer"><Paperclip aria-hidden className="h-4 w-4" />Joindre ({files.length}/3)<input type="file" multiple accept="image/png,image/jpeg,image/webp,application/pdf" className="sr-only" onChange={(e) => setFiles([...(e.target.files ?? [])].slice(0, 3))} /></label>
          <button className="btn btn-primary" disabled={busy || !body.trim()}>{busy ? <Spinner /> : <Send aria-hidden className="h-4 w-4" />}Envoyer</button>
        </div>
        {files.length > 0 && <p className="text-xs text-muted">{files.map((f) => f.name).join(', ')}</p>}
        {err && <Notice tone="danger">{err}</Notice>}
      </form>
    </div>
  );
}
