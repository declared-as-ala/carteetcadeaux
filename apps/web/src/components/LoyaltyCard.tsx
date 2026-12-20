'use client';
import { Gift } from 'lucide-react';
import QRCode from 'qrcode';
import { CSSProperties, useEffect, useState } from 'react';
import { Design, DesignFont, DesignedCard } from './CardDesign';
import { useI18n } from '@/lib/i18n-client';

/**
 * Progression (charte, p. 6) : le symbole souriant marque chaque visite, un cercle vide indique une visite a venir,
 * la derniere case porte l etoile orange qui annonce la recompense. Le compteur ecrit reste lisible au premier coup d oeil.
 */
export function StampDots({ count, threshold, size = 'md', color }: { count: number; threshold: number; size?: 'sm' | 'md'; color?: string }) {
  const d = size === 'sm' ? 'h-8 w-8' : 'h-10 w-10 sm:h-11 sm:w-11';
  return (
    <ol className="grid grid-cols-5 gap-x-2 gap-y-2.5" aria-label={`${count} tampons sur ${threshold}`} style={color ? ({ '--stamp-color': color } as CSSProperties) : undefined}>
      {Array.from({ length: threshold }, (_, i) => {
        const on = i < count, last = i === threshold - 1;
        return (
          <li key={i} className={`${d} mx-auto`}>
            {on
              ? <span className="stamp-mark stamp-pop h-full w-full" style={{ animationDelay: `${i * 35}ms` }} />
              : <span className={`grid h-full w-full place-items-center rounded-full border-2 ${last ? 'border-accent text-accent' : 'border-[color:var(--stamp-color,var(--brand))] text-transparent'} opacity-80`}>
                  {last && <Gift aria-hidden className="h-[46%] w-[46%]" />}
                </span>}
            <span className="sr-only">{on ? 'visite validée' : last ? 'cadeau' : 'visite à venir'}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** QR personnel : fond blanc + zone de silence large, contraste maximal. Jeton opaque uniquement. */
export function PersonalQr({ token }: { token: string }) {
  const [svg, setSvg] = useState('');
  useEffect(() => {
    QRCode.toString(token, { type: 'svg', errorCorrectionLevel: 'M', margin: 4, color: { dark: '#000000', light: '#ffffff' } }).then(setSvg);
  }, [token]);
  return (
    <div className="mx-auto w-full max-w-[280px] rounded-3xl border border-line bg-white p-3 shadow-card" role="img" aria-label="QR code personnel de la carte">
      <div className="aspect-square w-full [&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />
    </div>
  );
}

export function formatBackup(code: string) { return code.replace(/(.{5})(?=.)/g, '$1 '); }

export interface CardView {
  id: string; stampCount: number; threshold: number; rewardLabel: string; rewardsAvailable: number;
  qrToken?: string; backupCode?: string; marketingConsent?: boolean;
  merchant: { name: string; logoUrl?: string | null; primaryColor: string; accentColor: string; status: string; design?: Design };
}

/**
 * Carte de fidelite (charte « Carte et Cadeaux », p. 5-6) : surface creme, libelle en capitales, compteur ecrit
 * « 8 visites sur 10 » puis phrase d encouragement, symboles souriants. L identite du COMMERCE (logo, couleur des
 * tampons) est conservee ; la structure, la typographie (Noto Sans) et l etoile orange viennent de la charte.
 */
export function LoyaltyCardFace({ card, compact }: { card: CardView; compact?: boolean }) {
  const { lang } = useI18n();
  const m = card.merchant;
  // Design publie par le commerce (editeur de carte) : rendu identique a l'apercu de l'editeur.
  if (m.design) return <><DesignFont font={m.design.font} /><DesignedCard lang={lang} design={m.design} name={m.name} logoUrl={m.logoUrl} stampCount={card.stampCount} threshold={card.threshold} rewardLabel={card.rewardLabel} rewardsAvailable={card.rewardsAvailable} cardRef={card.id.slice(-4).toUpperCase()} compact={compact} /></>;
  const remaining = card.threshold - card.stampCount;
  const visits = (n: number) => `${n} visite${n > 1 ? 's' : ''}`;
  return (
    <section className="relative overflow-hidden rounded-[22px] border border-line bg-paper p-5 shadow-card sm:p-6" aria-label={`Carte de fidélité ${m.name}`}>
      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {m.logoUrl
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={m.logoUrl} alt="" width={44} height={44} className="h-11 w-11 rounded-xl border border-line bg-white object-cover p-0.5" />
            : <span aria-hidden className="grid h-11 w-11 place-items-center rounded-xl text-xl font-bold text-white" style={{ background: m.primaryColor }}>{m.name.slice(0, 1)}</span>}
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-[.06em] text-brand">Ma carte de fidélité</p>
            <p className="truncate text-xl font-bold leading-tight text-ink">{m.name}</p>
          </div>
        </div>
        <span className="shrink-0 rounded-full border border-line bg-white px-2.5 py-1 font-mono text-[11px] tracking-wider text-muted" aria-label={`Carte numéro ${card.id.slice(-4)}`}>N° …{card.id.slice(-4).toUpperCase()}</span>
      </header>

      <div className="mt-5">
        <p className="tnum text-[1.75rem] font-bold leading-none text-brand">{card.stampCount} <span className="text-lg font-semibold text-muted">sur {card.threshold} visites</span></p>
        <p className="mt-1.5 text-[15px] text-ink">
          {remaining > 0 ? <>Encore <strong>{visits(remaining)}</strong> pour : {card.rewardLabel}.</> : <>Cadeau gagné : {card.rewardLabel} !</>}
        </p>
      </div>

      <div className={compact ? 'mt-4' : 'mt-5'}><StampDots count={card.stampCount} threshold={card.threshold} size={compact ? 'sm' : 'md'} color={m.primaryColor} /></div>

      <footer className={`mt-5 flex items-center justify-between rounded-2xl px-4 py-3 ${card.rewardsAvailable > 0 ? 'bg-accent-soft text-accent-text ring-1 ring-inset ring-[#f6c9a8]' : 'bg-white text-muted ring-1 ring-inset ring-line'}`}>
        <span className="flex items-center gap-2 text-sm font-bold"><Gift aria-hidden className="h-4 w-4" />Cadeaux disponibles</span>
        <strong className="tnum text-2xl font-bold" aria-label={`${card.rewardsAvailable} cadeaux disponibles`}>{card.rewardsAvailable}</strong>
      </footer>
    </section>
  );
}
