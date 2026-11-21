'use client';
import { useRouter } from 'next/navigation';
import { LoginForm } from '@/components/AuthForms';
import { PublicShell } from '@/components/PublicShell';

export default function AdminLogin() {
  const router = useRouter();
  return (
    <PublicShell nav={false}>
      <div className="mx-auto max-w-md">
        <p className="eyebrow">Administration</p>
        <h1 className="mt-1 text-[1.9rem] font-extrabold leading-tight">Connexion administrateur</h1>
        <p className="mt-2 text-muted">Compte nominatif autorisé. Mot de passe d’au moins 12 caractères ; le compte est verrouillé 15 minutes après 5 échecs.</p>
        <div className="panel mt-5 shadow-card"><LoginForm space="admin" onDone={() => router.replace('/admin/commerces')} /></div>
      </div>
    </PublicShell>
  );
}
