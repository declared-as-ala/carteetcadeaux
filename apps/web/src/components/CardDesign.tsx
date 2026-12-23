import { Cake, Check, Coffee, Croissant, Dumbbell, Gift, Heart, Pizza, Sandwich, Scissors, Shirt, ShoppingBag, Sparkles, Star, UtensilsCrossed, WashingMachine, type LucideIcon } from 'lucide-react';
import { CSSProperties } from 'react';

/** Design de carte (miroir du schema serveur apps/api/src/design/design.ts). Purement graphique. */
export interface Design {
  version: 1; displayName: string | null; title: string; description: string | null; rewardText: string | null; conditions: string | null;
  colors: { primary: string; secondary: string; text: string; stampEmpty: string; stampFilled: string };
  background: { type: 'color' | 'gradient' | 'image'; color: string; assetId: string | null };
  font: 'noto-sans' | 'poppins' | 'montserrat' | 'nunito' | 'playfair' | 'lora';
  stampShape: 'circle' | 'rounded' | 'square' | 'hexagon' | 'star';
  stampIcon: IconKey | 'custom'; stampAssetId: string | null; rewardIcon: IconKey;
}
export const ICONS = {
  coffee: Coffee, utensils: UtensilsCrossed, croissant: Croissant, cake: Cake, pizza: Pizza, sandwich: Sandwich, scissors: Scissors, sparkles: Sparkles,
  dumbbell: Dumbbell, shirt: Shirt, washing: WashingMachine, 'shopping-bag': ShoppingBag, gift: Gift, star: Star, heart: Heart, check: Check,
} satisfies Record<string, LucideIcon>;
export type IconKey = keyof typeof ICONS;
export const ICON_LABELS: Record<IconKey, string> = {
  coffee: 'Café', utensils: 'Restaurant', croissant: 'Boulangerie', cake: 'Pâtisserie', pizza: 'Pizzeria', sandwich: 'Snack', scissors: 'Coiffeur', sparkles: 'Institut de beauté',
  dumbbell: 'Salle de sport', shirt: 'Boutique', washing: 'Laverie', 'shopping-bag': 'Commerce', gift: 'Cadeau', star: 'Étoile', heart: 'Cœur', check: 'Coche',
};
export const FONT_STACK: Record<Design['font'], string> = {
  'noto-sans': 'var(--font-sans), system-ui, sans-serif', poppins: 'Poppins, var(--font-sans), sans-serif', montserrat: 'Montserrat, var(--font-sans), sans-serif',
  nunito: 'Nunito, var(--font-sans), sans-serif', playfair: '"Playfair Display", Georgia, serif', lora: 'Lora, Georgia, serif',
};
export const FONT_LABELS: Record<Design['font'], string> = { 'noto-sans': 'Noto Sans (charte)', poppins: 'Poppins', montserrat: 'Montserrat', nunito: 'Nunito', playfair: 'Playfair Display', lora: 'Lora' };
/** Polices Google chargees uniquement quand le design les utilise. */
export const FONT_HREF: Partial<Record<Design['font'], string>> = {
  poppins: 'https://fonts.googleapis.com/css2?family=Poppins:wght@400;700;800&display=swap',
  montserrat: 'https://fonts.googleapis.com/css2?family=Montserrat:wght@400;700;800&display=swap',
  nunito: 'https://fonts.googleapis.com/css2?family=Nunito:wght@400;700;800&display=swap',
  playfair: 'https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;700;800&display=swap',
  lora: 'https://fonts.googleapis.com/css2?family=Lora:wght@400;700&display=swap',
};

export function defaultDesign(primary = '#0B5743', accent = '#E45906'): Design {
  return {
    version: 1, displayName: null, title: 'Carte de fidélité', description: null, rewardText: null, conditions: null,
    colors: { primary, secondary: accent, text: '#FFFFFF', stampEmpty: '#FFFFFF', stampFilled: accent },
    background: { type: 'gradient', color: primary, assetId: null }, font: 'noto-sans', stampShape: 'circle', stampIcon: 'star', stampAssetId: null, rewardIcon: 'gift',
  };
}

const SHAPE: Record<Design['stampShape'], CSSProperties> = {
  circle: { borderRadius: '9999px' }, rounded: { borderRadius: '30%' }, square: { borderRadius: '10%' },
  hexagon: { clipPath: 'polygon(25% 4%, 75% 4%, 100% 50%, 75% 96%, 25% 96%, 0% 50%)' },
  star: { clipPath: 'polygon(50% 0%, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%)' },
};

/** Un tampon : plein (couleur « validé » + icone) ou vide (contour). Le dernier porte l'icone du cadeau. */
function Stamp({ d, on, last, i }: { d: Design; on: boolean; last: boolean; i: number }) {
  const Icon = last ? ICONS[d.rewardIcon] : d.stampIcon === 'custom' ? null : ICONS[d.stampIcon];
  const clip = d.stampShape === 'hexagon' || d.stampShape === 'star';
  const base: CSSProperties = { ...SHAPE[d.stampShape], width: '100%', aspectRatio: '1', display: 'grid', placeItems: 'center' };
  const style: CSSProperties = on
    ? { ...base, background: d.colors.stampFilled, color: '#fff', animationDelay: `${i * 30}ms` }
    : clip
      ? { ...base, background: `color-mix(in srgb, ${d.colors.stampEmpty} 30%, transparent)`, color: d.colors.stampEmpty }
      : { ...base, border: `2px solid ${d.colors.stampEmpty}`, color: d.colors.stampEmpty, opacity: last ? 1 : 0.75 };
  return (
    <span className={on ? 'stamp-pop' : undefined} style={style}>
      {d.stampIcon === 'custom' && !last && d.stampAssetId
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={`/api/v1/public/assets/${d.stampAssetId}`} alt="" className="h-[62%] w-[62%] object-contain" style={{ opacity: on ? 1 : 0.45 }} />
        : Icon ? <Icon aria-hidden className="h-[52%] w-[52%]" style={{ opacity: on || last ? 1 : 0.35 }} strokeWidth={2.2} /> : null}
    </span>
  );
}

const L = {
  fr: { left: (n: number) => `Encore ${n} passage${n > 1 ? 's' : ''} avant votre cadeau !`, next: (n: number) => `Encore ${n} passage${n > 1 ? 's' : ''} avant le prochain cadeau.`, reward: 'Cadeau', title: 'Carte de fidélité', aria: (n: number, t: number) => `${n} tampons sur ${t}`, avail: (n: number) => `${n} cadeau${n > 1 ? 'x' : ''} disponible${n > 1 ? 's' : ''}` },
  en: { left: (n: number) => `${n} more visit${n > 1 ? 's' : ''} before your reward!`, next: (n: number) => `${n} more visit${n > 1 ? 's' : ''} before the next reward.`, reward: 'Reward', title: 'Loyalty card', aria: (n: number, t: number) => `${n} stamps out of ${t}`, avail: (n: number) => `${n} reward${n > 1 ? 's' : ''} available` },
  ar: { left: (n: number) => n === 1 ? 'تبقّت زيارة واحدة قبل هديتك!' : `تبقّى ${n} زيارات قبل هديتك!`, next: (n: number) => n === 1 ? 'تبقّت زيارة واحدة قبل الهدية التالية.' : `تبقّى ${n} زيارات قبل الهدية التالية.`, reward: 'الهدية', title: 'بطاقة الوفاء', aria: (n: number, t: number) => `${n} طوابع من ${t}`, avail: (n: number) => n === 1 ? 'هدية واحدة متاحة' : `${n} هدايا متاحة` },
};
/** Message de progression calcule a partir du seuil reel (cadeau disponible + nouveau cycle deja entame compris). */
export function progressText(stampCount: number, threshold: number, rewardsAvailable: number, lang: CardLang = 'fr') {
  const T = L[lang] ?? L.fr;
  const remaining = Math.max(0, threshold - stampCount);
  if (rewardsAvailable > 0) return { avail: T.avail(rewardsAvailable), progress: remaining > 0 ? T.next(remaining) : null };
  return { avail: null, progress: remaining > 0 ? T.left(remaining) : null };
}
export type CardLang = keyof typeof L;

export interface DesignedCardProps {
  design: Design; name: string; logoUrl?: string | null; stampCount: number; threshold: number; rewardLabel: string;
  rewardsAvailable?: number; cardRef?: string; compact?: boolean; offer?: string | null;
  /** Niveau du nom du commerce (h1 sur la page publique du commerce). */
  nameAs?: 'p' | 'h1' | 'h2';
  /** Langue des textes de la carte (les noms et contenus saisis par le commerce ne sont jamais traduits). */
  lang?: CardLang;
}

/** Carte de fidelite rendue selon le design publie du commerce (identique dans l'editeur, la carte client et les demos). */
export function DesignedCard({ design: d, name, logoUrl, stampCount, threshold, rewardLabel, rewardsAvailable = 0, cardRef, compact, offer, nameAs: NameTag = 'p', lang = 'fr' }: DesignedCardProps) {
  const T = L[lang] ?? L.fr;
  const reward = d.rewardText || rewardLabel;
  const P = progressText(stampCount, threshold, rewardsAvailable, lang);
  const bg: CSSProperties = d.background.type === 'image' && d.background.assetId
    ? { backgroundImage: `linear-gradient(180deg, rgba(0,0,0,.25), rgba(0,0,0,.45)), url(/api/v1/public/assets/${d.background.assetId})`, backgroundSize: 'cover', backgroundPosition: 'center' }
    : d.background.type === 'gradient'
      ? { background: `linear-gradient(145deg, color-mix(in srgb, ${d.colors.primary} 86%, white), ${d.colors.primary} 45%, color-mix(in srgb, ${d.background.color} 70%, black))` }
      : { background: d.background.color };
  const cols = threshold <= 6 ? threshold : threshold <= 10 ? 5 : threshold <= 12 ? 6 : 7;
  return (
    <section className="relative isolate overflow-hidden rounded-[24px] p-5 shadow-lift sm:p-6" style={{ ...bg, color: d.colors.text, fontFamily: FONT_STACK[d.font] }} aria-label={`${d.displayName || name} : ${T.aria(stampCount, threshold)}`}>
      <div aria-hidden className="pointer-events-none absolute -right-16 -top-16 -z-10 h-48 w-48 rounded-full opacity-20" style={{ background: d.colors.secondary }} />
      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {logoUrl
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={logoUrl} alt="" width={44} height={44} className="h-11 w-11 shrink-0 rounded-xl bg-white object-contain p-0.5" />
            : <span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-xl font-extrabold" style={{ background: 'rgba(255,255,255,.18)' }}>{(d.displayName || name).slice(0, 1)}</span>}
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[.12em] opacity-80">{d.title === 'Carte de fidélité' ? T.title : d.title}</p>
            <NameTag className="truncate text-xl font-extrabold leading-tight">{d.displayName || name}</NameTag>
          </div>
        </div>
        {cardRef && <span className="shrink-0 rounded-full px-2.5 py-1 font-mono text-[11px] tracking-wider" style={{ background: 'rgba(255,255,255,.16)' }}>N° …{cardRef}</span>}
      </header>
      {(d.description || offer) && !compact && <p className="mt-3 text-sm leading-snug opacity-90" data-testid="card-offer">{d.description || offer}</p>}
      <ol className="mt-5 grid gap-2.5" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {Array.from({ length: threshold }, (_, i) => <li key={i} className="mx-auto w-full max-w-[52px]"><Stamp d={d} on={i < stampCount} last={i === threshold - 1} i={i} /></li>)}
      </ol>
      <div className="mt-5 flex items-end justify-between gap-3">
        <p className="text-[15px] font-semibold leading-snug" data-testid="card-progress">{P.progress ?? (P.avail ? null : <>{T.reward} : <strong>{reward}</strong></>)}</p>
        <p className="tnum shrink-0 text-end text-2xl font-extrabold leading-none">{stampCount}<span className="text-base font-bold opacity-70">/{threshold}</span>
          <span className="mt-1 block text-xs font-bold opacity-80" aria-label={T.avail(rewardsAvailable)}>🎁 {rewardsAvailable}</span></p>
      </div>
      {P.avail && <p className="mt-3 inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-bold" style={{ background: d.colors.secondary, color: '#fff' }}><Gift aria-hidden className="h-4 w-4" />{P.avail} · {reward}</p>}
    </section>
  );
}

/** Charge la police Google du design si besoin (une seule fois). */
export function DesignFont({ font }: { font: Design['font'] }) {
  const href = FONT_HREF[font];
  // eslint-disable-next-line @next/next/no-page-custom-font
  return href ? <link rel="stylesheet" href={href} /> : null;
}
