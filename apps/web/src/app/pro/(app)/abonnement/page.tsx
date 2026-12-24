'use client';
import { Check, CreditCard } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { SUB_STATUS, day, money } from '@/components/kit';
import { Badge, EmptyState, Loading, Notice, PageHeader, Skeleton } from '@/components/ui';
import { PayWhatsApp } from '@/components/WhatsApp';

interface R {
  country?: string; receipts?: { id: string; reference: string; amountCents: number; receivedAmountCents: number | null; currency: string; periodMonths: number; decidedAt: string | null }[];
  subscription: null | { periodMonths?: number; paidPeriods?: number; trialDays: number; trialPending: boolean; dueTodayCents: number; nextDueAt: string | null; timezone: string; status: string; interval: string; priceCents: number; discountCents: number; currency: string; trialEndsAt: string | null; startAt: string | null; endAt: string | null; renewAt: string | null; plan: { name: string; features: string[] } | null };
  invoices: { id: string; number: string; amountCents: number; currency: string; issuedAt: string; dueAt: string; status: string; label: string }[];
}

const per = (s: { periodMonths?: number; interval: string }) => { const n = s.periodMonths ?? (s.interval === 'YEARLY' ? 12 : 1); return n === 1 ? 'mois' : `${n} mois`; };
const when = (d: string, tz: string) => new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeStyle: 'short', timeZone: tz }).format(new Date(d));

export default function Abonnement() {
  const [r, setR] = useState<R | null>(null);
  useEffect(() => { api<R>('/v1/manager/subscription').then(setR).catch(() => setR({ subscription: null, invoices: [] })); }, []);
  if (!r) return <Loading><Skeleton className="h-64" /></Loading>;
  const s = r.subscription;
  return (
    <div className="max-w-4xl">
      <PageHeader title="Abonnement" subtitle="Votre offre, ses échéances et vos factures. Aucun prélèvement automatique : le règlement se fait avec l’équipe Carte & Cadeaux." />
      {!s ? <EmptyState icon={<CreditCard className="h-5 w-5" />} title="Aucun abonnement" action={<Link className="btn btn-primary mt-2" href="/pro/support">Contacter le support</Link>}>Contactez-nous pour démarrer votre abonnement.</EmptyState> : (
        <>
          {s.status === 'PENDING_PAYMENT' && <Notice tone="warn" className="mb-4">Votre abonnement est en attente de paiement. Contactez l’équipe sur WhatsApp pour régulariser (voir ci-dessous) : vos cartes et vos clients sont conservés.</Notice>}
          {s.status === 'TRIAL' && s.trialPending && <Notice tone="info" className="mb-4">Votre essai gratuit de {s.trialDays} jours démarrera à l’ouverture de votre programme (il n’est pas décompté pendant la préparation).</Notice>}
          {s.status === 'TRIAL' && s.trialEndsAt && <Notice tone="info" className="mb-4">Essai gratuit jusqu’au {when(s.trialEndsAt, s.timezone)}. Toutes les fonctionnalités sont disponibles. Pour continuer ensuite, contactez l’équipe sur WhatsApp (voir « Régler ou renouveler mon abonnement » ci-dessous) : aucun prélèvement automatique.</Notice>}
          {s.status === 'EXPIRED' && <Notice tone="warn" className="mb-4">Votre période est expirée. Vos données sont conservées et le support reste accessible : contactez l’équipe sur WhatsApp pour régler et poursuivre (voir ci-dessous).</Notice>}
          <dl className="mb-4 grid gap-3 sm:grid-cols-3">
            <div className="kpi"><dt className="kpi-label">Prix de la formule</dt><dd className="kpi-value ltr-keep">{money(s.priceCents, s.currency)}<span className="text-sm font-semibold text-muted"> / {per(s)}</span></dd></div>
            <div className="kpi"><dt className="kpi-label">Montant dû aujourd’hui</dt><dd className="kpi-value ltr-keep">{money(s.dueTodayCents, s.currency)}</dd>{s.status === 'TRIAL' && <dd className="mt-2 text-xs text-muted">Essai gratuit : aucun montant dû.</dd>}</div>
            <div className="kpi"><dt className="kpi-label">Prochaine échéance</dt><dd className="kpi-value text-lg">{s.nextDueAt ? when(s.nextDueAt, s.timezone) : s.trialPending ? 'À l’ouverture + ' + s.trialDays + ' j' : '—'}</dd></div>
          </dl>
          <section className="panel" aria-labelledby="of">
            <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 id="of" className="text-xl font-bold">{s.plan?.name ?? 'Abonnement Carte & Cadeaux'}</h2>
              <p className="mt-1 text-2xl font-extrabold ltr-keep">{money(s.priceCents, s.currency)} <span className="text-sm font-semibold text-muted">/ {per(s)}</span></p></div>
              <Badge tone={SUB_STATUS[s.status]?.tone}>{SUB_STATUS[s.status]?.label}</Badge></div>
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
              <div><dt className="text-muted">Début</dt><dd className="font-semibold">{day(s.startAt)}</dd></div>
              <div><dt className="text-muted">Fin de période</dt><dd className="font-semibold">{day(s.endAt ?? s.trialEndsAt)}</dd></div>
              <div><dt className="text-muted">Renouvellement</dt><dd className="font-semibold">{day(s.renewAt)}</dd></div>
            </dl>
            {s.plan?.features?.length ? <ul className="mt-4 grid gap-1.5 sm:grid-cols-2">{s.plan.features.map((f) => <li key={f} className="flex gap-2 text-sm"><Check aria-hidden className="mt-0.5 h-4 w-4 text-brand" />{f}</li>)}</ul> : null}
          </section>
          {/* Reglement et renouvellement HORS SITE : contact WhatsApp uniquement ; aucune transaction, aucun justificatif, aucune liste de moyens. */}
          <section id="regler" className="panel mt-5" aria-labelledby="rg">
            <h2 id="rg" className="text-xl font-bold">Régler ou renouveler mon abonnement</h2>
            {s.status === 'TRIAL' && <p className="mt-2 text-sm text-muted">Pendant l’essai gratuit, aucun paiement n’est demandé pour démarrer.</p>}
            <p className="mt-2 text-[15px] text-ink" data-testid="renew-text">Pour régler votre abonnement ou le renouveler, contactez-nous sur WhatsApp. Nous vous indiquerons la marche à suivre selon votre pays. Aucun paiement ne s’effectue sur le site.</p>
            <PayWhatsApp className="mt-3" months={s.periodMonths ?? null} country={r.country ?? null} />
            <p className="hint mt-3">Les instructions vous sont communiquées en privé. Votre service est prolongé après confirmation manuelle de la réception des fonds. <Link href="/tarifs" className="font-semibold underline">Comparer les durées et les tarifs</Link>.</p>
            {r.receipts && r.receipts.length > 0 && <div className="mt-4"><h3 className="font-bold">Reçus de règlement</h3><ul className="mt-1 divide-y divide-line text-sm">{r.receipts.map((x) => <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span><span className="font-mono text-xs text-muted">{x.reference}</span> · <span className="ltr-keep font-semibold">{money(x.receivedAmountCents ?? x.amountCents, x.currency)}</span> · {x.periodMonths} mois</span><a className="btn btn-ghost btn-sm" href={`/api/v1/manager/payment-intents/${x.id}/receipt`} target="_blank" rel="noreferrer">Reçu</a></li>)}</ul></div>}
          </section>
          <section className="panel-flush mt-5" aria-label="Factures"><h2 className="px-5 pt-4 text-lg font-bold">Factures</h2>
            {r.invoices.length === 0 ? <p className="px-5 pb-4 pt-2 text-sm text-muted">Aucune facture pour le moment.</p> : (
              <table className="tbl tbl-stack"><thead><tr><th>N°</th><th>Libellé</th><th>Montant</th><th>Échéance</th><th>Statut</th><th /></tr></thead>
                <tbody>{r.invoices.map((i) => <tr key={i.id}><td data-label="N°" className="font-mono text-sm">{i.number}</td><td data-label="Libellé" className="text-sm">{i.label}</td><td data-label="Montant" className="ltr-keep">{money(i.amountCents, i.currency)}</td><td data-label="Échéance">{day(i.dueAt)}</td>
                  <td data-label="Statut"><Badge tone={i.status === 'PAID' ? 'ok' : i.status === 'VOID' ? 'danger' : 'warn'}>{i.status === 'PAID' ? 'Payée' : i.status === 'VOID' ? 'Annulée' : 'À régler'}</Badge></td>
                  <td className="md:text-end"><a className="btn btn-ghost btn-sm" href={`/api/v1/billing/invoices/${i.id}/print`} target="_blank" rel="noreferrer">Voir / PDF</a></td></tr>)}</tbody></table>)}
          </section>
        </>
      )}
    </div>
  );
}
