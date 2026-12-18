import { Check, Info } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { SiteShell } from '@/components/SiteChrome';
import { getDict } from '@/lib/i18n-server';
import { PublicPlan, PublicSite, formatMoney, publicGet } from '@/lib/server-api';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getDict();
  return { title: t.pricing.title, description: t.pricing.lead, alternates: { canonical: '/tarifs' } };
}

/** Tarifs : uniquement les offres saisies par l'administration (aucun prix invente). */
export default async function Pricing() {
  const { t, lang } = await getDict();
  const p = t.pricing;
  const [plans, site] = await Promise.all([publicGet<PublicPlan[]>('/v1/public/plans', 120), publicGet<PublicSite>('/v1/public/site', 300)]);
  const groups = (['MONTHLY', 'YEARLY'] as const).map((iv) => ({ iv, items: (plans ?? []).filter((x) => x.interval === iv) })).filter((g) => g.items.length);
  return (
    <SiteShell>
      <header className="mx-auto max-w-2xl text-center">
        <p className="eyebrow">{t.nav.pricing}</p>
        <h1 className="mt-2 text-4xl font-extrabold text-brand">{p.title}</h1>
        <p className="mt-3 text-lg text-muted">{p.lead}</p>
      </header>

      {groups.length === 0 ? (
        <div className="panel mx-auto mt-10 max-w-xl text-center !p-8">
          <Info aria-hidden className="mx-auto h-8 w-8 text-accent" />
          <p className="mt-3 text-ink">{p.none}</p>
          <div className="mt-5 flex flex-wrap justify-center gap-3"><Link href="/contact" className="btn btn-primary">{p.quote}</Link><Link href="/inscription" className="btn btn-ghost">{t.nav.start}</Link></div>
        </div>
      ) : groups.map((g) => (
        <section key={g.iv} className="mt-10" aria-label={g.iv === 'MONTHLY' ? p.monthly : p.yearly}>
          <h2 className="text-xl font-extrabold text-ink">{g.iv === 'MONTHLY' ? p.monthly : p.yearly}</h2>
          <ul className="mt-4 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {g.items.map((pl) => (
              <li key={pl.id} className="panel lift flex flex-col !p-7">
                <div className="flex items-start justify-between gap-2"><h3 className="text-xl font-extrabold text-brand">{pl.name}</h3>{pl.promoLabel && <span className="badge badge-cyan">{pl.promoLabel}</span>}</div>
                {pl.description && <p className="mt-2 text-sm text-muted">{pl.description}</p>}
                <p className="mt-5"><span className="tnum text-4xl font-extrabold text-ink ltr-keep">{formatMoney(pl.priceCents, pl.currency, lang)}</span> <span className="text-muted">{pl.interval === 'MONTHLY' ? p.perMonth : p.perYear}</span></p>
                {pl.trialDays > 0 && <p className="mt-1 text-sm font-semibold text-accent-text">{pl.trialDays} {p.trial}</p>}
                <ul className="mt-5 flex-1 space-y-2">{(pl.features.length ? pl.features : p.included).map((f) => <li key={f} className="flex gap-2 text-sm text-ink"><Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-brand" />{f}</li>)}</ul>
                <Link href={`/inscription?plan=${pl.id}`} className="btn btn-primary mt-6">{p.choose}</Link>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <div className="mt-12 grid gap-6 lg:grid-cols-2">
        <section className="panel !p-7" aria-labelledby="inc">
          <h2 id="inc" className="text-xl font-extrabold text-brand">{p.compare}</h2>
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">{p.included.map((f) => <li key={f} className="flex gap-2 text-ink"><Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-accent" />{f}</li>)}</ul>
        </section>
        <section className="panel !p-7" aria-labelledby="tr">
          <h2 id="tr" className="text-xl font-extrabold text-brand">{p.trialTitle}</h2>
          <p className="mt-3 text-muted">{p.trialText}</p>
          {site?.trialDays ? <p className="mt-2 font-semibold text-ink">{site.trialDays} {p.trial}</p> : null}
          <div className="mt-5 flex flex-wrap gap-3"><Link href="/inscription" className="btn btn-accent">{t.nav.start}</Link><Link href="/contact" className="btn btn-ghost">{p.quote}</Link></div>
        </section>
      </div>
    </SiteShell>
  );
}
