'use client';
import { ArrowLeft, Download, Upload } from 'lucide-react';
import Link from 'next/link';
import { use, useCallback, useEffect, useState } from 'react';
import { ApiError, api, fmtDate } from '@/lib/api';
import { fileToBase64, toMinor } from '@/components/kit';
import { PrintBadge, PrintHistory, PrintOrder, PrintSummary } from '@/components/PrintBits';
import { Loading, Notice, PageHeader, Skeleton, Spinner } from '@/components/ui';

export default function AdminImpression({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [o, setO] = useState<(PrintOrder & { merchant: { id: string; name: string; country: string } }) | null>(null);
  const [q, setQ] = useState({ amount: '', shipping: '', note: '' });
  const [file, setFile] = useState<File | null>(null);
  const [proofNote, setProofNote] = useState('');
  const [ship, setShip] = useState('');
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api<NonNullable<typeof o>>(`/v1/admin/print/orders/${id}`).then(setO).catch(() => setMsg({ ok: false, t: 'Demande introuvable.' })), [id]);
  useEffect(() => { load(); }, [load]);
  async function act(fn: () => Promise<unknown>, ok: string) { setBusy(true); setMsg(null); try { await fn(); setMsg({ ok: true, t: ok }); await load(); } catch (e) { setMsg({ ok: false, t: e instanceof ApiError ? e.message : 'Erreur' }); } finally { setBusy(false); } }
  if (!o) return msg ? <Notice tone="danger">{msg.t}</Notice> : <Loading><Skeleton className="h-64" /></Loading>;
  const cur = o.merchant.country === 'TN' ? 'TND' : 'EUR';
  return (
    <div className="max-w-5xl">
      <Link href="/admin/impressions" className="mb-3 inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink"><ArrowLeft aria-hidden className="h-4 w-4 rtl:rotate-180" />Impressions</Link>
      <PageHeader title={`${o.reference} · ${o.merchant.name}`} subtitle={<PrintBadge s={o.status} />} />
      {msg && <Notice tone={msg.ok ? 'ok' : 'danger'} className="mb-4">{msg.t}</Notice>}
      <div className="grid gap-5 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-5">
          <section className="panel"><PrintSummary o={o} /></section>
          {['RECEIVED', 'QUOTED'].includes(o.status) && (
            <form className="panel grid gap-3 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); act(() => api(`/v1/admin/print/orders/${id}/quote`, { method: 'POST', body: { amountCents: toMinor(q.amount, cur), shippingCents: toMinor(q.shipping || '0', cur), note: q.note || undefined } }), 'Devis envoyé au commerce.'); }}>
              <h2 className="text-lg font-bold sm:col-span-3">Devis ({cur})</h2>
              <div><label className="label" htmlFor="qa">Impression</label><input id="qa" inputMode="decimal" className="field" required value={q.amount} onChange={(e) => setQ({ ...q, amount: e.target.value })} /></div>
              <div><label className="label" htmlFor="qs">Livraison</label><input id="qs" inputMode="decimal" className="field" value={q.shipping} onChange={(e) => setQ({ ...q, shipping: e.target.value })} /></div>
              <div><label className="label" htmlFor="qn">Note</label><input id="qn" className="field" value={q.note} onChange={(e) => setQ({ ...q, note: e.target.value })} /></div>
              <button className="btn btn-primary sm:col-span-3" disabled={busy}>{busy ? <Spinner /> : null}{o.status === 'QUOTED' ? 'Envoyer un devis révisé' : 'Envoyer le devis'}</button>
            </form>
          )}
          {['QUOTE_ACCEPTED', 'PROOF_PENDING', 'PROOF_APPROVED'].includes(o.status) && (
            <form className="panel grid gap-3" onSubmit={(e) => { e.preventDefault(); if (!file) return; act(async () => { await api(`/v1/admin/print/orders/${id}/proofs`, { method: 'POST', body: { filename: file.name, data: await fileToBase64(file), note: proofNote || undefined }, timeoutMs: 60000 }); setFile(null); setProofNote(''); }, 'BAT envoyé : le commerce doit le valider.'); }}>
              <h2 className="text-lg font-bold">Bon à tirer (version {(o.proofs[0]?.version ?? 0) + 1})</h2>
              <input type="file" accept="application/pdf,image/png,image/jpeg,image/webp" className="field !py-2.5" aria-label="Fichier du BAT" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              <input className="field" placeholder="Note (facultatif)" value={proofNote} onChange={(e) => setProofNote(e.target.value)} />
              <button className="btn btn-primary" disabled={busy || !file}><Upload aria-hidden className="h-4 w-4" />Envoyer le BAT</button>
              <p className="hint">PDF, PNG, JPEG ou WebP, 8 Mo maximum. Gabarits d’impression : à fournir par Art Vision pour chaque produit.</p>
            </form>
          )}
          {o.proofs.length > 0 && <section className="panel"><h2 className="font-bold">Versions du BAT</h2><ul className="mt-2 divide-y divide-line text-sm">{o.proofs.map((p) => <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span>v{p.version} · {fmtDate(p.createdAt)} · {p.decision === 'APPROVED' ? '✅ validée' : p.decision === 'CHANGES' ? `✏️ ${p.comment}` : 'en attente'}</span><a className="btn btn-ghost btn-sm" href={`/api/v1/print/proofs/${p.id}`}><Download aria-hidden className="h-4 w-4" />Fichier</a></li>)}</ul></section>}
          <section className="panel flex flex-wrap items-end gap-2">
            {o.status === 'PROOF_APPROVED' && <button className="btn btn-primary" disabled={busy} onClick={() => act(() => api(`/v1/admin/print/orders/${id}/status`, { method: 'POST', body: { status: 'IN_PRODUCTION' } }), 'Mis en production.')}>Lancer la production</button>}
            {o.status === 'IN_PRODUCTION' && <><input className="field max-w-xs" placeholder="Référence d’expédition (facultatif)" value={ship} onChange={(e) => setShip(e.target.value)} /><button className="btn btn-primary" disabled={busy} onClick={() => act(() => api(`/v1/admin/print/orders/${id}/status`, { method: 'POST', body: { status: 'SHIPPED', trackingRef: ship || undefined } }), 'Marquée expédiée.')}>Marquer expédiée</button></>}
            {o.status === 'SHIPPED' && <button className="btn btn-primary" disabled={busy} onClick={() => act(() => api(`/v1/admin/print/orders/${id}/status`, { method: 'POST', body: { status: 'DELIVERED' } }), 'Marquée livrée.')}>Marquer livrée</button>}
            {['RECEIVED', 'QUOTED'].includes(o.status) && <button className="btn btn-ghost !text-danger" disabled={busy} onClick={() => act(() => api(`/v1/admin/print/orders/${id}/status`, { method: 'POST', body: { status: 'REFUSED' } }), 'Demande refusée.')}>Refuser la demande</button>}
          </section>
        </div>
        <aside className="space-y-4">
          <div className="panel !p-3">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={`/api/v1/print/orders/${id}/visual.svg`} alt="Visuel demandé" className="w-full rounded-md" /><a className="btn btn-ghost btn-sm mt-2" href={`/api/v1/print/orders/${id}/visual.svg`} download>Télécharger le visuel (SVG)</a></div>
          <div className="panel"><h2 className="font-bold">Échanges</h2><PrintHistory o={o} />
            <form className="mt-2 grid gap-2" onSubmit={(e) => { e.preventDefault(); act(() => api(`/v1/admin/print/orders/${id}/messages`, { method: 'POST', body: { message: note } }).then(() => setNote('')), 'Message envoyé.'); }}>
              <textarea className="field !min-h-[60px] py-2" aria-label="Message" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Message au commerce" />
              <button className="btn btn-ghost btn-sm" disabled={!note.trim() || busy}>Envoyer</button></form></div>
        </aside>
      </div>
    </div>
  );
}
