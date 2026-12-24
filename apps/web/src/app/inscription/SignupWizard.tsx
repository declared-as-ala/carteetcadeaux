'use client';
import { Check } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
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
/** Formules proposees a la souscription : 3 mois et 12 mois ; les anciennes offres mensuelles ne servent que si aucune n'existe. */
const offers = (plans: PublicPlan[] | null, cur: PublicPlan['currency']) => {
  const l = (plans ?? []).filter((p) => p.currency === cur);
  const n = l.filter((p) => p.periodMonths === 3 || p.periodMonths === 12).sort((a, b) => a.periodMonths - b.periodMonths);
  return n.length ? n : l.filter((p) => p.interval === 'MONTHLY');
};
/** Presélection : l'unique offre compatible, sinon le trimestre ; jamais l'annuel sans choix explicite. */
const pickDefault = (list: PublicPlan[], months?: number | null) => (months ? list.find((p) => p.periodMonths === months) : undefined) ?? list.find((p) => p.periodMonths === 3) ?? (list.length === 1 ? list[0] : undefined);

const X = {
  fr: { period: (n: number) => `pour ${n} mois`, perMonthEq: 'soit', twoFree: '2 mois offerts', save: (a: string, b: string) => `Économie de ${a} par rapport à quatre trimestres à ${b}.`, then2: 'Puis', discFirst: 'Réduction sur la première période', ref: 'Code de parrainage', refOk: 'Code de parrainage reconnu : votre parrain sera récompensé après votre premier règlement.', refBad: 'Code de parrainage inconnu.', refHint: 'Facultatif, distinct d’un code promotionnel.', dueTrial: 'Dû pendant l’essai', then: 'Puis', perMonth: '/ mois', promo: 'J’ai un code promo', apply: 'Appliquer', code: 'Code promotionnel', normal: 'Tarif normal', discount: 'Réduction', afterPromo: (n: number) => `Prix pendant ${n} mois`, resume: 'Tarif de reprise ensuite', changed: 'Le tarif a changé. Voici le nouveau total : vérifiez-le puis confirmez.', countryChanged: 'Le pays de facturation a changé : vérifiez l’offre et le récapitulatif.', confirmNew: 'Je confirme le nouveau tarif', pick: 'Choisissez une offre pour continuer.', none: 'Aucune offre n’est disponible pour ce pays de facturation. Contactez-nous.', zone: 'Pays de facturation', trialEnd: 'La date de fin sera connue à l’ouverture de votre programme.', manual: 'Règlement manuel, sans prélèvement automatique.', free: (d: number) => `${d} jours gratuits à l’ouverture de votre programme` },
  en: { period: (n: number) => `for ${n} months`, perMonthEq: 'i.e.', twoFree: '2 months free', save: (a: string, b: string) => `You save ${a} compared with four quarters at ${b}.`, then2: 'Then', discFirst: 'Discount on the first period', ref: 'Referral code', refOk: 'Referral code recognised: your referrer is rewarded after your first payment.', refBad: 'Unknown referral code.', refHint: 'Optional, separate from a promo code.', dueTrial: 'Due during the trial', then: 'Then', perMonth: '/ month', promo: 'I have a promo code', apply: 'Apply', code: 'Promo code', normal: 'Regular price', discount: 'Discount', afterPromo: (n: number) => `Price for ${n} months`, resume: 'Price afterwards', changed: 'The price has changed. Here is the new total: please check it and confirm.', countryChanged: 'The billing country changed: please check the plan and the summary.', confirmNew: 'I confirm the new price', pick: 'Choose a plan to continue.', none: 'No plan is available for this billing country. Please contact us.', zone: 'Billing country', trialEnd: 'The end date will be known when your programme opens.', manual: 'Manual payment, no automatic charge.', free: (d: number) => `${d} free days once your programme opens` },
  ar: { period: (n: number) => `لمدة ${n} أشهر`, perMonthEq: 'أي', twoFree: 'شهران مجانيان', save: (a: string, b: string) => `توفير ${a} مقارنة بأربعة أرباع بسعر ${b}.`, then2: 'ثم', discFirst: 'تخفيض على الفترة الأولى', ref: 'رمز الإحالة', refOk: 'تم التعرف على رمز الإحالة: ستتم مكافأة المُحيل بعد أول دفعة لك.', refBad: 'رمز إحالة غير معروف.', refHint: 'اختياري، منفصل عن الرمز الترويجي.', dueTrial: 'المستحق خلال التجربة', then: 'ثم', perMonth: '/ شهر', promo: 'لدي رمز ترويجي', apply: 'تطبيق', code: 'الرمز الترويجي', normal: 'السعر العادي', discount: 'التخفيض', afterPromo: (n: number) => `السعر لمدة ${n} أشهر`, resume: 'السعر بعد ذلك', changed: 'تغيّر السعر. هذا هو المجموع الجديد: يرجى التحقق منه ثم التأكيد.', countryChanged: 'تغيّر بلد الفوترة: يرجى التحقق من العرض والملخص.', confirmNew: 'أؤكد السعر الجديد', pick: 'اختر عرضًا للمتابعة.', none: 'لا يوجد عرض متاح لبلد الفوترة هذا. تواصل معنا.', zone: 'بلد الفوترة', trialEnd: 'سيُعرف تاريخ الانتهاء عند فتح برنامجك.', manual: 'دفع يدوي، دون اقتطاع تلقائي.', free: (d: number) => `${d} أيام مجانية عند فتح برنامجك` },
};
interface PromoInfo { code: string; name: string; discountCents: number; firstPeriodDiscountCents: number; periodMonths: number; months: number; normalPriceCents: number; discountedPriceCents: number; resumePriceCents: number; currency: PublicPlan['currency'] }

function Wizard({ plans }: { plans: PublicPlan[] | null }) {
  const { t, lang } = useI18n();
  const s = t.signup;
  const x = X[lang] ?? X.fr;
  const router = useRouter();
  const q = useSearchParams();
  const [livePlans, setLivePlans] = useState<PublicPlan[] | null>(plans);
  useEffect(() => setLivePlans(plans), [plans]);
  const planParam = q.get('plan');
  const countryParam = q.get('country');
  const [step, setStep] = useState(0);
  const [planId, setPlanId] = useState<string | null>(null);
  const [acc, setAcc] = useState({ firstName: '', lastName: '', email: '', phone: '', password: '' });
  const [m, setM] = useState({ name: '', slug: '', category: 'cafes', country: 'FR', city: '', phone: '' });
  const [ready, setReady] = useState(false);
  const [promoInput, setPromoInput] = useState('');
  const [promo, setPromo] = useState<PromoInfo | null>(null);
  const [promoErr, setPromoErr] = useState<string | null>(null);
  const [refInput, setRefInput] = useState('');
  const [refState, setRefState] = useState<'idle' | 'ok' | 'bad'>('idle');
  const [priceChanged, setPriceChanged] = useState(false);
  const [priceOk, setPriceOk] = useState(false);
  // Zone de facturation : TN -> TND, FR/BE -> EUR. Jamais deduite de la langue ; aucune conversion.
  const cur = m.country === 'TN' ? 'TND' : 'EUR';
  const zonePlans = offers(livePlans, cur);
  const selected = zonePlans.find((p) => p.id === planId);
  const [terms, setTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const slugTouched = useRef(false);
  const lastUrl = useRef('');

  // Adresse de la page : reflete TOUJOURS la selection courante (pays + offre), pour l'actualisation et le retour arriere.
  const syncUrl = useCallback((country: string, id: string | null) => {
    const next = `/inscription?${id ? `plan=${id}&` : ''}country=${country}`;
    lastUrl.current = next; router.replace(next, { scroll: false });
  }, [router]);

  // Choix d'une zone (bouton ou liste de pays) : pays, offre, devise, prix, brouillon et URL changent ENSEMBLE.
  const chooseCountry = useCallback((country: string, keepPlan?: string | null) => {
    const list = offers(livePlans, country === 'TN' ? 'TND' : 'EUR');
    // La duree choisie (3 ou 12 mois) est conservee si elle existe dans le nouveau pays ; sinon le trimestre est preselectionne.
    const id = (keepPlan && list.some((p) => p.id === keepPlan) ? keepPlan : pickDefault(list, selected?.periodMonths)?.id) ?? null;
    setM((v) => ({ ...v, country })); setPlanId(id); setPromo(null); setPromoErr(null); setPriceChanged(false); setPriceOk(false);
    syncUrl(country, id);
  }, [livePlans, syncUrl, selected]);

  // Arrivee et navigation : un choix EXPLICITE et valide (lien d'une offre) l'emporte sur le brouillon memorise ;
  // les autres informations compatibles deja saisies sont conservees.
  useEffect(() => {
    if (!livePlans) return;
    const urlSel = `/inscription?${planParam ? `plan=${planParam}&` : ''}country=${countryParam}`;
    if (ready && urlSel === lastUrl.current) return; // changement provoque par l'assistant lui-meme
    const fromUrl = planParam ? livePlans.find((p) => p.id === planParam) : undefined;
    let draft: { acc?: typeof acc; m?: typeof m; planId?: string | null } | null = null;
    if (!ready) { try { draft = JSON.parse(sessionStorage.getItem(KEY) ?? 'null'); } catch { draft = null; } }
    if (draft?.acc) setAcc((p) => ({ ...p, ...draft!.acc, password: '' }));
    if (draft?.m) { setM((p) => ({ ...p, ...draft!.m })); if (draft.m.slug) slugTouched.current = true; }
    if (fromUrl) {
      const country = fromUrl.currency === 'TND' ? 'TN' : countryParam === 'BE' ? 'BE' : 'FR';
      setM((p) => ({ ...p, country })); setPlanId(fromUrl.id); lastUrl.current = urlSel;
    } else if (countryParam === 'TN' || countryParam === 'FR' || countryParam === 'BE') {
      const list = offers(livePlans, countryParam === 'TN' ? 'TND' : 'EUR');
      setM((p) => ({ ...p, country: countryParam })); setPlanId(draft?.planId && list.some((p) => p.id === draft!.planId) ? draft.planId : pickDefault(list)?.id ?? null);
    } else if (draft) {
      const dc = draft.m?.country ?? 'FR'; const list = offers(livePlans, dc === 'TN' ? 'TND' : 'EUR');
      setPlanId(draft.planId && list.some((p) => p.id === draft!.planId) ? draft.planId : pickDefault(list)?.id ?? null);
    } else {
      const list = offers(livePlans, 'EUR'); setPlanId(pickDefault(list)?.id ?? null);
    }
    setReady(true);
  }, [planParam, countryParam, livePlans]); // eslint-disable-line react-hooks/exhaustive-deps

  // Parrainage : le code recu par lien (?ref=) est conserve pour l'inscription (session), ou saisi dans un champ distinct des promotions.
  useEffect(() => {
    const fromUrl = q.get('ref');
    try { if (fromUrl) sessionStorage.setItem('cc-referral', fromUrl.toUpperCase()); else { const k = sessionStorage.getItem('cc-referral'); if (k) setRefInput(k); } } catch { /* stockage indisponible */ }
    if (fromUrl) setRefInput(fromUrl.toUpperCase());
  }, [q]);
  useEffect(() => {
    if (refInput.trim().length < 4) { setRefState('idle'); return; }
    const h = setTimeout(() => api<{ valid: boolean }>(`/v1/public/referral/${encodeURIComponent(refInput.trim())}`).then((r) => setRefState(r.valid ? 'ok' : 'bad')).catch(() => setRefState('idle')), 300);
    return () => clearTimeout(h);
  }, [refInput]);

  // Brouillon (jamais le mot de passe) : enregistre apres chaque changement, une fois la restauration terminee.
  useEffect(() => {
    if (!ready) return;
    try { sessionStorage.setItem(KEY, JSON.stringify({ acc: { ...acc, password: undefined }, m, planId })); } catch { /* stockage indisponible */ }
  }, [acc, m, planId, ready]);

  // Adresse de page proposee automatiquement a partir du nom, modifiable.
  useEffect(() => {
    if (slugTouched.current || m.name.trim().length < 2) return;
    const h = setTimeout(() => api<{ slug: string }>('/v1/public/signup/slug-suggestion', { method: 'POST', body: { name: m.name } }).then((r) => setM((v) => ({ ...v, slug: r.slug }))).catch(() => undefined), 350);
    return () => clearTimeout(h);
  }, [m.name]);

  // Le code promotionnel est revalide apres tout changement d'offre.
  const checkPromo = useCallback(async (code: string, id: string | null) => {
    if (!code || !id) return;
    try { const r = await api<PromoInfo>('/v1/public/promo/preview', { method: 'POST', body: { code, planId: id } }); setPromo(r); setPromoErr(null); }
    catch (e) { setPromo(null); setPromoErr(e instanceof ApiError ? e.message : t.common.error); }
  }, [t.common.error]);
  useEffect(() => { if (promo && planId) checkPromo(promo.code, planId); }, [planId]); // eslint-disable-line react-hooks/exhaustive-deps

  const due = selected ? (promo ? promo.discountedPriceCents : selected.priceCents) : 0;
  // Economie annuelle calculee a partir du catalogue : quatre trimestres moins le prix annuel (jamais un chiffre fixe).
  const quarterly = zonePlans.find((p) => p.periodMonths === 3);
  const saving = selected?.periodMonths === 12 && quarterly ? Math.max(0, quarterly.priceCents * 4 - selected.priceCents) : 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(null);
    if (!selected || busy) return;
    if (!terms) { setErr(s.terms); return; }
    if (priceChanged && !priceOk) { setErr(x.confirmNew); return; }
    setBusy(true);
    try {
      const r = await api<{ csrfToken: string }>('/v1/public/signup', { method: 'POST', body: {
        planId: selected.id, expectedPriceCents: selected.priceCents, expectedTrialDays: selected.trialDays, acceptTerms: true, lang,
        ...(promo ? { promoCode: promo.code, expectedDiscountCents: promo.discountCents } : {}),
        ...(refInput.trim() && refState === 'ok' ? { referralCode: refInput.trim() } : {}),
        account: { ...acc, phone: acc.phone || undefined },
        merchant: { name: m.name, slug: m.slug || undefined, category: m.category, country: m.country, city: m.city || undefined, phone: m.phone || undefined },
      } });
      setCsrf(r.csrfToken);
      try { sessionStorage.removeItem(KEY); sessionStorage.removeItem('cc-referral'); } catch { /* rien */ }
      router.replace('/pro/demarrage');
    } catch (e2) {
      const code = e2 instanceof ApiError ? e2.code : '';
      if (code === 'COMPTE_EXISTANT' || code === 'MOT_DE_PASSE_FAIBLE') setStep(1);
      if (code === 'OFFRE_MODIFIEE') {
        // Nouveau tarif : on recharge le catalogue, on presente le nouveau total et on demande une confirmation explicite.
        const fresh = await api<PublicPlan[]>('/v1/public/plans').catch(() => null);
        if (fresh) setLivePlans(fresh);
        if (promo && selected) checkPromo(promo.code, selected.id);
        setPriceChanged(true); setPriceOk(false); setStep(2); setErr(x.changed);
      } else if (code.startsWith('CODE_')) { setPromo(null); setPromoErr(e2 instanceof ApiError ? e2.message : ''); setStep(0); setErr(e2 instanceof ApiError ? e2.message : t.common.error); }
      else setErr(e2 instanceof ApiError ? e2.message : t.common.error);
    } finally { setBusy(false); }
  }

  const Summary = () => selected ? (
    <div className="mt-2 rounded-2xl bg-paper p-4 text-sm" aria-live="polite" data-testid="signup-summary">
      <p className="font-bold text-ink">{selected.name} · <span className="ltr-keep" data-testid="plan-total">{money(selected.priceCents, selected.currency, lang)} {x.period(selected.periodMonths)}</span>
        {selected.periodMonths === 3 && <span className="font-normal text-muted"> ({x.perMonthEq} <span className="ltr-keep">{money(Math.round(selected.priceCents / 3), selected.currency, lang)}{x.perMonth.replace(/^\/ ?/, '/')}</span>)</span>}</p>
      {selected.periodMonths === 12 && <p className="mt-1 font-semibold text-accent-text">{x.twoFree}{saving ? ` · ${x.save(money(saving, selected.currency, lang), money(quarterly!.priceCents, selected.currency, lang))}` : ''}</p>}
      <p className="mt-1 text-muted">{x.free(selected.trialDays)}. {x.trialEnd}</p>
      <dl className="mt-3 grid gap-1">
        <div className="flex justify-between gap-3"><dt>{x.dueTrial}</dt><dd className="ltr-keep font-bold" data-testid="due-trial">{money(0, selected.currency, lang)}</dd></div>
        {promo && <>
          <div className="flex justify-between gap-3"><dt>{x.normal}</dt><dd className="ltr-keep">{money(promo.normalPriceCents, promo.currency, lang)}</dd></div>
          <div className="flex justify-between gap-3 text-ok"><dt>{x.discFirst} ({promo.code})</dt><dd className="ltr-keep">− {money(promo.firstPeriodDiscountCents, promo.currency, lang)}</dd></div>
          <div className="flex justify-between gap-3"><dt>{x.then2}</dt><dd className="ltr-keep font-bold" data-testid="after-trial">{money(promo.discountedPriceCents, promo.currency, lang)} {x.period(promo.periodMonths)}</dd></div>
          <div className="flex justify-between gap-3"><dt>{x.resume}</dt><dd className="ltr-keep">{money(promo.resumePriceCents, promo.currency, lang)} {x.period(promo.periodMonths)}</dd></div>
        </>}
        {!promo && <div className="flex justify-between gap-3"><dt>{x.then}</dt><dd className="ltr-keep font-bold" data-testid="after-trial">{money(due, selected.currency, lang)} {x.period(selected.periodMonths)}</dd></div>}
      </dl>
      <p className="mt-2 text-xs text-muted">{x.manual}</p>
    </div>
  ) : null;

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
            <div role="group" aria-label={x.zone} className="grid grid-cols-2 gap-1 rounded-2xl bg-paper p-1">
              {([[true, 'Tunisie (DT)'], [false, 'Europe (€)']] as const).map(([tn, l]) => <button key={l} type="button" aria-pressed={(m.country === 'TN') === tn} onClick={() => { if ((m.country === 'TN') !== tn) chooseCountry(tn ? 'TN' : 'FR'); }} className={cx('min-h-[44px] rounded-xl text-sm font-bold', (m.country === 'TN') === tn ? 'bg-brand text-white' : 'text-muted')}>{l}</button>)}
            </div>
            {zonePlans.map((p) => (
              <label key={p.id} className={cx('flex cursor-pointer items-start gap-3 rounded-2xl border p-4', planId === p.id ? 'border-brand bg-brand-soft' : 'border-line bg-white')}>
                <input type="radio" name="plan" className="mt-1 h-5 w-5 accent-[var(--brand)]" checked={planId === p.id} onChange={() => { setPlanId(p.id); setPriceChanged(false); syncUrl(m.country, p.id); }} />
                <span className="flex-1"><span className="font-bold text-ink">{p.name}</span> · <span className="ltr-keep font-semibold">{money(p.priceCents, p.currency, lang)}</span> {p.periodMonths > 1 ? x.period(p.periodMonths) : t.pricing.perMonth}{p.periodMonths === 12 && <>{' '}<span className="ms-2 rounded-full bg-accent-soft px-2 py-0.5 text-xs font-bold text-accent-text">{x.twoFree}</span></>}
                  {p.trialDays > 0 && <span className="block text-sm text-accent-text">{x.free(p.trialDays)}</span>}</span>
              </label>
            ))}
            {livePlans && !zonePlans.length && <Notice tone="danger">{x.none}</Notice>}
            {livePlans === null && <><Notice tone="danger">{t.common.error}</Notice><button type="button" className="btn" onClick={() => router.refresh()}>{({ fr: "Réessayer", en: "Retry", ar: "إعادة المحاولة" })[lang]}</button></>}
            {zonePlans.length > 1 && !selected && <p className="hint">{x.pick}</p>}
            {Summary()}
            <details className="mt-1" open={!!promo || !!promoErr}><summary className="flex min-h-[44px] cursor-pointer items-center text-sm font-semibold text-brand">{x.promo}</summary>
              <div className="mt-2 flex gap-2"><label className="sr-only" htmlFor="promo">{x.code}</label>
                <input id="promo" className="field font-mono uppercase" maxLength={24} value={promoInput} onChange={(e) => setPromoInput(e.target.value.toUpperCase())} autoComplete="off" />
                <button type="button" className="btn btn-ghost shrink-0" disabled={!promoInput || !selected} onClick={() => checkPromo(promoInput.trim(), planId)}>{x.apply}</button></div>
              {promoErr && <p role="alert" className="mt-2 text-sm text-danger">{promoErr}</p>}
            </details>
            <div><label className="label" htmlFor="ref">{x.ref}</label>
              <input id="ref" className="field font-mono uppercase" maxLength={20} value={refInput} onChange={(e) => setRefInput(e.target.value.toUpperCase())} autoComplete="off" />
              <p className="hint">{refState === 'ok' ? x.refOk : refState === 'bad' ? x.refBad : x.refHint}</p></div>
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
            <div><label className="label" htmlFor="co">{s.country}</label><select id="co" className="field" value={m.country} onChange={(e) => { const c = e.target.value; if ((c === 'TN') !== (m.country === 'TN')) { chooseCountry(c); setStep(0); setErr(x.countryChanged); } else { setM({ ...m, country: c }); syncUrl(c, planId); } }}><option value="FR">France</option><option value="BE">Belgique</option><option value="TN">Tunisie</option></select><p className="hint">Détermine la devise de l’abonnement ({cur === 'TND' ? 'DT' : '€'}).</p></div>
            <div><label className="label" htmlFor="ci">{s.city}</label><input id="ci" className="field" maxLength={80} value={m.city} onChange={(e) => setM({ ...m, city: e.target.value })} autoComplete="address-level2" /></div>
            <div><label className="label" htmlFor="mp">{s.phone}</label><input id="mp" type="tel" className="field" maxLength={30} value={m.phone} onChange={(e) => setM({ ...m, phone: e.target.value })} /></div>
            <div className="sm:col-span-2">{Summary()}{priceChanged && <label className="mt-3 flex items-start gap-3 rounded-2xl bg-warn-soft p-3 text-sm font-semibold"><input type="checkbox" className="mt-0.5 h-5 w-5 accent-[var(--brand)]" checked={priceOk} onChange={(e) => setPriceOk(e.target.checked)} /><span>{x.confirmNew}</span></label>}</div>
            <label className="flex items-start gap-3 sm:col-span-2"><input type="checkbox" className="mt-1 h-5 w-5 accent-[var(--brand)]" checked={terms} onChange={(e) => setTerms(e.target.checked)} required />
              <span className="text-sm text-ink">{s.terms} <Link href="/legal/cgu" target="_blank" className="font-semibold text-brand underline">{t.footer.cgu}</Link> · <Link href="/confidentialite" target="_blank" className="font-semibold text-brand underline">{t.footer.privacy}</Link></span></label>
          </div>
        )}
        {err && <Notice tone="danger" className="mt-4">{err}</Notice>}
        <div className="mt-6 flex flex-wrap justify-between gap-3">
          {step > 0 ? <button type="button" className="btn btn-ghost" onClick={() => setStep(step - 1)}>{s.back}</button> : <span />}
          <button className="btn btn-primary btn-lg" disabled={busy || !ready || !selected || (step === 1 && !accOk) || (step === 2 && (m.name.trim().length < 2 || (priceChanged && !priceOk)))}>{busy ? <Spinner /> : null}{step === 2 ? s.submit : s.next}</button>
        </div>
      </form>
      <p className="mt-4 text-center text-sm text-muted">{s.already} <Link href="/pro/connexion" className="font-bold text-brand underline">{t.nav.pro}</Link></p>
    </div>
  );
}
export function SignupWizard({ plans }: { plans: PublicPlan[] | null }) { return <Suspense><Wizard plans={plans} /></Suspense>; }
