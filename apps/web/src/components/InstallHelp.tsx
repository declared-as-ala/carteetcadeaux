/** Instructions d'ajout FACULTATIF a l'ecran d'accueil. Jamais presente comme automatique (cahier des charges p.10). */
export function InstallHelp() {
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        Cet ajout est facultatif : votre carte fonctionne directement dans le navigateur. L’icône ne s’ajoute pas toute seule ; les libellés peuvent varier selon votre téléphone.
      </p>
      <section className="panel">
        <h3 className="font-display text-xl">iPhone — Safari</h3>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">
          <li>Ouvrez cette page dans <strong>Safari</strong> (pas dans une application intégrée).</li>
          <li>Touchez le bouton <strong>Partager</strong> (carré avec une flèche vers le haut).</li>
          <li>Choisissez <strong>« Sur l’écran d’accueil »</strong>, puis <strong>Ajouter</strong>.</li>
        </ol>
      </section>
      <section className="panel">
        <h3 className="font-display text-xl">Android — Chrome</h3>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">
          <li>Ouvrez cette page dans <strong>Chrome</strong>.</li>
          <li>Touchez le menu <strong>⋮</strong> en haut à droite.</li>
          <li>Choisissez <strong>« Installer l’application »</strong> ou <strong>« Ajouter à l’écran d’accueil »</strong>, puis confirmez.</li>
        </ol>
      </section>
      <p className="text-sm text-muted">Supprimer le raccourci ne supprime pas votre compte. Si vous changez de téléphone, reconnectez-vous avec le même e-mail : vos cartes et cadeaux sont retrouvés.</p>
    </div>
  );
}
