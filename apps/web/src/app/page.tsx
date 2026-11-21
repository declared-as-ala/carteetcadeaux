import Link from 'next/link';

export default function Home() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col px-4 pt-safe pb-safe">
      <header className="flex items-center gap-2 py-4">
        <span aria-hidden className="grid h-9 w-9 place-items-center rounded-full bg-brand"><span className="h-3.5 w-3.5 rounded-full bg-paper" /></span>
        {/* Nom commercial provisoire : Art Vision n'a pas encore arrete son nom ni son identite. */}
        <span className="font-display text-xl">Art Vision</span>
      </header>
      <section className="rise flex flex-1 flex-col justify-center py-10">
        <p className="eyebrow">Fidélité de proximité</p>
        <h1 className="mt-3 font-display text-5xl leading-[1.02] tracking-tight">
          Votre carte de fidélité,<br /> <em className="text-accent-text">toujours dans la poche.</em>
        </h1>
        <p className="mt-5 max-w-md text-lg text-muted">
          Une carte par commerce, dans votre navigateur. Scannez l’affiche au comptoir pour créer la vôtre ; votre commerçant valide chaque achat.
        </p>
        <div className="rise rise-2 mt-8 grid gap-3 sm:grid-cols-2">
          <Link href="/mes-cartes" className="btn btn-primary">Mes cartes</Link>
          <Link href="/pro/connexion" className="btn btn-ghost">Espace professionnel</Link>
        </div>
        <p className="rise rise-3 mt-6 text-sm text-muted">
          Pas encore de carte ? Scannez le QR code affiché chez votre commerçant. Aucun achat n’est crédité à l’inscription.
        </p>
      </section>
      <footer className="flex flex-wrap gap-x-5 gap-y-1 border-t border-line py-4 text-sm text-muted">
        <Link className="min-h-[44px] py-3 underline underline-offset-4" href="/confidentialite">Confidentialité</Link>
        <Link className="min-h-[44px] py-3 underline underline-offset-4" href="/aide">Aide</Link>
        <Link className="min-h-[44px] py-3 underline underline-offset-4" href="/admin/connexion">Administration</Link>
      </footer>
    </main>
  );
}
