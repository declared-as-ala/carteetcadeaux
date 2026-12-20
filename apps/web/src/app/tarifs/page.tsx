import { Check, Info } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { WhatsApp } from '@/components/WhatsApp';
import { SiteShell } from '@/components/SiteChrome';
import { getDict } from '@/lib/i18n-server';
import { PublicPlan, publicGet } from '@/lib/server-api';

export async function generateMetadata(): Promise<Metadata> {
  const { t, lang } = await getDict();
  return { title: t.pricing.title, description: t.pricing.title, alternates: { canonical: '/tarifs' } };
}

const ZONES = { tn: { label: 'Tunisie', currency: 'TND', unit: 'DT', country: 'TN' }, eu: { label: 'Europe (France, Belgique)', currency: 'EUR', unit: '€', country: 'FR' } } as const;
const fmt = (cents: number, cur: string) => { const v = cents / (cur === 'TND' ? 1000 : 100); return Number.isInteger(v) ? String(v) : v.toFixed(cur === 'TND' ? 3 : 2).replace('.', ','); };

/**
 * Tarifs : l'offre affichee depend de la ZONE DE FACTURATION choisie (jamais de la langue du navigateur), sans conversion.
 * Uniquement les offres saisies dans l'administration.
 */
export default async function Pricing({ searchParams }: { searchParams: Promise<{ zone?: string }> }) {
  const { t, lang } = await getDict();
  const p = t.pricing;
  const zone = (await searchParams).zone === 'eu' ? 'eu' : (await searchParams).zone === 'tn' ? 'tn' : null;
  const plans = (await publicGet<PublicPlan[]>('/v1/public/plans', 0));
  const zones = (['tn', 'eu'] as const).map((z) => ({ z, ...ZONES[z], plans: (plans ?? []).filter((x) => x.currency === ZONES[z].currency && x.interval === 'MONTHLY') }));
  const shown = zone ? zones.filter((x) => x.z === zone) : zones;
  return (
    <SiteShell>
      <header className="mx-auto max-w-2xl text-center">
        <p className="eyebrow">{t.nav.pricing}</p>
        <h1 className="mt-2 text-4xl font-extrabold text-brand">{p.title}</h1>
        <p className="mt-3 text-lg text-muted">Une formule mensuelle simple, avec 3 jours gratuits. Le tarif dépend du pays de facturation de votre commerce, sans conversion.</p>
      </header>
      <nav aria-label="Pays de facturation" className="mx-auto mt-6 flex max-w-md justify-center gap-1 rounded-2xl bg-white p-1 ring-1 ring-inset ring-line">
        {([['', 'Tous'], ['tn', 'Tunisie'], ['eu', 'Europe']] as const).map(([z, l]) => (
          <Link key={z} href={z ? `/tarifs?zone=${z}` : '/tarifs'} aria-current={(zone ?? '') === z ? 'page' : undefined}
                className={`flex min-h-[44px] flex-1 items-center justify-center rounded-xl text-sm font-bold ${(zone ?? '') === z ? 'bg-brand text-white' : 'text-muted hover:text-ink'}`}>{l}</Link>
        ))}
      </nav>
      <div className={`mx-auto mt-8 grid max-w-4xl gap-5 ${shown.length > 1 ? 'md:grid-cols-2' : 'max-w-md'}`}>
        {shown.map((z) => {
          const pl = z.plans[0];
          return (
            <section key={z.z} className="panel flex flex-col !p-7" aria-labelledby={`z-${z.z}`}>
              <p className="eyebrow">{z.label}</p>
              <h2 id={`z-${z.z}`} className="mt-1 text-xl font-extrabold text-brand">{pl?.name ?? 'Formule mensuelle'}</h2>
              {pl ? (
                <>
                  <p className="mt-4 text-lg font-bold text-accent-text">{pl.trialDays} jours gratuits, puis</p>
                  <p className="ltr-keep"><span className="tnum text-5xl font-extrabold text-ink">{fmt(pl.priceCents, pl.currency)} {z.unit}</span><span className="text-muted">/mois</span></p>
                  <ul className="mt-5 flex-1 space-y-2">{(pl.features.length ? pl.features : p.included).map((f) => <li key={f} className="flex gap-2 text-sm text-ink"><Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-brand" />{f}</li>)}</ul>
                  <Link href={`/inscription?plan=${pl.id}&country=${z.country}`} className="cta-pill cta-pill-lg mt-6 justify-center">Essayer gratuitement pendant {pl.trialDays} jours</Link>
                </>
              ) : (
                <div className="mt-4 flex-1"><Notice2 text={plans === null ? t.common.error : p.none} />{plans === null && <a className="btn mt-4" href={zone ? `/tarifs?zone=${zone}` : "/tarifs"}>{({ fr: "Réessayer", en: "Retry", ar: "إعادة المحاولة" })[lang]}</a>}<Link href="/contact" className="btn btn-primary mt-4">{p.quote}</Link></div>
              )}
            </section>
          );
        })}
      </div>
      <section className="panel mx-auto mt-8 max-w-4xl !p-6" aria-labelledby="pay">
        <h2 id="pay" className="text-lg font-extrabold text-brand">Règlement et essai</h2>
        <ul className="mt-3 space-y-2 text-sm text-ink">
          <li className="flex gap-2"><Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-accent" />L’essai gratuit démarre à l’ouverture de votre programme (et non pendant sa préparation). Aucun moyen de paiement n’est demandé.</li>
          <li className="flex gap-2"><Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-accent" />Aucun prélèvement automatique : le règlement mensuel se fait manuellement (virement ou autre moyen convenu avec l’équipe).</li>
          <li className="flex gap-2"><Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-accent" />Sans réponse à l’issue de l’essai, le service passe en attente de paiement : vos cartes, clients et cadeaux sont conservés.</li>
          <li className="flex gap-2"><Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-accent" />Les supports imprimés commandés auprès d’Art Vision font l’objet d’un devis séparé.</li>
        </ul>
      </section>
    <div className="mt-4 text-center"><WhatsApp /></div></SiteShell>
  );
}
function Notice2({ text }: { text: string }) { return <p className="flex gap-2 text-sm text-muted"><Info aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-accent" />{text}</p>; }
