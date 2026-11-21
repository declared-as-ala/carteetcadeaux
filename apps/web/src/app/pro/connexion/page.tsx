'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { OtpFlow } from '@/components/OtpFlow';

export default function ProLogin() {
  const router = useRouter();
  return (
    <main className="mx-auto max-w-md px-4 pt-safe pb-safe">
      <p className="eyebrow mt-8">Espace professionnel</p>
      <h1 className="mt-2 font-display text-4xl leading-tight">Connexion de l’équipe</h1>
      <p className="mt-2 text-muted">Chaque salarié se connecte avec son propre accès. Un e-mail vérifié ne suffit pas : votre gérant doit d’abord vous inviter.</p>
      <div className="panel mt-5"><OtpFlow space="pro" onDone={() => router.replace('/pro/scanner')} /></div>
      <p className="mt-6 text-sm text-muted"><Link className="underline underline-offset-4" href="/">Retour à l’accueil</Link></p>
    </main>
  );
}
