'use client';
import { Printer } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, api, fmtDate } from '@/lib/api';
import { PRINT_STATUS, PrintBadge, PrintOrder } from '@/components/PrintBits';
import { EmptyState, Loading, Notice, PageHeader, Skeleton } from '@/components/ui';

export default function Impressions() {
  const [f, setF] = useState({ status: '', country: '' });
  const [rows, setRows] = useState<PrintOrder[] | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const resend = async (id: string) => { setMsg(null); try { const r = await api<{ sent: boolean; simulated?: boolean }>(`/v1/admin/print/orders/${id}/resend-notification`, { method: 'POST' }); setMsg(r.sent ? { ok: true, t: 'Notification envoyée (acceptée par le serveur d’envoi).' } : { ok: false, t: r.simulated ? 'Aucun SMTP configuré : rien n’a été envoyé.' : 'Envoi non confirmé : réessayez.' }); load(); } catch (e) { setMsg({ ok: false, t: e instanceof ApiError ? e.message : 'Erreur' }); } };
  const load = useCallback(() => { const p = new URLSearchParams(Object.entries(f).filter(([, v]) => v)); api<PrintOrder[]>(`/v1/admin/print/orders?${p}`).then(setRows).catch(() => setRows([])); }, [f]);
  useEffect(() => { load(); }, [load]);
  return (
    <div>
      <PageHeader title="Impressions Art Vision" subtitle="Demandes de devis des commerces : devis (devise du commerce, livraison), BAT versionnés, production et expédition." />
      {rows && rows.some((o) => !o.notifiedAt) && <Notice tone="warn" live={false} className="mb-4"><strong>{rows.filter((o) => !o.notifiedAt).length} demande(s) sans notification confirmée.</strong> Vérifiez le destinataire dans <Link className="underline" href="/admin/parametres#print.notifyEmail">les paramètres</Link>, puis utilisez « Renvoyer ».</Notice>}
      {msg && <Notice tone={msg.ok ? 'ok' : 'danger'} className="mb-4">{msg.t}</Notice>}
      <div className="panel mb-4 grid gap-3 !p-4 sm:grid-cols-2">
        <select className="field" aria-label="État" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="">Tous les états</option>{Object.entries(PRINT_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
        <select className="field" aria-label="Pays de livraison" value={f.country} onChange={(e) => setF({ ...f, country: e.target.value })}><option value="">Tous les pays</option><option value="TN">Tunisie</option><option value="FR">France</option><option value="BE">Belgique</option></select>
      </div>
      {!rows ? <Loading><Skeleton className="h-48" /></Loading> : rows.length === 0 ? <EmptyState icon={<Printer className="h-5 w-5" />} title="Aucune demande" /> : (
        <div className="panel-flush"><table className="tbl tbl-stack"><thead><tr><th>Référence</th><th>Commerce</th><th>Produit</th><th>Livraison</th><th>État</th><th>Reçue</th></tr></thead>
          <tbody>{rows.map((o) => <tr key={o.id}>
            <td data-label="Référence"><Link className="font-mono font-semibold text-ink hover:text-brand" href={`/admin/impressions/${o.id}`}>{o.reference}</Link>{!o.notifiedAt && <span className="block text-xs text-warn">Notification en attente <button type="button" className="ms-1 font-bold underline" onClick={() => resend(o.id)}>Renvoyer</button></span>}</td>
            <td data-label="Commerce">{o.merchant?.name}</td><td data-label="Produit">{o.productLabel}{o.format ? ` · ${o.format}` : ''} × {o.quantity}</td>
            <td data-label="Livraison">{o.shippingCountry}</td><td data-label="État"><PrintBadge s={o.status} /></td><td data-label="Reçue" className="text-sm text-muted">{fmtDate(o.createdAt)}</td></tr>)}</tbody></table></div>
      )}
    </div>
  );
}
