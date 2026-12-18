import { Gift, QrCode, ShieldCheck, Smartphone } from 'lucide-react';
import Link from 'next/link';
import { LoyaltyCardFace } from '@/components/LoyaltyCard';
import { BrandLogo, PublicShell } from '@/components/PublicShell';
import { APP_TAGLINE } from '@/lib/brand';

const STEPS = [
  { icon: <QrCode className="h-5 w-5" />, t: 'Scannez l’affiche', d: 'Votre carte se crée en quelques secondes, sans application à installer. Elle démarre à zéro.' },
  { icon: <ShieldCheck className="h-5 w-5" />, t: 'Le commerçant valide', d: 'Chaque achat payé est confirmé au comptoir. Un simple scan ne crédite jamais un tampon.' },
  { icon: <Gift className="h-5 w-5" />, t: 'Recevez votre cadeau', d: 'Au seuil atteint, le cadeau apparaît en direct sur votre carte. Il est conservé et cumulable.' },
  { icon: <Smartphone className="h-5 w-5" />, t: 'Toujours sur vous', d: 'iPhone et Android, dans le navigateur. Nouveau téléphone ? Reconnectez-vous, tout est retrouvé.' },
];

export default function Home() {
  return (
    <PublicShell narrow={false}>
      <section className="grid items-center gap-10 py-6 lg:grid-cols-[1.1fr_.9fr] lg:py-14">
        <div className="rise">
          <BrandLogo width={260} />
          <h1 className="display mt-7 text-[2.4rem] font-bold text-brand sm:text-5xl lg:text-[3.2rem]">
            Chaque visite vous rapproche <span className="text-accent-text">d’un cadeau.</span>
          </h1>
          <p className="mt-5 max-w-xl text-lg text-muted">{APP_TAGLINE} Une carte par commerce, des tampons validés au comptoir, des cadeaux qui arrivent en direct.</p>
          <div className="mt-7 flex flex-col gap-3 sm:flex-row">
            <Link href="/mes-cartes" className="btn btn-primary btn-lg">Mes cartes</Link>
            <Link href="/pro/connexion" className="btn btn-ghost btn-lg">Espace professionnel</Link>
          </div>
          <p className="mt-4 text-sm text-muted">Pas encore de carte ? Scannez le QR code affiché chez votre commerçant. Aucun achat n’est crédité à l’inscription.</p>
        </div>
        <div className="rise rise-2 mx-auto w-full max-w-sm" aria-hidden>
          {/* Exemple illustratif : donnees fictives, aucune fonctionnalite. */}
          <div className="relative">
            <div className="absolute -inset-3 -z-10 rounded-[2rem] sm:-inset-5 sm:rounded-[2.2rem] bg-gradient-to-br from-brand-soft via-white to-accent-soft" />
            <LoyaltyCardFace compact card={{ id: 'demo-0000-0000-0000-00000000a1b2', stampCount: 6, threshold: 10, rewardLabel: 'Un café offert', rewardsAvailable: 1,
              merchant: { name: 'Café Exemple', primaryColor: '#0b5743', accentColor: '#e45906', status: 'ACTIVE' } }} />
            <p className="mt-3 text-center text-xs text-muted">Exemple — chaque commerce a ses couleurs et son logo.</p>
          </div>
        </div>
      </section>
      <section aria-labelledby="how" className="pb-4">
        <h2 id="how" className="mb-4 font-display text-xl font-bold">Comment ça marche</h2>
        <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((f, i) => (
            <li key={f.t} className="panel lift">
              <div className="flex items-center justify-between">
                <span aria-hidden className="grid h-10 w-10 place-items-center rounded-xl bg-brand-soft text-brand">{f.icon}</span>
                <span aria-hidden className="tnum font-display text-2xl font-extrabold text-line">{String(i + 1).padStart(2, '0')}</span>
              </div>
              <h3 className="mt-3 font-display text-base font-bold">{f.t}</h3>
              <p className="mt-1 text-sm text-muted">{f.d}</p>
            </li>
          ))}
        </ol>
      </section>
    </PublicShell>
  );
}
