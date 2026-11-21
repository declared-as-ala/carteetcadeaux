'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { OtpFlow } from '@/components/OtpFlow';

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
    <main className="mx-auto max-w-md px-4 pt-safe pb-safe">
      <p className="eyebrow mt-8">Administration Art Vision</p>
      <h1 className="mt-2 font-display text-4xl">Connexion renforcée</h1>
      <p className="mt-2 text-muted">Compte nominatif autorisé, code par e-mail puis code MFA (application d’authentification).</p>
      <div className="panel mt-5">
        {!mfa ? <OtpFlow space="admin" onDone={afterOtp} /> : (
          <form onSubmit={verify} className="space-y-4">
            {enroll && (
              <div className="rounded-xl border border-line bg-white p-3 text-sm">
                <p className="font-semibold">Première connexion : configurez votre application d’authentification.</p>
                <p className="mt-1 text-muted">Ajoutez cette clé (saisie manuelle, type « basé sur le temps ») :</p>
                <p className="mt-2 select-all break-all font-mono text-base font-bold">{enroll.secret}</p>
              </div>
            )}
            <div><label className="label" htmlFor="mf">Code MFA à 6 chiffres</label>
              <input id="mf" className="field text-center font-mono text-2xl tracking-[.4em]" inputMode="numeric" maxLength={6} autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus /></div>
            {err && <p role="alert" className="text-sm font-medium text-danger">{err}</p>}
            <button className="btn btn-primary w-full" disabled={busy || code.length !== 6}>Valider</button>
          </form>
        )}
      </div>
    </main>
  );
}
