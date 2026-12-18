'use client';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, api, fmtDate } from '@/lib/api';
import { Confirm, Tabs } from '@/components/kit';
import { Badge, EmptyState, Loading, Notice, PageHeader, Skeleton } from '@/components/ui';

interface Contact { id: string; name: string; email: string; company: string | null; phone: string | null; topic: string; message: string; status: string; createdAt: string }
interface DReq { id: string; email: string; kind: string; status: string; createdAt: string; processedAt: string | null; note: string | null }
const TOPIC: Record<string, string> = { demo: 'Démonstration', sales: 'Offres et tarifs', support: 'Assistance', partnership: 'Partenariat', other: 'Autre' };

export default function Demandes() {
  const [tab, setTab] = useState<'contact' | 'data'>('contact');
  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [reqs, setReqs] = useState<DReq[] | null>(null);
  const [confirm, setConfirm] = useState<DReq | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const load = useCallback(() => { api<Contact[]>('/v1/admin/contact-messages').then(setContacts).catch(() => setContacts([])); api<DReq[]>('/v1/admin/data-requests').then(setReqs).catch(() => setReqs([])); }, []);
  useEffect(() => { load(); }, [load]);
  return (
    <div>
      <PageHeader title="Demandes" subtitle="Messages du formulaire de contact et demandes relatives aux données personnelles." />
      {msg && <Notice tone={msg.ok ? 'ok' : 'danger'} className="mb-4">{msg.t}</Notice>}
      <Tabs label="Demandes" value={tab} onChange={setTab} tabs={[['contact', `Contact (${contacts?.filter((c) => c.status === 'NEW').length ?? 0} nouveaux)`], ['data', `Données personnelles (${reqs?.filter((r) => r.status === 'PENDING').length ?? 0} en attente)`]]} />
      {tab === 'contact' && (!contacts ? <Loading><Skeleton className="h-40" /></Loading> : contacts.length === 0 ? <EmptyState title="Aucun message" /> : (
        <ul className="space-y-3">{contacts.map((c) => (
          <li key={c.id} className="panel">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div><p className="font-bold text-ink">{c.name} <span className="font-normal text-muted">· {c.company ?? '—'}</span></p><p className="text-sm text-muted"><a className="underline" href={`mailto:${c.email}`}>{c.email}</a>{c.phone ? ` · ${c.phone}` : ''} · {fmtDate(c.createdAt)}</p></div>
              <span className="flex items-center gap-2"><Badge tone="cyan">{TOPIC[c.topic] ?? c.topic}</Badge>{c.status === 'NEW' ? <button className="btn btn-ghost btn-sm" onClick={() => api(`/v1/admin/contact-messages/${c.id}/handled`, { method: 'POST' }).then(load)}>Marquer comme traité</button> : <Badge tone="ok">Traité</Badge>}</span>
            </div>
            <p className="mt-2 whitespace-pre-line text-ink">{c.message}</p>
          </li>))}</ul>
      ))}
      {tab === 'data' && (!reqs ? <Loading><Skeleton className="h-40" /></Loading> : reqs.length === 0 ? <EmptyState title="Aucune demande" /> : (
        <div className="panel-flush"><table className="tbl tbl-stack"><thead><tr><th>Date</th><th>Compte</th><th>Type</th><th>Statut</th><th /></tr></thead>
          <tbody>{reqs.map((r) => <tr key={r.id}>
            <td data-label="Date">{fmtDate(r.createdAt)}</td><td data-label="Compte" className="[overflow-wrap:anywhere]">{r.email}</td>
            <td data-label="Type">{r.kind === 'DELETION' ? 'Suppression' : 'Accès'}</td>
            <td data-label="Statut"><Badge tone={r.status === 'PENDING' ? 'warn' : r.status === 'DONE' ? 'ok' : 'neutral'}>{r.status === 'PENDING' ? 'En attente' : r.status === 'DONE' ? 'Traitée' : 'Refusée'}</Badge></td>
            <td className="md:text-end">{r.status === 'PENDING' && <><button className="btn btn-primary btn-sm" onClick={() => setConfirm(r)}>Traiter</button><button className="btn btn-ghost btn-sm" onClick={() => api(`/v1/admin/data-requests/${r.id}/process`, { method: 'POST', body: { decision: 'REJECTED', note: 'Identité non vérifiée' } }).then(load)}>Refuser</button></>}</td></tr>)}</tbody></table></div>
      ))}
      <Confirm open={!!confirm} danger={confirm?.kind === 'DELETION'} title={confirm?.kind === 'DELETION' ? 'Supprimer les données personnelles ?' : 'Marquer la demande comme traitée ?'}
        text={confirm?.kind === 'DELETION' ? 'Le compte sera pseudonymisé : e-mail, nom et téléphone effacés, connexion impossible, consentements retirés. Les opérations comptables restent conservées sans donnée personnelle. Vérifiez l’identité du demandeur avant de confirmer. Action irréversible.' : 'Le client peut exporter lui-même ses données depuis « Mon compte ». Confirmez que la réponse lui a été apportée.'}
        confirmLabel="Confirmer" typeToConfirm={confirm?.kind === 'DELETION' ? 'SUPPRIMER' : undefined} onCancel={() => setConfirm(null)}
        onConfirm={async () => { try { await api(`/v1/admin/data-requests/${confirm!.id}/process`, { method: 'POST', body: { decision: 'DONE' } }); setConfirm(null); setMsg({ ok: true, t: 'Demande traitée.' }); load(); } catch (e) { throw new Error(e instanceof ApiError ? e.message : 'Erreur'); } }} />
    </div>
  );
}
