'use client';
import { Eye, EyeOff, KeyRound, Lock, Mail } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ApiError, api, setCsrf } from '@/lib/api';
import { Notice, Spinner } from './ui';

export type Space = 'client' | 'pro' | 'admin';
const MIN = { client: 10, pro: 10, admin: 12 };

/** Champ mot de passe avec bouton afficher / masquer (focus et libellé accessibles). */
export function PasswordInput({ id, label, value, onChange, autoComplete, hint, minLength }: {
  id: string; label: string; value: string; onChange: (v: string) => void; autoComplete: 'current-password' | 'new-password'; hint?: string; minLength?: number;
}) {
  const [show, setShow] = useState(false);
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <div className="relative">
        <Lock aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-gray" />
        <input id={id} name={id} className="field !pl-11 !pr-12" type={show ? 'text' : 'password'} autoComplete={autoComplete} required minLength={minLength}
               value={value} onChange={(e) => onChange(e.target.value)} spellCheck={false} autoCapitalize="none" />
        <button type="button" onClick={() => setShow((s) => !s)} aria-pressed={show} aria-label={show ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                className="absolute right-1 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-lg text-gray hover:text-ink">
          {show ? <EyeOff aria-hidden className="h-[18px] w-[18px]" /> : <Eye aria-hidden className="h-[18px] w-[18px]" />}
        </button>
      </div>
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}

function EmailInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <label className="label" htmlFor="email">Adresse e-mail</label>
      <div className="relative">
        <Mail aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-gray" />
        <input id="email" name="email" className="field !pl-11" type="email" inputMode="email" autoComplete="email" required spellCheck={false} autoCapitalize="none"
               value={value} onChange={(e) => onChange(e.target.value)} placeholder="vous@exemple.fr" />
      </div>
    </div>
  );
}

const MESSAGES: Record<string, string> = {
  IDENTIFIANTS_INVALIDES: 'E-mail ou mot de passe incorrect. Après plusieurs échecs, le compte est verrouillé 15 minutes.',
  TROP_DE_DEMANDES: 'Trop de tentatives. Patientez quelques minutes avant de réessayer.',
  PAS_ACCES_PRO: 'Aucun accès professionnel actif pour cette adresse. Utilisez le lien d’invitation reçu par e-mail.',
  PAS_ACCES_ADMIN: 'Accès administrateur refusé pour ce compte.',
};
const errMsg = (e: unknown) => (e instanceof ApiError ? MESSAGES[e.code] ?? e.message : 'Erreur inattendue. Réessayez.');

/** Connexion e-mail + mot de passe pour les trois espaces. */
export function LoginForm({ space, onDone, forgotHref = '/mot-de-passe-oublie' }: { space: Space; onDone: (r: { mustChangePassword?: boolean }) => void; forgotHref?: string }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      const r = await api<{ csrfToken: string; mustChangePassword?: boolean }>('/v1/auth/login', { method: 'POST', body: { email, password, space } });
      setCsrf(r.csrfToken); onDone(r);
    } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <EmailInput value={email} onChange={setEmail} />
      <PasswordInput id="password" label="Mot de passe" value={password} onChange={setPassword} autoComplete="current-password" />
      {err && <Notice tone="danger">{err}</Notice>}
      <button className="btn btn-primary btn-lg w-full" disabled={busy || !email.includes('@') || !password}>{busy ? <><Spinner />Connexion…</> : 'Se connecter'}</button>
      <p className="text-center text-sm"><Link href={`${forgotHref}${space === 'client' ? '' : `?space=${space}`}`} className="inline-flex min-h-[44px] items-center font-semibold text-brand underline underline-offset-4">Mot de passe oublié ?</Link></p>
    </form>
  );
}

/** Création d'un compte client. */
export function RegisterForm({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState('');
  const [firstName, setFirstName] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      const r = await api<{ csrfToken: string }>('/v1/auth/register', { method: 'POST', body: { email, password, firstName: firstName || undefined } });
      setCsrf(r.csrfToken); onDone();
    } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <EmailInput value={email} onChange={setEmail} />
      <div>
        <label className="label" htmlFor="fn">Prénom <span className="font-normal text-muted">(facultatif)</span></label>
        <input id="fn" name="given-name" className="field" autoComplete="given-name" maxLength={60} value={firstName} onChange={(e) => setFirstName(e.target.value)} />
      </div>
      <PasswordInput id="new-password" label="Mot de passe" value={password} onChange={setPassword} autoComplete="new-password" minLength={MIN.client}
                     hint="10 caractères minimum. Évitez les mots de passe courants." />
      {err && <Notice tone="danger">{err}</Notice>}
      <button className="btn btn-primary btn-lg w-full" disabled={busy || !email.includes('@') || password.length < MIN.client}>{busy ? <><Spinner />Création…</> : 'Créer mon compte'}</button>
    </form>
  );
}

/** « Mot de passe oublié » : réponse toujours identique. */
export function ForgotForm() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await api('/v1/auth/password/forgot', { method: 'POST', body: { email } }); setSent(true); }
    catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  }
  if (sent) return <Notice tone="ok"><KeyRound aria-hidden className="mr-1 inline h-4 w-4" />Si un compte existe pour cette adresse, un lien à usage unique vient d’être envoyé. Il est valable 30 minutes. Pensez à vérifier vos courriers indésirables.</Notice>;
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <EmailInput value={email} onChange={setEmail} />
      {err && <Notice tone="danger">{err}</Notice>}
      <button className="btn btn-primary btn-lg w-full" disabled={busy || !email.includes('@')}>{busy ? <><Spinner />Envoi…</> : 'Recevoir le lien'}</button>
    </form>
  );
}

/** Définition / réinitialisation du mot de passe via le lien reçu par e-mail. */
export function ResetForm({ token, setup, privileged, onDone }: { token: string; setup: boolean; privileged?: boolean; onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const min = privileged ? MIN.admin : MIN.client;
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(null);
    if (password !== confirm) { setErr('Les deux mots de passe ne correspondent pas.'); return; }
    setBusy(true);
    try { await api('/v1/auth/password/reset', { method: 'POST', body: { token, password } }); onDone(); }
    catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <PasswordInput id="new-password" label={setup ? 'Choisissez votre mot de passe' : 'Nouveau mot de passe'} value={password} onChange={setPassword} autoComplete="new-password" minLength={min}
                     hint={`${min} caractères minimum. Évitez les mots de passe courants.`} />
      <PasswordInput id="confirm-password" label="Confirmez le mot de passe" value={confirm} onChange={setConfirm} autoComplete="new-password" />
      {err && <Notice tone="danger">{err}</Notice>}
      <button className="btn btn-primary btn-lg w-full" disabled={busy || password.length < min || !confirm}>{busy ? <><Spinner />Enregistrement…</> : setup ? 'Définir mon mot de passe' : 'Enregistrer le nouveau mot de passe'}</button>
    </form>
  );
}

/** Changement depuis une session ouverte (ferme les autres sessions). */
export function ChangePasswordForm({ minLength = 10 }: { minLength?: number }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null);
    try { await api('/v1/auth/password/change', { method: 'POST', body: { currentPassword: current, newPassword: next } }); setMsg({ ok: true, t: 'Mot de passe modifié. Vos autres appareils ont été déconnectés.' }); setCurrent(''); setNext(''); }
    catch (x) { setMsg({ ok: false, t: errMsg(x) }); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="space-y-3" noValidate>
      <PasswordInput id="current-password" label="Mot de passe actuel" value={current} onChange={setCurrent} autoComplete="current-password" />
      <PasswordInput id="change-new-password" label="Nouveau mot de passe" value={next} onChange={setNext} autoComplete="new-password" minLength={minLength} hint={`${minLength} caractères minimum.`} />
      {msg && <Notice tone={msg.ok ? 'ok' : 'danger'}>{msg.t}</Notice>}
      <button className="btn btn-primary" disabled={busy || !current || next.length < minLength}>{busy ? <Spinner /> : null}Changer le mot de passe</button>
    </form>
  );
}
