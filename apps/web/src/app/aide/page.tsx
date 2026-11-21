import Link from 'next/link';
import { InstallHelp } from '@/components/InstallHelp';

export const metadata = { title: 'Aide' };

export default function Aide() {
  return (
    <main className="mx-auto max-w-xl px-4 pt-safe pb-safe">
      <p className="eyebrow mt-8">Aide</p>
      <h1 className="mt-2 font-display text-4xl">Comment ça marche ?</h1>
      <ol className="mt-5 space-y-3">
        {['Scannez l’affiche du commerce et confirmez votre e-mail avec un code.', 'Au comptoir, montrez le QR code de votre carte. Si la caméra ne le lit pas, donnez le code de secours.', 'Après chaque achat éligible payé, le commerçant ajoute un tampon. Un simple scan ne donne aucun tampon.', 'À 10 tampons, un cadeau est créé et votre compteur repart à zéro. Vos cadeaux sont conservés et cumulables.'].map((t, i) => (
          <li key={i} className="panel flex gap-3"><span className="font-display text-2xl text-accent-text">{i + 1}</span><span>{t}</span></li>
        ))}
      </ol>
      <h2 className="mt-8 font-display text-2xl">Garder ma carte sur le téléphone</h2>
      <div className="mt-3"><InstallHelp /></div>
      <h2 className="mt-8 font-display text-2xl">Téléphone perdu ou changé</h2>
      <p className="mt-2 text-muted">Reconnectez-vous avec le même e-mail depuis la page « Retrouver ma carte » du commerce ou <Link className="underline underline-offset-4" href="/connexion">ici</Link>. Vos tampons et cadeaux sont conservés par la plateforme.</p>
      <p className="mt-6 text-sm text-muted">Une connexion Internet est nécessaire pour consulter un solde à jour. Aucune validation n’est enregistrée hors connexion.</p>
    </main>
  );
}
