'use client';
import { KeyRound } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { OtpFlow } from '@/components/OtpFlow';
import { PublicShell } from '@/components/PublicShell';
import { Notice, Spinner } from '@/components/ui';

export default function AdminLogin() {
  const router = useRouter();
  const [mfa, setMfa] = useState<{ enrolled: boolean } | null>(null);
  const [enroll, setEnroll] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function afterOtp(r: { mfa?: { enrolled: boolean } }) {
    setMfa(r.mfa ?? { enrolled: false });
    if (!r.mfa?.enrolled) setEnroll(await api('/v1/admin/mfa/enroll', { method: 'POST' }));
  }
  async function verify(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await api('/v1/admin/mfa/verify', { method: 'POST', body: { code } }); router.replace('/admin/commerces'); }
    catch (x) { setErr(x instanceof ApiError ? x.message : 'Erreur'); } finally { setBusy(false); }
  }

  return (
    <PublicShell nav={false}>
      <div className="mx-auto max-w-md">
        <p className="eyebrow">Administration Art Vision</p>
        <h1 className="mt-1 text-[1.9rem] font-extrabold leading-tight">Connexion renforcée</h1>
        <p className="mt-2 text-muted">Compte nominatif autorisé, code par e-mail puis code MFA (application d’authentification).</p>
        <div className="panel mt-5 shadow-card">
          {!mfa ? <OtpFlow space="admin" onDone={afterOtp} /> : (
            <form onSubmit={verify} className="space-y-4">
              {enroll && (
                <Notice tone="info" live={false}>
                  <p className="flex items-center gap-1.5 font-semibold"><KeyRound aria-hidden className="h-4 w-4" />Première connexion : configurez votre application d’authentification.</p>
                  <p className="mt-1">Ajoutez cette clé (saisie manuelle, type « basé sur le temps ») :</p>
                  <p className="mt-2 select-all break-all rounded-lg bg-white px-3 py-2 font-mono text-base font-bold text-ink">{enroll.secret}</p>
                </Notice>
              )}
              <div><label className="label" htmlFor="mf">Code MFA à 6 chiffres</label>
                <input id="mf" className="field !min-h-[60px] text-center font-mono text-3xl font-semibold tracking-[.4em]" inputMode="numeric" maxLength={6} autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus spellCheck={false} /></div>
              {err && <Notice tone="danger">{err}</Notice>}
              <button className="btn btn-primary btn-lg w-full" disabled={busy || code.length !== 6}>{busy ? <><Spinner />Vérification…</> : 'Valider'}</button>
            </form>
          )}
        </div>
      </div>
    </PublicShell>
  );
}
