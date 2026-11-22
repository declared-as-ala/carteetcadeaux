'use client';
import { ClipboardList } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api, fmtDate, newKey } from '@/lib/api';
import { useRealtime } from '@/lib/realtime';
import { Badge, Dialog, EmptyState, Loading, Notice, PageHeader, Skeleton, Spinner } from '@/components/ui';
import { useProMe } from '@/lib/proContext';

interface Op { id: string; cardId: string; at: string; type: string; seq: number; stampsBefore: number; stampsAfter: number; client: string | null; actor?: string; reason?: string | null }
const L: Record<string, { t: string; tone: 'brand' | 'ok' | 'warn' }> = { PURCHASE: { t: 'Achat', tone: 'brand' }, REWARD_REDEMPTION: { t: 'Cadeau utilisé', tone: 'ok' }, PURCHASE_REVERSAL: { t: 'Correction', tone: 'warn' } };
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
  useRealtime({ 'ops.created': () => { load(); } }, () => { load(); });

  // L'interface propose la correction sur le dernier achat de chaque carte ; le serveur reste l'arbitre.
  const latestByCard = new Map<string, number>();
  ops?.forEach((o) => { if (!latestByCard.has(o.cardId) || o.seq > latestByCard.get(o.cardId)!) latestByCard.set(o.cardId, o.seq); });
  const tz = me.merchant!.timezone;

  async function submit() {
    if (!sel) return;
    setBusy(true); setMsg(null);
    try {
      await api(`/v1/manager/operations/${sel.id}/reverse`, { method: 'POST', body: { reason }, idem: key.current });
      setMsg({ ok: true, t: 'Correction enregistrée : écriture de compensation ajoutée au journal.' });
      setSel(null); setReason(''); key.current = newKey(); load();
    } catch (e) {
      setSel(null);
      setMsg({ ok: false, t: e instanceof ApiError ? (ERR[e.code] ?? (e.uncertain ? 'Résultat incertain : rechargez la liste avant de recommencer.' : e.message)) : 'Erreur' });
    } finally { setBusy(false); }
  }

  return (
    <section>
      <PageHeader title="Opérations" subtitle="Seul le dernier achat d’une carte peut être annulé, avec un motif. L’opération initiale reste consultable." />
      {msg && <Notice tone={msg.ok ? 'ok' : 'danger'} className="mb-4">{msg.t}</Notice>}
      {!ops && <Loading><Skeleton className="h-48" /></Loading>}
      {ops?.length === 0 && <EmptyState icon={<ClipboardList className="h-5 w-5" />} title="Aucune opération">Elles apparaîtront dès le premier achat validé.</EmptyState>}
      {ops && ops.length > 0 && (
        <div className="panel-flush">
          <table className="tbl tbl-stack">
            <thead><tr><th scope="col">Date</th><th scope="col">Type</th><th scope="col">Client</th><th scope="col">Tampons</th><th scope="col">Auteur</th><th scope="col"><span className="sr-only">Action</span></th></tr></thead>
            <tbody>
              {ops.map((o) => {
                const candidate = o.type === 'PURCHASE' && latestByCard.get(o.cardId) === o.seq && me.merchant!.status === 'ACTIVE';
                return (
                  <tr key={o.id}>
                    <td data-label="Date" className="whitespace-nowrap text-muted">{fmtDate(o.at, tz)}</td>
                    <td data-label="Type"><Badge tone={L[o.type].tone}>{L[o.type].t}</Badge></td>
                    <td data-label="Client" className="font-semibold">{o.client ?? 'Client'}</td>
                    <td data-label="Tampons" className="tnum">{o.stampsBefore} → {o.stampsAfter}</td>
                    <td data-label="Auteur" className="min-w-0 break-words text-muted [overflow-wrap:anywhere]">{o.actor}{o.reason ? <span className="block text-xs">Motif : {o.reason}</span> : null}</td>
                    <td className="md:text-right">{candidate && <button className="btn btn-ghost btn-sm" onClick={() => { setSel(o); setMsg(null); }}>Annuler</button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Dialog open={!!sel} onClose={() => !busy && setSel(null)} title="Annuler le dernier achat"
              description={sel ? `${sel.client ?? 'Client'} · ${sel.stampsBefore} → ${sel.stampsAfter}. Si cet achat a créé un cadeau encore disponible, il sera retiré.` : undefined}
              footer={<>
                <button className="btn btn-danger" disabled={busy || reason.trim().length < 3} onClick={submit}>{busy ? <><Spinner />Envoi…</> : 'Confirmer l’annulation'}</button>
                <button className="btn btn-ghost" disabled={busy} onClick={() => setSel(null)}>Fermer</button>
              </>}>
        <label className="label" htmlFor="rs">Motif (obligatoire)</label>
        <textarea id="rs" className="field !min-h-[96px] py-3" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
        <p className="hint">Une écriture de compensation est ajoutée ; rien n’est effacé.</p>
      </Dialog>
    </section>
  );
}
