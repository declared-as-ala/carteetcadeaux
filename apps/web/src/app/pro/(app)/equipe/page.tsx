'use client';
import { MailPlus, ShieldOff, Users } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { Badge, Dialog, EmptyState, Loading, Notice, PageHeader, Skeleton } from '@/components/ui';

interface Member { id: string; email: string; firstName: string | null; role: 'STAFF' | 'MANAGER'; status: 'ACTIVE' | 'REVOKED'; isSelf: boolean; canServeFromList?: boolean }
interface Team { members: Member[]; invitations: { id: string; email: string; role: string }[] }
const roleLabel = (r: string) => (r === 'MANAGER' ? 'Gérant' : 'Salarié');

export default function Equipe() {
  const [t, setT] = useState<Team | null>(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'STAFF' | 'MANAGER'>('STAFF');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<Member | null>(null);
  const load = useCallback(() => api<Team>('/v1/manager/team').then(setT).catch(() => setMsg({ ok: false, t: 'Chargement impossible.' })), []);
  useEffect(() => { load(); }, [load]);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true); setMsg(null);
    try { await fn(); setMsg({ ok: true, t: ok }); await load(); } catch (e) { setMsg({ ok: false, t: e instanceof ApiError ? e.message : 'Erreur' }); } finally { setBusy(false); }
  }

  return (
    <section>
      <PageHeader title="Équipe" subtitle="Chaque salarié a un accès nominatif. Une révocation est immédiate." />
      {msg && <Notice tone={msg.ok ? 'ok' : 'danger'} className="mb-4">{msg.t}</Notice>}

      <div className="grid gap-5 lg:grid-cols-[22rem_1fr] lg:items-start">
        <form className="panel space-y-3" onSubmit={(e) => { e.preventDefault(); run(async () => { await api('/v1/manager/invitations', { method: 'POST', body: { email, role } }); setEmail(''); }, 'Invitation envoyée.'); }}>
          <h2 className="font-display text-lg font-bold">Inviter une personne</h2>
          <div><label className="label" htmlFor="ie">E-mail de la personne</label><input id="ie" type="email" className="field" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="off" spellCheck={false} placeholder="prenom@commerce.fr" /></div>
          <div><label className="label" htmlFor="ir">Rôle</label>
            <select id="ir" className="field" value={role} onChange={(e) => setRole(e.target.value as 'STAFF' | 'MANAGER')}><option value="STAFF">Salarié : scanner, achats, cadeaux</option><option value="MANAGER">Gérant : + équipe, stats, corrections</option></select></div>
          <button className="btn btn-primary w-full" disabled={busy || !email.includes('@')}><MailPlus aria-hidden className="h-4 w-4" />Inviter</button>
          <p className="hint">L’accès n’est actif qu’après connexion de la personne avec cette adresse e-mail vérifiée.</p>
        </form>

        <div className="space-y-5">
          {t && t.invitations.length > 0 && (
            <div>
              <h2 className="mb-2 font-display text-lg font-bold">Invitations en attente</h2>
              <ul className="space-y-2">{t.invitations.map((i) => (
                <li key={i.id} className="panel flex flex-wrap items-center justify-between gap-2 !p-3.5 text-sm">
                  <span className="min-w-0 [overflow-wrap:anywhere]"><span className="font-semibold">{i.email}</span> <Badge tone="cyan">{roleLabel(i.role)}</Badge></span>
                  <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => run(() => api(`/v1/manager/invitations/${i.id}`, { method: 'DELETE' }), 'Invitation révoquée.')}>Révoquer</button>
                </li>))}</ul>
            </div>
          )}
          <div>
            <h2 className="mb-2 font-display text-lg font-bold">Membres</h2>
            {!t && <Loading><Skeleton className="h-24" /></Loading>}
            {t?.members.length === 0 && <EmptyState icon={<Users className="h-5 w-5" />} title="Aucun membre" />}
            <ul className="space-y-2">{t?.members.map((m) => (
              <li key={m.id} className="panel !p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold [overflow-wrap:anywhere]">{m.email} {m.isSelf && <span className="font-normal text-muted">(vous)</span>}</p>
                    <p className="mt-1 flex flex-wrap gap-1.5"><Badge tone={m.role === 'MANAGER' ? 'brand' : 'neutral'}>{roleLabel(m.role)}</Badge><Badge tone={m.status === 'ACTIVE' ? 'ok' : 'danger'} dot>{m.status === 'ACTIVE' ? 'Actif' : 'Accès révoqué'}</Badge></p>
                  </div>
                  {m.status === 'ACTIVE' && m.role === 'STAFF' && (
                    <label className="flex min-h-[44px] items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5 accent-[var(--brand)]" checked={!!m.canServeFromList} disabled={busy}
                      onChange={(e) => run(() => api(`/v1/manager/members/${m.id}/serve-from-list`, { method: 'PATCH', body: { allowed: e.target.checked } }), e.target.checked ? 'Habilitation accordée : ce salarié peut servir un client depuis la liste.' : 'Habilitation retirée.')} />Peut servir un client depuis la liste</label>)}
                  {m.status === 'ACTIVE' && !m.isSelf && (
                    <div className="flex flex-wrap gap-2">
                      <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => run(() => api(`/v1/manager/members/${m.id}/sessions/revoke`, { method: 'POST' }), 'Sessions fermées.')}>Fermer ses sessions</button>
                      <button className="btn btn-ghost btn-sm !text-danger" disabled={busy} onClick={() => setConfirm(m)}><ShieldOff aria-hidden className="h-4 w-4" />Révoquer l’accès</button>
                    </div>)}
                </div>
              </li>))}</ul>
          </div>
        </div>
      </div>

      <Dialog open={!!confirm} onClose={() => setConfirm(null)} title="Révoquer cet accès ?"
              description={confirm ? `${confirm.email} perdra immédiatement l’accès professionnel et ses sessions seront fermées.` : undefined}
              footer={<>
                <button className="btn btn-danger" onClick={() => { const m = confirm!; setConfirm(null); run(() => api(`/v1/manager/members/${m.id}`, { method: 'DELETE' }), 'Accès révoqué immédiatement.'); }}>Révoquer l’accès</button>
                <button className="btn btn-ghost" onClick={() => setConfirm(null)}>Annuler</button>
              </>} />
    </section>
  );
}
