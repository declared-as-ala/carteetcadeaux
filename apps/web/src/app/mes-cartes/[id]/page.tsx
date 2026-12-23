'use client';
import { ArrowLeft, Gift, History, QrCode, RotateCcw, ShoppingBag, Smartphone, WifiOff } from 'lucide-react';
import Link from 'next/link';
import { use, useCallback, useEffect, useRef, useState } from 'react';
import { useRealtime } from '@/lib/realtime';
import { ApiError, api, fmtDate, setCsrf } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { CardView, LoyaltyCardFace, PersonalQr, QrZoom, formatBackup } from '@/components/LoyaltyCard';
import { RewardCelebration, useRewardCelebration } from '@/components/RewardCelebration';
import { InstallHelp } from '@/components/InstallHelp';
import { ConsentToggle } from '@/components/ClientBits';
import { PublicShell } from '@/components/PublicShell';
import { Badge, EmptyState, LiveIndicator, Loading, Notice, Skeleton } from '@/components/ui';

interface Detail extends CardView {
  rewards: { id: string; status: string; createdAt: string; redeemedAt: string | null }[];
  merchant: CardView['merchant'] & { timezone: string; termsText: string; slug: string };
  history: { id: string; type: 'PURCHASE' | 'REWARD_REDEMPTION' | 'PURCHASE_REVERSAL'; at: string; stampsAfter: number }[];
}
const LABEL = {
  PURCHASE: { t: 'Achat validé', icon: <ShoppingBag className="h-4 w-4" />, cls: 'bg-brand-soft text-brand' },
  REWARD_REDEMPTION: { t: 'Cadeau utilisé', icon: <Gift className="h-4 w-4" />, cls: 'bg-ok-soft text-ok' },
  PURCHASE_REVERSAL: { t: 'Achat annulé (correction)', icon: <RotateCcw className="h-4 w-4" />, cls: 'bg-warn-soft text-warn' },
} as const;

export default function CardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { me } = useMe('CLIENT', '/connexion');
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [online, setOnline] = useState(true);
  const [help, setHelp] = useState(false);
  const known = useRef(0); // dernier opSeq applique : les evenements perimes ou en double sont ignores
  const [flash, setFlash] = useState<{ kind: string; stampCount: number; threshold: number; rewardCreated: boolean; label: string; n: number } | null>(null);

  const load = useCallback(() => api<Detail>(`/v1/me/cards/${id}`).then((x) => { setD(x); setErr(null); })
    .catch((e) => setErr(e instanceof ApiError && e.status === 404 ? 'Carte introuvable.' : 'Solde non actualisé : vérifiez votre connexion.')), [id]);

  useEffect(() => { if (me) load(); }, [me, load]);
  // Animation « cadeau gagne » : une seule fois par cadeau (memorise sur l'appareil), jamais a chaque actualisation.
  const celebrate = useRewardCelebration(id, d?.rewards);
  // Temps reel : le serveur pousse le nouvel etat apres COMMIT ; la relecture REST reste la source de verite.
  useRealtime({
    'card.updated': (e) => {
      if (e.cardId !== id || e.opSeq <= known.current) return;
      known.current = e.opSeq;
      setD((p) => (p ? { ...p, stampCount: e.stampCount, rewardsAvailable: e.rewardsAvailable } : p));
      setFlash({ kind: e.kind, stampCount: e.stampCount, threshold: e.threshold, rewardCreated: !!e.rewardCreated, label: e.rewardLabel, n: e.opSeq });
      load();
    },
  }, () => { if (me) load(); });
  useEffect(() => { if (!flash) return; const t = setTimeout(() => setFlash(null), 7000); return () => clearTimeout(t); }, [flash]);
  // Actualisation quand la carte est ouverte (retour au premier plan + toutes les 15 s) ; jamais de solde invente hors ligne.
  useEffect(() => {
    const up = () => setOnline(true), down = () => setOnline(false), vis = () => { if (document.visibilityState === 'visible') load(); };
    setOnline(navigator.onLine);
    window.addEventListener('online', up); window.addEventListener('offline', down); document.addEventListener('visibilitychange', vis);
    const t = setInterval(() => { if (document.visibilityState === 'visible' && navigator.onLine) load(); }, 15000);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); document.removeEventListener('visibilitychange', vis); clearInterval(t); };
  }, [load]);

  async function logout() { await api('/v1/auth/logout', { method: 'POST' }).catch(() => undefined); setCsrf(null); location.href = '/'; }

  if (err && !d) return <PublicShell><Notice tone="danger" className="mt-4">{err}</Notice><Link className="btn btn-ghost mt-4" href="/mes-cartes">Mes cartes</Link></PublicShell>;
  if (!d) return <PublicShell><Loading><Skeleton className="mt-2 h-96 !rounded-3xl" /></Loading></PublicShell>;

  const tz = d.merchant.timezone;
  const offline = d.merchant.status !== 'ACTIVE';
  const rewards = d.rewards.filter((r) => r.status !== 'CANCELLED');
  return (
    <PublicShell narrow={false}>
      <div style={{ ['--brand' as string]: d.merchant.primaryColor, ['--accent' as string]: d.merchant.accentColor }} className="[&_.cardcol]:min-w-0">
        <Link href="/mes-cartes" className="mb-3 inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink"><ArrowLeft aria-hidden className="h-4 w-4" />Mes cartes</Link>

        <div className="space-y-3 empty:hidden">
          {!online && <Notice tone="warn"><WifiOff aria-hidden className="mr-1 inline h-4 w-4" />Hors connexion : le solde affiché peut ne plus être à jour.</Notice>}
          {err && online && <Notice tone="warn">{err}</Notice>}
          {offline && <Notice tone="warn">Service {d.merchant.status === 'SUSPENDED' ? 'suspendu' : d.merchant.status === 'CLOSED' ? 'fermé' : 'en préparation'} : votre solde est conservé, aucune validation n’est possible pour le moment.</Notice>}
        </div>

        <div className="mt-3 grid gap-5 lg:grid-cols-2 lg:items-start lg:gap-8">
          <div className="cardcol space-y-5">
            {celebrate && <RewardCelebration label={d.rewardLabel} onDone={celebrate.done} />}
            {flash && (
              <div role="status" aria-live="polite" className="feed-in">
                {flash.kind === 'PURCHASE' && flash.rewardCreated && <Notice tone="ok"><strong>Cadeau débloqué !</strong> {flash.label} est disponible. Présentez votre carte au comptoir.</Notice>}
                {flash.kind === 'PURCHASE' && !flash.rewardCreated && <Notice tone="info"><strong>Nouveau tampon !</strong> Vous en avez {flash.stampCount} sur {flash.threshold}.</Notice>}
                {flash.kind === 'REDEMPTION' && <Notice tone="ok"><strong>Cadeau utilisé.</strong> Merci et à bientôt !</Notice>}
                {flash.kind === 'REVERSAL' && <Notice tone="warn"><strong>Un achat a été annulé</strong> par le commerce. Votre solde est à jour.</Notice>}
              </div>
            )}
            <div className={`rise rounded-[26px] ${flash?.rewardCreated ? 'reward-glow' : ''}`}><LoyaltyCardFace card={d} /></div>
            <p className="-mt-2 flex justify-end"><LiveIndicator /></p>

            <section className="rise rise-2 panel text-center" aria-labelledby="qr-t">
              <h2 id="qr-t" className="flex items-center justify-center gap-2 font-display text-lg font-bold"><QrCode aria-hidden className="h-[18px] w-[18px] text-brand" />Présentez ce QR au comptoir</h2>
              {d.qrToken && <div className="mt-4"><PersonalQr token={d.qrToken} /><QrZoom token={d.qrToken} merchantName={d.merchant.name} backupCode={d.backupCode} /></div>}
              <p className="mt-4 text-sm text-muted">Si la caméra ne lit pas le QR, donnez ce code de secours :</p>
              <p className="mx-auto mt-2 inline-block select-all rounded-xl bg-paper px-4 py-2.5 font-mono text-2xl font-bold tracking-[.14em]" aria-label={`Code de secours ${d.backupCode?.split('').join(' ')}`}>{d.backupCode && formatBackup(d.backupCode)}</p>
              <p className="mt-3 text-xs text-muted">Ce QR identifie votre carte mais ne prouve ni votre identité ni un achat. Ne le partagez pas inutilement.</p>
            </section>
          </div>

          <div className="cardcol space-y-5">
            <section className="panel" aria-labelledby="cad-t">
              <h2 id="cad-t" className="flex items-center gap-2 font-display text-lg font-bold"><Gift aria-hidden className="h-[18px] w-[18px] text-brand" />Cadeaux</h2>
              <p className="mt-1 text-sm text-muted">{d.rewardLabel} · conservés, cumulables, sans expiration.</p>
              {rewards.length === 0 && <p className="mt-3 text-sm text-muted">Aucun cadeau pour l’instant. Il vous manque {d.threshold - d.stampCount} achat{d.threshold - d.stampCount > 1 ? 's' : ''} pour le prochain.</p>}
              <ul className="mt-3 space-y-2">
                {rewards.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-paper px-4 py-3 text-sm">
                    <span className="font-semibold">{d.rewardLabel}</span>
                    {r.status === 'AVAILABLE' ? <Badge tone="ok" dot>Disponible</Badge> : <span className="text-muted">Utilisé {r.redeemedAt ? `le ${fmtDate(r.redeemedAt, tz)}` : ''}</span>}
                  </li>
                ))}
              </ul>
            </section>

            <section className="panel" aria-labelledby="his-t">
              <h2 id="his-t" className="flex items-center gap-2 font-display text-lg font-bold"><History aria-hidden className="h-[18px] w-[18px] text-brand" />Historique</h2>
              {d.history.length === 0 && <EmptyState title="Aucune opération">Votre carte démarre à zéro. Les achats validés apparaîtront ici.</EmptyState>}
              <ul className="mt-2 divide-y divide-line">
                {d.history.map((h) => {
                  const k = LABEL[h.type];
                  return (
                    <li key={h.id} className="flex items-center gap-3 py-3 text-sm">
                      <span aria-hidden className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${k.cls}`}>{k.icon}</span>
                      <span className="min-w-0 flex-1"><strong className="block">{k.t}</strong><span className="text-muted">{fmtDate(h.at, tz)}</span></span>
                      <span className="tnum text-muted">{h.stampsAfter}/{d.threshold}</span>
                    </li>
                  );
                })}
              </ul>
            </section>

            <div className="grid gap-2">
              <button className="btn btn-ghost" onClick={() => setHelp((v) => !v)} aria-expanded={help}><Smartphone aria-hidden className="h-4 w-4" />Garder ma carte sur mon téléphone</button>
              {help && <InstallHelp />}
              <Link className="btn btn-ghost" href="/aide">Aide</Link>
              <button className="btn btn-quiet" onClick={logout}>Se déconnecter</button>
            </div>
            <ConsentToggle cardId={d.id} initial={!!d.marketingConsent} merchant={d.merchant.name} />
            <details className="text-sm text-muted"><summary className="flex min-h-[44px] cursor-pointer items-center">Conditions du programme</summary><p className="whitespace-pre-line pb-2">{d.merchant.termsText}</p></details>
          </div>
        </div>
      </div>
    </PublicShell>
  );
}
