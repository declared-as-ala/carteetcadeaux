'use client';
import { Check, Mail, PartyPopper, Rocket } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { CardEditor } from '@/components/CardEditor';
import { SupportsPanel } from '@/components/SupportsPanel';
import { Loading, Notice, PageHeader, Skeleton, Spinner, cx } from '@/components/ui';

interface Onb { setup: 'OPEN' | 'PREPARING' | 'SUSPENDED' | 'CLOSED'; resumeStep: string | null; step: string | null; steps: string[]; emailVerified: boolean; status: string; signupSource: string; slug: string; publicUrl: string; program: { threshold: number; rewardLabel: string; eligibilityText: string; locked: boolean }; merchant: { name: string; offerText: string; termsText: string } }
const LABEL: Record<string, string> = { program: 'Programme', design: 'Carte', qr: 'QR code', done: 'Ouverture' };

/** Parcours guide (reprenable a tout moment) : programme -> personnalisation -> QR -> ouverture des inscriptions. */
export default function Demarrage() {
  const [o, setO] = useState<Onb | null>(null);
  const [step, setStep] = useState('program');
  const [f, setF] = useState({ offerText: '', rewardLabel: '', threshold: 10, eligibilityText: '', termsText: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const load = useCallback(() => api<Onb>('/v1/manager/onboarding').then((x) => {
    setO(x); setStep(x.setup === 'PREPARING' ? x.resumeStep ?? 'done' : 'done'); window.dispatchEvent(new Event('cc:onboarding'));
    setF({ offerText: x.merchant.offerText, rewardLabel: x.program.rewardLabel, threshold: x.program.threshold, eligibilityText: x.program.eligibilityText, termsText: x.merchant.termsText });
  }), []);
  useEffect(() => { load().catch(() => undefined); }, [load]);
  const go = async (next: string) => { await api('/v1/manager/onboarding/step', { method: 'POST', body: { step: next } }).catch(() => undefined); setStep(next); setMsg(null); window.scrollTo({ top: 0 }); };
  async function act(fn: () => Promise<unknown>, ok: string, next?: string) {
    setBusy(true); setMsg(null);
    try { await fn(); setMsg({ ok: true, t: ok }); if (next) await go(next); await load(); } catch (e) { setMsg({ ok: false, t: e instanceof ApiError ? e.message : 'Erreur' }); } finally { setBusy(false); }
  }
  if (!o) return <Loading><Skeleton className="h-64" /></Loading>;
  const idx = o.steps.indexOf(step);
  return (
    <div>
      <PageHeader title="Mise en place" subtitle="Quatre étapes pour lancer votre programme. Vous pouvez quitter et reprendre à tout moment." />
      <ol className="mb-5 grid grid-cols-4 gap-2" aria-label="Étapes">
        {o.steps.map((s, i) => (
          <li key={s}><button type="button" onClick={() => go(s)} aria-current={step === s ? 'step' : undefined} className={cx('flex w-full items-center gap-2 rounded-xl px-3 py-2 text-start text-sm font-bold', step === s ? 'bg-brand text-white' : i < idx ? 'bg-brand-soft text-brand' : 'bg-white text-muted ring-1 ring-inset ring-line')}>
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white/25">{i < idx ? <Check aria-hidden className="h-4 w-4" /> : i + 1}</span><span className="truncate">{LABEL[s]}</span></button></li>
        ))}
      </ol>
      {msg && <Notice tone={msg.ok ? 'ok' : 'danger'} className="mb-4">{msg.t}</Notice>}
      {!o.emailVerified && (
        <Notice tone="warn" className="mb-4"><span className="flex flex-wrap items-center justify-between gap-3"><span><strong>Confirmez votre adresse e-mail</strong> (lien reçu à l’inscription) : c’est nécessaire pour ouvrir les inscriptions.</span>
          <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => act(async () => { const r = await api<{ sent: boolean; alreadyVerified: boolean }>('/v1/me/email/send-verification', { method: 'POST' }); if (!r.sent && !r.alreadyVerified) throw new Error('E-mail non envoyé : réessayez plus tard ou contactez le support.'); }, 'Lien de confirmation envoyé.')}><Mail aria-hidden className="h-4 w-4" />Renvoyer le lien</button></span></Notice>
      )}

      {step === 'program' && (
        <form className="panel grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); act(() => api('/v1/manager/program', { method: 'PATCH', body: { ...f, ...(o.program.locked ? { threshold: undefined } : {}) } }), 'Programme enregistré.', 'design'); }}>
          <h2 className="text-lg font-bold sm:col-span-2">Votre programme de fidélité</h2>
          <div className="sm:col-span-2"><label className="label" htmlFor="o1">Offre affichée aux clients</label><input id="o1" className="field" required maxLength={300} value={f.offerText} onChange={(e) => setF({ ...f, offerText: e.target.value })} placeholder="10 cafés achetés = 1 café offert" /></div>
          <div><label className="label" htmlFor="o2">Cadeau</label><input id="o2" className="field" required maxLength={80} value={f.rewardLabel} onChange={(e) => setF({ ...f, rewardLabel: e.target.value })} /></div>
          <div><label className="label" htmlFor="o3">Tampons nécessaires</label><input id="o3" type="number" min={1} max={50} className="field" disabled={o.program.locked} value={f.threshold} onChange={(e) => setF({ ...f, threshold: Number(e.target.value) })} /><p className="hint">Fixé définitivement à l’ouverture des inscriptions.</p></div>
          <div className="sm:col-span-2"><label className="label" htmlFor="o4">Un tampon =</label><input id="o4" className="field" required maxLength={300} value={f.eligibilityText} onChange={(e) => setF({ ...f, eligibilityText: e.target.value })} /></div>
          <div className="sm:col-span-2"><label className="label" htmlFor="o5">Conditions</label><textarea id="o5" className="field !min-h-[100px] py-3" required maxLength={4000} value={f.termsText} onChange={(e) => setF({ ...f, termsText: e.target.value })} /></div>
          <button className="btn btn-primary btn-lg sm:col-span-2" disabled={busy}>{busy ? <Spinner /> : null}Enregistrer et continuer</button>
        </form>
      )}
      {step === 'design' && (<div><CardEditor base="/v1/manager" /><div className="mt-5 flex justify-end"><button className="btn btn-primary btn-lg" onClick={() => go('qr')}>Continuer</button></div></div>)}
      {step === 'qr' && (<div><div className="panel"><SupportsPanel base="/v1/manager" publicUrl={o.publicUrl} /></div><div className="mt-5 flex justify-end"><button className="btn btn-primary btn-lg" onClick={() => go('done')}>Continuer</button></div></div>)}
      {step === 'done' && (
        <section className="panel text-center !p-8">
          {o.setup === 'SUSPENDED' || o.setup === 'CLOSED' ? (
            <><h2 className="text-2xl font-extrabold text-brand">Commerce {o.setup === 'SUSPENDED' ? 'suspendu' : 'fermé'}</h2>
              <p className="mx-auto mt-2 max-w-lg text-muted">Votre programme a déjà été configuré : il n’y a pas d’inscription à reprendre. Les cartes, soldes et cadeaux de vos clients sont conservés. Contactez l’équipe pour connaître la marche à suivre.</p>
              <Link href="/pro/support" className="btn btn-ghost btn-lg mt-5">Contacter l’équipe</Link></>
          ) : o.status === 'ACTIVE' ? (
            <><PartyPopper aria-hidden className="mx-auto h-10 w-10 text-accent" /><h2 className="mt-3 text-2xl font-extrabold text-brand">Votre programme est ouvert !</h2>
              <p className="mt-2 text-muted">Vos clients peuvent créer leur carte en scannant votre QR code. Validez leurs achats depuis le scanner.</p>
              <div className="mt-5 flex flex-wrap justify-center gap-3"><Link href="/pro/scanner" className="btn btn-primary btn-lg">Ouvrir le scanner</Link><Link href="/pro/supports" className="btn btn-ghost btn-lg">Imprimer mes affiches</Link></div><Link href="/pro/carte" className="mt-4 inline-block text-sm font-semibold text-brand underline">Personnaliser ma carte</Link></>
          ) : o.signupSource !== 'SELF' ? (
            <><Rocket aria-hidden className="mx-auto h-10 w-10 text-accent" /><h2 className="mt-3 text-2xl font-extrabold text-brand">Configuration terminée</h2>
              <p className="mx-auto mt-2 max-w-lg text-muted">L’équipe Carte & Cadeaux ouvrira les inscriptions de votre commerce après vérification. Vous serez prévenu ; en attendant, vous pouvez continuer à personnaliser votre carte.</p>
              <Link href="/pro/support" className="btn btn-ghost btn-lg mt-5">Contacter l’équipe</Link></>
          ) : (
            <><Rocket aria-hidden className="mx-auto h-10 w-10 text-accent" /><h2 className="mt-3 text-2xl font-extrabold text-brand">Prêt à ouvrir les inscriptions ?</h2>
              <p className="mx-auto mt-2 max-w-lg text-muted">L’ouverture rend votre page publique active et fixe définitivement le nombre de tampons ({o.program.threshold}) pour protéger les droits de vos clients.</p>
              <button className="btn btn-accent btn-lg mt-5" disabled={busy || !o.emailVerified} onClick={() => act(() => api('/v1/manager/onboarding/activate', { method: 'POST' }), 'Inscriptions ouvertes !')}>{busy ? <Spinner /> : null}Ouvrir les inscriptions</button>
              {!o.emailVerified && <p className="hint">Confirmez d’abord votre adresse e-mail.</p>}</>
          )}
        </section>
      )}
    </div>
  );
}
