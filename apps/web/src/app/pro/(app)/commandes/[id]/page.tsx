'use client';
import { ArrowLeft, Download, RotateCcw } from 'lucide-react';
import Link from 'next/link';
import { use, useCallback, useEffect, useState } from 'react';
import { ApiError, api, fmtDate } from '@/lib/api';
import { PrintBadge, PrintHistory, PrintOrder, PrintSummary } from '@/components/PrintBits';
import { Loading, Notice, PageHeader, Skeleton, Spinner } from '@/components/ui';

export default function Commande({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [o, setO] = useState<PrintOrder | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [comment, setComment] = useState('');
  const [note, setNote] = useState('');
  const load = useCallback(() => api<PrintOrder>(`/v1/manager/print/orders/${id}`).then(setO).catch(() => setMsg({ ok: false, t: 'Demande introuvable.' })), [id]);
  useEffect(() => { load(); }, [load]);
  async function act(fn: () => Promise<unknown>, ok: string) { setBusy(true); setMsg(null); try { await fn(); setMsg({ ok: true, t: ok }); setComment(''); await load(); } catch (e) { setMsg({ ok: false, t: e instanceof ApiError ? e.message : 'Erreur' }); } finally { setBusy(false); } }
  if (!o) return msg ? <Notice tone="danger">{msg.t}</Notice> : <Loading><Skeleton className="h-64" /></Loading>;
  const last = o.proofs[0];
  return (
    <div className="max-w-4xl">
      <Link href="/pro/commandes" className="mb-3 inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink"><ArrowLeft aria-hidden className="h-4 w-4 rtl:rotate-180" />Mes commandes</Link>
      <PageHeader title={`${o.productLabel}${o.format ? ` · ${o.format}` : ''} × ${o.quantity}`} eyebrow={o.reference} subtitle={<PrintBadge s={o.status} />}
        actions={<Link className="btn btn-ghost btn-sm" href={`/pro/commandes?nouveau=1&produit=${o.product}`}><RotateCcw aria-hidden className="h-4 w-4" />Commander à nouveau</Link>} />
      {msg && <Notice tone={msg.ok ? 'ok' : 'danger'} className="mb-4">{msg.t}</Notice>}
      {o.status === 'RECEIVED' && <Notice tone="info" className="mb-4">Demande transmise à Art Vision{o.notifiedAt ? '' : ' (envoi de la notification en attente : l’équipe la verra dans son espace)'}. Vous recevrez un devis, livraison comprise.</Notice>}
      <div className="grid gap-5 lg:grid-cols-[1fr_18rem]">
        <section className="panel space-y-4">
          <PrintSummary o={o} />
          {o.status === 'QUOTED' && (
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-primary" disabled={busy} onClick={() => act(() => api(`/v1/manager/print/orders/${id}/quote`, { method: 'POST', body: { decision: 'ACCEPT' } }), 'Devis accepté. Art Vision va préparer le bon à tirer.')}>{busy ? <Spinner /> : null}Accepter le devis</button>
              <button className="btn btn-ghost !text-danger" disabled={busy} onClick={() => act(() => api(`/v1/manager/print/orders/${id}/quote`, { method: 'POST', body: { decision: 'REFUSE' } }), 'Devis refusé.')}>Refuser</button>
            </div>
          )}
          {last && (
            <div className="rounded-2xl border border-line p-4">
              <p className="font-bold text-ink">Bon à tirer — version {last.version} <span className="text-sm font-normal text-muted">({fmtDate(last.createdAt)})</span></p>
              {last.note && <p className="mt-1 text-sm text-muted">{last.note}</p>}
              <a className="btn btn-ghost btn-sm mt-2" href={`/api/v1/print/proofs/${last.id}`}><Download aria-hidden className="h-4 w-4" />Télécharger le BAT</a>
              {o.status === 'PROOF_PENDING' && !last.decision ? (
                <div className="mt-3 grid gap-2">
                  <label className="label" htmlFor="bc">Correction demandée (obligatoire pour une correction)</label>
                  <textarea id="bc" className="field !min-h-[70px] py-2" maxLength={1500} value={comment} onChange={(e) => setComment(e.target.value)} />
                  <div className="flex flex-wrap gap-2">
                    <button className="btn btn-primary" disabled={busy} onClick={() => act(() => api(`/v1/manager/print/orders/${id}/proof`, { method: 'POST', body: { version: last.version, decision: 'APPROVED' } }), 'BAT validé : l’impression peut être lancée.')}>Valider cette version pour impression</button>
                    <button className="btn btn-ghost" disabled={busy || !comment.trim()} onClick={() => act(() => api(`/v1/manager/print/orders/${id}/proof`, { method: 'POST', body: { version: last.version, decision: 'CHANGES', comment } }), 'Correction demandée. Un nouveau BAT vous sera envoyé.')}>Demander une correction</button>
                  </div>
                  <p className="hint">Toute nouvelle version du BAT devra être validée à nouveau. Rien n’est imprimé sans votre validation explicite.</p>
                </div>
              ) : last.decision && <p className="mt-2 text-sm">{last.decision === 'APPROVED' ? '✅ Validé' : '✏️ Correction demandée'} le {fmtDate(last.decidedAt!)}{last.comment ? ` : ${last.comment}` : ''}</p>}
            </div>
          )}
          {['RECEIVED', 'QUOTED', 'QUOTE_ACCEPTED', 'PROOF_PENDING'].includes(o.status) && <button className="btn btn-ghost btn-sm !text-danger" disabled={busy} onClick={() => act(() => api(`/v1/manager/print/orders/${id}/cancel`, { method: 'POST' }), 'Demande annulée.')}>Annuler la demande</button>}
        </section>
        <aside className="space-y-4">
          <div className="panel !p-3">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={`/api/v1/print/orders/${id}/visual.svg`} alt="Visuel demandé" className="w-full rounded-md" /><p className="mt-2 text-xs text-muted">Copie du visuel au moment de la demande.</p></div>
          <div className="panel"><h2 className="font-bold">Échanges</h2><PrintHistory o={o} />
            <form className="mt-2 grid gap-2" onSubmit={(e) => { e.preventDefault(); act(() => api(`/v1/manager/print/orders/${id}/messages`, { method: 'POST', body: { message: note } }).then(() => setNote('')), 'Message envoyé.'); }}>
              <label className="sr-only" htmlFor="nm">Message</label><textarea id="nm" className="field !min-h-[60px] py-2" maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Message à Art Vision" />
              <button className="btn btn-ghost btn-sm" disabled={!note.trim() || busy}>Envoyer</button></form></div>
        </aside>
      </div>
    </div>
  );
}
