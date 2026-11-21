'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { OtpFlow } from '@/components/OtpFlow';

function Inner() {
  const router = useRouter();
  const q = useSearchParams();
  const slug = q.get('slug');
  const create = q.get('mode') === 'create';
  const [err, setErr] = useState<string | null>(null);

  async function done() {
    try {
      if (slug) {
        const r = await api<{ cardId: string }>('/v1/me/cards/join', { method: 'POST', body: { slug } });
        router.replace(`/mes-cartes/${r.cardId}`);
      } else router.replace('/mes-cartes');
    } catch (e) {
      if (e instanceof ApiError && e.code === 'INSCRIPTIONS_FERMEES') { setErr('Les inscriptions ne sont pas ouvertes pour ce commerce. Vous pouvez toutefois consulter vos autres cartes.'); setTimeout(() => router.replace('/mes-cartes'), 2500); }
      else setErr(e instanceof ApiError ? e.message : 'Erreur');
    }
  }

  return (
    <main className="mx-auto max-w-md px-4 pt-safe pb-safe">
      <p className="eyebrow mt-8">{create ? 'Nouvelle carte' : 'Retrouver ma carte'}</p>
      <h1 className="mt-2 font-display text-4xl leading-tight">{create ? 'Créez votre carte' : 'Content de vous revoir'}</h1>
      <p className="mt-2 text-muted">
        {create ? 'Confirmez votre e-mail avec un code. Votre carte démarre à zéro tampon.' : 'Confirmez à nouveau votre e-mail : vos cartes et vos cadeaux sont retrouvés tels que vous les avez laissés.'}
      </p>
      {create && (
        <p className="panel mt-4 text-sm text-muted">
          Nous collectons uniquement votre e-mail vérifié et, si vous le souhaitez, votre prénom, pour gérer votre carte. Aucun message publicitaire.
          {' '}<Link className="font-semibold text-ink underline underline-offset-4" href="/confidentialite" target="_blank">Lire la notice de confidentialité</Link>.
        </p>
      )}
      <div className="panel mt-5"><OtpFlow space="client" askFirstName={create} onDone={done} /></div>
      {err && <p role="alert" className="mt-4 text-sm font-medium text-danger">{err}</p>}
    </main>
  );
}
export default function Page() { return <Suspense><Inner /></Suspense>; }
