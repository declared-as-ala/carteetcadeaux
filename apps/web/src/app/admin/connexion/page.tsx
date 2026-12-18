'use client';
import { useRouter } from 'next/navigation';
import { LoginForm } from '@/components/AuthForms';
import { AuthLayout } from '@/components/AuthLayout';

export default function AdminLogin() {
  const router = useRouter();
  return (
    <AuthLayout space="admin">
      <div>
        <p className="eyebrow">Administration</p>
        <h1 className="mt-1 text-[2rem] font-bold leading-tight text-brand">Connexion administrateur</h1>
        <p className="mt-2 text-muted">Compte nominatif autorisé. Mot de passe d’au moins 12 caractères ; le compte est verrouillé 15 minutes après 5 échecs.</p>
        <div className="panel mt-5 shadow-card"><LoginForm space="admin" onDone={() => router.replace('/admin/tableau-de-bord')} /></div>
      </div>
    </AuthLayout>
  );
}
