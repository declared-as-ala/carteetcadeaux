'use client';
import { Download, LogOut, UserX } from 'lucide-react';
import { useState } from 'react';
import { ApiError, api, setCsrf } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { AccountSecurity } from '@/components/AccountSecurity';
import { InstallHelp } from '@/components/InstallHelp';
import { PublicShell } from '@/components/PublicShell';
import { Dialog, Loading, Notice, Skeleton, Spinner } from '@/components/ui';

export default function Compte() {
  const { me } = useMe('CLIENT', '/connexion');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [closing, setClosing] = useState(false);
  async function requestDeletion() {
    setBusy(true); setMsg(null);
    try { const r = await api<{ message: string }>('/v1/me/data-requests', { method: 'POST', body: { kind: 'DELETION' } }); setMsg({ ok: true, t: r.message }); }
    catch (e) { setMsg({ ok: false, t: e instanceof ApiError ? e.message : 'Erreur' }); } finally { setBusy(false); setClosing(false); }
  }
  async function logout() { await api('/v1/auth/logout', { method: 'POST' }).catch(() => undefined); setCsrf(null); location.href = '/'; }
  return (
    <PublicShell narrow={false}>
      <p className="eyebrow">Mon compte</p>
      <h1 className="text-[2rem] font-bold leading-tight text-brand">Vos informations</h1>
      <p className="mt-1 text-sm text-muted [overflow-wrap:anywhere]">{me?.user.email}</p>
      {!me ? <Loading><Skeleton className="mt-4 h-40" /></Loading> : (
        <div className="mt-5 space-y-5">
          <AccountSecurity />
          {msg && <Notice tone={msg.ok ? 'ok' : 'danger'}>{msg.t}</Notice>}
          <section className="panel space-y-3" aria-labelledby="dr">
            <h2 id="dr" className="font-display text-lg font-bold">Vos données personnelles</h2>
            <p className="text-sm text-muted">Téléchargez immédiatement une copie de vos données (compte, cartes, historique, consentements, messages) ou demandez leur suppression. Vos préférences de communication se règlent carte par carte.</p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <a className="btn btn-ghost" href="/api/v1/me/export"><Download aria-hidden className="h-4 w-4" />Exporter mes données (JSON)</a>
              <button className="btn btn-ghost !text-danger" disabled={busy} onClick={() => setClosing(true)}><UserX aria-hidden className="h-4 w-4" />Demander la suppression de mes données</button>
            </div>
          </section>
          <section aria-labelledby="inst"><h2 id="inst" className="mb-2 font-display text-lg font-bold">Garder mes cartes sur le téléphone</h2><InstallHelp /></section>
          <button className="btn btn-dark w-full sm:w-auto" onClick={logout}><LogOut aria-hidden className="h-4 w-4" />Se déconnecter</button>
        </div>
      )}
      <Dialog open={closing} onClose={() => setClosing(false)} title="Supprimer vos données ?"
              description="Votre compte sera anonymisé après vérification de votre identité : vous perdrez l’accès à vos cartes et à vos cadeaux non utilisés. Pensez à exporter vos données avant."
              footer={<><button className="btn btn-danger" disabled={busy} onClick={requestDeletion}>{busy ? <Spinner /> : null}Envoyer la demande</button><button className="btn btn-ghost" onClick={() => setClosing(false)}>Annuler</button></>} />
    </PublicShell>
  );
}
