'use client';
import { Check, CreditCard } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { SUB_STATUS, day, money } from '@/components/kit';
import { Badge, EmptyState, Loading, Notice, PageHeader, Skeleton } from '@/components/ui';

interface R {
  subscription: null | { status: string; interval: string; priceCents: number; discountCents: number; currency: string; trialEndsAt: string | null; startAt: string | null; endAt: string | null; renewAt: string | null; plan: { name: string; features: string[] } | null };
  invoices: { id: string; number: string; amountCents: number; currency: string; issuedAt: string; dueAt: string; status: string; label: string }[];
}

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
          {s.status === 'PENDING_PAYMENT' && <Notice tone="warn" className="mb-4">Votre abonnement est en attente de paiement. Contactez-nous pour régulariser : vos cartes et vos clients sont conservés.</Notice>}
          {s.status === 'TRIAL' && s.trialEndsAt && <Notice tone="info" className="mb-4">Période d’essai jusqu’au {day(s.trialEndsAt)}. Toutes les fonctionnalités sont disponibles.</Notice>}
          <section className="panel" aria-labelledby="of">
            <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 id="of" className="text-xl font-bold">{s.plan?.name ?? 'Abonnement Carte & Cadeaux'}</h2>
              <p className="mt-1 text-2xl font-extrabold ltr-keep">{money(Math.max(0, s.priceCents - s.discountCents), s.currency)} <span className="text-sm font-semibold text-muted">/ {s.interval === 'YEARLY' ? 'an' : 'mois'}</span></p></div>
              <Badge tone={SUB_STATUS[s.status]?.tone}>{SUB_STATUS[s.status]?.label}</Badge></div>
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
              <div><dt className="text-muted">Début</dt><dd className="font-semibold">{day(s.startAt)}</dd></div>
              <div><dt className="text-muted">Fin de période</dt><dd className="font-semibold">{day(s.endAt ?? s.trialEndsAt)}</dd></div>
              <div><dt className="text-muted">Renouvellement</dt><dd className="font-semibold">{day(s.renewAt)}</dd></div>
            </dl>
            {s.plan?.features?.length ? <ul className="mt-4 grid gap-1.5 sm:grid-cols-2">{s.plan.features.map((f) => <li key={f} className="flex gap-2 text-sm"><Check aria-hidden className="mt-0.5 h-4 w-4 text-brand" />{f}</li>)}</ul> : null}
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
