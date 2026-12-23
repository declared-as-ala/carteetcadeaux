import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SiteShell } from '@/components/SiteChrome';
import { Notice } from '@/components/ui';
import { getDict } from '@/lib/i18n-server';
import { PublicSite, publicGet } from '@/lib/server-api';

const DOCS = { cgu: 'cgu', mentions: 'mentions' } as const;

export async function generateMetadata({ params }: { params: Promise<{ doc: string }> }): Promise<Metadata> {
  const { doc } = await params;
  const { t } = await getDict();
  return { title: doc === 'cgu' ? t.footer.cgu : t.footer.mentions, alternates: { canonical: `/legal/${doc}` } };
}

/** Documents juridiques parametres par le Super Admin et identifies comme devant etre valides par un professionnel. */
export default async function Legal({ params }: { params: Promise<{ doc: string }> }) {
  const { doc } = await params;
  if (!(doc in DOCS)) notFound();
  const { t, lang } = await getDict();
  const pub = await publicGet<{ published: boolean; content?: string; version?: number; publishedAt?: string }>(`/v1/public/legal/${doc}?lang=${lang}`, 30);
  const site = pub?.published ? null : await publicGet<PublicSite>('/v1/public/site', 120);
  const body = pub?.published ? pub.content : doc === 'cgu' ? site?.legal.cgu : site?.legal.mentions;
  return (
    <SiteShell narrow>
      <h1 className="text-3xl font-extrabold text-brand">{doc === 'cgu' ? t.footer.cgu : t.footer.mentions}</h1>
      {pub?.published
        ? <p className="mt-2 text-sm text-muted">Version {pub.version} · {pub.publishedAt ? new Intl.DateTimeFormat(lang === 'ar' ? 'ar-TN' : lang === 'en' ? 'en-GB' : 'fr-FR', { dateStyle: 'long' }).format(new Date(pub.publishedAt)) : ''}</p>
        : <Notice tone="info" className="mt-4" live={false}>{t.legal.draft}</Notice>}
      <article className="panel mt-5 whitespace-pre-line leading-relaxed text-ink">{body || t.legal.missing}</article>
    </SiteShell>
  );
}
