'use client';
import { Mail, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiError, api, setCsrf } from '@/lib/api';
import { Notice, Spinner } from './ui';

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

  const steps = (
    <ol className="mb-5 flex items-center gap-2 text-xs font-semibold" aria-label="Étapes">
      <li aria-current={step === 'email' ? 'step' : undefined} className={`flex items-center gap-1.5 ${step === 'email' ? 'text-brand' : 'text-muted'}`}><span className={`grid h-6 w-6 place-items-center rounded-full text-[11px] ${step === 'email' ? 'bg-brand text-white' : 'bg-ok text-white'}`}>{step === 'email' ? '1' : '✓'}</span>Adresse e-mail</li>
      <li aria-hidden className="h-px flex-1 bg-line" />
      <li aria-current={step === 'code' ? 'step' : undefined} className={`flex items-center gap-1.5 ${step === 'code' ? 'text-brand' : 'text-muted'}`}><span className={`grid h-6 w-6 place-items-center rounded-full text-[11px] ${step === 'code' ? 'bg-brand text-white' : 'bg-line text-muted'}`}>2</span>Code</li>
    </ol>
  );

  if (step === 'email') {
    return (
      <form onSubmit={send} className="space-y-4" noValidate>
        {steps}
        <div>
          <label className="label" htmlFor="email">Adresse e-mail</label>
          <div className="relative">
            <Mail aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-gray" />
            <input id="email" name="email" className="field !pl-11" type="email" inputMode="email" autoComplete="email" required spellCheck={false}
                   value={email} onChange={(e) => setEmail(e.target.value)} placeholder="vous@exemple.fr" />
          </div>
        </div>
        {askFirstName && (
          <div>
            <label className="label" htmlFor="fn">Prénom <span className="font-normal text-muted">(facultatif)</span></label>
            <input id="fn" name="given-name" className="field" autoComplete="given-name" maxLength={60} value={firstName} onChange={(e) => setFirstName(e.target.value)} />
          </div>
        )}
        {err && <Notice tone="danger">{err}</Notice>}
        <button className="btn btn-primary btn-lg w-full" disabled={busy || !email.includes('@')}>{busy ? <><Spinner />Envoi…</> : 'Recevoir mon code'}</button>
      </form>
    );
  }
  return (
    <form onSubmit={verify} className="space-y-4" noValidate>
      {steps}
      <Notice tone="info" live={false}><ShieldCheck aria-hidden className="mr-1 inline h-4 w-4" />Si cette adresse est valide, un code à 6 chiffres vient d’être envoyé. Il est valable 10 minutes.</Notice>
      <div>
        <label className="label" htmlFor="code">Code de vérification</label>
        <input id="code" name="one-time-code" className="field !min-h-[60px] text-center font-mono text-3xl font-semibold tracking-[.4em]" inputMode="numeric" autoComplete="one-time-code"
               pattern="\d{6}" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus spellCheck={false} />
      </div>
      {err && <Notice tone="danger">{err}</Notice>}
      <button className="btn btn-primary btn-lg w-full" disabled={busy || code.length !== 6}>{busy ? <><Spinner />Vérification…</> : 'Valider'}</button>
      <div className="flex items-center justify-between text-sm">
        <button type="button" className="min-h-[44px] font-semibold text-brand underline underline-offset-4 disabled:text-muted disabled:no-underline"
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
