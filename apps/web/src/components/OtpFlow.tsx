'use client';
import { useEffect, useState } from 'react';
import { ApiError, api, setCsrf } from '@/lib/api';

type Space = 'client' | 'pro' | 'admin';
interface Props {
  space: Space;
  askFirstName?: boolean;
  /** Appele apres ouverture de session (le jeton CSRF est deja memorise). */
  onDone: (r: { kind: string; mfa?: { enrolled: boolean } }) => void;
}

/** Parcours e-mail + code a usage unique, commun aux trois espaces. Messages neutres, compte a rebours de renvoi. */
export function OtpFlow({ space, askFirstName, onDone }: Props) {
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [firstName, setFirstName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    setBusy(true); setErr(null);
    try {
      await api('/v1/auth/otp/request', { method: 'POST', body: { email } });
      setStep('code'); setWait(60);
    } catch (x) {
      if (x instanceof ApiError && x.status === 429) { setStep('code'); setWait(Number(x.body?.retryAfterSec ?? 60)); setErr('Un code a déjà été envoyé récemment. Patientez avant de le renvoyer.'); }
      else setErr(x instanceof ApiError ? x.message : 'Erreur');
    } finally { setBusy(false); }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const r = await api<{ csrfToken: string; kind: string; mfa?: { enrolled: boolean } }>('/v1/auth/otp/verify', {
        method: 'POST', body: { email, code, space, firstName: firstName || undefined },
      });
      setCsrf(r.csrfToken);
      onDone(r);
    } catch (x) {
      setErr(x instanceof ApiError ? x.message : 'Erreur');
    } finally { setBusy(false); }
  }

  if (step === 'email') {
    return (
      <form onSubmit={send} className="space-y-4" noValidate>
        <div>
          <label className="label" htmlFor="email">Adresse e-mail</label>
          <input id="email" className="field" type="email" inputMode="email" autoComplete="email" required
                 value={email} onChange={(e) => setEmail(e.target.value)} placeholder="vous@exemple.fr" />
        </div>
        {askFirstName && (
          <div>
            <label className="label" htmlFor="fn">Prénom <span className="font-normal text-muted">(facultatif)</span></label>
            <input id="fn" className="field" autoComplete="given-name" maxLength={60} value={firstName} onChange={(e) => setFirstName(e.target.value)} />
          </div>
        )}
        {err && <p role="alert" className="text-sm font-medium text-danger">{err}</p>}
        <button className="btn btn-primary w-full" disabled={busy || !email.includes('@')}>{busy ? 'Envoi…' : 'Recevoir mon code'}</button>
      </form>
    );
  }
  return (
    <form onSubmit={verify} className="space-y-4" noValidate>
      <p className="text-sm text-muted">Si cette adresse est valide, un code à 6 chiffres vient d’être envoyé. Il est valable 10 minutes.</p>
      <div>
        <label className="label" htmlFor="code">Code de vérification</label>
        <input id="code" className="field text-center font-mono text-2xl tracking-[.4em]" inputMode="numeric" autoComplete="one-time-code"
               pattern="\d{6}" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus />
      </div>
      {err && <p role="alert" className="text-sm font-medium text-danger">{err}</p>}
      <button className="btn btn-primary w-full" disabled={busy || code.length !== 6}>{busy ? 'Vérification…' : 'Valider'}</button>
      <div className="flex items-center justify-between text-sm">
        <button type="button" className="min-h-[44px] font-semibold underline underline-offset-4 disabled:no-underline disabled:opacity-50"
                disabled={wait > 0 || busy} onClick={() => send()}>
          {wait > 0 ? `Renvoyer le code (${wait} s)` : 'Renvoyer le code'}
        </button>
        <button type="button" className="min-h-[44px] text-muted underline underline-offset-4" onClick={() => { setStep('email'); setCode(''); setErr(null); }}>
          Changer d’adresse
        </button>
      </div>
    </form>
  );
}
