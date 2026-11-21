export const metadata = { title: 'Confidentialité' };

/**
 * BROUILLON : texte d'information a faire valider par Art Vision et son conseil (responsable de traitement, hebergeur,
 * duree de conservation). Aucune duree n'est annoncee ici tant qu'elle n'est pas arbitree (docs/DECISIONS.md D-10).
 */
export default function Confidentialite() {
  return (
    <main className="mx-auto max-w-xl px-4 pt-safe pb-safe">
      <p className="eyebrow mt-8">Notice d’information</p>
      <h1 className="mt-2 font-display text-4xl">Confidentialité</h1>
      <p role="note" className="panel mt-4 border-warn/50 text-sm text-warn">Version provisoire en attente de validation par Art Vision.</p>
      <div className="mt-5 space-y-5 text-[15px] leading-relaxed">
        <section><h2 className="font-display text-xl">Ce que nous collectons</h2>
          <p className="text-muted">Votre adresse e-mail vérifiée, votre prénom (facultatif) et les données nécessaires à la fidélité : cartes, tampons, cadeaux et historique des opérations (date, type, auteur de la validation). Ni téléphone, ni date de naissance, ni adresse postale.</p></section>
        <section><h2 className="font-display text-xl">Pourquoi</h2>
          <p className="text-muted">Gérer votre carte de fidélité, vous reconnaître d’un téléphone à l’autre et sécuriser le service. Les e-mails envoyés sont uniquement des e-mails de service (code de connexion). Aucune publicité n’est envoyée.</p></section>
        <section><h2 className="font-display text-xl">Qui voit quoi</h2>
          <p className="text-muted">Chaque commerce ne voit que les clients ayant rejoint son propre programme, et jamais votre e-mail dans l’interface de validation. Vos soldes d’un commerce ne sont pas visibles par un autre.</p></section>
        <section><h2 className="font-display text-xl">Vos droits</h2>
          <p className="text-muted">Accès, rectification, fermeture de compte, suppression ou anonymisation : demandez-les depuis votre espace (« Mes cartes ») ou auprès du contact ci-dessous. Une vérification de votre identité (e-mail) est demandée avant tout traitement. La fermeture d’un compte entraîne la perte de ses cartes et cadeaux.</p></section>
        <section><h2 className="font-display text-xl">À préciser avant l’ouverture au public</h2>
          <ul className="list-disc pl-5 text-muted">
            <li>Responsable de traitement et contact : <em>à renseigner par Art Vision</em>.</li>
            <li>Prestataires et pays d’hébergement : <em>à renseigner</em>.</li>
            <li>Durées de conservation (comptes, opérations, traces, sauvegardes) : <em>à fixer</em>.</li>
          </ul></section>
      </div>
    </main>
  );
}
