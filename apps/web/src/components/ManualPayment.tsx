'use client';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { fromMinor, money, toMinor, today, day } from '@/components/kit';
import { Notice, Spinner } from '@/components/ui';

interface Due { subscriptionId: string; merchant: string; country: string; plan: string | null; status: string; amountCents: number; currency: 'EUR' | 'TND'; periodMonths: number; periodStart: string | null; periodEnd: string | null; periodNo: number; endAt: string | null; trialEndsAt: string | null; paidPeriods: number }
const METHODS: [string, string][] = [['D17', 'D17'], ['TRANSFER', 'Virement bancaire'], ['BANK_DEPOSIT', 'Versement bancaire'], ['MONEY_ORDER', 'Mandat postal'], ['PAYPAL', 'PayPal'], ['CASH', 'Espèces'], ['CHEQUE', 'Chèque'], ['OTHER', 'Autre']];

/**
 * Enregistrement MANUEL d'un reglement effectivement recu hors site (apres verification des fonds). L'echeance affichee est celle qui est validee :
 * un double clic ou une seconde personne ne peut pas prolonger deux fois. Aucun justificatif n'est requis sur le site.
 */
export function ManualPayment({ subscriptionId, onDone }: { subscriptionId: string; onDone?: () => void }) {
  const [d, setD] = useState<Due | null>(null);
  const [f, setF] = useState({ amount: '', method: 'TRANSFER', paidAt: today(), reference: '' });
  const [override, setOverride] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string; code?: string } | null>(null);
  const load = useCallback(() => api<Due>(`/v1/admin/subscriptions/${subscriptionId}/due`).then((x) => { setD(x); setF((v) => ({ ...v, amount: fromMinor(x.amountCents, x.currency) })); }).catch(() => setD(null)), [subscriptionId]);
  useEffect(() => { setMsg(null); setOverride(false); load(); }, [load]);
  if (!d) return <p className="flex items-center gap-2 text-muted"><Spinner />Chargement…</p>;
  async function submit(e: React.FormEvent) {
    e.preventDefault(); if (busy || !d) return;
    if (!confirm(`Confirmer la RÉCEPTION EFFECTIVE de ${money(toMinor(f.amount, d.currency), d.currency)} pour ${d.merchant} (${d.periodMonths} mois) ? Le service sera prolongé.`)) return;
    setBusy(true); setMsg(null);
    try {
      await api(`/v1/admin/subscriptions/${d.subscriptionId}/payments`, { method: 'POST', body: { amountCents: toMinor(f.amount, d.currency), method: f.method, paidAt: f.paidAt, reference: f.reference || null, expectedPeriodNo: d.periodNo, ...(override ? { override: true } : {}) } });
      setMsg({ ok: true, t: 'Règlement enregistré : échéance validée, service prolongé.' }); onDone?.(); await load();
    } catch (x) { setMsg({ ok: false, t: x instanceof ApiError ? x.message : 'Erreur', code: x instanceof ApiError ? x.code : undefined }); if (x instanceof ApiError && x.code === 'ECHEANCE_DEJA_REGLEE') await load(); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="grid gap-3" data-testid="manual-payment">
      {msg && <Notice tone={msg.ok ? 'ok' : 'danger'}>{msg.t}{msg.code === 'PAIEMENT_EXCEDENTAIRE' && <label className="mt-2 flex items-center gap-2 text-sm font-semibold"><input type="checkbox" className="h-5 w-5 accent-[var(--brand)]" checked={override} onChange={(e) => setOverride(e.target.checked)} />Accepter l’excédent et le signaler</label>}</Notice>}
      <dl className="grid gap-2 rounded-2xl bg-paper p-3 text-sm sm:grid-cols-2">
        <div><dt className="text-muted">Commerce</dt><dd className="font-semibold">{d.merchant} · {d.country}</dd></div>
        <div><dt className="text-muted">Formule du contrat</dt><dd className="font-semibold">{d.plan ?? '—'} · {d.periodMonths} mois</dd></div>
        <div><dt className="text-muted">Échéance à valider</dt><dd className="font-semibold" data-testid="due-period">n° {d.periodNo}{d.periodStart ? ` · ${day(d.periodStart)} → ${day(d.periodEnd)}` : ' · après l’essai'}</dd></div>
        <div><dt className="text-muted">Montant attendu</dt><dd className="ltr-keep font-semibold" data-testid="due-amount">{money(d.amountCents, d.currency)}</dd></div>
      </dl>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className="label" htmlFor="mp-a">Montant reçu ({d.currency === 'TND' ? 'DT' : '€'})</label><input id="mp-a" inputMode="decimal" className="field" required value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></div>
        <div><label className="label" htmlFor="mp-d">Date de réception</label><input id="mp-d" type="date" max={today()} className="field" required value={f.paidAt} onChange={(e) => setF({ ...f, paidAt: e.target.value })} /></div>
        <div><label className="label" htmlFor="mp-m">Moyen</label><select id="mp-m" className="field" value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{METHODS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        <div><label className="label" htmlFor="mp-r">Référence (facultative)</label><input id="mp-r" className="field" maxLength={80} value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></div>
      </div>
      <button className="btn btn-primary" disabled={busy}>{busy ? <Spinner /> : null}Confirmer la réception des fonds</button>
      <p className="hint">N’enregistrez qu’un règlement dont les fonds sont réellement reçus. Ouvrir WhatsApp ne crée aucun règlement.</p>
    </form>
  );
}
