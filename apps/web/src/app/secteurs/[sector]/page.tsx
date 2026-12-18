import { Check } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { DesignedCard, IconKey, defaultDesign } from '@/components/CardDesign';
import { SiteShell } from '@/components/SiteChrome';
import { SECTORS, SECTOR_COLORS, SECTOR_ICON, Sector } from '@/lib/i18n';
import { SITE_URL, getDict } from '@/lib/i18n-server';

export function generateStaticParams() { return SECTORS.map((sector) => ({ sector })); }

export async function generateMetadata({ params }: { params: Promise<{ sector: string }> }): Promise<Metadata> {
  const { sector } = await params;
  if (!(SECTORS as readonly string[]).includes(sector)) return {};
  const { t } = await getDict();
  const d = t.sector[sector as Sector];
  return { title: d.title, description: d.intro, alternates: { canonical: `/secteurs/${sector}` }, openGraph: { title: d.title, description: d.intro } };
}

export default async function SectorPage({ params }: { params: Promise<{ sector: string }> }) {
  const { sector } = await params;
  if (!(SECTORS as readonly string[]).includes(sector)) notFound();
  const s = sector as Sector;
  const { t } = await getDict();
  const d = t.sector[s];
  const [primary, accent] = SECTOR_COLORS[s];
  const design = { ...defaultDesign(primary, accent), stampIcon: SECTOR_ICON[s] as IconKey, title: t.sectors.example };
  const ld = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
    { '@type': 'ListItem', position: 1, name: t.nav.home, item: SITE_URL }, { '@type': 'ListItem', position: 2, name: t.nav.sectors, item: `${SITE_URL}/secteurs` }, { '@type': 'ListItem', position: 3, name: d.name, item: `${SITE_URL}/secteurs/${s}` }] };
  const others = SECTORS.filter((x) => x !== s).slice(0, 6);
  return (
    <SiteShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld) }} />
      <nav aria-label="Fil d’Ariane" className="text-sm text-muted"><Link href="/secteurs" className="hover:underline">{t.nav.sectors}</Link> / <span className="text-ink">{d.name}</span></nav>
      <section className="mt-4 grid items-center gap-10 lg:grid-cols-[1.1fr_.9fr]">
        <div>
          <h1 className="text-4xl font-extrabold leading-tight text-brand sm:text-5xl">{d.title}</h1>
          <p className="mt-4 text-lg text-muted">{d.intro}</p>
          <div className="mt-6 flex flex-wrap gap-3"><Link href="/inscription" className="btn btn-accent btn-lg">{t.sectors.cta}</Link><Link href="/demo" className="btn btn-ghost btn-lg">{t.nav.demo}</Link></div>
        </div>
        <div className="mx-auto w-full max-w-sm"><DesignedCard design={design} name={d.name} stampCount={Math.max(1, d.threshold - 2)} threshold={d.threshold} rewardLabel={d.reward} cardRef="0001" /></div>
      </section>
      <section className="mt-12 grid gap-6 lg:grid-cols-2">
        <div className="panel !p-7"><h2 className="text-xl font-extrabold text-brand">{t.sectors.benefits}</h2>
          <ul className="mt-4 space-y-3">{d.benefits.map((b) => <li key={b} className="flex gap-3 text-ink"><Check aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-accent" />{b}</li>)}</ul></div>
        <div className="panel !p-7"><h2 className="text-xl font-extrabold text-brand">{t.sectors.how}</h2><p className="mt-4 text-ink">{d.how}</p>
          <ol className="mt-4 space-y-2 text-sm text-muted">{t.home.how.map(([a], i) => <li key={a}><strong className="text-ink">{i + 1}.</strong> {a}</li>)}</ol></div>
      </section>
      <section className="mt-12" aria-labelledby="oth">
        <h2 id="oth" className="text-xl font-extrabold text-ink">{t.sectors.title}</h2>
        <ul className="mt-4 flex flex-wrap gap-2">{others.map((o) => <li key={o}><Link href={`/secteurs/${o}`} className="badge badge-neutral !px-3 !py-2 hover:underline">{t.sector[o].name}</Link></li>)}</ul>
      </section>
    </SiteShell>
  );
}
