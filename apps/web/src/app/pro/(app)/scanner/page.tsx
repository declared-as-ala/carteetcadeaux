'use client';
import { Camera, Gift, Keyboard, ScanLine, Search, Ticket, WifiOff } from 'lucide-react';
import jsQR from 'jsqr';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api, fmtDate, newKey } from '@/lib/api';
import { useRealtime } from '@/lib/realtime';
import { StampDots } from '@/components/LoyaltyCard';
import { Badge, Notice, Spinner } from '@/components/ui';
import { useProMe } from '@/lib/proContext';
import { ClientSearch } from '@/components/ServeClient';

interface CardInfo {
  cardId: string; clientLabel: string; stampCount: number; threshold: number; rewardLabel: string; rewardsAvailable: number;
  rewards: { id: string; createdAt: string }[]; recent: { id: string; type: string; at: string; stampsAfter: number }[];
}
interface OpResult { operationId: string; stampsBefore: number; stampsAfter: number; rewardCreated: boolean; rewardsAvailable: number; replayed?: boolean }
type Phase =
  | { t: 'idle' }
  | { t: 'pending'; what: string }
  | { t: 'done'; msg: string; kind: 'purchase' | 'redeem'; created?: boolean }
  | { t: 'uncertain'; what: 'purchase' | 'redeem'; key: string; target: string; checkFailed?: boolean }
  | { t: 'error'; msg: string };

const ERR: Record<string, string> = {
  CARTE_INCONNUE: 'Carte inconnue. Vérifiez le QR ou le code de secours.',
  AUTRE_COMMERCE: 'Cette carte appartient à un autre commerce : elle ne peut pas être utilisée ici.',
  SESSION_EXPIREE: 'Votre session a expiré. Reconnectez-vous pour continuer.',
  CSRF_INVALIDE: 'Requête refusée par sécurité : rechargez la page puis réessayez. Rien n’a été enregistré.',
  CADEAU_DEJA_UTILISE: 'Ce cadeau a déjà été utilisé.',
  CADEAU_ANNULE: 'Ce cadeau a été annulé.',
  COMMERCE_NON_ACTIF: 'Le service du commerce n’autorise pas cette opération (suspendu, fermé ou en préparation).',
  TROP_DE_DEMANDES: 'Trop d’essais. Patientez quelques minutes avant de réessayer.',
  ACCES_REFUSE: 'Votre accès professionnel n’est plus actif.',
  RESEAU: 'Connexion perdue. Rien n’a été confirmé.',
  CHANGEMENT_MOT_DE_PASSE_REQUIS: 'Remplacez d’abord votre mot de passe temporaire.',
  COUPON_INCONNU: 'Code promotionnel inconnu.', COUPON_INACTIF: 'Ce coupon est suspendu ou archivé.', COUPON_EXPIRE: 'Ce coupon n’est pas valable aujourd’hui.',
  COUPON_EPUISE: 'Ce coupon a atteint son nombre maximal d’utilisations.', COUPON_DEJA_UTILISE: 'Ce client a déjà utilisé ce coupon.', CARTE_REQUISE: 'Ce coupon est limité par client : scannez d’abord sa carte.',
};
/** QR d'inscription du commerce (affiche : URL /c/<slug>) : ce n'est PAS la carte personnelle d'un client. */
const isMerchantQr = (raw: string) => /^https?:\/\/[^/]+\/c\/[a-z0-9-]+\/?$/i.test(raw.trim());
type Detector = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> };
const msg = (e: unknown) => (e instanceof ApiError ? ERR[e.code] ?? e.message : 'Erreur inattendue.');

/** Retour sensoriel apres CONFIRMATION serveur uniquement : son bref + vibration, desactivables (memorises sur l'appareil). */
const FB_KEY = 'cc-scan-feedback';
function readFeedback() { try { return JSON.parse(localStorage.getItem(FB_KEY) ?? 'null') ?? { sound: true, vibrate: true }; } catch { return { sound: true, vibrate: true }; } }
function beep(ok: boolean) {
  try {
    const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!C) return;
    const ac = new C(); const o = ac.createOscillator(); const g = ac.createGain();
    o.frequency.value = ok ? 880 : 220; o.type = 'sine'; g.gain.setValueAtTime(0.0001, ac.currentTime);
    g.gain.exponentialRampToValueAtTime(0.25, ac.currentTime + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + (ok ? 0.18 : 0.35));
    o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + 0.4); o.onended = () => ac.close();
  } catch { /* son indisponible : le retour visuel suffit */ }
}

export default function Scanner() {
  const me = useProMe();
  const writable = me.merchant!.status === 'ACTIVE';
  const [mode, setMode] = useState<'camera' | 'code' | 'search'>('camera');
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
  const ownOps = useRef(new Set<string>()); // operations lancees depuis CET ecran (pour distinguer celles d'un collegue)
  const [liveNote, setLiveNote] = useState<string | null>(null);
  const [fb, setFb] = useState<{ sound: boolean; vibrate: boolean }>({ sound: true, vibrate: true });
  useEffect(() => { setFb(readFeedback()); }, []);
  const saveFb = (v: { sound: boolean; vibrate: boolean }) => { setFb(v); try { localStorage.setItem(FB_KEY, JSON.stringify(v)); } catch { /* rien */ } };
  const signal = (ok: boolean) => { if (fb.sound) beep(ok); if (fb.vibrate) navigator.vibrate?.(ok ? [40, 40, 40] : [200]); };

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
    if (body.qr && isMerchantQr(body.qr)) {
      setCard(null);
      setResolveErr('Ce QR code est l’affiche d’inscription d’un commerce, pas la carte du client. Demandez au client d’ouvrir « Mes cartes » sur son téléphone et de présenter son QR personnel.');
      return;
    }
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
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      // Mise au point continue quand l'appareil le permet (Android).
      const track = s.getVideoTracks()[0];
      const caps = (track.getCapabilities?.() ?? {}) as { focusMode?: string[] };
      if (caps.focusMode?.includes('continuous')) track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => undefined);
      stream.current = s;
      const v = video.current!; v.srcObject = s; await v.play(); setCam('on');
      const canvas = document.createElement('canvas'); const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      const BD = (window as unknown as { BarcodeDetector?: { new (o: { formats: string[] }): Detector; getSupportedFormats?: () => Promise<string[]> } }).BarcodeDetector;
      let detector: Detector | null = null;
      if (BD) { try { const f = await BD.getSupportedFormats?.(); if (!f || f.includes('qr_code')) detector = new BD({ formats: ['qr_code'] }); } catch { detector = null; } }
      let last = 0, busyFrame = false, n = 0;
      let hit = false; // une seule lecture : la detection est suspendue des le premier QR lu
      const found = (data: string) => { if (hit) return; hit = true; stopCam(); resolve({ qr: data }); };
      const tick = (ts: number) => {
        raf.current = requestAnimationFrame(tick);
        if (busyFrame || ts - last < (detector ? 90 : 140) || v.readyState < 2) return; last = ts;
        if (detector) {
          busyFrame = true;
          detector.detect(v).then((codes) => { if (codes[0]?.rawValue) found(codes[0].rawValue); }).catch(() => { detector = null; }).finally(() => { busyFrame = false; });
          return;
        }
        // Repli jsQR : image reduite a 720 px de large (lecture 3 a 5 fois plus rapide sur mobile), inversion une image sur deux.
        const scale = Math.min(1, 720 / (v.videoWidth || 720));
        canvas.width = Math.round(v.videoWidth * scale); canvas.height = Math.round(v.videoHeight * scale);
        ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const r = jsQR(img.data, img.width, img.height, { inversionAttempts: (n++ % 2) ? 'attemptBoth' : 'dontInvert' });
        if (r?.data) found(r.data);
      };
      raf.current = requestAnimationFrame(tick);
    } catch (e) {
      const name = (e as DOMException)?.name;
      setCam(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'unavailable'); setMode('code');
    }
  }, [resolve, stopCam]);

  useEffect(() => () => stopCam(), [stopCam]);

  // Temps reel : un collegue (ou un autre appareil) a modifie la carte affichee -> relecture REST de l'etat autoritaire.
  useRealtime({
    'ops.created': (e) => {
      if (!card || e.cardId !== card.cardId) return;
      api<CardInfo>(`/v1/pro/cards/${card.cardId}`).then(setCard).catch(() => undefined);
      if (!ownOps.current.has(e.operationId)) {
        setConfirmed(false);
        setLiveNote(e.kind === 'REDEMPTION' ? 'Un cadeau vient d’être utilisé sur cette carte (autre appareil). La liste est à jour.' : e.kind === 'REVERSAL' ? 'Un achat vient d’être annulé sur cette carte.' : e.rewardCreated ? 'Un achat vient d’être validé par un collègue : un cadeau est disponible.' : 'Un achat vient d’être validé sur cette carte par un collègue. Vérifiez avant d’en ajouter un autre.');
      }
    },
    'merchant.status_changed': () => { location.reload(); },
  });

  async function purchase() {
    if (!card) return;
    const key = purchaseKey.current;
    setPhase({ t: 'pending', what: 'Ajout de l’achat…' });
    try {
      const r = await api<OpResult>(`/v1/pro/cards/${card.cardId}/purchases`, { method: 'POST', idem: key, headers: { 'X-Source': mode === 'code' ? 'backup' : 'camera' } });
      onSuccess(r, 'purchase');
    } catch (e) {
      if (e instanceof ApiError && e.uncertain) await checkStatus('purchase', key, card.cardId);
      else { setPhase({ t: 'error', msg: msg(e) }); signal(false); }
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
      else { setPhase({ t: 'error', msg: msg(e) }); signal(false); }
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
    ownOps.current.add(r.operationId); setLiveNote(null);
    if (what === 'purchase') {
      purchaseKey.current = newKey(); setConfirmed(false);
      setPhase({ t: 'done', kind: 'purchase', created: r.rewardCreated, msg: r.rewardCreated ? `${card!.threshold === 10 ? 'Dixième' : `${card!.threshold}e`} achat validé : cadeau créé, compteur remis à 0.` : `Achat enregistré : ${r.stampsAfter} sur ${card!.threshold}.` });
    } else {
      if (rewardId) delete redeemKeys.current[rewardId];
      setPickReward(null);
      setPhase({ t: 'done', kind: 'redeem', msg: 'Cadeau utilisé. Aucun tampon n’est ajouté.' });
    }
    signal(true);
    // Etat affiche = etat confirme par le serveur.
    await api<CardInfo>(`/v1/pro/cards/${card!.cardId}`).then(setCard).catch(() => undefined);
  }

  function reset() { setCard(null); setPhase({ t: 'idle' }); setResolveErr(null); setCode(''); if (mode === 'camera') startCam(); }
  const tz = me.merchant!.timezone;

  return (
    <div className="mx-auto max-w-2xl">
      {!online && (
        <Notice tone="danger" className="mb-3"><WifiOff aria-hidden className="mr-1 inline h-4 w-4" /><strong>Hors connexion.</strong> Aucune validation n’est possible ; rien n’est enregistré tant que le serveur n’a pas confirmé.</Notice>
      )}

      {!card && (
        <section aria-labelledby="scan-t" className="rise">
          <h1 id="scan-t" className="sr-only">Scanner une carte</h1>
          <div role="tablist" aria-label="Mode de recherche" className="mb-4 grid grid-cols-3 rounded-2xl bg-[#efe9db] p-1">
            {(['camera', 'code', 'search'] as const).map((m) => (
              <button key={m} role="tab" aria-selected={mode === m}
                      className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl text-[15px] font-semibold transition-colors ${mode === m ? 'bg-card text-ink shadow-sm' : 'text-muted hover:text-ink'}`}
                      onClick={() => { setMode(m); if (m === 'camera') startCam(); else stopCam(); }}>
                {m === 'camera' ? <Camera aria-hidden className="h-[18px] w-[18px]" /> : m === 'code' ? <Keyboard aria-hidden className="h-[18px] w-[18px]" /> : <Search aria-hidden className="h-[18px] w-[18px]" />}
                {m === 'camera' ? 'Caméra' : m === 'code' ? 'Code de secours' : 'Rechercher un client'}
              </button>
            ))}
          </div>

          {mode === 'camera' && (
            <div>
              <div className="relative aspect-[4/5] w-full overflow-hidden rounded-3xl bg-navy shadow-lift ring-1 ring-black/5 sm:aspect-video">
                <video ref={video} playsInline muted className="h-full w-full object-cover" aria-label="Aperçu de la caméra" />
                {cam === 'on' && (
                  <div aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center">
                    <div className="relative aspect-square w-[68%] max-w-[300px] rounded-3xl shadow-[0_0_0_999px_rgba(7,63,49,.55)]">
                      {['left-0 top-0 border-l-4 border-t-4 rounded-tl-3xl', 'right-0 top-0 border-r-4 border-t-4 rounded-tr-3xl', 'left-0 bottom-0 border-l-4 border-b-4 rounded-bl-3xl', 'right-0 bottom-0 border-r-4 border-b-4 rounded-br-3xl'].map((c) => <span key={c} className={`absolute h-9 w-9 border-accent ${c}`} />)}
                    </div>
                  </div>
                )}
                {cam !== 'on' && (
                  <div className="absolute inset-0 grid place-items-center p-6 text-center text-white">
                    {cam === 'starting' ? <p className="flex items-center gap-2"><Spinner />Ouverture de la caméra…</p> : (
                      <div>
                        <span aria-hidden className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-white/10"><ScanLine className="h-7 w-7 text-accent" /></span>
                        <p className="mt-4 font-display text-2xl font-bold">Scanner le QR du client</p>
                        <p className="mx-auto mt-2 max-w-xs text-sm text-white/75">Le navigateur va demander l’autorisation d’utiliser la caméra. Elle ne sert qu’à lire le QR code.</p>
                        <button className="btn btn-primary btn-lg mt-5" onClick={startCam}>Activer la caméra</button>
                      </div>
                    )}
                  </div>
                )}
              </div>
              <p className="mt-3 text-center text-sm text-muted">Un scan seul n’ajoute aucun tampon : vous confirmerez l’achat à l’étape suivante.</p>
            </div>
          )}
          {cam === 'denied' && <Notice tone="warn" className="mt-3">Caméra refusée. Autorisez-la dans les réglages du navigateur, ou saisissez le code de secours affiché sur la carte du client.</Notice>}
          {cam === 'unavailable' && <Notice tone="warn" className="mt-3">Caméra indisponible (ou connexion non sécurisée). Saisissez le code de secours du client.</Notice>}

          {mode === 'search' && <div className="panel"><ClientSearch /></div>}
          {mode === 'code' && (
            <form className="panel space-y-3" onSubmit={(e) => { e.preventDefault(); resolve({ code }); }}>
              <label className="label" htmlFor="bk">Code de secours du client</label>
              <input id="bk" className="field !min-h-[60px] text-center font-mono text-2xl font-semibold uppercase tracking-[.15em]" autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false}
                     value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXXX XXXXX" />
              <button className="btn btn-primary btn-lg w-full" disabled={code.replace(/\W/g, '').length < 6 || !online}>Rechercher la carte</button>
              <p className="hint">Le client lit ce code sur sa carte numérique. La recherche se limite à votre commerce.</p>
            </form>
          )}
          {resolveErr && <Notice tone="danger" className="mt-3">{resolveErr}{resolveErr.startsWith('Votre session a expiré') && <> <a className="font-bold underline" href="/pro/connexion">Se reconnecter</a></>}</Notice>}
          <CouponPanel writable={writable} online={online} />
          <fieldset className="mt-4 flex flex-wrap gap-4 text-sm text-muted"><legend className="sr-only">Retour après validation</legend>
            <label className="flex min-h-[44px] items-center gap-2"><input type="checkbox" className="h-5 w-5 accent-[var(--brand)]" checked={fb.sound} onChange={(e) => saveFb({ ...fb, sound: e.target.checked })} />Son de confirmation</label>
            <label className="flex min-h-[44px] items-center gap-2"><input type="checkbox" className="h-5 w-5 accent-[var(--brand)]" checked={fb.vibrate} onChange={(e) => saveFb({ ...fb, vibrate: e.target.checked })} />Vibration</label>
          </fieldset>
        </section>
      )}

      {card && (
        <section className="rise space-y-3" aria-labelledby="client-t">
          <div className="overflow-hidden rounded-[22px] border border-line bg-paper shadow-card">
            <div className="flex items-start justify-between gap-3 px-5 pt-5">
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-[.06em] text-brand">Carte trouvée · {me.merchant!.name}</p>
                <h2 id="client-t" className="mt-1 truncate text-[1.75rem] font-bold leading-tight text-brand">{card.clientLabel}</h2>
              </div>
              <p className="tnum shrink-0 text-right text-[1.75rem] font-bold leading-none text-ink" aria-label={`${card.stampCount} tampons sur ${card.threshold}`}>{card.stampCount}<span className="block text-xs font-bold uppercase tracking-[.06em] text-muted">sur {card.threshold} visites</span></p>
            </div>
            <div className="px-5 pb-5 pt-4">
              <StampDots count={card.stampCount} threshold={card.threshold} size="sm" color={me.merchant!.primaryColor} />
              <p className={`mt-4 flex items-center gap-2 rounded-xl px-3 py-2.5 text-[15px] font-semibold ${card.rewardsAvailable > 0 ? 'bg-accent-soft text-accent-text' : 'bg-white text-muted ring-1 ring-inset ring-line'}`}>
                <Gift aria-hidden className="h-[18px] w-[18px]" />
                <span><strong className="tnum">{card.rewardsAvailable}</strong> cadeau{card.rewardsAvailable > 1 ? 'x' : ''} disponible{card.rewardsAvailable > 1 ? 's' : ''}</span>
              </p>
            </div>
          </div>

          {liveNote && <Notice tone="warn" className="feed-in">{liveNote}</Notice>}
          {phase.t === 'done' && (
            <div role="status" className="panel rise text-center" style={{ ['--stamp-color' as string]: me.merchant!.primaryColor }}>
              {/* Le tampon souriant signe la visite (charte p. 2) ; il « se pose » une fois, sans rebond inutile. */}
              <span aria-hidden className="stamp-mark stamp-pop mx-auto h-20 w-20" />
              <p className="mt-3 text-xl font-bold text-brand">{phase.msg}</p>
              <div className="mt-4 grid gap-2">
                <button className="btn btn-primary btn-lg" onClick={reset}>Scanner la carte suivante</button>
                <button className="btn btn-ghost" onClick={() => setPhase({ t: 'idle' })}>Ajouter un autre achat sur cette carte</button>
              </div>
            </div>
          )}
          {phase.t === 'error' && <Notice tone="danger">{phase.msg}</Notice>}
          {phase.t === 'uncertain' && (
            <Notice tone="warn">
              <p className="font-bold">Résultat à vérifier</p>
              <p className="mt-1">{phase.checkFailed ? 'Impossible de joindre le serveur pour vérifier.' : 'Le serveur n’a pas confirmé cette opération.'} Ne créez pas une nouvelle validation avant vérification.</p>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <button className="btn btn-dark" onClick={() => checkStatus(phase.what, phase.key, phase.target)}>Vérifier le résultat</button>
                {!phase.checkFailed && <button className="btn btn-ghost" onClick={() => (phase.what === 'purchase' ? purchase() : redeem(phase.target))}>Renvoyer (même opération, sans doublon)</button>}
              </div>
            </Notice>
          )}
          {phase.t === 'pending' && <p role="status" className="flex items-center justify-center gap-2 py-1 text-sm font-medium text-muted"><Spinner />{phase.what} Ne touchez plus au bouton.</p>}

          {phase.t !== 'done' && (
            <div className="panel space-y-3" aria-labelledby="add-t">
              <h3 id="add-t" className="font-display text-lg font-bold">Ajouter un achat</h3>
              <label className="flex min-h-[52px] cursor-pointer items-start gap-3 rounded-xl border border-line bg-paper px-3.5 py-3 text-[15px] has-[:checked]:border-brand has-[:checked]:bg-brand-soft">
                <input type="checkbox" className="mt-0.5 h-6 w-6 shrink-0 accent-[var(--brand)]" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} disabled={busy || !writable} />
                <span>Je confirme avoir constaté un <strong>achat éligible réellement payé</strong>.</span>
              </label>
              <button className="btn btn-primary btn-lg w-full text-lg" disabled={!confirmed || busy || !online || !writable || phase.t === 'uncertain'} onClick={purchase}>
                {busy ? <><Spinner />Envoi en cours…</> : 'Ajouter un achat'}
              </button>
            </div>
          )}

          <div className="panel">
            <h3 className="font-display text-lg font-bold">Utiliser un cadeau</h3>
            {card.rewards.length === 0 && <p className="mt-2 text-sm text-muted">Aucun cadeau disponible sur cette carte.</p>}
            <ul className="mt-2 space-y-2">
              {card.rewards.map((r, i) => (
                <li key={r.id} className="rounded-xl border border-line bg-paper p-3">
                  <p className="font-semibold">{card.rewardLabel} <span className="text-sm font-normal text-muted">#{i + 1} · gagné le {fmtDate(r.createdAt, tz)}</span></p>
                  {pickReward === r.id ? (
                    <div className="mt-3 grid gap-2">
                      <p className="text-sm">Confirmer l’utilisation de ce cadeau ? Cette action est définitive.</p>
                      <button className="btn btn-accent btn-lg" disabled={busy || !online || !writable} onClick={() => redeem(r.id)}>{busy ? <><Spinner />Envoi…</> : 'Utiliser ce cadeau'}</button>
                      <button className="btn btn-ghost" disabled={busy} onClick={() => setPickReward(null)}>Annuler</button>
                    </div>
                  ) : <button className="btn btn-ghost mt-2 w-full" disabled={busy || !writable} onClick={() => setPickReward(r.id)}>Sélectionner ce cadeau</button>}
                </li>
              ))}
            </ul>
          </div>

          {card.recent.length > 0 && (
            <div className="panel"><h3 className="font-display text-lg font-bold">Dernières opérations</h3>
              <ul className="mt-2 divide-y divide-line text-sm">{card.recent.map((o) => <li key={o.id} className="flex items-center justify-between gap-3 py-2.5"><span className="flex items-center gap-2">{o.type === 'PURCHASE' ? <Badge tone="brand">Achat</Badge> : o.type === 'REWARD_REDEMPTION' ? <Badge tone="ok">Cadeau utilisé</Badge> : <Badge tone="warn">Correction</Badge>}</span><span className="text-muted">{fmtDate(o.at, tz)}</span></li>)}</ul></div>
          )}
          <CouponPanel writable={writable} online={online} cardId={card.cardId} />
          {phase.t !== 'done' && <button className="btn btn-ghost w-full" onClick={reset} disabled={busy}>Scanner une autre carte</button>}
        </section>
      )}
    </div>
  );
}

/** Utilisation d'un coupon promotionnel (independant des tampons) : cle d'idempotence par intention, resultat confirme par le serveur. */
function CouponPanel({ writable, online, cardId }: { writable: boolean; online: boolean; cardId?: string }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ ok: boolean; t: string } | null>(null);
  const key = useRef(newKey());
  async function redeem(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setRes(null);
    try {
      const r = await api<{ coupon: { name: string }; remaining: number | null; replayed?: boolean }>('/v1/pro/coupons/redeem', { method: 'POST', idem: key.current, body: { code, ...(cardId ? { cardId } : {}) } });
      setRes({ ok: true, t: `Coupon « ${r.coupon.name} » validé${r.remaining !== null ? ` (reste ${r.remaining})` : ''}.` }); setCode(''); key.current = newKey();
    } catch (x) { setRes({ ok: false, t: msg(x) }); if (!(x instanceof ApiError && x.uncertain)) key.current = newKey(); } finally { setBusy(false); }
  }
  return (
    <details className="panel mt-4">
      <summary className="flex min-h-[44px] cursor-pointer items-center gap-2 font-display text-lg font-bold"><Ticket aria-hidden className="h-5 w-5 text-accent" />Utiliser un coupon{cardId ? ' pour ce client' : ''}</summary>
      <form className="mt-3 flex flex-col gap-2 sm:flex-row" onSubmit={redeem}>
        <label className="sr-only" htmlFor="cpn">Code du coupon</label>
        <input id="cpn" className="field font-mono uppercase" required minLength={3} maxLength={24} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="CODE" autoComplete="off" />
        <button className="btn btn-accent shrink-0" disabled={busy || !writable || !online || code.length < 3}>{busy ? <Spinner /> : null}Valider le coupon</button>
      </form>
      {res && <Notice tone={res.ok ? 'ok' : 'danger'} className="mt-3">{res.t}</Notice>}
    </details>
  );
}
