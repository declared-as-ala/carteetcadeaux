'use client';
import { SupportsPanel } from '@/components/SupportsPanel';
import { PageHeader } from '@/components/ui';
import { useProMe } from '@/lib/proContext';

export default function Supports() {
  const me = useProMe();
  const url = typeof window !== 'undefined' ? `${location.origin}/c/${me.merchant!.slug}` : `/c/${me.merchant!.slug}`;
  return (
    <div>
      <PageHeader title="QR code & affiches" subtitle="Supports aux couleurs de votre carte, avec un vrai QR code d’inscription. Téléchargez-les en SVG (vectoriel), PNG haute définition ou PDF." />
      <div className="panel"><SupportsPanel base="/v1/manager" publicUrl={url} /></div>
    </div>
  );
}
