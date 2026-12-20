'use client';
import { Gift, RotateCcw, ScanLine, Smartphone, Store } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { DesignedCard, IconKey, defaultDesign } from '@/components/CardDesign';
import { SECTORS, SECTOR_COLORS, SECTOR_ICON, Sector } from '@/lib/i18n';
import { useI18n } from '@/lib/i18n-client';
import { cx } from '@/components/ui';

interface Op { id: number; kind: 'purchase' | 'won' | 'used'; at: string }

/**
 * Simulation 100 % locale (etat React) : aucune requete, aucune ecriture en base de production.
 * Reproduit les regles reelles : un tampon par achat confirme, cadeau au seuil puis remise a zero, cadeau utilisable une fois.
 */
export function Demo() {
  const { t, lang } = useI18n();
  const d = t.demo;
  const [sector, setSector] = useState<Sector>('cafes');
  const info = t.sector[sector];
  const [stamps, setStamps] = useState(0);
  const [rewards, setRewards] = useState(0);
  const [ops, setOps] = useState<Op[]>([]);
  const [flash, setFlash] = useState<string | null>(null);
  const design = { ...defaultDesign(...SECTOR_COLORS[sector]), stampIcon: SECTOR_ICON[sector] as IconKey, title: ({ fr: "Carte de fidélité", en: "Loyalty card", ar: "بطاقة الولاء" })[lang] };
  const now = () => new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const log = (kind: Op['kind']) => setOps((o) => [{ id: Date.now() + Math.random(), kind, at: now() }, ...o].slice(0, 12));

  function purchase() {
    const n = stamps + 1;
    log('purchase');
    if (n >= info.threshold) { setStamps(0); setRewards((r) => r + 1); log('won'); setFlash(d.rewardWon); }
    else { setStamps(n); setFlash(d.purchase); }
    navigator.vibrate?.(20);
  }
  function redeem() { if (!rewards) return; setRewards((r) => r - 1); log('used'); setFlash(d.rewardUsed); }
  function reset() { setStamps(0); setRewards(0); setOps([]); setFlash(null); }
  function pick(s: Sector) { setSector(s); reset(); }

  return (
    <div className="mt-8">
      <fieldset className="min-w-0">
        <legend className="label">{d.pick}</legend>
        <div className="mt-1 flex gap-2 overflow-x-auto pb-2">
          {SECTORS.map((s) => (
            <button key={s} type="button" onClick={() => pick(s)} aria-pressed={sector === s}
                    className={cx('min-h-[44px] shrink-0 rounded-full border px-4 text-sm font-bold', sector === s ? 'border-brand bg-brand text-white' : 'border-line bg-white text-ink hover:border-brand')}>{t.sector[s].name}</button>
          ))}
        </div>
      </fieldset>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="dc" className="panel !p-6">
          <h2 id="dc" className="flex items-center gap-2 text-lg font-extrabold text-ink"><Smartphone aria-hidden className="h-5 w-5 text-accent" />{d.client}</h2>
          <div className="mx-auto mt-4 max-w-sm" aria-live="polite">
            <DesignedCard lang={lang} design={design} name={info.name} stampCount={stamps} threshold={info.threshold} rewardLabel={info.reward} rewardsAvailable={rewards} cardRef="DEMO" />
          </div>
        </section>

        <section aria-labelledby="dm" className="panel !p-6">
          <h2 id="dm" className="flex items-center gap-2 text-lg font-extrabold text-ink"><Store aria-hidden className="h-5 w-5 text-accent" />{d.merchant}</h2>
          <div className="mt-4 rounded-2xl bg-paper p-4">
            <p className="text-sm text-muted">Carte …DEMO · {stamps}/{info.threshold}</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <button type="button" className="btn btn-primary btn-lg" onClick={purchase}><ScanLine aria-hidden className="h-5 w-5" />{d.add}</button>
              <button type="button" className="btn btn-accent btn-lg" onClick={redeem} disabled={!rewards}><Gift aria-hidden className="h-5 w-5" />{d.redeem}</button>
            </div>
            {flash && <p role="status" className="mt-3 rounded-xl bg-white px-3 py-2 text-sm font-bold text-brand">{flash}</p>}
          </div>
          <h3 className="mt-5 text-sm font-extrabold uppercase tracking-[.08em] text-muted">{d.log}</h3>
          <ul className="mt-2 divide-y divide-line text-sm">
            {ops.length === 0 && <li className="py-2 text-muted">{d.empty}</li>}
            {ops.map((o) => <li key={o.id} className="flex justify-between py-2"><span className="font-semibold text-ink">{o.kind === 'purchase' ? d.purchase : o.kind === 'won' ? `🎁 ${d.rewardWon}` : d.rewardUsed}</span><span className="tnum text-muted">{o.at}</span></li>)}
          </ul>
          <div className="mt-4 flex items-center justify-between gap-3"><p className="text-xs text-muted">{d.note}</p><button type="button" className="btn btn-ghost btn-sm" onClick={reset}><RotateCcw aria-hidden className="h-4 w-4" />{d.reset}</button></div>
        </section>
      </div>

      <section className="mt-8 flex flex-wrap items-center justify-between gap-4 rounded-[22px] bg-brand p-7 text-white">
        <div><h2 className="text-2xl font-extrabold">{d.ctaTitle}</h2><p className="mt-1 text-white/85">{d.ctaText}</p></div>
        <Link href="/inscription" className="btn btn-accent btn-lg">{t.nav.start}</Link>
      </section>
    </div>
  );
}
