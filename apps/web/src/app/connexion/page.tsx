'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { LoginForm, RegisterForm } from '@/components/AuthForms';
import { AuthLayout } from '@/components/AuthLayout';
import { Notice } from '@/components/ui';

function Inner() {
  const router = useRouter();
  const q = useSearchParams();
  const slug = q.get('slug');
  // Nom du commerce d origine (affiche sur l ecran, retour a sa carte apres connexion).
  const [mName, setMName] = useState<string | null>(null);
  useEffect(() => { if (slug) api<{ name: string }>(`/v1/public/merchants/${slug}`).then((x) => setMName(x.name)).catch(() => undefined); }, [slug]);
  const [create, setCreate] = useState(q.get('mode') === 'create');
  const [err, setErr] = useState<string | null>(null);

  async function done() {
    try {
      if (slug) {
        const r = await api<{ cardId: string }>('/v1/me/cards/join', { method: 'POST', body: { slug, ...(q.get('consent') === '1' ? { marketingConsent: true } : {}) } });
        router.replace(`/mes-cartes/${r.cardId}`);
      } else router.replace('/mes-cartes');
    } catch (e) {
      if (e instanceof ApiError && e.code === 'INSCRIPTIONS_FERMEES') { setErr('Les inscriptions ne sont pas ouvertes pour ce commerce. Vous pouvez toutefois consulter vos autres cartes.'); setTimeout(() => router.replace('/mes-cartes'), 2500); }
      else setErr(e instanceof ApiError ? e.message : 'Erreur');
    }
  }

  return (
    <AuthLayout space="client">
      <div>
        <p className="eyebrow">{mName ? `Carte de fidélité · ${mName}` : create ? 'Nouvelle carte' : 'Mon espace client'}</p>
        <h1 className="mt-1 text-[2rem] font-bold leading-tight text-brand">{create ? 'Créez votre compte' : 'Content de vous revoir'}</h1>
        <p className="mt-2 text-muted">
          {create ? 'Un e-mail et un mot de passe suffisent. Votre carte démarre à zéro tampon. Déjà inscrit ? Connectez-vous : la carte s’ajoutera à vos autres cartes.' : 'Connectez-vous pour retrouver vos cartes et vos cadeaux tels que vous les avez laissés.'}
        </p>
        <div role="tablist" aria-label="Connexion ou création de compte" className="mt-5 grid grid-cols-2 rounded-2xl bg-[#efe9db] p-1">
          {([false, true] as const).map((c) => (
            <button key={String(c)} role="tab" aria-selected={create === c} onClick={() => { setCreate(c); setErr(null); }}
                    className={`min-h-[44px] rounded-xl text-[15px] font-semibold transition-colors ${create === c ? 'bg-card text-ink shadow-sm' : 'text-muted hover:text-ink'}`}>{c ? 'Créer un compte' : 'Se connecter'}</button>
          ))}
        </div>
        <div className="panel mt-4 !p-5 shadow-card">{create ? <RegisterForm onDone={done} /> : <LoginForm space="client" onDone={done} />}</div>
        {create && (
          <p className="mt-4 text-sm text-muted">
            Nous collectons uniquement votre e-mail, votre mot de passe (conservé sous forme chiffrée irréversible) et, si vous le souhaitez, votre prénom.
            {' '}<Link className="font-semibold text-brand underline underline-offset-4" href="/confidentialite" target="_blank">Notice de confidentialité</Link>.
          </p>
        )}
        {err && <Notice tone="danger" className="mt-4">{err}</Notice>}
      </div>
    </AuthLayout>
  );
}
export default function Page() { return <Suspense><Inner /></Suspense>; }
