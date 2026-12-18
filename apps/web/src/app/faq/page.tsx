import type { Metadata } from 'next';
import Link from 'next/link';
import { SiteShell } from '@/components/SiteChrome';
import { getDict } from '@/lib/i18n-server';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getDict();
  return { title: t.faq.title, description: t.faqItems.merchants[0][1], alternates: { canonical: '/faq' } };
}

export default async function Faq() {
  const { t } = await getDict();
  const all = [...t.faqItems.merchants, ...t.faqItems.clients];
  const ld = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: all.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) };
  const block = (title: string, items: [string, string][], id: string) => (
    <section aria-labelledby={id} className="mt-8">
      <h2 id={id} className="text-2xl font-extrabold text-brand">{title}</h2>
      <div className="mt-4 space-y-3">
        {items.map(([q, a]) => (
          <details key={q} className="panel group !p-0">
            <summary className="flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-3 px-5 py-3 text-[17px] font-bold text-ink">{q}<span aria-hidden className="text-2xl text-accent transition-transform group-open:rotate-45">+</span></summary>
            <p className="px-5 pb-5 leading-relaxed text-muted">{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
  return (
    <SiteShell narrow>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld) }} />
      <h1 className="text-4xl font-extrabold text-brand">{t.faq.title}</h1>
      {block(t.faq.merchants, t.faqItems.merchants, 'fm')}
      {block(t.faq.clients, t.faqItems.clients, 'fc')}
      <div className="panel mt-10 flex flex-wrap items-center justify-between gap-3"><p className="font-bold text-ink">{t.faq.still}</p><Link href="/contact" className="btn btn-primary">{t.faq.contact}</Link></div>
    </SiteShell>
  );
}
