import { PublicShell } from '@/components/PublicShell';
import { Notice } from '@/components/ui';
import { getDict } from '@/lib/i18n-server';
import { PublicSite, publicGet } from '@/lib/server-api';

export const metadata = { title: 'Confidentialité', alternates: { canonical: '/confidentialite' } };

/**
 * BROUILLON : texte d information a faire valider par Art Vision et son conseil (responsable de traitement, hebergeur,
 * duree de conservation). Aucune duree n est annoncee ici tant qu elle n est pas arbitree (docs/DECISIONS.md D-10).
 */
export default async function Confidentialite() {
  const { lang } = await getDict();
  const pub = await publicGet<{ published: boolean; content?: string; version?: number; publishedAt?: string }>(`/v1/public/legal/privacy?lang=${lang}`, 30);
  if (pub?.published) return (
    <PublicShell><h1 className="text-3xl font-extrabold text-brand">Politique de confidentialité</h1>
      <p className="mt-2 text-sm text-muted">Version {pub.version} · {pub.publishedAt ? new Intl.DateTimeFormat(lang === 'ar' ? 'ar-TN' : lang === 'en' ? 'en-GB' : 'fr-FR', { dateStyle: 'long' }).format(new Date(pub.publishedAt)) : ''}</p>
      <article className="panel mt-5 whitespace-pre-line leading-relaxed text-ink">{pub.content}</article></PublicShell>
  );
  const site = await publicGet<PublicSite>('/v1/public/site', 120);
  // Texte parametre par le Super Admin (prioritaire), signale comme en cours de validation professionnelle.
  if (site?.legal.privacy) return (
    <PublicShell><h1 className="text-3xl font-extrabold text-brand">Politique de confidentialité</h1>
      <Notice tone="info" className="mt-4" live={false}>Document en cours de validation par un professionnel du droit.</Notice>
      <article className="panel mt-5 whitespace-pre-line leading-relaxed text-ink">{site.legal.privacy}</article></PublicShell>
  );
  const sections: [string, React.ReactNode][] = [
    ['Ce que nous collectons', 'Votre adresse e-mail vérifiée, votre prénom (facultatif) et les données nécessaires à la fidélité : cartes, tampons, cadeaux et historique des opérations (date, type, auteur de la validation). Facultativement, votre nom et votre téléphone si vous les renseignez. Ni date de naissance, ni adresse postale.'],
    ['Pourquoi', 'Gérer votre carte de fidélité, vous reconnaître d’un téléphone à l’autre et sécuriser le service. Les e-mails de service (mot de passe, invitations, alertes de sécurité) sont toujours envoyés. Les offres d’un commerce ne vous sont adressées que si vous l’avez accepté pour CE commerce ; vous pouvez vous désinscrire en un clic. Vos données ne sont jamais vendues ni partagées entre commerces.'],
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
