'use client';
import { Laptop, LogOut, Smartphone } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, api, fmtDate } from '@/lib/api';
import { ChangePasswordForm } from './AuthForms';
import { Badge, Notice, Spinner } from './ui';

interface Sess { id: string; kind: string; createdAt: string; lastSeenAt: string; userAgent: string | null; current: boolean }
const device = (ua: string | null) => {
  if (!ua) return 'Appareil inconnu';
  const os = /iPhone|iPad/.test(ua) ? 'iPhone / iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Appareil';
  const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Navigateur';
  return `${br} · ${os}`;
};

/** Profil, mot de passe et sessions ouvertes (tous les roles). */
export function AccountSecurity({ minLength = 10, profile = true }: { minLength?: number; profile?: boolean }) {
  const [sessions, setSessions] = useState<Sess[] | null>(null);
  const [me, setMe] = useState<{ firstName: string; lastName: string; phone: string } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api<Sess[]>('/v1/me/sessions').then(setSessions).catch(() => setSessions([])), []);
  useEffect(() => {
    load();
    api<{ user: { firstName: string | null; lastName?: string | null; phone?: string | null } }>('/v1/me').then((m) => setMe({ firstName: m.user.firstName ?? '', lastName: m.user.lastName ?? '', phone: m.user.phone ?? '' })).catch(() => undefined);
  }, [load]);
  async function act(fn: () => Promise<unknown>, ok: string) {
    setBusy(true); setMsg(null);
    try { await fn(); setMsg({ ok: true, t: ok }); await load(); } catch (e) { setMsg({ ok: false, t: e instanceof ApiError ? e.message : 'Erreur' }); } finally { setBusy(false); }
  }
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      {profile && me && (
        <section className="panel" aria-labelledby="pf">
          <h2 id="pf" className="text-lg font-bold">Profil</h2>
          <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); act(() => api('/v1/me/profile', { method: 'PATCH', body: { firstName: me.firstName || null, lastName: me.lastName || null, phone: me.phone || null } }), 'Profil enregistré.'); }}>
            <div><label className="label" htmlFor="p1">Prénom</label><input id="p1" className="field" maxLength={60} value={me.firstName} onChange={(e) => setMe({ ...me, firstName: e.target.value })} autoComplete="given-name" /></div>
            <div><label className="label" htmlFor="p2">Nom</label><input id="p2" className="field" maxLength={60} value={me.lastName} onChange={(e) => setMe({ ...me, lastName: e.target.value })} autoComplete="family-name" /></div>
            <div className="sm:col-span-2"><label className="label" htmlFor="p3">Téléphone</label><input id="p3" type="tel" className="field" maxLength={24} value={me.phone} onChange={(e) => setMe({ ...me, phone: e.target.value })} autoComplete="tel" /></div>
            <div className="sm:col-span-2"><button className="btn btn-primary" disabled={busy}>{busy ? <Spinner /> : null}Enregistrer</button></div>
          </form>
        </section>
      )}
      <section className="panel" aria-labelledby="pw">
        <h2 id="pw" className="text-lg font-bold">Mot de passe</h2>
        <p className="mt-1 text-sm text-muted">Changer de mot de passe ferme vos autres sessions. Une alerte de sécurité vous est envoyée par e-mail.</p>
        <div className="mt-3"><ChangePasswordForm minLength={minLength} /></div>
      </section>
      <section className="panel lg:col-span-2" aria-labelledby="ss">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="ss" className="text-lg font-bold">Sessions ouvertes</h2>
          <button className="btn btn-ghost btn-sm" disabled={busy || !sessions || sessions.length < 2} onClick={() => act(() => api('/v1/me/sessions/revoke-others', { method: 'POST' }), 'Les autres appareils ont été déconnectés.')}><LogOut aria-hidden className="h-4 w-4" />Déconnecter les autres appareils</button>
        </div>
        {msg && <Notice tone={msg.ok ? 'ok' : 'danger'} className="mt-3">{msg.t}</Notice>}
        <ul className="mt-3 divide-y divide-line">
          {sessions?.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <span className="flex min-w-0 items-center gap-3">
                {/Android|iPhone/.test(s.userAgent ?? '') ? <Smartphone aria-hidden className="h-5 w-5 text-gray" /> : <Laptop aria-hidden className="h-5 w-5 text-gray" />}
                <span className="min-w-0"><span className="block font-semibold text-ink">{device(s.userAgent)} {s.current && <Badge tone="ok">Cet appareil</Badge>}</span>
                  <span className="text-xs text-muted">Ouverte le {fmtDate(s.createdAt)} · active {fmtDate(s.lastSeenAt)}</span></span>
              </span>
              {!s.current && <button className="btn btn-ghost btn-sm !text-danger" disabled={busy} onClick={() => act(() => api(`/v1/me/sessions/${s.id}`, { method: 'DELETE' }), 'Session fermée.')}>Fermer</button>}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
