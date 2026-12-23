'use client';
import { Gift } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';

const T = {
  fr: { title: 'Bravo, vous avez gagné un cadeau !', ok: 'Voir ma carte' },
  en: { title: 'Well done, you’ve earned a reward!', ok: 'See my card' },
  ar: { title: 'مبروك، لقد ربحت هدية!', ok: 'عرض بطاقتي' },
};
const KEY = (cardId: string) => `cc-celebrated-${cardId}`;

/**
 * Declenche l'animation pour un cadeau NOUVEAU (cree il y a moins de 24 h, disponible, jamais celebre sur cet appareil).
 * L'identifiant du dernier cadeau celebre est memorise : une actualisation ne rejoue rien.
 */
export function useRewardCelebration(cardId: string, rewards?: { id: string; status: string; createdAt: string }[]) {
  const [rid, setRid] = useState<string | null>(null);
  useEffect(() => {
    if (!rewards) return;
    const fresh = rewards.filter((r) => r.status === 'AVAILABLE' && Date.now() - new Date(r.createdAt).getTime() < 86400_000)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    if (!fresh) return;
    let seen: string | null = null;
    try { seen = localStorage.getItem(KEY(cardId)); } catch { /* stockage indisponible : on celebre au plus une fois par affichage */ }
    if (seen === fresh.id) return;
    try { localStorage.setItem(KEY(cardId), fresh.id); } catch { /* rien */ }
    setRid(fresh.id);
  }, [cardId, rewards]);
  return rid ? { id: rid, done: () => setRid(null) } : null;
}

/** Animation courte (respecte « reduire les animations ») ; n'occulte pas le QR plus de quelques secondes. */
export function RewardCelebration({ label, onDone }: { label: string; onDone: () => void }) {
  const { lang } = useI18n();
  const t = T[lang] ?? T.fr;
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => { btn.current?.focus(); const h = setTimeout(onDone, 4500); return () => clearTimeout(h); }, [onDone]);
  return (
    <div role="status" aria-live="polite" className="celebrate panel relative overflow-hidden text-center !p-6" data-testid="reward-celebration">
      <span aria-hidden className="celebrate-burst" />
      <span aria-hidden className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-accent text-white"><Gift className="h-8 w-8" /></span>
      <p className="mt-3 text-xl font-extrabold text-brand">{t.title}</p>
      <p className="mt-1 font-semibold text-ink">{label}</p>
      <button ref={btn} type="button" className="btn btn-primary mt-4" onClick={onDone}>{t.ok}</button>
    </div>
  );
}
