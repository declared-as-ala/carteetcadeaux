'use client';
import Link from 'next/link';
import { use, useCallback, useEffect, useState } from 'react';
import { ApiError, api, fmtDate, setCsrf } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { CardView, LoyaltyCardFace, PersonalQr, formatBackup } from '@/components/LoyaltyCard';
import { InstallHelp } from '@/components/InstallHelp';

interface Detail extends CardView {
  rewards: { id: string; status: string; createdAt: string; redeemedAt: string | null }[];
  merchant: CardView['merchant'] & { timezone: string; termsText: string; slug: string };
  history: { id: string; type: 'PURCHASE' | 'REWARD_REDEMPTION' | 'PURCHASE_REVERSAL'; at: string; stampsAfter: number }[];
}
const LABEL = { PURCHASE: 'Achat validé', REWARD_REDEMPTION: 'Cadeau utilisé', PURCHASE_REVERSAL: 'Achat annulé (correction)' } as const;

export default function CardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { me } = useMe('CLIENT', '/connexion');
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [online, setOnline] = useState(true);
  const [help, setHelp] = useState(false);

  const load = useCallback(() => api<Detail>(`/v1/me/cards/${id}`).then((x) => { setD(x); setErr(null); })
    .catch((e) => setErr(e instanceof ApiError && e.status === 404 ? 'Carte introuvable.' : 'Solde non actualisé : vérifiez votre connexion.')), [id]);

  useEffect(() => { if (me) load(); }, [me, load]);
  // Actualisation quand la carte est ouverte (retour au premier plan + toutes les 15 s) ; jamais de solde invente hors ligne.
  useEffect(() => {
    const up = () => setOnline(true), down = () => setOnline(false), vis = () => { if (document.visibilityState === 'visible') load(); };
    setOnline(navigator.onLine);
    window.addEventListener('online', up); window.addEventListener('offline', down); document.addEventListener('visibilitychange', vis);
    const t = setInterval(() => { if (document.visibilityState === 'visible' && navigator.onLine) load(); }, 15000);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); document.removeEventListener('visibilitychange', vis); clearInterval(t); };
  }, [load]);

  async function logout() { await api('/v1/auth/logout', { method: 'POST' }).catch(() => undefined); setCsrf(null); location.href = '/'; }

  if (err && !d) return <main className="mx-auto max-w-xl px-4 pt-safe"><p role="alert" className="panel mt-8 text-danger">{err}</p><Link className="btn btn-ghost mt-4" href="/mes-cartes">Mes cartes</Link></main>;
  if (!d) return <main className="mx-auto max-w-xl px-4 pt-safe"><div className="mt-8 h-96 animate-pulse rounded-xl2 bg-line/50" aria-busy="true" aria-label="Chargement" /></main>;

  const tz = d.merchant.timezone;
  return (
    <main className="mx-auto max-w-xl px-4 pt-safe pb-safe" style={{ ['--brand' as string]: d.merchant.primaryColor, ['--accent' as string]: d.merchant.accentColor }}>
      <nav className="flex items-center justify-between py-3"><Link href="/mes-cartes" className="min-h-[44px] py-3 text-sm font-semibold underline underline-offset-4">← Mes cartes</Link>
        <button onClick={logout} className="min-h-[44px] px-2 text-sm text-muted underline underline-offset-4">Se déconnecter</button></nav>

      {!online && <p role="status" className="panel mb-3 border-warn/60 text-sm text-warn">Hors connexion : le solde affiché peut ne plus être à jour.</p>}
      {err && online && <p role="status" className="panel mb-3 text-sm text-warn">{err}</p>}
      {d.merchant.status !== 'ACTIVE' && <p role="status" className="panel mb-3 text-sm text-warn">Service {d.merchant.status === 'SUSPENDED' ? 'suspendu' : d.merchant.status === 'CLOSED' ? 'fermé' : 'en préparation'} : votre solde est conservé, aucune validation n’est possible pour le moment.</p>}

      <div className="rise"><LoyaltyCardFace card={d} /></div>

      <section className="rise rise-2 panel mt-4 text-center" aria-labelledby="qr-t">
        <h2 id="qr-t" className="font-display text-xl">Présentez ce QR au comptoir</h2>
        {d.qrToken && <div className="mt-3"><PersonalQr token={d.qrToken} /></div>}
        <p className="mt-3 text-sm text-muted">Si la caméra ne lit pas le QR, donnez ce code de secours :</p>
        <p className="mt-1 select-all font-mono text-2xl font-bold tracking-[.12em]" aria-label={`Code de secours ${d.backupCode?.split('').join(' ')}`}>{d.backupCode && formatBackup(d.backupCode)}</p>
        <p className="mt-3 text-xs text-muted">Ce QR identifie votre carte mais ne prouve ni votre identité ni un achat. Ne le partagez pas inutilement.</p>
      </section>

      <section className="panel mt-4" aria-labelledby="cad-t">
        <h2 id="cad-t" className="font-display text-xl">Cadeaux</h2>
        <p className="mt-1 text-sm text-muted">{d.rewardLabel} · conservés, cumulables, sans expiration.</p>
        {d.rewards.length === 0 && <p className="mt-3 text-sm text-muted">Aucun cadeau pour l’instant. Il vous manque {d.threshold - d.stampCount} achat{d.threshold - d.stampCount > 1 ? 's' : ''} pour le prochain.</p>}
        <ul className="mt-3 space-y-2">
          {d.rewards.filter((r) => r.status !== 'CANCELLED').map((r) => (
            <li key={r.id} className="flex items-center justify-between rounded-xl border border-line bg-white px-4 py-3 text-sm">
              <span className="font-semibold">{d.rewardLabel}</span>
              {r.status === 'AVAILABLE' ? <span className="rounded-full bg-ok/10 px-3 py-1 font-semibold text-ok">Disponible</span>
                : <span className="text-muted">Utilisé {r.redeemedAt ? `le ${fmtDate(r.redeemedAt, tz)}` : ''}</span>}
            </li>
          ))}
        </ul>
      </section>

      <section className="panel mt-4" aria-labelledby="his-t">
        <h2 id="his-t" className="font-display text-xl">Historique</h2>
        {d.history.length === 0 && <p className="mt-2 text-sm text-muted">Aucune opération pour le moment. Votre carte démarre à zéro.</p>}
        <ul className="mt-2 divide-y divide-line">
          {d.history.map((h) => (
            <li key={h.id} className="flex items-baseline justify-between gap-3 py-3 text-sm">
              <span><strong>{LABEL[h.type]}</strong><br /><span className="text-muted">{fmtDate(h.at, tz)}</span></span>
              <span className="text-muted">{h.stampsAfter}/{d.threshold}</span>
            </li>
          ))}
        </ul>
      </section>

      <div className="mt-4 grid gap-3">
        <button className="btn btn-ghost" onClick={() => setHelp((v) => !v)} aria-expanded={help}>Garder ma carte sur mon téléphone</button>
        {help && <InstallHelp />}
        <Link className="btn btn-ghost" href="/aide">Aide</Link>
      </div>
      <details className="mt-6 text-sm text-muted"><summary className="min-h-[44px] cursor-pointer py-3">Conditions du programme</summary><p className="whitespace-pre-line">{d.merchant.termsText}</p></details>
    </main>
  );
}
