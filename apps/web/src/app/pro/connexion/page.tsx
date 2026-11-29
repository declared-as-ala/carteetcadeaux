'use client';
import { useRouter } from 'next/navigation';
import { LoginForm } from '@/components/AuthForms';
import { AuthLayout } from '@/components/AuthLayout';

export default function ProLogin() {
  const router = useRouter();
  return (
    <AuthLayout space="pro">
      <div>
        <p className="eyebrow">Espace professionnel</p>
        <h1 className="mt-1 text-[2rem] font-bold leading-tight text-brand">Connexion de l’équipe</h1>
        <p className="mt-2 text-muted">Gérants et salariés : connectez-vous avec votre e-mail et votre mot de passe. Première connexion ? Utilisez le lien d’invitation reçu par e-mail pour choisir votre mot de passe.</p>
        <div className="panel mt-5 shadow-card"><LoginForm space="pro" onDone={() => router.replace('/pro/scanner')} /></div>
      </div>
    </AuthLayout>
  );
}
