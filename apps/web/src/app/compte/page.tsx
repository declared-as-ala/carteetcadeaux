'use client';
import { Download, LogOut, UserX } from 'lucide-react';
import { useState } from 'react';
import { ApiError, api, setCsrf } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { ChangePasswordForm } from '@/components/AuthForms';
import { InstallHelp } from '@/components/InstallHelp';
import { PublicShell } from '@/components/PublicShell';
import { Dialog, Loading, Notice, Skeleton, Spinner } from '@/components/ui';

export default function Compte() {
  const { me } = useMe('CLIENT', '/connexion');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [closing, setClosing] = useState(false);

  async function request(kind: 'ACCESS' | 'CLOSURE') {
    setBusy(true); setMsg(null);
    try { const r = await api<{ message: string }>('/v1/me/data-requests', { method: 'POST', body: { kind } }); setMsg({ ok: true, t: r.message }); }
    catch (e) { setMsg({ ok: false, t: e instanceof ApiError ? e.message : 'Erreur' }); } finally { setBusy(false); setClosing(false); }
  }
  async function logout() { await api('/v1/auth/logout', { method: 'POST' }).catch(() => undefined); setCsrf(null); location.href = '/'; }

  return (
    <PublicShell>
      <p className="eyebrow">Mon compte</p>
      <h1 className="text-[2rem] font-bold leading-tight text-brand">Vos informations</h1>
      {!me ? <Loading><Skeleton className="mt-4 h-40" /></Loading> : (
        <div className="mt-5 space-y-5">
          <dl className="panel-flush divide-y divide-line">
            <div className="grid gap-1 px-5 py-3.5 sm:grid-cols-[9rem_1fr]"><dt className="text-sm font-semibold text-muted">E-mail vérifié</dt><dd className="text-sm [overflow-wrap:anywhere]">{me.user.email}</dd></div>
            <div className="grid gap-1 px-5 py-3.5 sm:grid-cols-[9rem_1fr]"><dt className="text-sm font-semibold text-muted">Prénom</dt><dd className="text-sm">{me.user.firstName ?? <span className="text-muted">Non renseigné</span>}</dd></div>
          </dl>
          <section className="panel space-y-3" aria-labelledby="pw"><h2 id="pw" className="font-display text-lg font-bold">Mot de passe</h2><ChangePasswordForm /></section>
          {msg && <Notice tone={msg.ok ? 'ok' : 'danger'}>{msg.t}</Notice>}
          <section className="panel space-y-3" aria-labelledby="dr">
            <h2 id="dr" className="font-display text-lg font-bold">Vos données</h2>
            <p className="text-sm text-muted">Une vérification de votre identité par e-mail vous sera demandée avant tout traitement.</p>
            <button className="btn btn-ghost w-full sm:w-auto" disabled={busy} onClick={() => request('ACCESS')}>{busy ? <Spinner /> : <Download aria-hidden className="h-4 w-4" />}Demander l’accès à mes données</button>
            <button className="btn btn-ghost w-full !text-danger sm:ml-2 sm:w-auto" disabled={busy} onClick={() => setClosing(true)}><UserX aria-hidden className="h-4 w-4" />Demander la fermeture du compte</button>
          </section>
          <section aria-labelledby="inst"><h2 id="inst" className="mb-2 font-display text-lg font-bold">Garder mes cartes sur le téléphone</h2><InstallHelp /></section>
          <button className="btn btn-dark w-full" onClick={logout}><LogOut aria-hidden className="h-4 w-4" />Se déconnecter</button>
        </div>
      )}
      <Dialog open={closing} onClose={() => setClosing(false)} title="Fermer votre compte ?"
              description="La fermeture entraîne la perte de vos cartes et de vos cadeaux. Votre demande est enregistrée ; elle sera traitée après vérification de votre identité."
              footer={<><button className="btn btn-danger" disabled={busy} onClick={() => request('CLOSURE')}>Envoyer la demande</button><button className="btn btn-ghost" onClick={() => setClosing(false)}>Annuler</button></>} />
    </PublicShell>
  );
}
