import Link from 'next/link';
import { InstallHelp } from '@/components/InstallHelp';
import { PublicShell } from '@/components/PublicShell';

export const metadata = { title: 'Aide' };

export default function Aide() {
  return (
    <PublicShell>
      <p className="eyebrow">Aide</p>
      <h1 className="text-[2rem] font-bold leading-tight text-brand">Comment ça marche ?</h1>
      <ol className="mt-5 space-y-3">
        {['Scannez l’affiche du commerce et créez votre compte (e-mail et mot de passe).', 'Au comptoir, montrez le QR code de votre carte. Si la caméra ne le lit pas, donnez le code de secours.', 'Après chaque achat éligible payé, le commerçant ajoute un tampon. Un simple scan ne donne aucun tampon.', 'Lorsque vous atteignez le nombre de tampons prévu par votre commerce, un cadeau est créé et votre compteur repart à zéro. Vos cadeaux sont conservés et cumulables.'].map((t, i) => (
          <li key={i} className="panel flex items-start gap-4"><span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-soft font-display font-bold text-brand">{i + 1}</span><span className="pt-0.5">{t}</span></li>
        ))}
      </ol>
      <h2 className="mt-8 font-display text-xl font-bold">Garder ma carte sur le téléphone</h2>
      <div className="mt-3"><InstallHelp /></div>
      <h2 className="mt-8 font-display text-xl font-bold">Téléphone perdu ou changé</h2>
      <p className="mt-2 text-muted">Reconnectez-vous avec le même e-mail depuis le bouton « J’ai déjà un compte » de la page du commerce ou <Link className="font-semibold text-brand underline underline-offset-4" href="/connexion">ici</Link>. Vos tampons et cadeaux sont conservés par la plateforme.</p>
      <p className="mt-6 text-sm text-muted">Une connexion Internet est nécessaire pour consulter un solde à jour. Aucune validation n’est enregistrée hors connexion.</p>
    </PublicShell>
  );
}
