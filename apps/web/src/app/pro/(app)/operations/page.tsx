'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api, fmtDate, newKey } from '@/lib/api';
import { useProMe } from '@/lib/proContext';

interface Op { id: string; cardId: string; at: string; type: string; seq: number; stampsBefore: number; stampsAfter: number; client: string | null; actor?: string; reason?: string | null }
const L: Record<string, string> = { PURCHASE: 'Achat', REWARD_REDEMPTION: 'Cadeau utilisé', PURCHASE_REVERSAL: 'Correction' };
const ERR: Record<string, string> = {
  CORRECTION_NON_DERNIERE: 'Une opération plus récente existe sur cette carte : cette correction relève du support documenté.',
  CORRECTION_CADEAU_UTILISE: 'Le cadeau créé par cet achat a été utilisé : correction réservée au support documenté.',
  DEJA_ANNULE: 'Cet achat est déjà annulé.',
};

export default function Operations() {
  const me = useProMe();
  const [ops, setOps] = useState<Op[] | null>(null);
  const [sel, setSel] = useState<Op | null>(null);
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const key = useRef(newKey());
  const load = useCallback(() => api<Op[]>('/v1/manager/operations?limit=100').then(setOps).catch(() => setMsg({ ok: false, t: 'Chargement impossible.' })), []);
  useEffect(() => { load(); }, [load]);

  // L'interface propose la correction sur la derniere operation d'achat de chaque carte ; le serveur reste l'arbitre.
  const latestByCard = new Map<string, number>();
  ops?.forEach((o) => { if (!latestByCard.has(o.cardId) || o.seq > latestByCard.get(o.cardId)!) latestByCard.set(o.cardId, o.seq); });

  async function submit() {
    if (!sel) return;
    setBusy(true); setMsg(null);
    try {
      await api(`/v1/manager/operations/${sel.id}/reverse`, { method: 'POST', body: { reason }, idem: key.current });
      setMsg({ ok: true, t: 'Correction enregistrée : écriture de compensation ajoutée au journal.' });
      setSel(null); setReason(''); key.current = newKey(); load();
    } catch (e) {
      setMsg({ ok: false, t: e instanceof ApiError ? (ERR[e.code] ?? (e.uncertain ? 'Résultat incertain : rechargez la liste avant de recommencer.' : e.message)) : 'Erreur' });
    } finally { setBusy(false); }
  }

  return (
    <section>
      <h2 className="font-display text-3xl">Opérations</h2>
      <p className="mt-1 text-sm text-muted">Seul le dernier achat d’une carte peut être annulé, avec un motif. L’opération initiale reste consultable.</p>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`panel mt-3 font-semibold ${msg.ok ? 'text-ok' : 'text-danger'}`}>{msg.t}</p>}
      {!ops && <div className="mt-3 h-40 animate-pulse rounded-xl2 bg-line/50" aria-busy="true" aria-label="Chargement" />}
      <ul className="mt-3 space-y-2">
        {ops?.map((o) => {
          const candidate = o.type === 'PURCHASE' && latestByCard.get(o.cardId) === o.seq && me.merchant!.status === 'ACTIVE';
          return (
            <li key={o.id} className="panel !p-4 text-sm">
              <div className="flex items-baseline justify-between gap-3">
                <span><strong>{L[o.type]}</strong> · {o.client ?? 'Client'} · {o.stampsBefore}→{o.stampsAfter}<br /><span className="text-muted">{fmtDate(o.at, me.merchant!.timezone)} · {o.actor}{o.reason ? ` · motif : ${o.reason}` : ''}</span></span>
                {candidate && <button className="btn btn-ghost !min-h-[44px] shrink-0 !px-3 text-sm" onClick={() => { setSel(o); setMsg(null); }}>Annuler</button>}
              </div>
            </li>
          );
        })}
      </ul>
      {sel && (
        <div role="dialog" aria-modal="true" aria-labelledby="rv-t" className="fixed inset-0 z-20 grid items-end bg-black/50 sm:place-items-center">
          <div className="w-full rounded-t-3xl bg-card p-5 pb-[calc(1.25rem+var(--safe-bottom))] sm:max-w-md sm:rounded-3xl">
            <h3 id="rv-t" className="font-display text-2xl">Annuler le dernier achat</h3>
            <p className="mt-1 text-sm text-muted">{sel.client ?? 'Client'} · {sel.stampsBefore}→{sel.stampsAfter}. Si cet achat a créé un cadeau encore disponible, il sera retiré.</p>
            <label className="label mt-4" htmlFor="rs">Motif (obligatoire)</label>
            <textarea id="rs" className="field !min-h-[96px] py-3" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
            <div className="mt-4 grid gap-2">
              <button className="btn btn-danger" disabled={busy || reason.trim().length < 3} onClick={submit}>{busy ? 'Envoi…' : 'Confirmer l’annulation'}</button>
              <button className="btn btn-ghost" disabled={busy} onClick={() => setSel(null)}>Fermer</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
