'use client';
import { Gift, LogIn, QrCode, ScrollText, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { use, useEffect, useState } from 'react';
import { ApiError, Me, api, refreshMe } from '@/lib/api';
import { useI18n } from '@/lib/i18n-client';
import { Design, DesignFont, DesignedCard } from '@/components/CardDesign';
import { CardView, LoyaltyCardFace } from '@/components/LoyaltyCard';
import { PublicShell } from '@/components/PublicShell';
import { Loading, Notice, Skeleton, Spinner } from '@/components/ui';

interface Merchant {
  slug: string; movedFrom: string | null; name: string; logoUrl: string | null; primaryColor: string; accentColor: string; offerText: string; termsText: string;
  status: 'PREPARATION' | 'ACTIVE' | 'SUSPENDED' | 'CLOSED'; joinOpen: boolean; rewardLabel?: string; threshold?: number; design: Design;
}
const NOTICE: Record<string, string> = {
  PREPARATION: 'Ce programme est en cours de préparation : les inscriptions ne sont pas encore ouvertes.',
  SUSPENDED: 'Le service est momentanément suspendu. Les inscriptions et les validations sont indisponibles ; vos soldes sont conservés.',
  CLOSED: 'Ce programme est terminé. Vos soldes restent consultables ; contactez le commerce pour la suite donnée à vos cadeaux.',
};

/**
 * Page ouverte par le QR d'inscription du commerce. Aucun solde n'est affiche avant de savoir qui est la personne :
 *  - client connecte AVEC une carte de ce commerce : solde reel + « Ouvrir ma carte et mon QR » (aucune ecriture) ;
 *  - client connecte SANS carte : « Ajouter cette carte » (le serveur empeche tout doublon) ;
 *  - visiteur : « Créer ma carte » / « J’ai déjà un compte », retour a ce commerce apres connexion.
 */
export default function MerchantPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const router = useRouter();
  const { t, lang } = useI18n();
  const [m, setM] = useState<Merchant | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [me, setMe] = useState<Me | null | undefined>(undefined); // undefined = verification en cours
  const [card, setCard] = useState<(CardView & { merchant: CardView['merchant'] & { slug: string } }) | null | undefined>(undefined);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<Merchant>(`/v1/public/merchants/${slug}`).then((x) => { if (x.movedFrom) router.replace(`/c/${x.slug}`); setM(x); })
      .catch((e) => setErr(e instanceof ApiError && e.status === 404 ? 'Commerce introuvable.' : 'Chargement impossible. Vérifiez votre connexion.'));
    refreshMe().then((x) => setMe(x.kind === 'CLIENT' ? x : null)).catch(() => setMe(null));
  }, [slug, router]);
  useEffect(() => {
    if (!m || me === undefined) return;
    if (!me) { setCard(null); return; }
    api<(CardView & { merchant: CardView['merchant'] & { slug: string } })[]>('/v1/me/cards').then((cs) => setCard(cs.find((c) => c.merchant.slug === m.slug) ?? null)).catch(() => setCard(null));
  }, [m, me]);

  async function addCard() {
    setBusy(true); setErr(null);
    try { const r = await api<{ cardId: string }>('/v1/me/cards/join', { method: 'POST', body: { slug: m!.slug, marketingConsent: consent } }); router.push(`/mes-cartes/${r.cardId}`); }
    catch (e) { setErr(e instanceof ApiError ? e.message : 'Erreur'); setBusy(false); }
  }
  const ready = m && me !== undefined && card !== undefined;

  return (
    <PublicShell clientFlow>
      {err && <Notice tone="danger" className="mt-4">{err}</Notice>}
      {!ready && !err && <Loading><Skeleton className="mt-2 h-72 !rounded-3xl" /></Loading>}
      {ready && m && (
        <div>
          <DesignFont font={m.design.font} />
          <h1 className="sr-only">{m.name}</h1>
          {card ? (
            <>
              <LoyaltyCardFace card={card} />
              <Link href={`/mes-cartes/${card.id}`} className="btn btn-primary btn-lg mt-4 w-full"><QrCode aria-hidden className="h-5 w-5" />Ouvrir ma carte et mon QR</Link>
              <p className="mt-3 text-sm text-muted">Vous avez déjà une carte chez {m.name}. Présentez son QR au comptoir pour faire valider vos achats.</p>
            </>
          ) : (
            <>
              <DesignedCard lang={lang} nameAs="h2" design={m.design} name={m.name} logoUrl={m.logoUrl} stampCount={0} threshold={m.threshold ?? 10} rewardLabel={m.rewardLabel ?? ''} offer={m.offerText} />
              <p className="mt-4 text-[17px] font-bold text-ink">{m.offerText}</p>
              {m.rewardLabel && <p className="mt-1 flex items-center gap-2 text-muted"><Gift aria-hidden className="h-4 w-4 text-accent" />{m.threshold} passages validés = {m.design.rewardText || m.rewardLabel}.</p>}
              {NOTICE[m.status] && <Notice tone="warn" className="mt-4">{NOTICE[m.status]}</Notice>}
              {m.joinOpen && (
                <label className="mt-5 flex cursor-pointer items-start gap-3 rounded-2xl bg-white p-4 text-[15px] ring-1 ring-inset ring-line">
                  <input type="checkbox" className="mt-0.5 h-6 w-6 shrink-0 accent-[var(--brand)]" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                  <span>{t.client.consent}</span>
                </label>
              )}
              {me ? (
                <div className="mt-4">
                  <Notice tone="info" live={false}>{t.client.alreadyLogged}</Notice>
                  <button className="btn btn-primary btn-lg mt-3 w-full" disabled={!m.joinOpen || busy} onClick={addCard}>{busy ? <Spinner /> : <UserPlus aria-hidden className="h-5 w-5" />}{t.client.addCard}</button>
                </div>
              ) : (
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <Link aria-disabled={!m.joinOpen} className={`btn btn-primary btn-lg ${m.joinOpen ? '' : 'pointer-events-none opacity-50'}`} tabIndex={m.joinOpen ? 0 : -1}
                        href={`/connexion?slug=${m.slug}&mode=create${consent ? '&consent=1' : ''}`}><UserPlus aria-hidden className="h-5 w-5" />Créer ma carte</Link>
                  <Link className="btn btn-ghost btn-lg" href={`/connexion?slug=${m.slug}&mode=login${consent ? '&consent=1' : ''}`}><LogIn aria-hidden className="h-5 w-5" />J’ai déjà un compte</Link>
                </div>
              )}
              <p className="mt-3 text-sm text-muted">Scanner l’affiche n’ajoute aucun tampon : votre carte démarre à zéro. Il suffit d’un e-mail et d’un mot de passe ; si vous avez déjà un compte, connectez-vous et la carte s’ajoute à vos autres cartes.</p>
            </>
          )}
          <section className="panel mt-6" aria-labelledby="cond">
            <h2 id="cond" className="flex items-center gap-2 font-display text-lg font-bold"><ScrollText aria-hidden className="h-[18px] w-[18px] text-gray" />Conditions du programme</h2>
            <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-muted">{m.design.conditions || m.termsText}</p>
            <p className="mt-3 text-sm text-muted">Avant de vous inscrire, lisez la <Link className="font-semibold text-brand underline underline-offset-4" href="/confidentialite">notice de confidentialité</Link>.</p>
          </section>
          <p className="mt-6 text-center text-xs text-muted">Vous êtes commerçant ? <Link href="/pro/connexion" className="underline">Espace pro</Link></p>
        </div>
      )}
    </PublicShell>
  );
}
