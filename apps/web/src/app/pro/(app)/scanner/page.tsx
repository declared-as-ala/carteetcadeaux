'use client';
import jsQR from 'jsqr';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api, fmtDate, newKey } from '@/lib/api';
import { StampDots } from '@/components/LoyaltyCard';
import { useProMe } from '@/lib/proContext';

interface CardInfo {
  cardId: string; clientLabel: string; stampCount: number; threshold: number; rewardLabel: string; rewardsAvailable: number;
  rewards: { id: string; createdAt: string }[]; recent: { id: string; type: string; at: string; stampsAfter: number }[];
}
interface OpResult { operationId: string; stampsBefore: number; stampsAfter: number; rewardCreated: boolean; rewardsAvailable: number; replayed?: boolean }
type Phase =
  | { t: 'idle' }
  | { t: 'pending'; what: string }
  | { t: 'done'; msg: string; tone: 'ok' | 'info' }
  | { t: 'uncertain'; what: 'purchase' | 'redeem'; key: string; target: string; checkFailed?: boolean }
  | { t: 'error'; msg: string };

const ERR: Record<string, string> = {
  CARTE_INCONNUE: 'Carte inconnue. Vérifiez le QR ou le code de secours.',
  AUTRE_COMMERCE: 'Cette carte appartient à un autre commerce : elle ne peut pas être utilisée ici.',
  SESSION_EXPIREE: 'Votre session a expiré. Reconnectez-vous.',
  CADEAU_DEJA_UTILISE: 'Ce cadeau a déjà été utilisé.',
  CADEAU_ANNULE: 'Ce cadeau a été annulé.',
  COMMERCE_NON_ACTIF: 'Le service du commerce n’autorise pas cette opération (suspendu, fermé ou en préparation).',
  TROP_DE_DEMANDES: 'Trop d’essais. Patientez quelques minutes avant de réessayer.',
  ACCES_REFUSE: 'Votre accès professionnel n’est plus actif.',
  RESEAU: 'Connexion perdue. Rien n’a été confirmé.',
};
const msg = (e: unknown) => (e instanceof ApiError ? ERR[e.code] ?? e.message : 'Erreur inattendue.');

export default function Scanner() {
  const me = useProMe();
  const writable = me.merchant!.status === 'ACTIVE';
  const [mode, setMode] = useState<'camera' | 'code'>('camera');
  const [cam, setCam] = useState<'off' | 'starting' | 'on' | 'denied' | 'unavailable'>('off');
  const [code, setCode] = useState('');
  const [card, setCard] = useState<CardInfo | null>(null);
  const [phase, setPhase] = useState<Phase>({ t: 'idle' });
  const [resolveErr, setResolveErr] = useState<string | null>(null);
  const [online, setOnline] = useState(true);
  const [confirmed, setConfirmed] = useState(false);
  const [pickReward, setPickReward] = useState<string | null>(null);
  // Une cle par INTENTION : reutilisee a chaque renvoi, renouvelee seulement apres un resultat confirme.
  const purchaseKey = useRef(newKey());
  const redeemKeys = useRef<Record<string, string>>({});
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const raf = useRef<number>(0);
  const busy = phase.t === 'pending';

  useEffect(() => {
    setOnline(navigator.onLine);
    const up = () => setOnline(true), down = () => setOnline(false);
    window.addEventListener('online', up); window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, []);

  const stopCam = useCallback(() => {
    cancelAnimationFrame(raf.current);
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null; setCam('off');
  }, []);

  const resolve = useCallback(async (body: { qr?: string; code?: string }) => {
    setResolveErr(null); setPhase({ t: 'idle' }); setConfirmed(false); setPickReward(null);
    try {
      const c = await api<CardInfo>('/v1/pro/cards/resolve', { method: 'POST', body });
      setCard(c); purchaseKey.current = newKey(); redeemKeys.current = {};
      navigator.vibrate?.(30);
    } catch (e) { setCard(null); setResolveErr(msg(e)); }
  }, []);

  const startCam = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext) { setCam('unavailable'); setMode('code'); return; }
    setCam('starting');
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
      stream.current = s;
      const v = video.current!; v.srcObject = s; await v.play(); setCam('on');
      const canvas = document.createElement('canvas'); const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      let last = 0;
      const tick = (ts: number) => {
        raf.current = requestAnimationFrame(tick);
        if (ts - last < 120 || v.readyState < 2) return; last = ts;
        canvas.width = v.videoWidth; canvas.height = v.videoHeight; ctx.drawImage(v, 0, 0);
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const r = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
        if (r?.data) { stopCam(); resolve({ qr: r.data }); }
      };
      raf.current = requestAnimationFrame(tick);
    } catch (e) {
      const name = (e as DOMException)?.name;
      setCam(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'unavailable'); setMode('code');
    }
  }, [resolve, stopCam]);

  useEffect(() => () => stopCam(), [stopCam]);

  async function purchase() {
    if (!card) return;
    const key = purchaseKey.current;
    setPhase({ t: 'pending', what: 'Ajout de l’achat…' });
    try {
      const r = await api<OpResult>(`/v1/pro/cards/${card.cardId}/purchases`, { method: 'POST', idem: key });
      onSuccess(r, 'purchase');
    } catch (e) {
      if (e instanceof ApiError && e.uncertain) await checkStatus('purchase', key, card.cardId);
      else setPhase({ t: 'error', msg: msg(e) });
    }
  }
  async function redeem(rewardId: string) {
    if (!card) return;
    const key = (redeemKeys.current[rewardId] ??= newKey());
    setPhase({ t: 'pending', what: 'Utilisation du cadeau…' });
    try {
      const r = await api<OpResult>(`/v1/pro/rewards/${rewardId}/redeem`, { method: 'POST', idem: key });
      onSuccess(r, 'redeem', rewardId);
    } catch (e) {
      if (e instanceof ApiError && e.uncertain) await checkStatus('redeem', key, rewardId);
      else setPhase({ t: 'error', msg: msg(e) });
    }
  }
  /** Reponse incertaine : on interroge le statut de LA MEME cle avant de proposer de recommencer. */
  async function checkStatus(what: 'purchase' | 'redeem', key: string, target: string) {
    setPhase({ t: 'pending', what: 'Vérification du résultat…' });
    try {
      const s = await api<{ status: 'CONFIRMED' | 'UNKNOWN'; result?: OpResult }>(`/v1/pro/actions/${key}`);
      if (s.status === 'CONFIRMED' && s.result) onSuccess(s.result, what, what === 'redeem' ? target : undefined);
      else setPhase({ t: 'uncertain', what, key, target });
    } catch { setPhase({ t: 'uncertain', what, key, target, checkFailed: true }); }
  }
  async function onSuccess(r: OpResult, what: 'purchase' | 'redeem', rewardId?: string) {
    if (what === 'purchase') {
      purchaseKey.current = newKey(); setConfirmed(false);
      setPhase({ t: 'done', tone: 'ok', msg: r.rewardCreated ? `Dixième achat validé : cadeau créé, compteur remis à 0.` : `Achat enregistré : ${r.stampsAfter} sur ${card!.threshold}.` });
    } else {
      if (rewardId) delete redeemKeys.current[rewardId];
      setPickReward(null);
      setPhase({ t: 'done', tone: 'ok', msg: 'Cadeau utilisé. Aucun tampon n’est ajouté.' });
    }
    navigator.vibrate?.([40, 40, 40]);
    // Etat affiche = etat confirme par le serveur.
    await api<CardInfo>(`/v1/pro/cards/${card!.cardId}`).then(setCard).catch(() => undefined);
  }

  function reset() { setCard(null); setPhase({ t: 'idle' }); setResolveErr(null); setCode(''); if (mode === 'camera') startCam(); }

  return (
    <div className="pb-6">
      {!online && <p role="alert" className="panel mb-3 border-danger/60 text-sm font-semibold text-danger">Hors connexion : aucune validation n’est possible. Rien n’est enregistré tant que le serveur n’a pas confirmé.</p>}

      {!card && (
        <section aria-labelledby="scan-t">
          <h2 id="scan-t" className="sr-only">Scanner une carte</h2>
          <div role="tablist" aria-label="Mode de recherche" className="mb-3 grid grid-cols-2 gap-2">
            {(['camera', 'code'] as const).map((m) => (
              <button key={m} role="tab" aria-selected={mode === m} className={`btn ${mode === m ? 'btn-primary' : 'btn-ghost'}`}
                      onClick={() => { setMode(m); if (m === 'camera') startCam(); else stopCam(); }}>{m === 'camera' ? 'Caméra' : 'Code de secours'}</button>
            ))}
          </div>

          {mode === 'camera' && (
            <div>
              <div className="relative aspect-[3/4] w-full overflow-hidden rounded-xl2 bg-ink sm:aspect-video">
                <video ref={video} playsInline muted className="h-full w-full object-cover" aria-label="Aperçu de la caméra" />
                {cam === 'on' && <div aria-hidden className="pointer-events-none absolute inset-[18%] rounded-3xl border-2 border-white/80 shadow-[0_0_0_999px_rgba(0,0,0,.35)]" />}
                {cam !== 'on' && (
                  <div className="absolute inset-0 grid place-items-center p-6 text-center text-paper">
                    {cam === 'starting' ? <p>Ouverture de la caméra…</p> : (
                      <div>
                        <p className="font-display text-2xl">Scanner le QR du client</p>
                        <p className="mt-2 text-sm text-paper/80">Le navigateur va demander l’autorisation d’utiliser la caméra. Elle ne sert qu’à lire le QR code.</p>
                        <button className="btn btn-accent mt-5" onClick={startCam}>Activer la caméra</button>
                      </div>
                    )}
                  </div>
                )}
              </div>
              <p className="mt-2 text-sm text-muted">Un scan seul n’ajoute aucun tampon : vous confirmerez l’achat à l’étape suivante.</p>
            </div>
          )}
          {cam === 'denied' && <p role="alert" className="panel mt-3 text-sm text-warn">Caméra refusée. Autorisez-la dans les réglages du navigateur, ou saisissez le code de secours affiché sur la carte du client.</p>}
          {cam === 'unavailable' && <p role="alert" className="panel mt-3 text-sm text-warn">Caméra indisponible (ou connexion non sécurisée). Saisissez le code de secours du client.</p>}

          {mode === 'code' && (
            <form className="panel space-y-3" onSubmit={(e) => { e.preventDefault(); resolve({ code }); }}>
              <label className="label" htmlFor="bk">Code de secours du client</label>
              <input id="bk" className="field text-center font-mono text-2xl uppercase tracking-[.15em]" autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false}
                     value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXXX XXXXX" />
              <button className="btn btn-primary w-full" disabled={code.replace(/\W/g, '').length < 6 || !online}>Rechercher la carte</button>
            </form>
          )}
          {resolveErr && <p role="alert" className="panel mt-3 border-danger/50 font-semibold text-danger">{resolveErr}</p>}
        </section>
      )}

      {card && (
        <section className="rise space-y-4" aria-labelledby="client-t">
          <div className="panel">
            <p className="eyebrow">Carte trouvée · {me.merchant!.name}</p>
            <h2 id="client-t" className="mt-1 font-display text-3xl">{card.clientLabel}</h2>
            <p className="mt-3 font-display text-5xl leading-none">{card.stampCount}<span className="text-2xl text-muted"> sur {card.threshold}</span></p>
            <div className="mt-4 rounded-2xl bg-brand p-4 text-brand-ink"><StampDots count={card.stampCount} threshold={card.threshold} size="sm" /></div>
            <p className="mt-3 text-lg"><strong>{card.rewardsAvailable}</strong> cadeau{card.rewardsAvailable > 1 ? 'x' : ''} disponible{card.rewardsAvailable > 1 ? 's' : ''}</p>
          </div>

          <div className="panel" aria-live="polite">
            <h3 className="font-display text-xl">Ajouter un achat</h3>
            <label className="mt-3 flex min-h-[48px] items-start gap-3 text-[15px]">
              <input type="checkbox" className="mt-1 h-6 w-6 shrink-0 accent-[var(--brand)]" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} disabled={busy || !writable} />
              <span>Je confirme avoir constaté un <strong>achat éligible réellement payé</strong>.</span>
            </label>
            <button className="btn btn-primary mt-3 w-full text-lg" disabled={!confirmed || busy || !online || !writable || phase.t === 'uncertain'} onClick={purchase}>
              {busy ? 'Envoi en cours…' : 'Ajouter un achat'}
            </button>

            {phase.t === 'pending' && <p role="status" className="mt-3 text-sm text-muted">{phase.what} Ne touchez plus au bouton.</p>}
            {phase.t === 'done' && <p role="status" className="mt-3 rounded-xl bg-ok/10 p-3 font-semibold text-ok">✓ {phase.msg}</p>}
            {phase.t === 'error' && <p role="alert" className="mt-3 rounded-xl bg-danger/10 p-3 font-semibold text-danger">{phase.msg}</p>}
            {phase.t === 'uncertain' && (
              <div role="alert" className="mt-3 rounded-xl border border-warn/60 bg-warn/10 p-3 text-sm">
                <p className="font-bold text-warn">Résultat à vérifier</p>
                <p className="mt-1">{phase.checkFailed ? 'Impossible de joindre le serveur pour vérifier.' : 'Le serveur n’a pas confirmé cette opération.'} Ne créez pas une nouvelle validation avant vérification.</p>
                <div className="mt-3 grid gap-2">
                  <button className="btn btn-ghost" onClick={() => checkStatus(phase.what, phase.key, phase.target)}>Vérifier le résultat</button>
                  {!phase.checkFailed && <button className="btn btn-ghost" onClick={() => (phase.what === 'purchase' ? purchase() : redeem(phase.target))}>Renvoyer (même opération, sans doublon)</button>}
                </div>
              </div>
            )}
          </div>

          <div className="panel">
            <h3 className="font-display text-xl">Utiliser un cadeau</h3>
            {card.rewards.length === 0 && <p className="mt-2 text-sm text-muted">Aucun cadeau disponible sur cette carte.</p>}
            <ul className="mt-2 space-y-2">
              {card.rewards.map((r, i) => (
                <li key={r.id} className="rounded-xl border border-line bg-white p-3">
                  <div className="flex items-center justify-between gap-2"><span className="font-semibold">{card.rewardLabel} <span className="text-sm font-normal text-muted">#{i + 1} · gagné le {fmtDate(r.createdAt, me.merchant!.timezone)}</span></span></div>
                  {pickReward === r.id ? (
                    <div className="mt-3 grid gap-2">
                      <p className="text-sm">Confirmer l’utilisation de ce cadeau ? Cette action est définitive.</p>
                      <button className="btn btn-accent" disabled={busy || !online || !writable} onClick={() => redeem(r.id)}>{busy ? 'Envoi…' : 'Utiliser ce cadeau'}</button>
                      <button className="btn btn-ghost" disabled={busy} onClick={() => setPickReward(null)}>Annuler</button>
                    </div>
                  ) : <button className="btn btn-ghost mt-2 w-full" disabled={busy || !writable} onClick={() => setPickReward(r.id)}>Sélectionner ce cadeau</button>}
                </li>
              ))}
            </ul>
          </div>

          {card.recent.length > 0 && (
            <div className="panel"><h3 className="font-display text-xl">Dernières opérations</h3>
              <ul className="mt-2 divide-y divide-line text-sm">{card.recent.map((o) => <li key={o.id} className="flex justify-between py-2"><span>{o.type === 'PURCHASE' ? 'Achat' : o.type === 'REWARD_REDEMPTION' ? 'Cadeau utilisé' : 'Correction'}</span><span className="text-muted">{fmtDate(o.at, me.merchant!.timezone)}</span></li>)}</ul></div>
          )}
          <button className="btn btn-ghost w-full" onClick={reset} disabled={busy}>Scanner une autre carte</button>
        </section>
      )}
    </div>
  );
}
