'use client';
import { CheckCircle2 } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { ResetForm } from '@/components/AuthForms';
import { PublicShell } from '@/components/PublicShell';
import { Notice } from '@/components/ui';

function Inner() {
  const q = useSearchParams();
  const token = q.get('token') ?? '';
  const setup = q.get('setup') === '1';
  const [done, setDone] = useState(false);
  return (
    <PublicShell nav={false}>
      <div className="mx-auto max-w-md">
        <p className="eyebrow">{setup ? 'Bienvenue' : 'Mot de passe oublié'}</p>
        <h1 className="mt-1 text-[1.9rem] font-extrabold leading-tight">{setup ? 'Définissez votre mot de passe' : 'Nouveau mot de passe'}</h1>
        {done ? (
          <div className="mt-5 space-y-4">
            <Notice tone="ok"><CheckCircle2 aria-hidden className="mr-1 inline h-4 w-4" />Mot de passe enregistré. Vos anciennes sessions ont été fermées.</Notice>
            <div className="grid gap-2 sm:grid-cols-2">
              <Link href="/pro/connexion" className="btn btn-primary">Espace professionnel</Link>
              <Link href="/connexion" className="btn btn-ghost">Espace client</Link>
            </div>
          </div>
        ) : !token ? (
          <Notice tone="danger" className="mt-5">Lien incomplet. Utilisez le lien reçu par e-mail ou <Link className="font-semibold underline" href="/mot-de-passe-oublie">demandez-en un nouveau</Link>.</Notice>
        ) : (
          <>
            <p className="mt-2 text-muted">Ce lien ne peut être utilisé qu’une seule fois. Choisissez un mot de passe d’au moins 10 caractères (12 pour un administrateur).</p>
            <div className="panel mt-5 !p-5 shadow-card"><ResetForm token={token} setup={setup} onDone={() => setDone(true)} /></div>
          </>
        )}
      </div>
    </PublicShell>
  );
}
export default function Page() { return <Suspense><Inner /></Suspense>; }
