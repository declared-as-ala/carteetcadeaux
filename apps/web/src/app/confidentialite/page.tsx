import { PublicShell } from '@/components/PublicShell';

export const metadata = { title: 'Confidentialité' };

/**
 * BROUILLON : texte d information a faire valider par Art Vision et son conseil (responsable de traitement, hebergeur,
 * duree de conservation). Aucune duree n est annoncee ici tant qu elle n est pas arbitree (docs/DECISIONS.md D-10).
 */
export default function Confidentialite() {
  const sections: [string, React.ReactNode][] = [
    ['Ce que nous collectons', 'Votre adresse e-mail vérifiée, votre prénom (facultatif) et les données nécessaires à la fidélité : cartes, tampons, cadeaux et historique des opérations (date, type, auteur de la validation). Ni téléphone, ni date de naissance, ni adresse postale.'],
    ['Pourquoi', 'Gérer votre carte de fidélité, vous reconnaître d’un téléphone à l’autre et sécuriser le service. Les e-mails envoyés sont uniquement des e-mails de service (définition ou réinitialisation du mot de passe, invitations). Aucune publicité n’est envoyée.'],
    ['Qui voit quoi', 'Chaque commerce ne voit que les clients ayant rejoint son propre programme, et jamais votre e-mail dans l’interface de validation. Vos soldes d’un commerce ne sont pas visibles par un autre.'],
    ['Vos droits', 'Accès, rectification, fermeture de compte, suppression ou anonymisation : demandez-les depuis « Mon compte » ou auprès du contact ci-dessous. Une vérification de votre identité (e-mail) est demandée avant tout traitement. La fermeture d’un compte entraîne la perte de ses cartes et cadeaux.'],
  ];
  return (
    <PublicShell>
      <p className="eyebrow">Notice d’information</p>
      <h1 className="text-[2rem] font-bold leading-tight text-brand">Confidentialité</h1>
      <p role="note" className="notice notice-warn mt-4">Version provisoire en attente de validation par Art Vision.</p>
      <div className="mt-5 space-y-3">
        {sections.map(([t, c]) => <section key={t} className="panel"><h2 className="font-display text-lg font-bold">{t}</h2><p className="mt-1.5 text-[15px] leading-relaxed text-muted">{c}</p></section>)}
        <section className="panel"><h2 className="font-display text-lg font-bold">À préciser avant l’ouverture au public</h2>
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[15px] text-muted">
            <li>Responsable de traitement et contact : <em>à renseigner par Art Vision</em>.</li>
            <li>Prestataires et pays d’hébergement : <em>à renseigner</em>.</li>
            <li>Durées de conservation (comptes, opérations, traces, sauvegardes) : <em>à fixer</em>.</li>
          </ul></section>
      </div>
    </PublicShell>
  );
}
