import { Banknote, Check, Info, Landmark, Mail, Smartphone, Wallet } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { PayWhatsApp, WhatsApp } from '@/components/WhatsApp';
import { SiteShell } from '@/components/SiteChrome';
import { getDict } from '@/lib/i18n-server';
import { PublicPlan, publicGet } from '@/lib/server-api';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getDict();
  return { title: t.pricing.title, description: t.pricing.lead, alternates: { canonical: '/tarifs' } };
}

const ZONES = {
  tn: { label: { fr: 'Tunisie', en: 'Tunisia', ar: 'تونس' }, currency: 'TND', unit: 'DT', country: 'TN' },
  eu: { label: { fr: 'Europe (France, Belgique)', en: 'Europe (France, Belgium)', ar: 'أوروبا (فرنسا، بلجيكا)' }, currency: 'EUR', unit: '€', country: 'FR' },
} as const;
const fmt = (cents: number, cur: string) => { const v = cents / (cur === 'TND' ? 1000 : 100); return Number.isInteger(v) ? String(v) : v.toFixed(cur === 'TND' ? 3 : 2).replace('.', ','); };

const M = {
  fr: { title: 'Moyens de paiement acceptés', eu: 'Europe (France et Belgique)', d17: 'D17', transfer: 'Virement bancaire', deposit: 'Versement bancaire', order: 'Mandat postal', paypal: 'PayPal', text: 'Pour régler votre abonnement ou le renouveler, contactez-nous sur WhatsApp. Nous vous indiquerons la marche à suivre selon votre pays. Aucun paiement ne s’effectue sur le site.' },
  en: { title: 'Accepted payment methods', eu: 'Europe (France and Belgium)', d17: 'D17', transfer: 'Bank transfer', deposit: 'Bank deposit', order: 'Postal money order', paypal: 'PayPal', text: 'To pay for or renew your subscription, contact us on WhatsApp. We will tell you how to proceed according to your country. No payment is made on the website.' },
  ar: { title: 'وسائل الدفع المقبولة', eu: 'أوروبا (فرنسا وبلجيكا)', d17: 'D17', transfer: 'تحويل بنكي', deposit: 'إيداع بنكي', order: 'حوالة بريدية', paypal: 'PayPal', text: 'لتسديد اشتراكك أو تجديده، تواصل معنا عبر واتساب. سنرشدك إلى الخطوات حسب بلدك. لا يتم أي دفع على الموقع.' },
};
const X = {
  fr: { lead: 'Choisissez 3 mois ou 12 mois, réglés d’avance. 7 jours gratuits à l’ouverture de votre programme. Le tarif dépend du pays de facturation de votre commerce, sans conversion.', q: 'Formule trimestrielle', a: 'Formule annuelle', free: (d: number) => `${d} jours gratuits, puis`, per: (n: number) => `pour ${n} mois`, eq: (v: string) => `soit ${v}/mois`, twoFree: '2 mois offerts', save: (a: string, b: string) => `Économie de ${a} par rapport à quatre trimestres à ${b}.`, cta: (d: number) => `Essayer gratuitement pendant ${d} jours`, all: 'Tous', retry: 'Réessayer', nav: 'Pays de facturation',
    payT: 'Règlement et essai', pay: ['L’essai gratuit démarre à l’ouverture de votre programme (et non pendant sa préparation). Aucun moyen de paiement n’est demandé.', 'Règlement d’avance pour 3 ou 12 mois, hors du site : aucun prélèvement automatique.', 'Sans règlement à l’issue de l’essai, le service passe en attente de paiement : vos cartes, clients et cadeaux sont conservés.', 'Les supports imprimés commandés auprès d’Art Vision font l’objet d’un devis séparé.'] },
  en: { lead: 'Choose 3 or 12 months, paid in advance. 7 free days once your programme opens. The price depends on your business’s billing country, with no conversion.', q: 'Quarterly plan', a: 'Annual plan', free: (d: number) => `${d} free days, then`, per: (n: number) => `for ${n} months`, eq: (v: string) => `i.e. ${v}/month`, twoFree: '2 months free', save: (a: string, b: string) => `You save ${a} compared with four quarters at ${b}.`, cta: (d: number) => `Try free for ${d} days`, all: 'All', retry: 'Retry', nav: 'Billing country',
    payT: 'Payment and trial', pay: ['The free trial starts when your programme opens (not during setup). No payment method is requested.', 'Payment in advance for 3 or 12 months, outside the website: no automatic charge.', 'Without payment at the end of the trial, the service waits for payment: your cards, customers and rewards are kept.', 'Printed materials ordered from Art Vision are quoted separately.'] },
  ar: { lead: 'اختر 3 أشهر أو 12 شهرًا، تُدفع مسبقًا. 7 أيام مجانية عند فتح برنامجك. يعتمد السعر على بلد فوترة محلك دون أي تحويل.', q: 'الصيغة الفصلية', a: 'الصيغة السنوية', free: (d: number) => `${d} أيام مجانية، ثم`, per: (n: number) => `لمدة ${n} أشهر`, eq: (v: string) => `أي ${v}/شهر`, twoFree: 'شهران مجانيان', save: (a: string, b: string) => `توفير ${a} مقارنة بأربعة أرباع بسعر ${b}.`, cta: (d: number) => `جرّب مجانًا لمدة ${d} أيام`, all: 'الكل', retry: 'إعادة المحاولة', nav: 'بلد الفوترة',
    payT: 'الدفع والتجربة', pay: ['تبدأ التجربة المجانية عند فتح برنامجك (وليس أثناء الإعداد). لا تُطلب أي وسيلة دفع.', 'دفع مسبق لمدة 3 أو 12 شهرًا خارج الموقع: لا اقتطاع تلقائي.', 'دون دفع عند نهاية التجربة، تنتظر الخدمة الدفع: تُحفظ بطاقاتك وعملاؤك وهداياك.', 'المطبوعات المطلوبة من Art Vision تخضع لعرض سعر منفصل.'] },
};

/**
 * Tarifs : formules de 3 et 12 mois par ZONE DE FACTURATION (jamais selon la langue), sans conversion, uniquement les offres du catalogue
 * administrable. L'economie annuelle est calculee a partir du catalogue. A defaut de ces formules, les anciennes offres mensuelles s'affichent.
 */
export default async function Pricing({ searchParams }: { searchParams: Promise<{ zone?: string }> }) {
  const { t, lang } = await getDict();
  const x = X[lang];
  const m = M[lang];
  const p = t.pricing;
  const sp = await searchParams;
  const zone = sp.zone === 'eu' ? 'eu' : sp.zone === 'tn' ? 'tn' : null;
  const plans = await publicGet<PublicPlan[]>('/v1/public/plans', 0);
  const zones = (['tn', 'eu'] as const).map((z) => {
    const all = (plans ?? []).filter((pl) => pl.currency === ZONES[z].currency);
    const fresh = all.filter((pl) => pl.periodMonths === 3 || pl.periodMonths === 12).sort((a, b) => a.periodMonths - b.periodMonths);
    return { z, ...ZONES[z], plans: fresh.length ? fresh : all.filter((pl) => pl.interval === 'MONTHLY' && pl.periodMonths === 1).slice(0, 1) };
  });
  const shown = zone ? zones.filter((s) => s.z === zone) : zones;
  return (
    <SiteShell>
      <header className="mx-auto max-w-2xl text-center">
        <p className="eyebrow">{t.nav.pricing}</p>
        <h1 className="mt-2 text-4xl font-extrabold text-brand">{p.title}</h1>
        <p className="mt-3 text-lg text-muted">{x.lead}</p>
      </header>
      <nav aria-label={x.nav} className="mx-auto mt-6 flex max-w-md justify-center gap-1 rounded-2xl bg-white p-1 ring-1 ring-inset ring-line">
        {([['', x.all], ['tn', ZONES.tn.label[lang]], ['eu', lang === 'fr' ? 'Europe' : lang === 'en' ? 'Europe' : 'أوروبا']] as const).map(([z, l]) => (
          <Link key={z} href={z ? `/tarifs?zone=${z}` : '/tarifs'} aria-current={(zone ?? '') === z ? 'page' : undefined}
                className={`flex min-h-[44px] flex-1 items-center justify-center rounded-xl text-sm font-bold ${(zone ?? '') === z ? 'bg-brand text-white' : 'text-muted hover:text-ink'}`}>{l}</Link>
        ))}
      </nav>
      <div className="mx-auto mt-8 grid max-w-5xl gap-8">
        {shown.map((z) => {
          const quarterly = z.plans.find((pl) => pl.periodMonths === 3);
          return (
            <section key={z.z} aria-labelledby={`z-${z.z}`}>
              <h2 id={`z-${z.z}`} className="eyebrow mb-3 text-center">{z.label[lang]}</h2>
              {z.plans.length === 0 ? (
                <div className="panel mx-auto max-w-md"><p className="flex gap-2 text-sm text-muted"><Info aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-accent" />{plans === null ? t.common.error : p.none}</p>
                  {plans === null && <a className="btn mt-4" href={zone ? `/tarifs?zone=${zone}` : '/tarifs'}>{x.retry}</a>}<Link href="/contact" className="btn btn-primary mt-4">{p.quote}</Link></div>
              ) : (
                <div className={`grid gap-5 ${z.plans.length > 1 ? 'md:grid-cols-2' : 'mx-auto max-w-md'}`}>
                  {z.plans.map((pl) => {
                    const saving = pl.periodMonths === 12 && quarterly ? Math.max(0, quarterly.priceCents * 4 - pl.priceCents) : 0;
                    return (
                      <article key={pl.id} className="panel flex flex-col !p-7" data-testid={`plan-${pl.periodMonths}`}>
                        <h3 className="text-xl font-extrabold text-brand">{pl.periodMonths === 3 ? x.q : pl.periodMonths === 12 ? x.a : pl.name}</h3>
                        <p className="mt-4 text-lg font-bold text-accent-text">{x.free(pl.trialDays)}</p>
                        <p className="ltr-keep"><span className="tnum text-5xl font-extrabold text-ink">{fmt(pl.priceCents, pl.currency)} {z.unit}</span> <span className="text-muted">{pl.periodMonths > 1 ? x.per(pl.periodMonths) : p.perMonth}</span></p>
                        {pl.periodMonths === 3 && <p className="mt-1 font-semibold text-ink ltr-keep">{x.eq(`${fmt(Math.round(pl.priceCents / 3), pl.currency)} ${z.unit}`)}</p>}
                        {pl.periodMonths === 12 && <p className="mt-1 font-bold text-accent-text">{x.twoFree}{saving ? <span className="font-normal text-muted"> · {x.save(`${fmt(saving, pl.currency)} ${z.unit}`, `${fmt(quarterly!.priceCents, pl.currency)} ${z.unit}`)}</span> : null}</p>}
                        <ul className="mt-5 flex-1 space-y-2">{(pl.features.length ? pl.features : p.included).map((f) => <li key={f} className="flex gap-2 text-sm text-ink"><Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-brand" />{f}</li>)}</ul>
                        <Link href={`/inscription?plan=${pl.id}&country=${z.country}`} className="cta-pill cta-pill-lg mt-6 justify-center">{x.cta(pl.trialDays)}</Link>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>
      <section className="panel mx-auto mt-8 max-w-4xl !p-6" aria-labelledby="pay">
        <h2 id="pay" className="text-lg font-extrabold text-brand">{x.payT}</h2>
        <ul className="mt-3 space-y-2 text-sm text-ink">{x.pay.map((l) => <li key={l} className="flex gap-2"><Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-accent" />{l}</li>)}</ul>
        {/* Information seulement : libelles NON cliquables, aucune coordonnee, aucun lien PayPal, aucun formulaire. Independant de toute configuration de paiement. */}
        <div className="mt-6" data-testid="pay-methods" aria-labelledby="pm">
          <h3 id="pm" className="font-bold text-ink">{m.title}</h3>
          <div className={`mt-3 grid gap-5 ${zone ? '' : 'md:grid-cols-2'}`}>
            {(!zone || zone === 'tn') && (
              <div data-testid="pay-group-tn"><p className="eyebrow">{ZONES.tn.label[lang]}</p>
                <ul className="mt-2 grid gap-2 sm:grid-cols-2">{([[Smartphone, m.d17], [Landmark, m.transfer], [Banknote, m.deposit], [Mail, m.order]] as const).map(([I, l]) => <li key={l} className="flex items-center gap-3 rounded-xl bg-paper px-3 py-3 text-sm font-semibold text-ink"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand"><I aria-hidden className="h-[18px] w-[18px]" /></span>{l}</li>)}</ul></div>)}
            {(!zone || zone === 'eu') && (
              <div data-testid="pay-group-eu"><p className="eyebrow">{m.eu}</p>
                <ul className="mt-2 grid gap-2 sm:grid-cols-2">{([[Wallet, m.paypal], [Landmark, m.transfer]] as const).map(([I, l]) => <li key={l} className="flex items-center gap-3 rounded-xl bg-paper px-3 py-3 text-sm font-semibold text-ink"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand"><I aria-hidden className="h-[18px] w-[18px]" /></span>{l}</li>)}</ul></div>)}
          </div>
          <p className="mt-4 rounded-2xl bg-brand-soft p-4 text-[15px] font-semibold text-ink" data-testid="pay-text">{m.text}</p>
          <PayWhatsApp className="mt-3" country={zone === 'tn' ? 'TN' : zone === 'eu' ? 'EU' : null} />
        </div>
      </section>
    <div className="mt-4 text-center"><WhatsApp /></div></SiteShell>
  );
}
