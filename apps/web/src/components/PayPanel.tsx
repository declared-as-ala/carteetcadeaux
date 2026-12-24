'use client';
import { Banknote, Check, Copy, Landmark, Mail, Smartphone, Wallet } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { money, day } from '@/components/kit';
import { Badge, Notice, Spinner, cx } from '@/components/ui';
import { useI18n } from '@/lib/i18n-client';

interface Opt {
  subscription: null | { status: string; periodMonths: number; currency: string; amountCents: number; monthlyEquivalentCents: number; periodStart: string | null; periodEnd: string | null; periodNo: number; endAt: string | null; trialEndsAt: string | null };
  methods: { code: string; fields: { key: string; value: string }[] }[];
  plans: { id: string; name: string; periodMonths: number; priceCents: number; currency: string }[];
  intents: { id: string; reference: string; method: string; amountCents: number; currency: string; periodMonths: number; status: string; declaredPaidAt: string | null; operationRef: string | null; rejectionReason: string | null; createdAt: string; proofName: string | null }[];
  country?: string; note?: string;
}
interface Intent { id: string; reference: string; amountCents: number; currency: string; periodMonths: number; status: string; method: string | null; fields: { key: string; value: string }[]; periodStart: string | null; periodEnd: string | null }

const L = {
  fr: {
    title: 'Régler mon abonnement', none: 'Aucun moyen de règlement n’est encore disponible pour votre pays. Contactez l’équipe Carte & Cadeaux pour connaître les coordonnées à utiliser.', noSub: 'Aucun abonnement à régler.',
    duration: 'Durée', months: (n: number) => `${n} mois`, total: 'Total à régler', eq: 'Équivalent mensuel', period: 'Période couverte', afterTrial: 'Après l’essai gratuit', next: 'Applicable à la fin de vos droits actuels. Aucun nouvel essai n’est accordé.',
    choose: 'Choisissez un moyen de règlement', ref: 'Référence à recopier', copy: 'Copier', copied: 'Copié', amount: 'Montant exact', instr: 'Effectuez le règlement du montant exact avec cette référence, puis déclarez-le ci-dessous. Le service est activé après rapprochement du règlement reçu.',
    declare: 'J’ai effectué le règlement', date: 'Date du règlement', opRef: 'Référence de l’opération (facultatif)', proof: 'Justificatif (PDF, JPG ou PNG, 3 Mo max — facultatif)', send: 'Envoyer pour vérification', cancel: 'Annuler cette demande',
    verifying: 'En cours de vérification', confirmed: 'Validé', rejected: 'Refusé', cancelled: 'Annulée', refunded: 'Remboursé', pending: 'À régler', receipt: 'Reçu', resubmit: 'Soumettre à nouveau', history: 'Historique des règlements',
    sentOk: 'Règlement déclaré : en cours de vérification. La pièce jointe seule ne prouve pas le paiement ; vous serez prévenu après rapprochement.', manual: 'Aucun prélèvement automatique. Aucune information bancaire n’est conservée par la plateforme.',
    f: { beneficiary: 'Bénéficiaire', phone: 'Téléphone D17', holder: 'Titulaire du compte', bank: 'Banque', rib: 'RIB', address: 'Adresse du bureau de poste', iban: 'IBAN', bic: 'BIC', account: 'Compte', qrNote: 'Remarque' } as Record<string, string>,
    m: { d17: ['D17', 'Depuis l’application de La Poste.'], transfer_tn: ['Virement', 'Depuis votre compte bancaire.'], deposit: ['Versement', 'En espèces au guichet bancaire.'], money_order: ['Mandat', 'Depuis un bureau de poste.'], transfer_eu: ['Virement bancaire', 'Bénéficiaire, IBAN et référence à recopier.'], paypal: ['PayPal', 'Paiement ponctuel pour la période affichée.'] } as Record<string, string[]>,
    d17warn: 'D17 : ne communiquez jamais votre code PIN ni le code reçu par SMS.',
  },
  en: {
    title: 'Pay my subscription', none: 'No payment method is available for your country yet. Contact the Carte & Cadeaux team for the details to use.', noSub: 'No subscription to pay.',
    duration: 'Duration', months: (n: number) => `${n} months`, total: 'Total due', eq: 'Monthly equivalent', period: 'Period covered', afterTrial: 'After the free trial', next: 'Applies after your current access ends. No new trial is granted.',
    choose: 'Choose a payment method', ref: 'Reference to copy', copy: 'Copy', copied: 'Copied', amount: 'Exact amount', instr: 'Pay the exact amount with this reference, then declare it below. The service is activated once the payment received is reconciled.',
    declare: 'I made the payment', date: 'Payment date', opRef: 'Operation reference (optional)', proof: 'Proof (PDF, JPG or PNG, 3 MB max — optional)', send: 'Send for verification', cancel: 'Cancel this request',
    verifying: 'Being verified', confirmed: 'Confirmed', rejected: 'Rejected', cancelled: 'Cancelled', refunded: 'Refunded', pending: 'To pay', receipt: 'Receipt', resubmit: 'Submit again', history: 'Payment history',
    sentOk: 'Payment declared: being verified. An attachment alone does not prove payment; you will be notified after reconciliation.', manual: 'No automatic charge. The platform keeps no banking details.',
    f: { beneficiary: 'Beneficiary', phone: 'D17 phone', holder: 'Account holder', bank: 'Bank', rib: 'Account number', address: 'Post office address', iban: 'IBAN', bic: 'BIC', account: 'Account', qrNote: 'Note' } as Record<string, string>,
    m: { d17: ['D17', 'From the La Poste app.'], transfer_tn: ['Bank transfer', 'From your bank account.'], deposit: ['Cash deposit', 'In cash at a bank counter.'], money_order: ['Money order', 'From a post office.'], transfer_eu: ['Bank transfer', 'Beneficiary, IBAN and reference to copy.'], paypal: ['PayPal', 'One-off payment for the period shown.'] } as Record<string, string[]>,
    d17warn: 'D17: never share your PIN or the SMS code.',
  },
  ar: {
    title: 'تسديد اشتراكي', none: 'لا توجد وسيلة دفع متاحة لبلدك بعد. تواصل مع فريق Carte & Cadeaux لمعرفة البيانات المعتمدة.', noSub: 'لا يوجد اشتراك للتسديد.',
    duration: 'المدة', months: (n: number) => `${n} أشهر`, total: 'المجموع المستحق', eq: 'المكافئ الشهري', period: 'الفترة المغطاة', afterTrial: 'بعد التجربة المجانية', next: 'تُطبّق بعد نهاية اشتراكك الحالي. لا تُمنح تجربة جديدة.',
    choose: 'اختر وسيلة الدفع', ref: 'المرجع المطلوب نسخه', copy: 'نسخ', copied: 'تم النسخ', amount: 'المبلغ بالضبط', instr: 'سدّد المبلغ بالضبط مع هذا المرجع ثم صرّح به أدناه. يتم تفعيل الخدمة بعد مطابقة الدفعة المستلمة.',
    declare: 'لقد قمت بالدفع', date: 'تاريخ الدفع', opRef: 'مرجع العملية (اختياري)', proof: 'الإثبات (PDF أو JPG أو PNG، 3 م.ب كحد أقصى — اختياري)', send: 'إرسال للتحقق', cancel: 'إلغاء هذا الطلب',
    verifying: 'قيد التحقق', confirmed: 'تم التأكيد', rejected: 'مرفوض', cancelled: 'ملغى', refunded: 'مسترجع', pending: 'للدفع', receipt: 'الوصل', resubmit: 'إعادة الإرسال', history: 'سجل الدفعات',
    sentOk: 'تم التصريح بالدفع: قيد التحقق. المرفق وحده لا يثبت الدفع؛ سيتم إعلامك بعد المطابقة.', manual: 'لا اقتطاع تلقائي. لا تحتفظ المنصة بأي معلومات بنكية.',
    f: { beneficiary: 'المستفيد', phone: 'هاتف D17', holder: 'صاحب الحساب', bank: 'البنك', rib: 'رقم الحساب', address: 'عنوان مكتب البريد', iban: 'IBAN', bic: 'BIC', account: 'الحساب', qrNote: 'ملاحظة' } as Record<string, string>,
    m: { d17: ['D17', 'من تطبيق البريد التونسي.'], transfer_tn: ['تحويل بنكي', 'من حسابك البنكي.'], deposit: ['إيداع', 'نقدًا لدى شباك البنك.'], money_order: ['حوالة بريدية', 'من مكتب بريد.'], transfer_eu: ['تحويل بنكي', 'المستفيد وIBAN والمرجع المطلوب نسخه.'], paypal: ['PayPal', 'دفعة واحدة عن الفترة المعروضة.'] } as Record<string, string[]>,
    d17warn: 'D17: لا تشارك أبدًا رمزك السري ولا الرمز الذي يصلك برسالة نصية.',
  },
};
const ICON: Record<string, typeof Landmark> = { d17: Smartphone, transfer_tn: Landmark, deposit: Banknote, money_order: Mail, transfer_eu: Landmark, paypal: Wallet };
const METHOD_OF: Record<string, string> = { D17: 'd17', TRANSFER: 'transfer', BANK_DEPOSIT: 'deposit', MONEY_ORDER: 'money_order', PAYPAL: 'paypal' };

function Copy1({ text, label, done }: { text: string; label: string; done: string }) {
  const [ok, setOk] = useState(false);
  return <button type="button" className="btn btn-ghost btn-sm" onClick={() => { navigator.clipboard?.writeText(text).then(() => { setOk(true); setTimeout(() => setOk(false), 1500); }).catch(() => undefined); }} aria-label={`${label} ${text}`}>{ok ? <Check aria-hidden className="h-4 w-4" /> : <Copy aria-hidden className="h-4 w-4" />}{ok ? done : label}</button>;
}

/** « Regler mon abonnement » : montant exact, moyens du pays de facturation (coordonnees approuvees uniquement), reference unique, declaration avec justificatif. */
export function PayPanel({ onChanged }: { onChanged?: () => void }) {
  const { lang } = useI18n();
  const x = L[lang] ?? L.fr;
  const [o, setO] = useState<Opt | null>(null);
  const [it, setIt] = useState<Intent | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [form, setForm] = useState({ date: new Date().toISOString().slice(0, 10), op: '' });
  const [file, setFile] = useState<File | null>(null);
  const load = useCallback(() => api<Opt>('/v1/manager/payment-options').then(setO).catch(() => setO(null)), []);
  useEffect(() => { load(); }, [load]);
  const fail = (e: unknown) => setMsg({ ok: false, t: e instanceof ApiError ? e.message : 'Erreur' });
  if (!o) return null;
  const s = o.subscription;
  if (!s) return <Notice tone="info" live={false}>{x.noSub}</Notice>;

  async function pick(code: string) {
    setBusy(code); setMsg(null);
    try { setIt(await api<Intent>('/v1/manager/payment-intents', { method: 'POST', body: { method: code } })); await load(); } catch (e) { fail(e); } finally { setBusy(null); }
  }
  async function changePlan(planId: string) {
    setBusy('plan'); setMsg(null);
    try { await api('/v1/manager/subscription/next-plan', { method: 'POST', body: { planId } }); setIt(null); await load(); onChanged?.(); setMsg({ ok: true, t: x.next }); } catch (e) { fail(e); } finally { setBusy(null); }
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault(); if (!it) return;
    setBusy('submit'); setMsg(null);
    try {
      let proof: { name: string; dataB64: string } | undefined;
      if (file) {
        if (file.size > 3 * 1024 * 1024) throw new Error('Fichier trop volumineux (3 Mo maximum).');
        const buf = new Uint8Array(await file.arrayBuffer()); let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
        proof = { name: file.name, dataB64: btoa(bin) };
      }
      await api(`/v1/manager/payment-intents/${it.id}/submit`, { method: 'POST', body: { declaredPaidAt: form.date, operationRef: form.op || undefined, ...(proof ? { proof } : {}) } });
      setMsg({ ok: true, t: x.sentOk }); setIt(null); setFile(null); await load(); onChanged?.();
    } catch (e2) { fail(e2 instanceof Error && !(e2 instanceof ApiError) ? Object.assign(new ApiError(0, 'LOCAL', e2.message), {}) : e2); } finally { setBusy(null); }
  }
  async function cancel(id: string) { setBusy('cancel'); try { await api(`/v1/manager/payment-intents/${id}/cancel`, { method: 'POST' }); setIt(null); await load(); } catch (e) { fail(e); } finally { setBusy(null); } }
  const st = (v: string) => (v === 'SUBMITTED' ? [x.verifying, 'warn'] : v === 'CONFIRMED' ? [x.confirmed, 'ok'] : v === 'REJECTED' ? [x.rejected, 'danger'] : v === 'REFUNDED' ? [x.refunded, 'danger'] : v === 'CANCELLED' ? [x.cancelled, 'neutral'] : [x.pending, 'cyan']) as [string, 'warn' | 'ok' | 'danger' | 'neutral' | 'cyan'];
  const verifying = o.intents.some((i) => i.status === 'SUBMITTED');
  const label = (code: string) => x.m[code] ?? [code, ''];
  return (
    <section id="regler" className="panel mt-5" aria-labelledby="pay-t">
      <h2 id="pay-t" className="text-xl font-bold">{x.title}</h2>
      {msg && <Notice tone={msg.ok ? 'ok' : 'danger'} className="mt-3">{msg.t}</Notice>}
      {verifying && <Notice tone="info" live={false} className="mt-3">{x.verifying} — {x.sentOk}</Notice>}

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {o.plans.length > 1 && (
          <fieldset><legend className="label">{x.duration}</legend>
            <div className="grid grid-cols-2 gap-1 rounded-2xl bg-paper p-1">{o.plans.map((p) => (
              <button key={p.id} type="button" aria-pressed={p.periodMonths === s.periodMonths} disabled={busy === 'plan' || p.periodMonths === s.periodMonths} onClick={() => changePlan(p.id)}
                      className={cx('min-h-[44px] rounded-xl text-sm font-bold', p.periodMonths === s.periodMonths ? 'bg-brand text-white' : 'text-muted')}>{x.months(p.periodMonths)}</button>))}</div></fieldset>)}
        <dl className="rounded-2xl bg-paper p-4 text-sm" data-testid="pay-summary">
          <div className="flex justify-between gap-3"><dt>{x.total}</dt><dd className="ltr-keep text-xl font-extrabold">{money(s.amountCents, s.currency)}</dd></div>
          <div className="mt-1 flex justify-between gap-3"><dt className="text-muted">{x.eq}</dt><dd className="ltr-keep">{money(s.monthlyEquivalentCents, s.currency)}</dd></div>
          <div className="mt-1 flex justify-between gap-3"><dt className="text-muted">{x.period}</dt><dd>{s.periodStart ? `${day(s.periodStart)} → ${day(s.periodEnd)}` : x.afterTrial}</dd></div>
        </dl>
      </div>

      {o.methods.length === 0 ? <Notice tone="warn" live={false} className="mt-4">{x.none}</Notice> : !it && (
        <fieldset className="mt-4"><legend className="label">{x.choose}</legend>
          <div className="grid gap-3 sm:grid-cols-2">{o.methods.map((m) => { const Icon = ICON[m.code] ?? Landmark; const [name, desc] = label(m.code); return (
            <button key={m.code} type="button" disabled={!!busy} onClick={() => pick(m.code)} className="flex min-h-[72px] items-center gap-3 rounded-2xl border border-line bg-white p-4 text-start hover:border-brand hover:bg-brand-soft">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand">{busy === m.code ? <Spinner /> : <Icon aria-hidden className="h-5 w-5" />}</span>
              <span><strong className="block text-ink">{name}</strong><span className="text-sm text-muted">{desc}</span></span></button>); })}</div></fieldset>)}

      {it && (
        <div className="mt-4 rounded-2xl border border-brand p-4" data-testid="pay-instructions">
          <p className="font-bold">{label(it.method ?? '')[0]}</p>
          <dl className="mt-2 grid gap-2 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2"><dt>{x.amount}</dt><dd className="flex items-center gap-2"><strong className="ltr-keep text-lg">{money(it.amountCents, it.currency)}</strong></dd></div>
            <div className="flex flex-wrap items-center justify-between gap-2"><dt>{x.ref}</dt><dd className="flex items-center gap-2"><strong className="ltr-keep font-mono text-lg" data-testid="pay-ref">{it.reference}</strong><Copy1 text={it.reference} label={x.copy} done={x.copied} /></dd></div>
            {it.fields.map((f) => <div key={f.key} className="flex flex-wrap items-center justify-between gap-2"><dt>{x.f[f.key] ?? f.key}</dt><dd className="flex items-center gap-2"><span className="ltr-keep font-semibold [overflow-wrap:anywhere]">{f.value}</span><Copy1 text={f.value} label={x.copy} done={x.copied} /></dd></div>)}
          </dl>
          {it.method === 'd17' && <p className="mt-2 text-sm font-semibold text-warn">{x.d17warn}</p>}
          <p className="mt-3 text-sm text-muted">{x.instr}</p>
          <form onSubmit={submit} className="mt-3 grid gap-3 sm:grid-cols-2">
            <h3 className="font-bold sm:col-span-2">{x.declare}</h3>
            <div><label className="label" htmlFor="pd">{x.date}</label><input id="pd" type="date" required max={new Date().toISOString().slice(0, 10)} className="field" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></div>
            <div><label className="label" htmlFor="po">{x.opRef}</label><input id="po" className="field" maxLength={80} value={form.op} onChange={(e) => setForm({ ...form, op: e.target.value })} /></div>
            <div className="sm:col-span-2"><label className="label" htmlFor="pf">{x.proof}</label><input id="pf" type="file" accept="application/pdf,image/png,image/jpeg" className="field !py-2" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></div>
            <div className="flex flex-wrap gap-2 sm:col-span-2"><button className="btn btn-primary" disabled={busy === 'submit'}>{busy === 'submit' ? <Spinner /> : null}{x.send}</button><button type="button" className="btn btn-quiet" disabled={!!busy} onClick={() => cancel(it.id)}>{x.cancel}</button></div>
          </form>
        </div>
      )}
      <p className="hint mt-3">{x.manual}</p>

      {o.intents.length > 0 && (
        <div className="mt-5"><h3 className="font-bold">{x.history}</h3>
          <ul className="mt-2 divide-y divide-line text-sm">{o.intents.map((i) => { const [lab, tone] = st(i.status); return (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <span><span className="font-mono text-xs text-muted">{i.reference}</span> · {label(METHOD_OF[i.method] === 'transfer' ? (o.country === 'TN' ? 'transfer_tn' : 'transfer_eu') : METHOD_OF[i.method] ?? i.method)[0]} · <span className="ltr-keep font-semibold">{money(i.amountCents, i.currency)}</span> · {x.months(i.periodMonths)}
                {i.rejectionReason && <span className="block text-danger">{i.rejectionReason}</span>}</span>
              <span className="flex items-center gap-2"><Badge tone={tone}>{lab}</Badge>
                {i.status === 'CONFIRMED' && <a className="btn btn-ghost btn-sm" href={`/api/v1/manager/payment-intents/${i.id}/receipt`} target="_blank" rel="noreferrer">{x.receipt}</a>}
                {i.status === 'REJECTED' && <button className="btn btn-ghost btn-sm" onClick={() => { const m = Object.keys(x.m).find((k) => (k === 'transfer_tn' || k === 'transfer_eu' ? 'transfer' : k) === METHOD_OF[i.method]); if (m) pick(m); }}>{x.resubmit}</button>}</span></li>); })}</ul></div>)}
    </section>
  );
}
