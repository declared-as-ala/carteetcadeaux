'use client';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { day, money, toMinor } from '@/components/kit';
import { Badge, EmptyState, Loading, Notice, PageHeader, Skeleton, Spinner } from '@/components/ui';

interface Promo { id: string; code: string; name: string; active: boolean; validFrom: string | null; validTo: string | null; percentOff: number | null; amountOffCents: number | null; currency: 'EUR' | 'TND' | null; months: number; planIds: string[]; maxUses: number | null; perMerchantLimit: number; usedCount: number }
interface Plan { id: string; name: string; currency: 'EUR' | 'TND'; interval: string }

/** Codes promotionnels des NOUVEAUX abonnements : jamais appliques a une impression ni a une carte de fidelite. Crees inactifs. */
export default function CodesPromo() {
  const [rows, setRows] = useState<Promo[] | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ code: '', name: '', kind: 'percent', value: '10', currency: 'EUR', months: '3', planIds: [] as string[], validFrom: '', validTo: '', maxUses: '', perMerchantLimit: '1' });
  const load = useCallback(() => { api<Promo[]>('/v1/admin/promo-codes').then(setRows).catch(() => setRows([])); api<Plan[]>('/v1/admin/plans').then(setPlans).catch(() => undefined); }, []);
  useEffect(() => { load(); }, [load]);

  async function create(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null);
    try {
      await api('/v1/admin/promo-codes', { method: 'POST', body: {
        code: f.code, name: f.name, months: Number(f.months), planIds: f.planIds, perMerchantLimit: Number(f.perMerchantLimit),
        ...(f.kind === 'percent' ? { percentOff: Number(f.value) } : { amountOffCents: toMinor(f.value, f.currency), currency: f.currency }),
        ...(f.validFrom ? { validFrom: new Date(`${f.validFrom}T00:00:00Z`).toISOString() } : {}), ...(f.validTo ? { validTo: new Date(`${f.validTo}T23:59:59Z`).toISOString() } : {}),
        ...(f.maxUses ? { maxUses: Number(f.maxUses) } : {}),
      } });
      setMsg({ ok: true, t: 'Code créé, INACTIF : activez-le explicitement quand vous êtes prêt.' }); setF({ ...f, code: '', name: '' }); load();
    } catch (x) { setMsg({ ok: false, t: x instanceof ApiError ? x.message : 'Erreur' }); } finally { setBusy(false); }
  }
  const toggle = (p: Promo) => api(`/v1/admin/promo-codes/${p.id}`, { method: 'PATCH', body: { active: !p.active } }).then(load).catch((x) => setMsg({ ok: false, t: x instanceof ApiError ? x.message : 'Erreur' }));
  const eur = plans.filter((p) => p.currency === f.currency);
  return (
    <div className="max-w-5xl">
      <PageHeader title="Codes promotionnels" subtitle="Remises sur les nouveaux abonnements. L’essai gratuit et le règlement manuel sont conservés ; un aperçu ou un abandon ne consomme jamais un code." />
      {msg && <Notice tone={msg.ok ? 'ok' : 'danger'} className="mb-4">{msg.t}</Notice>}
      <form onSubmit={create} className="panel mb-6 grid gap-3 sm:grid-cols-3" aria-labelledby="np">
        <h2 id="np" className="text-lg font-bold sm:col-span-3">Nouveau code</h2>
        <div><label className="label" htmlFor="pc">Code</label><input id="pc" className="field font-mono uppercase" required minLength={3} maxLength={24} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} /></div>
        <div className="sm:col-span-2"><label className="label" htmlFor="pn">Nom interne</label><input id="pn" className="field" required maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
        <div><label className="label" htmlFor="pk">Type de remise</label><select id="pk" className="field" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="percent">Pourcentage</option><option value="amount">Montant fixe</option></select></div>
        <div><label className="label" htmlFor="pv">{f.kind === 'percent' ? 'Pourcentage (1 à 100)' : 'Montant par mois'}</label><input id="pv" className="field" required inputMode="decimal" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /></div>
        {f.kind === 'amount' && <div><label className="label" htmlFor="pcu">Devise</label><select id="pcu" className="field" value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value, planIds: [] })}><option value="EUR">EUR (€)</option><option value="TND">TND (DT)</option></select></div>}
        <div><label className="label" htmlFor="pm">Durée (mensualités après l’essai)</label><input id="pm" type="number" min={1} max={36} className="field" value={f.months} onChange={(e) => setF({ ...f, months: e.target.value })} /></div>
        <div><label className="label" htmlFor="pf">Valable du</label><input id="pf" type="date" className="field" value={f.validFrom} onChange={(e) => setF({ ...f, validFrom: e.target.value })} /></div>
        <div><label className="label" htmlFor="pt">Jusqu’au (inclus)</label><input id="pt" type="date" className="field" value={f.validTo} onChange={(e) => setF({ ...f, validTo: e.target.value })} /></div>
        <div><label className="label" htmlFor="pu">Utilisations maximum (global)</label><input id="pu" type="number" min={1} className="field" placeholder="Illimité" value={f.maxUses} onChange={(e) => setF({ ...f, maxUses: e.target.value })} /></div>
        <div><label className="label" htmlFor="pl">Utilisations par commerce</label><input id="pl" type="number" min={1} max={10} className="field" value={f.perMerchantLimit} onChange={(e) => setF({ ...f, perMerchantLimit: e.target.value })} /></div>
        <fieldset className="sm:col-span-3"><legend className="label">Offres éligibles (aucune coche = toutes{f.kind === 'amount' ? ` les offres en ${f.currency}` : ''})</legend>
          <div className="flex flex-wrap gap-3">{(f.kind === 'amount' ? eur : plans).map((p) => <label key={p.id} className="flex min-h-[44px] items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5 accent-[var(--brand)]" checked={f.planIds.includes(p.id)} onChange={(e) => setF({ ...f, planIds: e.target.checked ? [...f.planIds, p.id] : f.planIds.filter((x) => x !== p.id) })} />{p.name} ({p.currency})</label>)}</div></fieldset>
        <div className="sm:col-span-3"><button className="btn btn-primary" disabled={busy}>{busy ? <Spinner /> : null}Créer le code (inactif)</button></div>
      </form>
      {!rows ? <Loading><Skeleton className="h-40" /></Loading> : rows.length === 0 ? <EmptyState title="Aucun code">Aucun code promotionnel n’a été créé.</EmptyState> : (
        <div className="panel-flush"><table className="tbl tbl-stack"><thead><tr><th>Code</th><th>Remise</th><th>Durée</th><th>Validité</th><th>Utilisations</th><th>État</th></tr></thead>
          <tbody>{rows.map((p) => <tr key={p.id}>
            <td data-label="Code" className="font-semibold"><span className="font-mono">{p.code}</span><span className="block text-xs font-normal text-muted">{p.name}</span></td>
            <td data-label="Remise" className="ltr-keep">{p.percentOff != null ? `${p.percentOff} %` : money(p.amountOffCents!, p.currency!)}</td>
            <td data-label="Durée">{p.months} mois</td>
            <td data-label="Validité" className="text-sm">{p.validFrom || p.validTo ? `${day(p.validFrom)} → ${day(p.validTo)}` : 'Sans limite'}</td>
            <td data-label="Utilisations" className="tnum">{p.usedCount}{p.maxUses ? ` / ${p.maxUses}` : ''}</td>
            <td data-label="État"><button className="btn btn-ghost btn-sm" onClick={() => toggle(p)}>{p.active ? <Badge tone="ok" dot>Actif — désactiver</Badge> : <Badge tone="neutral">Inactif — activer</Badge>}</button></td></tr>)}</tbody></table></div>
      )}
    </div>
  );
}
