import { BarChart3, Check, Gift, Megaphone, Palette, QrCode, ScanLine, ShieldCheck, Smartphone, Sparkles, Store, Users } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { DesignedCard, defaultDesign } from '@/components/CardDesign';
import { SiteFooter, SiteHeader } from '@/components/SiteChrome';
import { SECTORS, SECTOR_COLORS } from '@/lib/i18n';
import { SITE_URL, getDict } from '@/lib/i18n-server';

export async function generateMetadata(): Promise<Metadata> {
  const { t, lang } = await getDict();
  return { title: { absolute: `Carte et Cadeaux — ${t.home.eyebrow}` }, description: t.home.lead, alternates: { canonical: '/' }, openGraph: { title: t.home.title, description: t.home.lead, url: SITE_URL, locale: lang === 'ar' ? 'ar_TN' : lang === 'en' ? 'en_GB' : 'fr_FR' } };
}

const sample = { ...defaultDesign('#0B5743', '#E45906'), stampIcon: 'coffee' as const, title: 'Carte de fidélité' };

export default async function Home() {
  const { t, lang } = await getDict();
  const h = t.home;
  const jsonLd = {
    '@context': 'https://schema.org', '@graph': [
      { '@type': 'Organization', name: 'Carte et Cadeaux', url: SITE_URL, logo: `${SITE_URL}/logo.png` },
      { '@type': 'SoftwareApplication', name: 'Carte et Cadeaux', applicationCategory: 'BusinessApplication', operatingSystem: 'Web', description: h.lead, url: SITE_URL },
    ],
  };
  const features = [
    { icon: Palette, title: h.customTitle, text: h.customText },
    { icon: BarChart3, title: h.statsTitle, text: h.statsText },
    { icon: Megaphone, title: h.marketingTitle, text: h.marketingText },
    { icon: ShieldCheck, title: h.securityTitle, text: h.securityText },
  ];
  return (
    <div className="flex min-h-dvh flex-col bg-paper">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <SiteHeader />
      <main id="contenu" className="flex-1">
        {/* Hero */}
        <section className="relative overflow-hidden">
          <div aria-hidden className="pointer-events-none absolute -end-40 -top-40 h-[34rem] w-[34rem] rounded-full bg-accent/10 blur-3xl" />
          <div className="mx-auto grid max-w-6xl items-center gap-6 px-4 pb-14 pt-7 sm:gap-10 lg:grid-cols-[1.1fr_.9fr] lg:px-8 lg:pb-24 lg:pt-16">
            <div className="rise">
              <p className="eyebrow">{h.eyebrow}</p>
              <h1 className="mt-3 text-[2.35rem] font-extrabold leading-[1.08] tracking-tight text-brand sm:text-5xl lg:text-[3.4rem]">{h.title}</h1>
              <p className="mt-5 max-w-xl text-lg leading-relaxed text-muted">{h.lead}</p>
              <div className="mt-7 flex flex-col gap-3 sm:flex-row">
                <Link href="/inscription" className="btn btn-accent btn-lg">{h.ctaTry}</Link>
                <Link href="/demo" className="btn btn-ghost btn-lg">{h.ctaDemo}</Link>
              </div>
              <ul className="mt-7 flex flex-wrap gap-x-6 gap-y-2 text-sm font-semibold text-ink">
                {[h.noApp, h.fiveMin, h.secure].map((x) => <li key={x} className="flex items-center gap-2"><Check aria-hidden className="h-4 w-4 text-brand" />{x}</li>)}
              </ul>
            </div>
            <div className="rise rise-2 relative mx-auto w-full max-w-sm">
              <div aria-hidden className="absolute -inset-4 -z-10 rounded-[36px] bg-white/70 shadow-card sm:-inset-6" />
              <DesignedCard lang={lang} design={{ ...sample, title: ({ fr: sample.title, en: "Loyalty card", ar: "بطاقة الولاء" })[lang] }} name="Café du Port" stampCount={7} threshold={10} rewardLabel={({ fr: "Un café offert", en: "A free coffee", ar: "قهوة مجانية" })[lang]} cardRef="4F2A" />
              <div className="mt-4 flex items-center gap-3 rounded-2xl bg-white p-4 shadow-card">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand"><ScanLine aria-hidden className="h-5 w-5" /></span>
                <p className="text-sm text-ink"><strong>+1</strong> · {h.how[1][0]}</p>
              </div>
            </div>
          </div>
        </section>

        {/* Comment ca marche */}
        <section className="bg-white py-16" aria-labelledby="how">
          <div className="mx-auto max-w-6xl px-4 lg:px-8">
            <h2 id="how" className="text-center text-3xl font-extrabold text-brand">{h.howTitle}</h2>
            <ol className="mt-10 grid gap-5 md:grid-cols-3">
              {h.how.map(([title, text], i) => {
                const Icon = [QrCode, ScanLine, Gift][i];
                return (
                  <li key={title} className="panel lift">
                    <span className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-full bg-accent text-lg font-extrabold text-white">{i + 1}</span><Icon aria-hidden className="h-6 w-6 text-brand" /></span>
                    <h3 className="mt-4 text-xl font-bold text-ink">{title}</h3>
                    <p className="mt-2 text-muted">{text}</p>
                  </li>
                );
              })}
            </ol>
          </div>
        </section>

        {/* Avantages */}
        <section id="fonctionnalites" className="scroll-mt-20 py-16" aria-label={t.nav.features}>
          <div className="mx-auto grid max-w-6xl gap-6 px-4 lg:grid-cols-2 lg:px-8">
            {[{ icon: Store, title: h.merchantTitle, items: h.merchant }, { icon: Smartphone, title: h.clientTitle, items: h.client }].map((b) => (
              <div key={b.title} className="panel !p-7">
                <span className="grid h-12 w-12 place-items-center rounded-2xl bg-brand text-white"><b.icon aria-hidden className="h-6 w-6" /></span>
                <h2 className="mt-4 text-2xl font-extrabold text-brand">{b.title}</h2>
                <ul className="mt-4 space-y-3">{b.items.map((x) => <li key={x} className="flex gap-3 text-ink"><Check aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-accent" />{x}</li>)}</ul>
              </div>
            ))}
          </div>
          <div className="mx-auto mt-6 grid max-w-6xl gap-5 px-4 sm:grid-cols-2 lg:grid-cols-4 lg:px-8">
            {features.map((f) => (
              <article key={f.title} className="panel lift">
                <f.icon aria-hidden className="h-7 w-7 text-accent" />
                <h3 className="mt-3 text-lg font-bold text-ink">{f.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{f.text}</p>
              </article>
            ))}
          </div>
        </section>

        {/* Secteurs */}
        <section className="bg-white py-16" aria-labelledby="sect">
          <div className="mx-auto max-w-6xl px-4 lg:px-8">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div><h2 id="sect" className="text-3xl font-extrabold text-brand">{t.sectors.title}</h2><p className="mt-2 text-muted">{t.sectors.lead}</p></div>
              <Link href="/secteurs" className="btn btn-ghost">{t.nav.sectors}</Link>
            </div>
            <ul className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {SECTORS.map((s) => (
                <li key={s}><Link href={`/secteurs/${s}`} className="lift flex min-h-[64px] items-center gap-3 rounded-2xl border border-line bg-paper px-4 font-bold text-ink hover:border-brand">
                  <span aria-hidden className="h-3 w-3 shrink-0 rounded-full" style={{ background: SECTOR_COLORS[s][1] }} />{t.sector[s].name}</Link></li>
              ))}
            </ul>
          </div>
        </section>

        {/* Tarifs + CTA */}
        <section className="py-16">
          <div className="mx-auto grid max-w-6xl gap-6 px-4 lg:grid-cols-2 lg:px-8">
            <div className="panel !p-8">
              <Sparkles aria-hidden className="h-7 w-7 text-accent" />
              <h2 className="mt-3 text-2xl font-extrabold text-brand">{h.plansTitle}</h2>
              <p className="mt-2 text-muted">{h.plansText}</p>
              <Link href="/tarifs" className="btn btn-primary mt-5">{h.ctaPricing}</Link>
            </div>
            <div className="relative overflow-hidden rounded-[22px] bg-brand p-8 text-white shadow-lift">
              <div aria-hidden className="absolute -end-10 -top-10 h-40 w-40 rounded-full bg-accent/40" />
              <Users aria-hidden className="h-7 w-7" />
              <h2 className="mt-3 text-2xl font-extrabold">{h.finalTitle}</h2>
              <p className="mt-2 text-white/85">{h.finalText}</p>
              <div className="mt-5 flex flex-wrap gap-3"><Link href="/inscription" className="btn btn-accent">{h.ctaTry}</Link><Link href="/contact" className="btn bg-white/15 text-white hover:bg-white/25">{h.ctaContact}</Link></div>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
