'use client';
import { KeyRound } from 'lucide-react';
import { useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { PasswordInput } from './AuthForms';
import { BrandLogo } from './PublicShell';
import { Notice, Spinner } from './ui';

/**
 * Ecran impose tant que le mot de passe temporaire (cree par l'administration) n'est pas remplace.
 * Le serveur bloque de toute facon les autres routes (CHANGEMENT_MOT_DE_PASSE_REQUIS).
 */
export function ForcePasswordChange({ privileged }: { privileged?: boolean }) {
  const min = privileged ? 12 : 10;
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [conf, setConf] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(null);
    if (next !== conf) { setErr('Les deux mots de passe ne correspondent pas.'); return; }
    if (next === cur) { setErr('Le nouveau mot de passe doit être différent du mot de passe temporaire.'); return; }
    setBusy(true);
    try { await api('/v1/auth/password/change', { method: 'POST', body: { currentPassword: cur, newPassword: next } }); location.reload(); }
    catch (x) { setErr(x instanceof ApiError ? x.message : 'Erreur'); } finally { setBusy(false); }
  }
  return (
    <main id="contenu" className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10">
      <BrandLogo width={160} />
      <div className="panel mt-6 !p-6">
        <span className="grid h-11 w-11 place-items-center rounded-full bg-accent-soft text-accent-text"><KeyRound aria-hidden className="h-5 w-5" /></span>
        <h1 className="mt-3 text-2xl font-extrabold text-brand">Choisissez votre mot de passe</h1>
        <p className="mt-1 text-sm text-muted">Votre accès a été créé avec un mot de passe temporaire. Remplacez-le pour continuer : il ne sera connu que de vous.</p>
        <form onSubmit={submit} className="mt-5 space-y-4" noValidate>
          <PasswordInput id="cur" label="Mot de passe temporaire" value={cur} onChange={setCur} autoComplete="current-password" />
          <PasswordInput id="nw" label="Nouveau mot de passe" value={next} onChange={setNext} autoComplete="new-password" minLength={min} hint={`${min} caractères minimum. Évitez les mots de passe courants.`} />
          <PasswordInput id="cf" label="Confirmez le nouveau mot de passe" value={conf} onChange={setConf} autoComplete="new-password" />
          {err && <Notice tone="danger">{err}</Notice>}
          <button className="btn btn-primary btn-lg w-full" disabled={busy || !cur || next.length < min || !conf}>{busy ? <Spinner /> : null}Enregistrer et continuer</button>
        </form>
      </div>
    </main>
  );
}
