'use client';
import { fmtDate } from '@/lib/api';
import { money } from './kit';
import { Badge } from './ui';

export const PRINT_STATUS: Record<string, { label: string; tone: 'neutral' | 'cyan' | 'ok' | 'warn' | 'danger' | 'brand' }> = {
  RECEIVED: { label: 'Demande reçue', tone: 'neutral' }, QUOTED: { label: 'Devis envoyé', tone: 'cyan' }, QUOTE_ACCEPTED: { label: 'Devis accepté', tone: 'brand' },
  PROOF_PENDING: { label: 'BAT à valider', tone: 'warn' }, PROOF_APPROVED: { label: 'BAT validé', tone: 'ok' }, IN_PRODUCTION: { label: 'En production', tone: 'brand' },
  SHIPPED: { label: 'Expédiée', tone: 'cyan' }, DELIVERED: { label: 'Livrée', tone: 'ok' }, REFUSED: { label: 'Refusée', tone: 'danger' }, CANCELLED: { label: 'Annulée', tone: 'danger' },
};
export const STEPS = ['RECEIVED', 'QUOTED', 'QUOTE_ACCEPTED', 'PROOF_PENDING', 'PROOF_APPROVED', 'IN_PRODUCTION', 'SHIPPED', 'DELIVERED'];
export interface PrintOrder {
  id: string; reference: string; product: string; productLabel: string; format: string | null; quantity: number; options: string[]; shippingCountry: string;
  contact: Record<string, string>; notes: string | null; status: string; trackingRef: string | null; notifiedAt: string | null; createdAt: string; updatedAt: string;
  quote: { amountCents: number; shippingCents: number; currency: string; note: string | null; quotedAt: string; decidedAt: string | null } | null;
  proofs: { id: string; version: number; filename: string; size: number; note: string | null; decision: string | null; comment: string | null; decidedAt: string | null; createdAt: string }[];
  events: { id: string; kind: string; message: string | null; fromSupport: boolean; createdAt: string }[];
  merchant?: { id: string; name: string; country: string };
}
export const PrintBadge = ({ s }: { s: string }) => <Badge tone={PRINT_STATUS[s]?.tone ?? 'neutral'} dot>{PRINT_STATUS[s]?.label ?? s}</Badge>;

/** Recapitulatif commun (gerant et Super Admin). */
export function PrintSummary({ o }: { o: PrintOrder }) {
  const idx = STEPS.indexOf(o.status);
  return (
    <div className="space-y-4">
      <ol className="flex flex-wrap gap-1.5" aria-label="Suivi">
        {STEPS.map((st, i) => <li key={st} className={`rounded-full px-2.5 py-1 text-xs font-bold ${i <= idx ? 'bg-brand text-white' : 'bg-paper text-muted ring-1 ring-inset ring-line'}`}>{PRINT_STATUS[st].label}</li>)}
      </ol>
      <dl className="grid gap-3 text-sm sm:grid-cols-3">
        <div><dt className="text-muted">Produit</dt><dd className="font-semibold">{o.productLabel}{o.format ? ` · ${o.format}` : ''}</dd></div>
        <div><dt className="text-muted">Quantité</dt><dd className="font-semibold">{o.quantity}</dd></div>
        <div><dt className="text-muted">Livraison</dt><dd className="font-semibold">{o.shippingCountry}</dd></div>
        {o.options.length > 0 && <div className="sm:col-span-3"><dt className="text-muted">Options</dt><dd>{o.options.join(', ')}</dd></div>}
        {o.notes && <div className="sm:col-span-3"><dt className="text-muted">Consigne</dt><dd className="whitespace-pre-line">{o.notes}</dd></div>}
        <div className="sm:col-span-3"><dt className="text-muted">Contact de livraison</dt><dd>{[o.contact.name, o.contact.phone, o.contact.email, o.contact.address, o.contact.postalCode, o.contact.city].filter(Boolean).join(' · ')}</dd></div>
        {o.trackingRef && <div><dt className="text-muted">Suivi d’expédition</dt><dd className="font-semibold">{o.trackingRef}</dd></div>}
      </dl>
      {o.quote && (
        <div className="rounded-2xl bg-paper p-4">
          <p className="font-bold text-ink">Devis du {fmtDate(o.quote.quotedAt)}</p>
          <p className="mt-1 text-sm">Impression : <strong className="ltr-keep">{money(o.quote.amountCents, o.quote.currency)}</strong> · Livraison : <strong className="ltr-keep">{money(o.quote.shippingCents, o.quote.currency)}</strong> · Total : <strong className="ltr-keep">{money(o.quote.amountCents + o.quote.shippingCents, o.quote.currency)}</strong></p>
          {o.quote.note && <p className="mt-1 whitespace-pre-line text-sm text-muted">{o.quote.note}</p>}
          <p className="mt-1 text-xs text-muted">Facturé séparément de l’abonnement.</p>
        </div>
      )}
    </div>
  );
}

export function PrintHistory({ o }: { o: PrintOrder }) {
  return (
    <ul className="divide-y divide-line text-sm">
      {o.events.map((e) => <li key={e.id} className="py-2"><span className="text-xs text-muted">{fmtDate(e.createdAt)} · {e.fromSupport ? 'Art Vision' : 'Commerce'}</span><p className="text-ink">{e.message ?? e.kind}</p></li>)}
    </ul>
  );
}
