'use client';
import { AccountSecurity } from '@/components/AccountSecurity';
import { PageHeader } from '@/components/ui';

export default function Securite() {
  return (
    <div>
      <PageHeader title="Mon compte" subtitle="Profil, mot de passe (12 caractères minimum) et appareils connectés. Connexion par e-mail et mot de passe ; plusieurs échecs verrouillent le compte et déclenchent une alerte." />
      <AccountSecurity minLength={12} />
    </div>
  );
}
