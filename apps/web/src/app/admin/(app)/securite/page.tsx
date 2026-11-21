'use client';
import { ChangePasswordForm } from '@/components/AuthForms';
import { Notice, PageHeader } from '@/components/ui';

export default function Securite() {
  return (
    <div className="max-w-xl">
      <PageHeader title="Sécurité du compte" subtitle="Changez votre mot de passe. Vos autres sessions seront fermées." />
      <Notice tone="warn" className="mb-4">Le compte administrateur n’est protégé que par son mot de passe (pas d’authentification à deux facteurs). Utilisez un mot de passe long et unique, géré par un gestionnaire de mots de passe.</Notice>
      <div className="panel"><ChangePasswordForm minLength={12} /></div>
    </div>
  );
}
