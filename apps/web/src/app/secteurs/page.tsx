import type { Metadata } from 'next';
import Link from 'next/link';
import { ICONS, IconKey } from '@/components/CardDesign';
import { SiteShell } from '@/components/SiteChrome';
import { SECTORS, SECTOR_COLORS, SECTOR_ICON } from '@/lib/i18n';
import { getDict } from '@/lib/i18n-server';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getDict();
  return { title: t.sectors.title, description: t.sectors.lead, alternates: { canonical: '/secteurs' } };
}

export default async function Sectors() {
  const { t } = await getDict();
  return (
    <SiteShell>
      <header className="max-w-2xl">
        <p className="eyebrow">{t.nav.sectors}</p>
        <h1 className="mt-2 text-4xl font-extrabold text-brand">{t.sectors.title}</h1>
        <p className="mt-3 text-lg text-muted">{t.sectors.lead}</p>
      </header>
      <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {SECTORS.map((s) => {
          const Icon = ICONS[SECTOR_ICON[s] as IconKey];
          const d = t.sector[s];
          return (
            <li key={s}>
              <Link href={`/secteurs/${s}`} className="panel lift flex h-full flex-col !p-6 hover:border-brand">
                <span className="grid h-12 w-12 place-items-center rounded-2xl text-white" style={{ background: SECTOR_COLORS[s][0] }}><Icon aria-hidden className="h-6 w-6" /></span>
                <h2 className="mt-4 text-xl font-extrabold text-ink">{d.name}</h2>
                <p className="mt-2 flex-1 text-sm text-muted">{d.intro}</p>
                <span className="mt-4 text-sm font-bold text-brand">{t.sectors.see} →</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </SiteShell>
  );
}
