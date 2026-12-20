'use client';
import Link from 'next/link';
import { SupportsPanel } from '@/components/SupportsPanel';
import { PageHeader } from '@/components/ui';
import { useProMe } from '@/lib/proContext';

export default function Supports() {
  const me = useProMe();
  const url = typeof window !== 'undefined' ? `${location.origin}/c/${me.merchant!.slug}` : `/c/${me.merchant!.slug}`;
  return (
    <div>
      <PageHeader title="QR code & affiches" subtitle="Supports aux couleurs de votre carte, avec un vrai QR code d’inscription. Téléchargez-les en SVG (vectoriel), PNG haute définition ou PDF." />
      <div className="panel mb-5 flex flex-wrap items-center justify-between gap-3"><span><strong>Besoin de supports imprimés ?</strong> <span className="text-sm text-muted">Affiches, chevalets, autocollants vitrine, cartes PVC, plexiglas, NFC : devis gratuit, livraison comprise.</span></span><Link href="/pro/commandes?nouveau=1" className="btn btn-accent">Commander chez Art Vision</Link></div>
      <div className="panel"><SupportsPanel base="/v1/manager" publicUrl={url} /></div>
    </div>
  );
}
