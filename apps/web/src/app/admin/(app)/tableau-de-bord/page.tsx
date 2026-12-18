'use client';
import { AlertTriangle, CreditCard, Gift, Stamp, Store, Users } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { useRealtime } from '@/lib/realtime';
import { COUNTRY, LineChart, PeriodPicker, daysAgo, money, today } from '@/components/kit';
import { KpiCard, Loading, Notice, PageHeader, Skeleton } from '@/components/ui';

interface Dash {
  from: string; to: string;
  merchants: { total: number; active: number; preparation: number; suspended: number; closed: number; trial: number; archived: number };
  clients: { unique: number; cards: number }; loyalty: { stamps: number; rewardsEarned: number; rewardsUsed: number };
  period: { newMerchants: number; newCards: number; stamps: number; rewardsEarned: number; rewardsUsed: number };
  revenue: { collected: { currency: string; cents: number; payments: number }[]; mrrEstimated: { currency: string; cents: number }[] };
  subscriptions: { pendingPayment: number; expiringIn30Days: number };
  series: { day: string; merchants: number; cards: number; stamps: number; redeemed: number }[];
  revenueSeries: { day: string; currency: string; cents: number }[];
}

export default function Dashboard() {
  const [p, setP] = useState({ from: daysAgo(29), to: today() });
  const [country, setCountry] = useState('');
  const [merchantId, setMerchantId] = useState('');
  const [merchants, setMerchants] = useState<{ id: string; name: string }[]>([]);
  const [d, setD] = useState<Dash | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => {
    const q = new URLSearchParams({ from: p.from, to: p.to, ...(country ? { country } : {}), ...(merchantId ? { merchantId } : {}) });
    api<Dash>(`/v1/admin/dashboard?${q}`).then((x) => { setD(x); setErr(null); }).catch((e) => setErr(e instanceof ApiError ? e.message : 'Erreur'));
  }, [p, country, merchantId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { api<{ id: string; name: string }[]>('/v1/admin/merchants').then(setMerchants).catch(() => undefined); }, []);
  useRealtime({ 'merchant.created': () => load(), 'merchant.status_changed': () => load(), 'security.alert': () => load() });

  const sum = (cur: { currency: string; cents: number }[]) => cur.length ? cur.map((c) => money(c.cents, c.currency)).join(' · ') : '0';
  return (
    <div>
      <PageHeader title="Tableau de bord" subtitle="Indicateurs calculés sur les données réelles (commerces de démonstration exclus). Les montants sont séparés par devise, sans conversion." />
      <div className="panel mb-5 flex flex-wrap items-end gap-3 !p-4">
        <PeriodPicker from={p.from} to={p.to} onChange={setP} />
        <label className="text-xs font-bold text-muted">Pays<select className="field !min-h-[40px] !py-1" value={country} onChange={(e) => setCountry(e.target.value)}><option value="">Tous</option>{Object.entries(COUNTRY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="min-w-[12rem] text-xs font-bold text-muted">Commerce<select className="field !min-h-[40px] !py-1" value={merchantId} onChange={(e) => setMerchantId(e.target.value)}><option value="">Tous</option>{merchants.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
      </div>
      {err && <Notice tone="danger" className="mb-4">{err}</Notice>}
      {!d ? <Loading><Skeleton className="h-96" /></Loading> : (
        <>
          <h2 className="mb-2 text-sm font-extrabold uppercase tracking-[.08em] text-muted">Commerces</h2>
          <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <KpiCard label="Total" value={d.merchants.total} icon={<Store className="h-4 w-4" />} />
            <KpiCard label="Actifs" value={d.merchants.active} tone="ok" />
            <KpiCard label="En essai" value={d.merchants.trial} tone="cyan" />
            <KpiCard label="Suspendus" value={d.merchants.suspended} tone="warn" />
            <KpiCard label="En préparation" value={d.merchants.preparation} />
            <KpiCard label="Nouveaux (période)" value={d.period.newMerchants} tone="cyan" />
          </dl>
          <h2 className="mb-2 mt-6 text-sm font-extrabold uppercase tracking-[.08em] text-muted">Fidélité</h2>
          <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <KpiCard label="Clients uniques" value={d.clients.unique} icon={<Users className="h-4 w-4" />} />
            <KpiCard label="Cartes" value={d.clients.cards} hint={`${d.period.newCards} nouvelles sur la période`} />
            <KpiCard label="Tampons distribués" value={d.loyalty.stamps} icon={<Stamp className="h-4 w-4" />} hint={`${d.period.stamps} sur la période`} />
            <KpiCard label="Cadeaux gagnés" value={d.loyalty.rewardsEarned} icon={<Gift className="h-4 w-4" />} tone="cyan" hint={`${d.period.rewardsEarned} sur la période`} />
            <KpiCard label="Cadeaux utilisés" value={d.loyalty.rewardsUsed} tone="ok" hint={`${d.period.rewardsUsed} sur la période`} />
            <KpiCard label="Nouveaux clients" value={d.period.newCards} hint="Cartes créées sur la période" />
          </dl>
          <h2 className="mb-2 mt-6 text-sm font-extrabold uppercase tracking-[.08em] text-muted">Revenus et abonnements</h2>
          <dl className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
            <KpiCard label="Encaissé (période)" value={<span className="text-xl">{sum(d.revenue.collected)}</span>} icon={<CreditCard className="h-4 w-4" />} tone="ok" hint="Paiements réellement enregistrés." />
            <KpiCard label="Revenu mensuel récurrent estimé" value={<span className="text-xl">{sum(d.revenue.mrrEstimated)}</span>} tone="cyan" hint="Prévisionnel : abonnements actifs (annuel ÷ 12), remises déduites." />
            <KpiCard label="En attente de paiement" value={<Link className="underline-offset-4 hover:underline" href="/admin/abonnements?status=PENDING_PAYMENT">{d.subscriptions.pendingPayment}</Link>} tone="warn" icon={<AlertTriangle className="h-4 w-4" />} />
            <KpiCard label="Échéance sous 30 jours" value={<Link className="underline-offset-4 hover:underline" href="/admin/abonnements?expiring=1">{d.subscriptions.expiringIn30Days}</Link>} tone="warn" />
          </dl>
          <div className="mt-6 grid gap-5 xl:grid-cols-2">
            <section className="panel" aria-labelledby="g1"><h2 id="g1" className="text-lg font-bold">Activité de fidélité</h2>
              <div className="mt-3"><LineChart title="Activité quotidienne" labels={d.series.map((s) => s.day)} series={[{ name: 'Tampons', color: 'var(--brand)', values: d.series.map((s) => s.stamps) }, { name: 'Cadeaux utilisés', color: 'var(--accent)', values: d.series.map((s) => s.redeemed) }]} /></div></section>
            <section className="panel" aria-labelledby="g2"><h2 id="g2" className="text-lg font-bold">Inscriptions</h2>
              <div className="mt-3"><LineChart title="Inscriptions quotidiennes" labels={d.series.map((s) => s.day)} series={[{ name: 'Nouveaux clients', color: 'var(--brand)', values: d.series.map((s) => s.cards) }, { name: 'Nouveaux commerces', color: '#2563eb', values: d.series.map((s) => s.merchants) }]} /></div></section>
            <section className="panel xl:col-span-2" aria-labelledby="g3"><h2 id="g3" className="text-lg font-bold">Encaissements par devise</h2>
              {d.revenueSeries.length === 0 ? <p className="mt-2 text-sm text-muted">Aucun paiement enregistré sur la période.</p> : (
                <div className="mt-3 grid gap-4 md:grid-cols-2">{[...new Set(d.revenueSeries.map((r) => r.currency))].map((cur) => (
                  <LineChart key={cur} title={`Encaissements ${cur}`} labels={d.series.map((s) => s.day)} series={[{ name: cur, color: cur === 'TND' ? '#b91c1c' : 'var(--brand)', values: d.series.map((s) => (d.revenueSeries.find((r) => r.day === s.day && r.currency === cur)?.cents ?? 0) / (cur === 'TND' ? 1000 : 100)) }]} />
                ))}</div>
              )}</section>
          </div>
        </>
      )}
    </div>
  );
}
