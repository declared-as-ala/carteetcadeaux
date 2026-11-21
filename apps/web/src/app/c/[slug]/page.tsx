'use client';
import { Gift, ScrollText, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { use, useEffect, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { PublicShell } from '@/components/PublicShell';
import { Loading, Notice, Skeleton } from '@/components/ui';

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

  return (
    <PublicShell nav={false}>
      {err && <Notice tone="danger" className="mt-4">{err}</Notice>}
      {!m && !err && <Loading><Skeleton className="mt-2 h-72 !rounded-3xl" /></Loading>}
      {m && (
        <div style={{ ['--brand' as string]: m.primaryColor, ['--accent' as string]: m.accentColor }}>
          <section className="rise relative isolate overflow-hidden rounded-[26px] bg-brand p-6 text-white shadow-lift sm:p-8" style={{ background: `linear-gradient(145deg, color-mix(in srgb, ${m.primaryColor} 88%, white), ${m.primaryColor} 40%, color-mix(in srgb, ${m.primaryColor} 60%, black))` }}>
            <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 opacity-[.14]" style={{ backgroundImage: 'repeating-radial-gradient(circle at 100% 0%, transparent 0 11px, rgba(255,255,255,.9) 11px 12px)' }} />
            <div className="flex items-center gap-3">
              {m.logoUrl
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={m.logoUrl} alt="" width={56} height={56} className="h-14 w-14 rounded-2xl bg-white object-cover p-0.5" />
                : <span aria-hidden className="grid h-14 w-14 place-items-center rounded-2xl bg-white/15 font-display text-2xl font-bold ring-1 ring-inset ring-white/25">{m.name[0]}</span>}
              <h1 className="font-display text-3xl font-extrabold leading-tight sm:text-4xl">{m.name}</h1>
            </div>
            <p className="mt-7 text-xs font-semibold uppercase tracking-[.14em] text-white/70">Programme de fidélité</p>
            <p className="mt-1 font-display text-2xl font-bold leading-snug">{m.offerText}</p>
            {m.rewardLabel && <p className="mt-3 flex items-center gap-2 text-white/85"><Gift aria-hidden className="h-4 w-4" />{m.threshold} achats validés = {m.rewardLabel}.</p>}
          </section>

          {NOTICE[m.status] && <Notice tone="warn" className="mt-4">{NOTICE[m.status]}</Notice>}

          <div className="rise rise-2 mt-5 grid gap-3 sm:grid-cols-2">
            <Link aria-disabled={!m.joinOpen} className={`btn btn-primary btn-lg ${m.joinOpen ? '' : 'pointer-events-none opacity-50'}`}
                  href={`/connexion?slug=${m.slug}&mode=create`} tabIndex={m.joinOpen ? 0 : -1}><UserPlus aria-hidden className="h-5 w-5" />Créer ma carte</Link>
            <Link className="btn btn-ghost btn-lg" href={`/connexion?slug=${m.slug}&mode=recover`}>Retrouver ma carte</Link>
          </div>
          <p className="mt-3 text-sm text-muted">Scanner l’affiche n’ajoute aucun tampon : votre carte démarre à zéro. Un e-mail vérifié suffit, sans mot de passe.</p>

          <section className="panel mt-6" aria-labelledby="cond">
            <h2 id="cond" className="flex items-center gap-2 font-display text-lg font-bold"><ScrollText aria-hidden className="h-[18px] w-[18px] text-gray" />Conditions du programme</h2>
            <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-muted">{m.termsText}</p>
            <p className="mt-3 text-sm text-muted">
              Avant de vous inscrire, lisez la <Link className="font-semibold text-brand underline underline-offset-4" href="/confidentialite">notice de confidentialité</Link>.
            </p>
          </section>
        </div>
      )}
    </PublicShell>
  );
}
