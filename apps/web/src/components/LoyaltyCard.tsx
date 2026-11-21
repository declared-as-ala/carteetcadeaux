'use client';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';

export function StampDots({ count, threshold, size = 'md' }: { count: number; threshold: number; size?: 'sm' | 'md' }) {
  const d = size === 'sm' ? 'h-6 w-6' : 'h-9 w-9';
  return (
    <ol className="grid grid-cols-5 gap-2.5" aria-label={`${count} tampons sur ${threshold}`}>
      {Array.from({ length: threshold }, (_, i) => (
        <li key={i} className={`${d} mx-auto rounded-full border-2 transition ${i < count ? 'stamp-pop border-[var(--accent)] bg-[var(--accent)] shadow-[inset_0_-3px_0_rgba(0,0,0,.18)]' : 'border-white/35 bg-white/5'}`}
            style={i < count ? { animationDelay: `${i * 40}ms` } : undefined}>
          <span className="sr-only">{i < count ? 'tampon obtenu' : 'tampon vide'}</span>
        </li>
      ))}
    </ol>
  );
}

/** QR personnel : fond blanc + zone de silence (quiet zone) large, contraste maximal. Jeton opaque uniquement. */
export function PersonalQr({ token }: { token: string }) {
  const [svg, setSvg] = useState('');
  useEffect(() => {
    QRCode.toString(token, { type: 'svg', errorCorrectionLevel: 'M', margin: 4, color: { dark: '#000000', light: '#ffffff' } }).then(setSvg);
  }, [token]);
  return (
    <div className="mx-auto w-full max-w-[260px] rounded-2xl bg-white p-3 shadow-sm" role="img" aria-label="QR code personnel de la carte">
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

/** Carte numerique : identite du commerce (couleurs du commerce), progression textuelle + 10 ronds, cadeaux separes. */
export function LoyaltyCardFace({ card, compact }: { card: CardView; compact?: boolean }) {
  const m = card.merchant;
  return (
    <section
      className="relative overflow-hidden rounded-[1.6rem] p-5 text-[color:var(--brand-ink)] shadow-card"
      style={{ ['--brand' as string]: m.primaryColor, ['--accent' as string]: m.accentColor, background: `linear-gradient(155deg, ${m.primaryColor} 0%, ${m.primaryColor} 55%, color-mix(in srgb, ${m.primaryColor} 70%, black) 100%)` }}
      aria-label={`Carte de fidélité ${m.name}`}
    >
      <div aria-hidden className="pointer-events-none absolute -right-16 -top-16 h-52 w-52 rounded-full border border-white/10" />
      <div aria-hidden className="pointer-events-none absolute -right-8 -top-8 h-52 w-52 rounded-full border border-white/10" />
      <header className="relative flex items-center gap-3">
        {m.logoUrl
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={m.logoUrl} alt="" className="h-11 w-11 rounded-full bg-white/90 object-cover" />
          : <span aria-hidden className="grid h-11 w-11 place-items-center rounded-full border border-white/30 font-display text-xl">{m.name.slice(0, 1)}</span>}
        <div>
          <p className="font-display text-2xl leading-none tracking-tight">{m.name}</p>
          <p className="mt-1 text-xs uppercase tracking-[.18em] text-white/70">Carte de fidélité</p>
        </div>
      </header>
      <div className="relative mt-6">
        <p className="font-display text-4xl leading-none">
          {card.stampCount}<span className="text-2xl text-white/60"> sur {card.threshold}</span>
        </p>
        <p className="mt-1 text-sm text-white/80">{card.stampCount} {card.stampCount > 1 ? 'achats validés' : 'achat validé'} sur {card.threshold} pour : {card.rewardLabel}</p>
        <div className="mt-4"><StampDots count={card.stampCount} threshold={card.threshold} size={compact ? 'sm' : 'md'} /></div>
      </div>
      <footer className="relative mt-5 flex items-center justify-between rounded-xl bg-black/20 px-4 py-3">
        <span className="text-sm text-white/80">Cadeaux disponibles</span>
        <strong className="font-display text-2xl" aria-label={`${card.rewardsAvailable} cadeaux disponibles`}>{card.rewardsAvailable}</strong>
      </footer>
    </section>
  );
}
