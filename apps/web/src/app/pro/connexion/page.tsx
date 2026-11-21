'use client';
import { useRouter } from 'next/navigation';
import { OtpFlow } from '@/components/OtpFlow';
import { PublicShell } from '@/components/PublicShell';

export default function ProLogin() {
  const router = useRouter();
  return (
    <PublicShell nav={false}>
      <div className="mx-auto max-w-md">
        <p className="eyebrow">Espace professionnel</p>
        <h1 className="mt-1 text-[1.9rem] font-extrabold leading-tight">Connexion de l’équipe</h1>
        <p className="mt-2 text-muted">Chaque salarié se connecte avec son propre accès. Un e-mail vérifié ne suffit pas : votre gérant doit d’abord vous inviter.</p>
        <div className="panel mt-5 shadow-card"><OtpFlow space="pro" onDone={() => router.replace('/pro/scanner')} /></div>
      </div>
    </PublicShell>
  );
}
