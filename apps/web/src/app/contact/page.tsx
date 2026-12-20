import type { Metadata } from 'next';
import { Mail, MapPin, Phone } from 'lucide-react';
import { WhatsApp } from '@/components/WhatsApp';
import { SiteShell } from '@/components/SiteChrome';
import { getDict } from '@/lib/i18n-server';
import { PublicSite, publicGet } from '@/lib/server-api';
import { ContactForm } from './ContactForm';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getDict();
  return { title: t.contact.title, description: t.contact.lead, alternates: { canonical: '/contact' } };
}

export default async function Contact() {
  const { t } = await getDict();
  const site = await publicGet<PublicSite>('/v1/public/site', 300);
  const c = site?.contact;
  return (
    <SiteShell>
      <div className="grid gap-10 lg:grid-cols-[.9fr_1.1fr]">
        <div>
          <h1 className="text-4xl font-extrabold text-brand">{t.contact.title}</h1>
          <p className="mt-3 text-lg text-muted">{t.contact.lead}</p>
          <ul className="mt-6 space-y-3 text-ink">
            {c?.email && <li className="flex items-center gap-3"><Mail aria-hidden className="h-5 w-5 text-accent" /><a className="font-semibold underline-offset-4 hover:underline" href={`mailto:${c.email}`}>{c.email}</a></li>}
            {c?.phone && <li className="flex items-center gap-3"><Phone aria-hidden className="h-5 w-5 text-accent" /><a className="font-semibold ltr-keep" href={`tel:${c.phone.replace(/\s/g, '')}`}>{c.phone}</a></li>}
            {c?.address && <li className="flex items-center gap-3"><MapPin aria-hidden className="h-5 w-5 text-accent" />{c.address}</li>}
          </ul>
        </div>
        <ContactForm />
      </div>
    <div className="mt-4 text-center"><WhatsApp /></div></SiteShell>
  );
}
