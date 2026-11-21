'use client';
import Link from 'next/link';
import { use, useEffect, useState } from 'react';
import { ApiError, api } from '@/lib/api';

interface Merchant {
  slug: string; name: string; logoUrl: string | null; primaryColor: string; accentColor: string; offerText: string; termsText: string;
  status: 'PREPARATION' | 'ACTIVE' | 'SUSPENDED' | 'CLOSED'; joinOpen: boolean; rewardLabel?: string; threshold?: number;
}

const NOTICE: Record<string, string> = {
  PREPARATION: 'Ce programme est en cours de préparation : les inscriptions ne sont pas encore ouvertes.',
  SUSPENDED: 'Le service est momentanément suspendu. Les inscriptions et les validations sont indisponibles ; vos soldes sont conservés.',
  CLOSED: 'Ce programme est terminé. Vos soldes restent consultables ; contactez le commerce pour la suite donnée à vos cadeaux.',
};

export default function MerchantPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const [m, setM] = useState<Merchant | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api<Merchant>(`/v1/public/merchants/${slug}`).then(setM).catch((e) => setErr(e instanceof ApiError && e.status === 404 ? 'Commerce introuvable.' : 'Chargement impossible. Vérifiez votre connexion.'));
  }, [slug]);

  if (err) return <main className="mx-auto max-w-xl px-4 pt-safe"><p role="alert" className="panel mt-8 text-danger">{err}</p></main>;
  if (!m) return <main className="mx-auto max-w-xl px-4 pt-safe"><div className="mt-8 h-64 animate-pulse rounded-xl2 bg-line/50" aria-busy="true" aria-label="Chargement" /></main>;

  return (
    <main className="mx-auto max-w-xl px-4 pt-safe pb-safe" style={{ ['--brand' as string]: m.primaryColor, ['--accent' as string]: m.accentColor }}>
      <section className="rise mt-4 overflow-hidden rounded-[1.6rem] bg-brand p-7 text-brand-ink shadow-card">
        <div className="flex items-center gap-3">
          {m.logoUrl
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={m.logoUrl} alt="" className="h-14 w-14 rounded-full bg-white/90 object-cover" />
            : <span aria-hidden className="grid h-14 w-14 place-items-center rounded-full border border-white/30 font-display text-2xl">{m.name[0]}</span>}
          <h1 className="font-display text-4xl leading-none tracking-tight">{m.name}</h1>
        </div>
        <p className="mt-7 text-xs font-bold uppercase tracking-[.18em] text-white/70">Programme de fidélité</p>
        <p className="mt-1 font-display text-2xl leading-snug">{m.offerText}</p>
        {m.rewardLabel && <p className="mt-3 text-white/80">{m.threshold} achats validés = {m.rewardLabel}.</p>}
      </section>

      {NOTICE[m.status] && <p role="status" className="panel mt-4 border-accent/50 text-sm text-ink">{NOTICE[m.status]}</p>}

      <div className="rise rise-2 mt-5 grid gap-3">
        <Link aria-disabled={!m.joinOpen} className={`btn btn-primary ${m.joinOpen ? '' : 'pointer-events-none opacity-50'}`}
              href={`/connexion?slug=${m.slug}&mode=create`} tabIndex={m.joinOpen ? 0 : -1}>Créer ma carte</Link>
        <Link className="btn btn-ghost" href={`/connexion?slug=${m.slug}&mode=recover`}>Retrouver ma carte</Link>
      </div>
      <p className="mt-3 text-sm text-muted">Scanner l’affiche n’ajoute aucun tampon : votre carte démarre à zéro. Un e-mail vérifié suffit, sans mot de passe.</p>

      <section className="panel mt-6" aria-labelledby="cond">
        <h2 id="cond" className="font-display text-xl">Conditions du programme</h2>
        <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-muted">{m.termsText}</p>
        <p className="mt-3 text-sm text-muted">
          Avant de vous inscrire, lisez la <Link className="font-semibold underline underline-offset-4" href="/confidentialite">notice de confidentialité</Link>.
        </p>
      </section>
    </main>
  );
}
