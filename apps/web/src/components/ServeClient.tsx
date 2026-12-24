'use client';
import { Gift, Search } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api, fmtDate, newKey } from '@/lib/api';
import { StampDots } from '@/components/LoyaltyCard';
import { Badge, Dialog, Notice, Spinner } from '@/components/ui';
import { useProMe } from '@/lib/proContext';

interface CardInfo { cardId: string; clientLabel: string; stampCount: number; threshold: number; rewardLabel: string; rewardsAvailable: number; rewards: { id: string; createdAt: string }[]; recent: { id: string; type: string; at: string; stampsAfter: number }[] }
interface OpResult { stampsAfter: number; rewardCreated: boolean; rewardsAvailable: number; replayed?: boolean }
interface Hit { cardId: string; firstName: string | null; ref: string; status: string; sameName: boolean }
const ERR: Record<string, string> = {
  ACCES_LISTE_NON_AUTORISE: 'Vous n’êtes pas habilité à servir un client depuis la liste : utilisez le scanner ou demandez l’habilitation au gérant.',
  PREUVE_CARTE_REQUISE: 'Code ou QR invalide pour cette carte. Demandez au client de présenter son QR personnel ou son code de secours.',
  CADEAU_DEJA_UTILISE: 'Ce cadeau a déjà été utilisé.',
  COMMERCE_NON_ACTIF: 'Le service du commerce n’autorise pas cette opération (suspendu, fermé ou en préparation).',
  CARTE_INCONNUE: 'Carte introuvable dans votre commerce.',
};

/**
 * Fiche professionnelle d'un client (meme composant depuis Clients et Scanner > Rechercher un client). Ouvrir la fiche ne credite rien :
 * « Valider un achat » demande une confirmation explicite ; la remise du cadeau est une action distincte qui exige le QR ou le code de secours.
 * Jamais de QR personnel, de code, de coordonnees ni des autres cartes du client.
 */
export function ServeClient({ cardId, onClose }: { cardId: string; onClose: () => void }) {
  const me = useProMe();
  const tz = me.merchant!.timezone;
  const [c, setC] = useState<CardInfo | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const purchaseKey = useRef(newKey());
  const rewardKeys = useRef<Record<string, string>>({});
  const load = useCallback(() => api<CardInfo>(`/v1/pro/cards/${cardId}`).then((x) => { setC(x); setErr(null); }).catch((e) => setErr(e instanceof ApiError ? ERR[e.code] ?? e.message : 'Erreur')), [cardId]);
  useEffect(() => { load(); }, [load]);

  async function purchase() {
    if (!c) return;
    setBusy(true); setErr(null);
    try {
      // Meme cle pour une reprise apres coupure : jamais de doublon. Le solde affiche est controle cote serveur.
      const r = await api<OpResult>(`/v1/pro/cards/${c.cardId}/purchases`, { method: 'POST', idem: purchaseKey.current, headers: { 'X-Source': 'list', 'X-Expected-Stamps': String(c.stampCount) } });
      purchaseKey.current = newKey(); setConfirm(false);
      setDone(r.rewardCreated ? `Achat validé : cadeau débloqué pour ${c.clientLabel}.` : `Achat validé. Nouveau solde : ${r.stampsAfter}/${c.threshold}.`);
      await load();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'SOLDE_MODIFIE') { setConfirm(false); setErr('Le solde de cette carte a changé : vérifiez la situation actuelle puis confirmez de nouveau.'); purchaseKey.current = newKey(); await load(); }
      else if (e instanceof ApiError && e.uncertain) setErr('Résultat incertain (connexion). Rouvrez la confirmation : la même opération sera reprise sans doublon.');
      else setErr(e instanceof ApiError ? ERR[e.code] ?? e.message : 'Erreur');
    } finally { setBusy(false); }
  }
  async function redeem(rewardId: string) {
    setBusy(true); setErr(null);
    try {
      const key = (rewardKeys.current[rewardId] ??= newKey());
      await api(`/v1/pro/rewards/${rewardId}/redeem`, { method: 'POST', idem: key, headers: { 'X-Source': 'list' }, body: { code: code.trim() } });
      delete rewardKeys.current[rewardId]; setPick(null); setCode(''); setDone('Cadeau remis. Aucun tampon n’est ajouté.'); await load();
    } catch (e) { setErr(e instanceof ApiError ? ERR[e.code] ?? e.message : 'Erreur'); } finally { setBusy(false); }
  }
  const last = c?.recent.find((o) => o.type === 'PURCHASE');
  const ref = c ? c.cardId.slice(-4).toUpperCase() : '';
  return (
    <Dialog wide open onClose={() => !busy && onClose()} title={c ? `${c.clientLabel} · …${ref}` : 'Fiche client'} description="Vue professionnelle : ouvrir cette fiche ne crédite rien.">
      {!c ? (err ? <Notice tone="danger">{err}</Notice> : <p className="flex items-center gap-2 text-muted"><Spinner />Chargement…</p>) : (
        <div className="grid gap-4">
          {err && <Notice tone="danger">{err}</Notice>}
          {done && <Notice tone="ok">{done}</Notice>}
          <div className="rounded-2xl bg-paper p-4">
            <p className="tnum text-2xl font-extrabold text-brand" aria-label={`${c.stampCount} tampons sur ${c.threshold}`}>{c.stampCount}<span className="text-base font-semibold text-muted"> sur {c.threshold}</span></p>
            <div className="mt-3"><StampDots count={c.stampCount} threshold={c.threshold} size="sm" color={me.merchant!.primaryColor} /></div>
            <p className="mt-3 flex items-center gap-2 text-sm font-semibold"><Gift aria-hidden className="h-4 w-4 text-accent" />{c.rewardsAvailable} cadeau{c.rewardsAvailable > 1 ? 'x' : ''} disponible{c.rewardsAvailable > 1 ? 's' : ''} · {c.rewardLabel}</p>
            <p className="mt-1 text-sm text-muted">Dernier passage : {last ? fmtDate(last.at, tz) : 'aucun achat validé'}</p>
          </div>
          <button className="btn btn-primary btn-lg" disabled={busy || me.merchant!.status !== 'ACTIVE'} onClick={() => { setDone(null); setErr(null); setConfirm(true); }}>Valider un achat</button>
          {me.role === 'MANAGER' && <button className="btn btn-ghost" onClick={() => { try { sessionStorage.setItem('cc-msg-cards', JSON.stringify([c.cardId])); } catch { /* rien */ } location.assign('/pro/marketing'); }}>Envoyer un message</button>}
          {c.rewards.length > 0 && (
            <section aria-labelledby="gf"><h3 id="gf" className="font-display text-lg font-bold">Remettre un cadeau</h3>
              <ul className="mt-2 space-y-2">{c.rewards.map((r, i) => (
                <li key={r.id} className="rounded-xl border border-line p-3"><p className="font-semibold">{c.rewardLabel} <span className="text-sm font-normal text-muted">#{i + 1} · gagné le {fmtDate(r.createdAt, tz)}</span></p>
                  {pick === r.id ? (
                    <form className="mt-2 grid gap-2" onSubmit={(e) => { e.preventDefault(); redeem(r.id); }}>
                      <label className="label" htmlFor={`pc-${r.id}`}>Code de secours du client (ou scannez son QR depuis le scanner)</label>
                      <input id={`pc-${r.id}`} className="field font-mono uppercase" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXXX XXXXX" />
                      <div className="flex gap-2"><button className="btn btn-accent" disabled={busy || code.replace(/\W/g, '').length < 6}>{busy ? <Spinner /> : null}Remettre ce cadeau</button><button type="button" className="btn btn-ghost" onClick={() => { setPick(null); setCode(''); }}>Annuler</button></div>
                    </form>
                  ) : <button className="btn btn-ghost mt-2" disabled={busy} onClick={() => { setDone(null); setPick(r.id); }}>Remettre ce cadeau</button>}
                </li>))}</ul>
              <p className="hint">Pour éviter une remise au mauvais client, le QR personnel ou le code de secours est demandé à ce moment-là.</p>
            </section>
          )}
          {c.recent.length > 0 && (
            <section aria-labelledby="hr"><h3 id="hr" className="font-display text-lg font-bold">Historique récent</h3>
              <ul className="mt-1 divide-y divide-line text-sm">{c.recent.map((o) => <li key={o.id} className="flex items-center justify-between gap-3 py-2"><Badge tone={o.type === 'PURCHASE' ? 'brand' : o.type === 'REWARD_REDEMPTION' ? 'ok' : 'warn'}>{o.type === 'PURCHASE' ? 'Achat' : o.type === 'REWARD_REDEMPTION' ? 'Cadeau remis' : 'Correction'}</Badge><span className="text-muted">{fmtDate(o.at, tz)}</span></li>)}</ul></section>
          )}
          <button className="btn btn-ghost" onClick={onClose}>Retour à la liste</button>
        </div>
      )}
      <Dialog open={confirm && !!c} onClose={() => !busy && setConfirm(false)} title="Confirmer l’achat">
        {c && (<div className="grid gap-3">
          <p data-testid="serve-confirm" className="text-[17px]"><strong>{c.clientLabel} · …{ref} · {c.stampCount}/{c.threshold}.</strong> Confirmer l’achat{c.stampCount + 1 >= c.threshold ? ' et débloquer un cadeau' : ''} ?</p>
          <p className="text-sm text-muted">Un tampon sera ajouté. Assurez-vous d’avoir constaté un achat éligible réellement payé.</p>
          <div className="flex gap-2"><button className="btn btn-primary btn-lg flex-1" disabled={busy} onClick={purchase}>{busy ? <><Spinner />Envoi…</> : 'Confirmer l’achat'}</button><button className="btn btn-ghost" disabled={busy} onClick={() => setConfirm(false)}>Annuler</button></div>
        </div>)}
      </Dialog>
    </Dialog>
  );
}

/** Mode « Rechercher un client » du scanner : prénom ou fin de référence ; homonymes signalés, jamais de choix automatique. */
export function ClientSearch({ initial = '' }: { initial?: string }) {
  const [q, setQ] = useState(initial);
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [ambiguous, setAmbiguous] = useState(false);
  useEffect(() => {
    if (q.trim().length < 2) { setHits(null); return; }
    const h = setTimeout(() => api<{ results: Hit[]; ambiguous: boolean }>(`/v1/pro/customers?q=${encodeURIComponent(q.trim())}`).then((r) => { setHits(r.results); setAmbiguous(r.ambiguous); setErr(null); }).catch((e) => { setHits(null); setErr(e instanceof ApiError ? ERR[e.code] ?? e.message : 'Erreur'); }), 250);
    return () => clearTimeout(h);
  }, [q]);
  return (
    <div>
      <label className="relative block"><span className="sr-only">Rechercher un client</span><Search aria-hidden className="pointer-events-none absolute start-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-gray" />
        <input type="search" className="field !ps-11" placeholder="Prénom ou fin de référence (ex. 4182)" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" /></label>
      {err && <Notice tone="warn" className="mt-3">{err}</Notice>}
      {ambiguous && <Notice tone="info" live={false} className="mt-3">Plusieurs clients correspondent. Demandez au client la fin de la référence visible sur sa carte, ou utilisez le scanner en cas de doute.</Notice>}
      {hits && hits.length === 0 && <p className="mt-3 text-sm text-muted">Aucun client ne correspond.</p>}
      {hits && hits.length > 0 && (
        <ul className="mt-3 divide-y divide-line rounded-2xl bg-white ring-1 ring-inset ring-line">{hits.map((h) => (
          <li key={h.cardId} className="flex items-center justify-between gap-3 p-3">
            <span className="min-w-0"><strong>{h.firstName ?? 'Client'}</strong> <span className="font-mono text-sm text-muted">…{h.ref}</span>{h.sameName && <Badge tone="warn">Homonyme</Badge>}{h.status !== 'ACTIVE' && <Badge tone="neutral">Carte fermée</Badge>}</span>
            <button className="btn btn-primary btn-sm shrink-0" disabled={h.status !== 'ACTIVE'} onClick={() => setOpen(h.cardId)}>Ouvrir la carte</button></li>))}</ul>
      )}
      {open && <ServeClient cardId={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
