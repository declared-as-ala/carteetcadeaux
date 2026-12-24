'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, api, fmtDate } from '@/lib/api';
import { Tabs, money } from '@/components/kit';
import { Badge, Dialog, EmptyState, Loading, Notice, PageHeader, Skeleton, Spinner } from '@/components/ui';
import { ManualPayment } from '@/components/ManualPayment';

interface Cfg { config: Record<string, Record<string, string | boolean | undefined>>; methods: Record<string, { country: string; required: string[]; optional: string[] }>; paypalIntegrated: boolean; retentionDays: number }
interface Row { id: string; reference: string; merchant: string; country: string; plan: string | null; method: string; amountCents: number; currency: string; periodMonths: number; status: string; declaredPaidAt: string | null; operationRef: string | null; hasProof: boolean; anomaly: string | null; rejectionReason: string | null; receivedAmountCents: number | null; createdAt: string }
interface Detail extends Row { journal: { action: string; createdAt: string; metadata: Record<string, unknown> | null }[] }
const LABEL: Record<string, string> = { d17: 'D17 (Tunisie)', transfer_tn: 'Virement (Tunisie)', deposit: 'Versement bancaire (Tunisie)', money_order: 'Mandat postal (Tunisie)', transfer_eu: 'Virement bancaire (Europe)', paypal: 'PayPal (Europe)' };
const FIELD: Record<string, string> = { beneficiary: 'Bénéficiaire', phone: 'Téléphone D17', holder: 'Titulaire', bank: 'Banque', rib: 'RIB', address: 'Adresse du bureau de poste', iban: 'IBAN', bic: 'BIC', account: 'Compte PayPal', qrNote: 'Remarque' };
const ST: Record<string, [string, 'warn' | 'ok' | 'danger' | 'neutral' | 'cyan']> = { PENDING: ['Instructions affichées', 'cyan'], SUBMITTED: ['À rapprocher', 'warn'], CONFIRMED: ['Validé', 'ok'], REJECTED: ['Refusé', 'danger'], CANCELLED: ['Annulé', 'neutral'], REFUNDED: ['Remboursé', 'danger'] };
const ANOM: Record<string, string> = { PARTIEL: 'Paiement partiel', EXCEDENTAIRE: 'Montant excédentaire', DOUBLE_ECHEANCE: 'Doublon d’échéance' };

/**
 * Paiements : le reglement se fait HORS SITE (contact WhatsApp). Le Super Admin enregistre ici un reglement effectivement recu, apres verification
 * des fonds. L'historique des anciennes operations (a examiner, recus, litiges) est conserve.
 */
export default function Paiements() {
  const [tab, setTab] = useState<'record' | 'history'>('record');
  return (
    <div className="max-w-6xl">
      <PageHeader title="Paiements" subtitle="Aucun paiement ne s’effectue sur le site : les commerçants contactent l’équipe sur WhatsApp, qui leur indique la marche à suivre. Enregistrez ici un règlement uniquement après avoir vérifié la réception effective des fonds." />
      <Tabs label="Paiements" tabs={[['record', 'Enregistrer un règlement reçu'], ['history', 'Historique et opérations à examiner']]} value={tab} onChange={setTab} />
      {tab === 'record' ? <RecordPayment /> : <Intents />}
    </div>
  );
}

interface SubRow { id: string; status: string; periodMonths: number; currency: string; merchant: { name: string; country: string }; plan: { name: string } | null }
function RecordPayment() {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<SubRow[] | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  useEffect(() => { const h = setTimeout(() => api<SubRow[]>(`/v1/admin/subscriptions${q ? `?q=${encodeURIComponent(q)}` : ''}`).then(setRows).catch(() => setRows([])), 250); return () => clearTimeout(h); }, [q]);
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <section className="panel" aria-labelledby="rc"><h2 id="rc" className="text-lg font-bold">1. Choisir le commerce</h2>
        <label className="label mt-2" htmlFor="rq">Rechercher un commerce</label><input id="rq" type="search" className="field" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nom du commerce" />
        {!rows ? <Skeleton className="mt-3 h-24" /> : rows.length === 0 ? <p className="mt-3 text-sm text-muted">Aucun abonnement.</p> : (
          <ul className="mt-3 max-h-96 divide-y divide-line overflow-auto rounded-2xl ring-1 ring-inset ring-line">{rows.map((r) => (
            <li key={r.id}><button type="button" onClick={() => setSel(r.id)} aria-pressed={sel === r.id} className={`flex w-full items-center justify-between gap-3 p-3 text-start ${sel === r.id ? 'bg-brand-soft' : 'hover:bg-paper'}`}>
              <span><strong>{r.merchant.name}</strong><span className="block text-xs text-muted">{r.merchant.country} · {r.plan?.name ?? 'Sans formule'} · {r.periodMonths} mois</span></span><Badge tone="neutral">{r.status}</Badge></button></li>))}</ul>)}
      </section>
      <section className="panel" aria-labelledby="rd2"><h2 id="rd2" className="text-lg font-bold">2. Confirmer la réception</h2>
        {sel ? <div className="mt-3"><ManualPayment key={sel} subscriptionId={sel} /></div> : <p className="mt-2 text-sm text-muted">Sélectionnez un commerce.</p>}</section>
    </div>
  );
}

function Intents() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [status, setStatus] = useState('');
  const [open, setOpen] = useState<Detail | null>(null);
  const [f, setF] = useState({ amount: '', at: new Date().toISOString().slice(0, 10), reason: '' });
  const [msg, setMsg] = useState<{ ok: boolean; t: string; override?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api<Row[]>(`/v1/admin/payment-intents${status ? `?status=${status}` : ''}`).then(setRows).catch(() => setRows([])), [status]);
  useEffect(() => { load(); }, [load]);
  async function show(id: string) {
    const d = await api<Detail>(`/v1/admin/payment-intents/${id}`);
    setOpen(d); setMsg(null); setF({ amount: String(d.amountCents / (d.currency === 'TND' ? 1000 : 100)), at: new Date().toISOString().slice(0, 10), reason: '' });
  }
  async function act(kind: 'confirm' | 'reject' | 'refund', override = false) {
    if (!open) return; setBusy(true); setMsg(null);
    try {
      const factor = open.currency === 'TND' ? 1000 : 100;
      const body = kind === 'confirm' ? { receivedAmountCents: Math.round(Number(f.amount.replace(',', '.')) * factor), receivedAt: f.at, override } : { reason: f.reason };
      await api(`/v1/admin/payment-intents/${open.id}/${kind}`, { method: 'POST', body });
      setMsg({ ok: true, t: kind === 'confirm' ? 'Règlement validé : service prolongé.' : kind === 'reject' ? 'Règlement refusé avec motif.' : 'Remboursement tracé.' });
      await load(); await show(open.id);
    } catch (e) { setMsg({ ok: false, t: e instanceof ApiError ? e.message : 'Erreur', override: e instanceof ApiError && e.code === 'PAIEMENT_EXCEDENTAIRE' }); } finally { setBusy(false); }
  }
  return (
    <div>
      <div className="panel mb-4 !p-4"><select className="field max-w-xs" aria-label="Statut" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Tous les statuts</option>{Object.entries(ST).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}</select></div>
      {!rows ? <Loading><Skeleton className="h-48" /></Loading> : rows.length === 0 ? <EmptyState title="Aucun règlement">Les règlements déclarés par les commerçants apparaîtront ici.</EmptyState> : (
        <div className="panel-flush"><table className="tbl tbl-stack"><thead><tr><th>Référence</th><th>Commerce</th><th>Montant</th><th>Moyen</th><th>Statut</th><th /></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.id}>
            <td data-label="Référence" className="font-mono text-sm">{r.reference}<span className="block text-xs text-muted">{fmtDate(r.createdAt)}</span></td>
            <td data-label="Commerce">{r.merchant}<span className="block text-xs text-muted">{r.country} · {r.periodMonths} mois</span></td>
            <td data-label="Montant" className="ltr-keep font-semibold">{money(r.amountCents, r.currency)}</td>
            <td data-label="Moyen" className="text-sm">{r.method}{r.hasProof && <Badge tone="cyan">Justificatif</Badge>}</td>
            <td data-label="Statut"><Badge tone={ST[r.status]?.[1]}>{ST[r.status]?.[0] ?? r.status}</Badge>{r.anomaly && <Badge tone="warn">{ANOM[r.anomaly] ?? r.anomaly}</Badge>}</td>
            <td className="md:text-end"><button className="btn btn-ghost btn-sm" onClick={() => show(r.id)}>Ouvrir</button></td></tr>)}</tbody></table></div>)}
      <Dialog wide open={!!open} onClose={() => !busy && setOpen(null)} title={open ? `Règlement ${open.reference}` : ''} description={open ? `${open.merchant} · ${open.periodMonths} mois · ${money(open.amountCents, open.currency)} attendus` : undefined}>
        {open && (
          <div className="grid gap-3">
            {msg && <Notice tone={msg.ok ? 'ok' : 'danger'}>{msg.t}{msg.override && <> <button className="ms-2 font-bold underline" onClick={() => act('confirm', true)}>Valider quand même avec excédent signalé</button></>}</Notice>}
            <dl className="grid gap-1 text-sm sm:grid-cols-2">
              <div><dt className="text-muted">Statut</dt><dd><Badge tone={ST[open.status]?.[1]}>{ST[open.status]?.[0]}</Badge></dd></div>
              <div><dt className="text-muted">Déclaré le</dt><dd>{open.declaredPaidAt ? fmtDate(open.declaredPaidAt) : '—'}</dd></div>
              <div><dt className="text-muted">Référence d’opération</dt><dd className="ltr-keep">{open.operationRef ?? '—'}</dd></div>
              <div><dt className="text-muted">Justificatif</dt><dd>{open.hasProof ? <a className="font-semibold underline" target="_blank" rel="noreferrer" href={`/api/v1/admin/payment-intents/${open.id}/proof`}>Ouvrir la pièce jointe</a> : 'Aucun'}</dd></div>
            </dl>
            <Notice tone="warn" live={false}>La pièce jointe ne prouve pas le paiement : rapprochez les fonds réellement reçus avant de valider.</Notice>
            {['PENDING', 'SUBMITTED'].includes(open.status) && (
              <div className="grid gap-3 rounded-2xl bg-paper p-3 sm:grid-cols-2">
                <div><label className="label" htmlFor="ra">Montant reçu ({open.currency === 'TND' ? 'DT' : '€'})</label><input id="ra" className="field" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></div>
                <div><label className="label" htmlFor="rd">Date de réception</label><input id="rd" type="date" className="field" value={f.at} onChange={(e) => setF({ ...f, at: e.target.value })} /></div>
                <div className="sm:col-span-2"><label className="label" htmlFor="rr">Motif (pour un refus)</label><input id="rr" className="field" maxLength={300} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></div>
                <div className="flex flex-wrap gap-2 sm:col-span-2"><button className="btn btn-primary" disabled={busy} onClick={() => act('confirm')}>{busy ? <Spinner /> : null}Valider après rapprochement</button><button className="btn btn-ghost !text-danger" disabled={busy || f.reason.trim().length < 3} onClick={() => act('reject')}>Refuser avec motif</button></div>
              </div>)}
            {open.status === 'CONFIRMED' && (
              <div className="grid gap-2 rounded-2xl bg-paper p-3"><label className="label" htmlFor="rf">Remboursement ou litige (motif)</label><input id="rf" className="field" maxLength={300} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
                <button className="btn btn-ghost !text-danger" disabled={busy || f.reason.trim().length < 3} onClick={() => act('refund')}>Tracer un remboursement</button><p className="hint">Si ce règlement avait accordé un mois de parrainage, le dossier est signalé dans « Parrainages » pour régularisation tracée.</p></div>)}
            {open.journal.length > 0 && <details><summary className="min-h-[44px] cursor-pointer py-2 text-sm font-semibold">Journal des décisions</summary><ul className="text-sm text-muted">{open.journal.map((j, i) => <li key={i}>{fmtDate(j.createdAt)} · {j.action}</li>)}</ul></details>}
            <Link className="text-sm underline" href="/admin/parrainages">Voir les parrainages</Link>
          </div>)}
      </Dialog>
    </div>
  );
}
