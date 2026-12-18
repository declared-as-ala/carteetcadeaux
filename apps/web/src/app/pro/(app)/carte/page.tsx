'use client';
import { CardEditor } from '@/components/CardEditor';
import { PageHeader } from '@/components/ui';

export default function MaCarte() {
  return (
    <div>
      <PageHeader title="Ma carte" subtitle="Personnalisez la carte de vos clients : couleurs, police, tampons, icônes et textes. L’aperçu est en temps réel ; rien n’est visible par vos clients avant la publication." />
      <CardEditor base="/v1/manager" />
    </div>
  );
}
