'use client';
import { Check } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { PasswordInput } from '@/components/AuthForms';
import { Notice, Spinner, cx } from '@/components/ui';
import { ApiError, api, setCsrf } from '@/lib/api';
import { SECTORS } from '@/lib/i18n';
import { useI18n } from '@/lib/i18n-client';
import type { PublicPlan } from '@/lib/server-api';

function money(amount: number, currency: PublicPlan['currency'], lang: string) {
  const digits = currency === 'TND' ? 3 : 2;
  const value = new Intl.NumberFormat(lang, { maximumFractionDigits: digits }).format(amount / 10 ** digits);
  return `${value} ${currency === 'TND' ? 'DT' : '€'}`;
}
const KEY = 'cc-signup-draft';

function Wizard({ plans }: { plans: PublicPlan[] | null }) {
  const { t, lang } = useI18n();
  const s = t.signup;
  const router = useRouter();
  const q = useSearchParams();
  const source = q.toString();
  const [restoredSource, setRestoredSource] = useState<string | null>(null);
  const countryParam = q.get("country");
  const country = countryParam === "TN" || countryParam === "BE" ? countryParam : "FR";
  const planParam = q.get("plan");
  const [step, setStep] = useState(0);
  const [planId, setPlanId] = useState<string | null>(planParam);
  const [acc, setAcc] = useState({ firstName: '', lastName: '', email: '', phone: '', password: '' });
  const [m, setM] = useState({ name: '', slug: '', category: 'cafes', country, city: '', phone: '' });
  // Zone de facturation : TN -> TND, FR/BE -> EUR. Jamais deduite de la langue ; aucune conversion.
  const cur = m.country === 'TN' ? 'TND' : 'EUR';
  const zonePlans = (plans ?? []).filter((p) => p.currency === cur);
  const selected = zonePlans.find((p) => p.id === planId);
  const setZone = (tn: boolean) => { setM((x) => ({ ...x, country: tn ? 'TN' : x.country === 'TN' ? 'FR' : x.country })); setPlanId(null); };
  const [terms, setTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const slugTouched = useRef(false);

  // Reprise d'une inscription interrompue (jamais le mot de passe).
  useEffect(() => {
    setM((previous) => ({ ...previous, country }));
    setPlanId(planParam);
    try {
      const draft = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
      if (draft) {
        setAcc((previous) => ({ ...previous, ...draft.acc, password: '' }));
        if (draft.source === source || !source) {
          setM((previous) => ({ ...previous, ...draft.m }));
          setPlanId(draft.planId ?? null);
        }
      }
    } catch { /* stockage indisponible */ }
    setRestoredSource(source);
  }, [country, planParam, source]);
  useEffect(() => {
    if (restoredSource !== source) return;
    try {
      sessionStorage.setItem(KEY, JSON.stringify({ source, acc: { ...acc, password: undefined }, m, planId }));
    } catch { /* stockage indisponible */ }
  }, [acc, m, planId, restoredSource, source]);
  // Adresse de page proposee automatiquement a partir du nom, modifiable.
  useEffect(() => {
    if (slugTouched.current || m.name.trim().length < 2) return;
    const h = setTimeout(() => api<{ slug: string }>('/v1/public/signup/slug-suggestion', { method: 'POST', body: { name: m.name } }).then((r) => setM((x) => ({ ...x, slug: r.slug }))).catch(() => undefined), 350);
    return () => clearTimeout(h);
  }, [m.name]);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(null);
    if (!selected || busy) return;
    if (!terms) { setErr(s.terms); return; }
    setBusy(true);
    try {
      const r = await api<{ csrfToken: string }>('/v1/public/signup', { method: 'POST', body: {
        planId: selected.id, expectedPriceCents: selected.priceCents, expectedTrialDays: selected.trialDays, acceptTerms: true,
        account: { ...acc, phone: acc.phone || undefined },
        merchant: { name: m.name, slug: m.slug || undefined, category: m.category, country: m.country, city: m.city || undefined, phone: m.phone || undefined },
      } });
      setCsrf(r.csrfToken);
      try { sessionStorage.removeItem(KEY); } catch { /* rien */ }
      router.replace('/pro/demarrage');
    } catch (x) {
      const code = x instanceof ApiError ? x.code : '';
      if (code === 'COMPTE_EXISTANT' || code === 'MOT_DE_PASSE_FAIBLE') setStep(1);
      setErr(x instanceof ApiError ? x.message : t.common.error);
    } finally { setBusy(false); }
  }

  const steps = [s.step1, s.step2, s.step3];
  const accOk = acc.firstName && acc.lastName && acc.email.includes('@') && acc.password.length >= 10;
  return (
    <div>
      <h1 className="text-3xl font-extrabold text-brand">{s.title}</h1>
      <p className="mt-2 text-muted">{s.lead}</p>
      <ol className="mt-6 grid grid-cols-3 gap-2" aria-label="Étapes">
        {steps.map((l, i) => (
          <li key={l} aria-current={step === i ? 'step' : undefined} className={cx('flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-bold', step === i ? 'bg-brand text-white' : step > i ? 'bg-brand-soft text-brand' : 'bg-white text-muted')}>
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white/20">{step > i ? <Check aria-hidden className="h-4 w-4" /> : i + 1}</span><span className="truncate">{l}</span>
          </li>
        ))}
      </ol>

      <form onSubmit={step === 2 ? submit : (e) => { e.preventDefault(); setErr(null); setStep(step + 1); }} className="panel mt-5 !p-6">
        {step === 0 && (
          <fieldset className="grid gap-3">
            <legend className="label">{s.step1}</legend>
            <div role="group" aria-label="Pays de facturation" className="grid grid-cols-2 gap-1 rounded-2xl bg-paper p-1">
              {([[true, 'Tunisie (DT)'], [false, 'Europe (€)']] as const).map(([tn, l]) => <button key={l} type="button" aria-pressed={(m.country === 'TN') === tn} onClick={() => setZone(tn)} className={cx('min-h-[44px] rounded-xl text-sm font-bold', (m.country === 'TN') === tn ? 'bg-brand text-white' : 'text-muted')}>{l}</button>)}
            </div>
            {zonePlans.map((p) => (
              <label key={p.id} className={cx('flex cursor-pointer items-start gap-3 rounded-2xl border p-4', planId === p.id ? 'border-brand bg-brand-soft' : 'border-line bg-white')}>
                <input type="radio" name="plan" className="mt-1 h-5 w-5 accent-[var(--brand)]" checked={planId === p.id} onChange={() => setPlanId(p.id)} />
                <span className="flex-1"><span className="font-bold text-ink">{p.name}</span> · <span className="ltr-keep font-semibold">{money(p.priceCents, p.currency, lang)}</span> {p.interval === 'MONTHLY' ? t.pricing.perMonth : t.pricing.perYear}
                  {p.trialDays > 0 && <span className="block text-sm text-accent-text">{p.trialDays} {t.pricing.trial}</span>}</span>
              </label>
            ))}
            {!zonePlans.length && <Notice tone="danger">{plans === null ? t.common.error : t.pricing.none}</Notice>}
            {plans === null && <button type="button" className="btn" onClick={() => router.refresh()}>{({ fr: "Réessayer", en: "Retry", ar: "إعادة المحاولة" })[lang]}</button>}
            <p className="hint">{s.trialInfo}</p>
          </fieldset>
        )}
        {step === 1 && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div><label className="label" htmlFor="fn">{s.firstName}</label><input id="fn" className="field" required maxLength={60} autoComplete="given-name" value={acc.firstName} onChange={(e) => setAcc({ ...acc, firstName: e.target.value })} /></div>
            <div><label className="label" htmlFor="ln">{s.lastName}</label><input id="ln" className="field" required maxLength={60} autoComplete="family-name" value={acc.lastName} onChange={(e) => setAcc({ ...acc, lastName: e.target.value })} /></div>
            <div className="sm:col-span-2"><label className="label" htmlFor="em">{s.email}</label><input id="em" type="email" className="field" required autoComplete="email" value={acc.email} onChange={(e) => setAcc({ ...acc, email: e.target.value })} /></div>
            <div className="sm:col-span-2"><label className="label" htmlFor="ph">{s.phone}</label><input id="ph" type="tel" className="field" maxLength={24} autoComplete="tel" value={acc.phone} onChange={(e) => setAcc({ ...acc, phone: e.target.value })} /></div>
            <div className="sm:col-span-2"><PasswordInput id="pw" label={s.password} value={acc.password} onChange={(v) => setAcc({ ...acc, password: v })} autoComplete="new-password" minLength={10} hint="10 caractères minimum." /></div>
          </div>
        )}
        {step === 2 && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2"><label className="label" htmlFor="bn">{s.business}</label><input id="bn" className="field" required minLength={2} maxLength={80} value={m.name} onChange={(e) => setM({ ...m, name: e.target.value })} autoComplete="organization" /></div>
            <div className="sm:col-span-2"><label className="label" htmlFor="sl">{s.url}</label>
              <div className="flex items-center rounded-xl border border-[color:var(--field-line)] bg-white ps-3 focus-within:ring-2 focus-within:ring-accent"><span className="ltr-keep shrink-0 text-sm text-muted">carteetcadeaux.com/c/</span>
                <input id="sl" className="min-h-[48px] w-full bg-transparent px-1 outline-none ltr-keep" value={m.slug} pattern="[a-z0-9]([a-z0-9\-]*[a-z0-9])?" onChange={(e) => { slugTouched.current = true; setM({ ...m, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') }); }} spellCheck={false} autoComplete="off" /></div></div>
            <div><label className="label" htmlFor="ca">{s.category}</label><select id="ca" className="field" value={m.category} onChange={(e) => setM({ ...m, category: e.target.value })}>{SECTORS.map((x) => <option key={x} value={x}>{t.sector[x].name}</option>)}</select></div>
            <div><label className="label" htmlFor="co">{s.country}</label><select id="co" className="field" value={m.country} onChange={(e) => { setM({ ...m, country: e.target.value }); if ((e.target.value === 'TN') !== (m.country === 'TN')) { setPlanId(null); setStep(0); } }}><option value="FR">France</option><option value="BE">Belgique</option><option value="TN">Tunisie</option></select><p className="hint">Détermine la devise de l’abonnement ({cur === 'TND' ? 'DT' : '€'}).</p></div>
            <div><label className="label" htmlFor="ci">{s.city}</label><input id="ci" className="field" maxLength={80} value={m.city} onChange={(e) => setM({ ...m, city: e.target.value })} autoComplete="address-level2" /></div>
            <div><label className="label" htmlFor="mp">{s.phone}</label><input id="mp" type="tel" className="field" maxLength={30} value={m.phone} onChange={(e) => setM({ ...m, phone: e.target.value })} /></div>
            {selected && <p className="sm:col-span-2 font-bold">{selected.name} ? {money(selected.priceCents, selected.currency, lang)} {selected.interval === "MONTHLY" ? t.pricing.perMonth : t.pricing.perYear}</p>}
            <label className="flex items-start gap-3 sm:col-span-2"><input type="checkbox" className="mt-1 h-5 w-5 accent-[var(--brand)]" checked={terms} onChange={(e) => setTerms(e.target.checked)} required />
              <span className="text-sm text-ink">{s.terms} <Link href="/legal/cgu" target="_blank" className="font-semibold text-brand underline">{t.footer.cgu}</Link> · <Link href="/confidentialite" target="_blank" className="font-semibold text-brand underline">{t.footer.privacy}</Link></span></label>
          </div>
        )}
        {err && <Notice tone="danger" className="mt-4">{err}</Notice>}
        <div className="mt-6 flex flex-wrap justify-between gap-3">
          {step > 0 ? <button type="button" className="btn btn-ghost" onClick={() => setStep(step - 1)}>{s.back}</button> : <span />}
          <button className="btn btn-primary btn-lg" disabled={busy || !selected || (step === 1 && !accOk) || (step === 2 && m.name.trim().length < 2)}>{busy ? <Spinner /> : null}{step === 2 ? s.submit : s.next}</button>
        </div>
      </form>
      <p className="mt-4 text-center text-sm text-muted">{s.already} <Link href="/pro/connexion" className="font-bold text-brand underline">{t.nav.pro}</Link></p>
    </div>
  );
}
export function SignupWizard({ plans }: { plans: PublicPlan[] | null }) { return <Suspense><Wizard plans={plans} /></Suspense>; }
