import type { Metadata } from 'next';
import { SiteShell } from '@/components/SiteChrome';
import { getDict } from '@/lib/i18n-server';
import { Demo } from './Demo';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getDict();
  return { title: t.demo.title, description: t.demo.lead, alternates: { canonical: '/demo' } };
}
export default async function DemoPage() {
  const { t } = await getDict();
  return (
    <SiteShell>
      <header className="max-w-2xl">
        <p className="eyebrow">{t.nav.demo}</p>
        <h1 className="mt-2 text-4xl font-extrabold text-brand">{t.demo.title}</h1>
        <p className="mt-3 text-lg text-muted">{t.demo.lead}</p>
      </header>
      <Demo />
    </SiteShell>
  );
}
