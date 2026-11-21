'use client';
import { Check, Gift } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';

/** Progression : `threshold` pastilles numerotees ; la derniere est un cadeau. Texte alternatif complet pour lecteurs d ecran. */
export function StampDots({ count, threshold, size = 'md' }: { count: number; threshold: number; size?: 'sm' | 'md' }) {
  const d = size === 'sm' ? 'h-7 w-7 text-[11px]' : 'h-9 w-9 text-xs sm:h-10 sm:w-10';
  return (
    <ol className="grid grid-cols-5 gap-x-2 gap-y-2.5" aria-label={`${count} tampons sur ${threshold}`}>
      {Array.from({ length: threshold }, (_, i) => {
        const on = i < count, last = i === threshold - 1;
        return (
          <li key={i} className={`${d} stamp-slot mx-auto grid place-items-center rounded-full font-bold transition-colors ${on ? 'stamp-pop bg-[var(--accent)] text-[#06222b] shadow-[0_2px_8px_-2px_rgba(0,0,0,.45),inset_0_1px_0_rgba(255,255,255,.45)]' : 'border border-dashed border-white/40 bg-white/[.06] text-white/60'}`}
              style={on ? { animationDelay: `${i * 35}ms` } : undefined}>
            {on ? <Check aria-hidden className="h-[55%] w-[55%]" strokeWidth={3.2} /> : last ? <Gift aria-hidden className="h-[48%] w-[48%]" /> : <span aria-hidden>{i + 1}</span>}
            <span className="sr-only">{on ? 'tampon obtenu' : last ? 'cadeau' : 'tampon vide'}</span>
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
  qrToken?: string; backupCode?: string;
  merchant: { name: string; logoUrl?: string | null; primaryColor: string; accentColor: string; status: string };
}

/**
 * Carte de membre numerique. L identite (logo, couleurs) vient du COMMERCE ; la structure, la typographie et les etats
 * viennent du design system Art Vision. Guilloche CSS discret, reflet diagonal, pastilles numerotees.
 */
export function LoyaltyCardFace({ card, compact }: { card: CardView; compact?: boolean }) {
  const m = card.merchant;
  const pct = Math.min(100, Math.round((card.stampCount / card.threshold) * 100));
  const remaining = card.threshold - card.stampCount;
  return (
    <section
      className="relative isolate overflow-hidden rounded-[26px] p-5 text-white shadow-lift ring-1 ring-inset ring-white/15 sm:p-6"
      style={{
        ['--accent' as string]: m.accentColor,
        background: `linear-gradient(145deg, color-mix(in srgb, ${m.primaryColor} 88%, white) 0%, ${m.primaryColor} 38%, color-mix(in srgb, ${m.primaryColor} 62%, black) 100%)`,
      }}
      aria-label={`Carte de fidélité ${m.name}`}
    >
      {/* guilloche + reflet */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 opacity-[.16]" style={{ backgroundImage: 'repeating-radial-gradient(circle at 100% 0%, transparent 0 11px, rgba(255,255,255,.9) 11px 12px)' }} />
      <div aria-hidden className="pointer-events-none absolute -inset-x-10 -top-1/2 -z-10 h-full rotate-[-12deg] bg-gradient-to-b from-white/[.14] to-transparent" />

      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {m.logoUrl
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={m.logoUrl} alt="" width={44} height={44} className="h-11 w-11 rounded-xl bg-white object-cover p-0.5" />
            : <span aria-hidden className="grid h-11 w-11 place-items-center rounded-xl bg-white/15 font-display text-xl font-bold ring-1 ring-inset ring-white/25">{m.name.slice(0, 1)}</span>}
          <div className="min-w-0">
            <p className="truncate font-display text-xl font-bold leading-tight">{m.name}</p>
            <p className="text-[11px] font-semibold uppercase tracking-[.14em] text-white/70">Carte de fidélité</p>
          </div>
        </div>
        <span className="shrink-0 rounded-full bg-black/20 px-2.5 py-1 font-mono text-[11px] tracking-wider text-white/80" aria-label={`Carte numéro ${card.id.slice(-4)}`}>N° …{card.id.slice(-4).toUpperCase()}</span>
      </header>

      <div className="mt-6 flex items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.12em] text-white/70">Progression</p>
          <p className="tnum font-display text-[2.75rem] font-extrabold leading-none">{card.stampCount}<span className="text-2xl font-semibold text-white/55"> / {card.threshold}</span></p>
        </div>
        <p className="max-w-[11rem] text-right text-sm leading-snug text-white/85">
          {remaining > 0 ? <>Encore <strong>{remaining}</strong> {remaining > 1 ? 'achats' : 'achat'} pour : {card.rewardLabel}</> : <>Cadeau gagné : {card.rewardLabel}</>}
        </p>
      </div>

      <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-black/25" role="presentation"><div className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-500 ease-out" style={{ width: `${pct}%` }} /></div>
      <div className="mt-5"><StampDots count={card.stampCount} threshold={card.threshold} size={compact ? 'sm' : 'md'} /></div>

      <footer className="mt-5 flex items-center justify-between rounded-2xl bg-black/20 px-4 py-3 ring-1 ring-inset ring-white/10">
        <span className="flex items-center gap-2 text-sm font-medium text-white/85"><Gift aria-hidden className="h-4 w-4" />Cadeaux disponibles</span>
        <strong className="tnum font-display text-2xl font-bold" aria-label={`${card.rewardsAvailable} cadeaux disponibles`}>{card.rewardsAvailable}</strong>
      </footer>
    </section>
  );
}
