'use client';
import { Gift } from 'lucide-react';
import QRCode from 'qrcode';
import { CSSProperties, useEffect, useRef, useState } from 'react';
import { Design, DesignFont, DesignedCard, defaultDesign } from './CardDesign';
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
 * Carte de fidelite : un seul rendu partout (page commerce, « Mes cartes », apercu de l'editeur). Sans design publie,
 * le design par defaut aux couleurs du commerce est utilise. Les textes saisis par le commerce ne sont jamais traduits.
 */
export function LoyaltyCardFace({ card, compact, offer }: { card: CardView; compact?: boolean; offer?: string | null }) {
  const { lang } = useI18n();
  const m = card.merchant;
  const design = m.design ?? defaultDesign(m.primaryColor, m.accentColor);
  return <><DesignFont font={design.font} /><DesignedCard lang={lang} design={design} name={m.name} logoUrl={m.logoUrl} offer={offer} stampCount={card.stampCount} threshold={card.threshold} rewardLabel={card.rewardLabel} rewardsAvailable={card.rewardsAvailable} cardRef={card.id.slice(-4).toUpperCase()} compact={compact} /></>;
}

const ZOOM = {
  fr: { open: 'Agrandir mon QR code', close: 'Fermer', title: (n: string) => `Ma carte ${n}`, hint: 'Montrez cet écran au commerçant.', backup: 'Code de secours' },
  en: { open: 'Enlarge my QR code', close: 'Close', title: (n: string) => `My ${n} card`, hint: 'Show this screen to the staff.', backup: 'Backup code' },
  ar: { open: 'تكبير رمز QR الخاص بي', close: 'إغلاق', title: (n: string) => `بطاقتي لدى ${n}`, hint: 'اعرض هذه الشاشة على التاجر.', backup: 'الرمز الاحتياطي' },
};

/**
 * QR personnel agrandi : vue plein ecran (API Fullscreen) ; si le navigateur la refuse (iPhone notamment),
 * la meme vue s'affiche en surcouche integree. Contenu du QR inchange (jeton opaque).
 */
export function QrZoom({ token, merchantName, backupCode }: { token: string; merchantName: string; backupCode?: string }) {
  const { lang } = useI18n();
  const T = ZOOM[lang] ?? ZOOM.fr;
  const [open, setOpen] = useState(false);
  const [svg, setSvg] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (open) QRCode.toString(token, { type: 'svg', errorCorrectionLevel: 'M', margin: 4, color: { dark: '#000000', light: '#ffffff' } }).then(setSvg); }, [open, token]);
  useEffect(() => {
    if (!open) return;
    closeBtn.current?.focus();
    box.current?.requestFullscreen?.().catch(() => undefined); // refus : la surcouche reste affichee
    const onFs = () => { if (!document.fullscreenElement && open) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('fullscreenchange', onFs); document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('fullscreenchange', onFs); document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [open]);
  const close = () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined); setOpen(false); trigger.current?.focus(); };
  return (
    <>
      <button ref={trigger} type="button" className="btn btn-primary mt-4 w-full" onClick={() => setOpen(true)} aria-haspopup="dialog">{T.open}</button>
      {open && (
        <div ref={box} role="dialog" aria-modal="true" aria-label={T.title(merchantName)} className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-white p-6 text-center text-black">
          <p className="text-xl font-extrabold">{merchantName}</p>
          <div className="aspect-square w-[min(88vw,70vh)] [&>svg]:h-full [&>svg]:w-full" role="img" aria-label="QR code personnel" dangerouslySetInnerHTML={{ __html: svg }} />
          <p className="text-sm">{T.hint}</p>
          {backupCode && <p className="font-mono text-2xl font-bold tracking-[.14em]" aria-label={`${T.backup} ${backupCode.split('').join(' ')}`}>{formatBackup(backupCode)}</p>}
          <button ref={closeBtn} type="button" className="btn btn-dark btn-lg min-w-[160px]" onClick={close}>{T.close}</button>
        </div>
      )}
    </>
  );
}
