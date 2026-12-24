'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, api, fmtDate } from '@/lib/api';
import { Tabs, money } from '@/components/kit';
import { Badge, Dialog, EmptyState, Loading, Notice, PageHeader, Skeleton, Spinner } from '@/components/ui';

interface Cfg { config: Record<string, Record<string, string | boolean | undefined>>; methods: Record<string, { country: string; required: string[]; optional: string[] }>; paypalIntegrated: boolean; retentionDays: number }
interface Row { id: string; reference: string; merchant: string; country: string; plan: string | null; method: string; amountCents: number; currency: string; periodMonths: number; status: string; declaredPaidAt: string | null; operationRef: string | null; hasProof: boolean; anomaly: string | null; rejectionReason: string | null; receivedAmountCents: number | null; createdAt: string }
interface Detail extends Row { journal: { action: string; createdAt: string; metadata: Record<string, unknown> | null }[] }
const LABEL: Record<string, string> = { d17: 'D17 (Tunisie)', transfer_tn: 'Virement (Tunisie)', deposit: 'Versement bancaire (Tunisie)', money_order: 'Mandat postal (Tunisie)', transfer_eu: 'Virement bancaire (Europe)', paypal: 'PayPal (Europe)' };
const FIELD: Record<string, string> = { beneficiary: 'Bénéficiaire', phone: 'Téléphone D17', holder: 'Titulaire', bank: 'Banque', rib: 'RIB', address: 'Adresse du bureau de poste', iban: 'IBAN', bic: 'BIC', account: 'Compte PayPal', qrNote: 'Remarque' };
const ST: Record<string, [string, 'warn' | 'ok' | 'danger' | 'neutral' | 'cyan']> = { PENDING: ['Instructions affichées', 'cyan'], SUBMITTED: ['À rapprocher', 'warn'], CONFIRMED: ['Validé', 'ok'], REJECTED: ['Refusé', 'danger'], CANCELLED: ['Annulé', 'neutral'], REFUNDED: ['Remboursé', 'danger'] };
const ANOM: Record<string, string> = { PARTIEL: 'Paiement partiel', EXCEDENTAIRE: 'Montant excédentaire', DOUBLE_ECHEANCE: 'Doublon d’échéance' };

/** Moyens de reglement par pays (coordonnees approuvees uniquement) et rapprochement des reglements declares par les commerces. */
export default function Paiements() {
  const [tab, setTab] = useState<'intents' | 'config'>('intents');
  return (
    <div className="max-w-6xl">
      <PageHeader title="Paiements" subtitle="Rapprochement des règlements reçus et moyens de règlement par pays. Un justificatif ne prouve jamais un paiement : validez uniquement après avoir vérifié les fonds reçus." />
      <Tabs label="Paiements" tabs={[['intents', 'Règlements à rapprocher'], ['config', 'Moyens de règlement']]} value={tab} onChange={setTab} />
      {tab === 'intents' ? <Intents /> : <Config />}
    </div>
  );
}

function Config() {
  const [c, setC] = useState<Cfg | null>(null);
  const [cfg, setCfg] = useState<Cfg['config']>({});
  const [ret, setRet] = useState(365);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<Cfg>('/v1/admin/payment-config').then((x) => { setC(x); setCfg(x.config); setRet(x.retentionDays); }).catch(() => undefined); }, []);
  if (!c) return <Loading><Skeleton className="h-64" /></Loading>;
  const set = (m: string, k: string, v: string | boolean) => setCfg((x) => ({ ...x, [m]: { ...(x[m] ?? {}), [k]: v } }));
  async function save() {
    setBusy(true); setMsg(null);
    try { await api('/v1/admin/payment-config', { method: 'PUT', body: { config: cfg, retentionDays: ret } }); setMsg({ ok: true, t: 'Moyens de règlement enregistrés.' }); } catch (e) { setMsg({ ok: false, t: e instanceof ApiError ? e.message : 'Erreur' }); } finally { setBusy(false); }
  }
  return (
    <div className="space-y-4">
      <Notice tone="info" live={false}>Un moyen n’est visible par les commerçants que s’il est <strong>activé</strong>, <strong>approuvé</strong> et que tous ses champs obligatoires sont renseignés. Aucune coordonnée n’est préremplie : saisissez uniquement des informations approuvées par le propriétaire. Le numéro WhatsApp commercial n’est pas une instruction de paiement.</Notice>
      {!c.paypalIntegrated && <Notice tone="warn" live={false}>PayPal : l’intégration officielle (commande créée côté serveur, notifications signées, vérification de l’encaissement) n’est pas encore livrée. Ce moyen n’est donc jamais proposé, même s’il est activé ici ; le virement reste disponible.</Notice>}
      {msg && <Notice tone={msg.ok ? 'ok' : 'danger'}>{msg.t}</Notice>}
      {Object.entries(c.methods).map(([m, def]) => (
        <section key={m} className="panel" aria-labelledby={`m-${m}`}>
          <h2 id={`m-${m}`} className="text-lg font-bold">{LABEL[m]} <Badge tone={def.country === 'TN' ? 'brand' : 'cyan'}>{def.country === 'TN' ? 'DT' : '€'}</Badge></h2>
          <div className="mt-2 flex flex-wrap gap-4">
            <label className="flex min-h-[44px] items-center gap-2 text-sm font-semibold"><input type="checkbox" className="h-5 w-5 accent-[var(--brand)]" checked={!!cfg[m]?.enabled} onChange={(e) => set(m, 'enabled', e.target.checked)} />Activé</label>
            <label className="flex min-h-[44px] items-center gap-2 text-sm font-semibold"><input type="checkbox" className="h-5 w-5 accent-[var(--brand)]" checked={!!cfg[m]?.approved} onChange={(e) => set(m, 'approved', e.target.checked)} />Coordonnées approuvées par le propriétaire</label>
          </div>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">{[...def.required, ...def.optional].map((f) => (
            <div key={f}><label className="label" htmlFor={`${m}-${f}`}>{FIELD[f] ?? f}{def.required.includes(f) ? ' *' : ''}</label>
              <input id={`${m}-${f}`} className="field" maxLength={200} value={String(cfg[m]?.[f] ?? '')} onChange={(e) => set(m, f, e.target.value)} /></div>))}</div>
        </section>))}
      <section className="panel"><label className="label" htmlFor="ret">Durée de conservation des justificatifs (jours)</label><input id="ret" type="number" min={30} max={3650} className="field max-w-[12rem]" value={ret} onChange={(e) => setRet(Number(e.target.value))} /><p className="hint">Passé ce délai, la pièce jointe est supprimée ; la décision et son journal sont conservés.</p></section>
      <button className="btn btn-primary btn-lg" disabled={busy} onClick={save}>{busy ? <Spinner /> : null}Enregistrer</button>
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
