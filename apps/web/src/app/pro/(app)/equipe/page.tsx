'use client';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, api } from '@/lib/api';

interface Team {
  members: { id: string; email: string; firstName: string | null; role: 'STAFF' | 'MANAGER'; status: 'ACTIVE' | 'REVOKED'; isSelf: boolean }[];
  invitations: { id: string; email: string; role: string }[];
}

export default function Equipe() {
  const [t, setT] = useState<Team | null>(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'STAFF' | 'MANAGER'>('STAFF');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api<Team>('/v1/manager/team').then(setT).catch(() => setMsg({ ok: false, t: 'Chargement impossible.' })), []);
  useEffect(() => { load(); }, [load]);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true); setMsg(null);
    try { await fn(); setMsg({ ok: true, t: ok }); await load(); } catch (e) { setMsg({ ok: false, t: e instanceof ApiError ? e.message : 'Erreur' }); } finally { setBusy(false); }
  }

  return (
    <section>
      <h2 className="font-display text-3xl">Équipe</h2>
      <form className="panel mt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); run(async () => { await api('/v1/manager/invitations', { method: 'POST', body: { email, role } }); setEmail(''); }, 'Invitation envoyée.'); }}>
        <h3 className="font-display text-xl">Inviter une personne</h3>
        <div><label className="label" htmlFor="ie">E-mail de la personne</label><input id="ie" type="email" className="field" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
        <div><label className="label" htmlFor="ir">Rôle</label>
          <select id="ir" className="field" value={role} onChange={(e) => setRole(e.target.value as 'STAFF' | 'MANAGER')}><option value="STAFF">Salarié (scanner, achats, cadeaux)</option><option value="MANAGER">Gérant (+ équipe, stats, corrections)</option></select></div>
        <button className="btn btn-primary w-full" disabled={busy || !email.includes('@')}>Inviter</button>
        <p className="text-xs text-muted">L’accès n’est actif qu’après connexion de la personne avec cette adresse e-mail vérifiée.</p>
      </form>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`panel mt-3 font-semibold ${msg.ok ? 'text-ok' : 'text-danger'}`}>{msg.t}</p>}

      {t && t.invitations.length > 0 && (
        <div className="mt-5"><h3 className="font-display text-xl">Invitations en attente</h3>
          <ul className="mt-2 space-y-2">{t.invitations.map((i) => (
            <li key={i.id} className="panel flex items-center justify-between gap-2 !p-4 text-sm"><span className="break-all">{i.email} · {i.role === 'MANAGER' ? 'gérant' : 'salarié'}</span>
              <button className="btn btn-ghost !min-h-[44px] !px-3 text-sm" disabled={busy} onClick={() => run(() => api(`/v1/manager/invitations/${i.id}`, { method: 'DELETE' }), 'Invitation révoquée.')}>Révoquer</button></li>))}</ul></div>
      )}

      <div className="mt-5"><h3 className="font-display text-xl">Membres</h3>
        {!t && <div className="mt-2 h-24 animate-pulse rounded-xl2 bg-line/50" aria-busy="true" aria-label="Chargement" />}
        <ul className="mt-2 space-y-2">{t?.members.map((m) => (
          <li key={m.id} className="panel !p-4 text-sm">
            <p className="break-all font-semibold">{m.email} {m.isSelf && <span className="font-normal text-muted">(vous)</span>}</p>
            <p className="text-muted">{m.role === 'MANAGER' ? 'Gérant' : 'Salarié'} · {m.status === 'ACTIVE' ? 'actif' : 'accès révoqué'}</p>
            {m.status === 'ACTIVE' && !m.isSelf && (
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button className="btn btn-ghost !min-h-[44px] text-sm" disabled={busy} onClick={() => run(() => api(`/v1/manager/members/${m.id}/sessions/revoke`, { method: 'POST' }), 'Sessions fermées.')}>Fermer ses sessions</button>
                <button className="btn btn-danger !min-h-[44px] text-sm" disabled={busy} onClick={() => { if (confirm(`Révoquer l’accès de ${m.email} ? L’effet est immédiat.`)) run(() => api(`/v1/manager/members/${m.id}`, { method: 'DELETE' }), 'Accès révoqué immédiatement.'); }}>Révoquer l’accès</button>
              </div>)}
          </li>))}</ul></div>
    </section>
  );
}
