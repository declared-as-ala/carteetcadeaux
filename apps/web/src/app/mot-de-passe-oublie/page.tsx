'use client';
import Link from 'next/link';
import { ForgotForm } from '@/components/AuthForms';
import { PublicShell } from '@/components/PublicShell';

export default function Forgot() {
  return (
    <PublicShell nav={false}>
      <div className="mx-auto max-w-md">
        <p className="eyebrow">Mot de passe oublié</p>
        <h1 className="mt-1 text-[1.9rem] font-extrabold leading-tight">Réinitialiser le mot de passe</h1>
        <p className="mt-2 text-muted">Saisissez l’adresse e-mail de votre compte. Nous vous envoyons un lien à usage unique, valable 30 minutes.</p>
        <div className="panel mt-5 !p-5 shadow-card"><ForgotForm /></div>
        <p className="mt-4 text-sm"><Link href="/connexion" className="inline-flex min-h-[44px] items-center font-semibold text-brand underline underline-offset-4">Retour à la connexion</Link></p>
      </div>
    </PublicShell>
  );
}
