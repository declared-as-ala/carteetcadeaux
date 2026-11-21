import { QrCode, ShieldCheck, Smartphone, Store } from 'lucide-react';
import Link from 'next/link';
import { LoyaltyCardFace } from '@/components/LoyaltyCard';
import { PublicShell } from '@/components/PublicShell';

const FEATURES = [
  { icon: <QrCode className="h-5 w-5" />, t: 'Un QR, une carte', d: 'Scannez l’affiche du commerce : votre carte démarre à zéro, sans application à installer.' },
  { icon: <Store className="h-5 w-5" />, t: 'Validé par le commerçant', d: 'Chaque achat payé est confirmé au comptoir. Un simple scan ne crédite jamais un tampon.' },
  { icon: <Smartphone className="h-5 w-5" />, t: 'Dans votre navigateur', d: 'iPhone et Android. Changez de téléphone : reconnectez-vous avec le même e-mail.' },
  { icon: <ShieldCheck className="h-5 w-5" />, t: 'Données minimales', d: 'E-mail vérifié et prénom facultatif. Aucune publicité.' },
];

export default function Home() {
  return (
    <PublicShell narrow={false}>
      <section className="grid items-center gap-10 py-6 lg:grid-cols-[1.1fr_.9fr] lg:py-14">
        <div className="rise">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="Carte Fidélité" width={240} height={131} className="h-auto w-[200px] sm:w-[240px]" />
          <p className="badge badge-cyan mt-4">Fidélité de proximité</p>
          <h1 className="mt-4 text-[2.5rem] font-extrabold leading-[1.05] sm:text-5xl lg:text-[3.4rem]">Votre carte de fidélité, <span className="text-brand">toujours dans la poche.</span></h1>
          <p className="mt-5 max-w-xl text-lg text-muted">Une carte par commerce, dans votre navigateur. Scannez l’affiche au comptoir pour créer la vôtre ; votre commerçant valide chaque achat.</p>
          <div className="mt-7 flex flex-col gap-3 sm:flex-row">
            <Link href="/mes-cartes" className="btn btn-primary btn-lg">Mes cartes</Link>
            <Link href="/pro/connexion" className="btn btn-ghost btn-lg">Espace professionnel</Link>
          </div>
          <p className="mt-4 text-sm text-muted">Pas encore de carte ? Scannez le QR code affiché chez votre commerçant. Aucun achat n’est crédité à l’inscription.</p>
        </div>
        <div className="rise rise-2 mx-auto w-full max-w-sm" aria-hidden>
          {/* Exemple illustratif : donnees fictives, aucune fonctionnalite. */}
          <div className="relative">
            <div className="absolute -inset-4 -z-10 rounded-[2rem] bg-gradient-to-br from-brand-soft to-accent-soft" />
            <LoyaltyCardFace compact card={{ id: 'demo-0000-0000-0000-00000000a1b2', stampCount: 6, threshold: 10, rewardLabel: 'Un café offert', rewardsAvailable: 1,
              merchant: { name: 'Café Exemple', primaryColor: '#0b2545', accentColor: '#06b6d4', status: 'ACTIVE' } }} />
            <p className="mt-3 text-center text-xs text-muted">Exemple de carte — chaque commerce a ses couleurs et son logo.</p>
          </div>
        </div>
      </section>
      <section aria-label="Points clés" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {FEATURES.map((f) => (
          <div key={f.t} className="panel lift">
            <span aria-hidden className="grid h-10 w-10 place-items-center rounded-xl bg-brand-soft text-brand">{f.icon}</span>
            <h2 className="mt-3 font-display text-base font-bold">{f.t}</h2>
            <p className="mt-1 text-sm text-muted">{f.d}</p>
          </div>
        ))}
      </section>
    </PublicShell>
  );
}
