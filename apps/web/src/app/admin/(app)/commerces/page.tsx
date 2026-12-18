'use client';
import { ChevronRight, Plus, Search, Store } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useRealtime } from '@/lib/realtime';
import { ApiError, api } from '@/lib/api';
import { SECTORS, DICTS } from '@/lib/i18n';
import { COUNTRY, Pager, SUB_STATUS, day } from '@/components/kit';
import { Badge, EmptyState, Loading, Notice, PageHeader, Skeleton, StatusBadge } from '@/components/ui';
import { MerchantCreateDialog } from './MerchantCreateDialog';

interface Row {
  id: string; slug: string; name: string; status: string; cards: number; isDemo?: boolean; logoUrl: string | null; category: string | null; country: string; city: string | null;
  phone: string | null; contactEmail: string | null; createdAt: string; archivedAt: string | null; subscription: { status: string; renewAt: string | null } | null;
}
const SECT = DICTS.fr.sector;

export default function Commerces() {
  const [q, setQ] = useState({ q: '', status: '', sub: '', country: '', category: '', archived: '', sort: 'created_desc', page: 1 });
  const [data, setData] = useState<{ items: Row[]; total: number; pageSize: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const load = useCallback(() => {
    const p = new URLSearchParams(Object.entries({ ...q, page: String(q.page), pageSize: '15' }).filter(([, v]) => v !== ''));
    api<{ items: Row[]; total: number; pageSize: number }>(`/v1/admin/merchants?${p}`).then((x) => { setData(x); setErr(null); }).catch((e) => setErr(e instanceof ApiError ? e.message : 'Erreur'));
  }, [q]);
  // Recherche instantanee (anti-rebond 250 ms).
  useEffect(() => { const h = setTimeout(load, q.q ? 250 : 0); return () => clearTimeout(h); }, [load, q.q]);
  useRealtime({ 'merchant.created': () => load(), 'merchant.status_changed': () => load() }, () => load());
  const set = (k: keyof typeof q) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setQ({ ...q, [k]: e.target.value, page: 1 });

  return (
    <div>
      <PageHeader title="Commerces" subtitle="Recherchez, filtrez et gérez les établissements, leurs accès et leur abonnement."
        actions={<button className="btn btn-primary" onClick={() => setOpen(true)}><Plus aria-hidden className="h-4 w-4" />Nouveau commerce</button>} />
      {notice && <Notice tone="ok" className="mb-4">{notice}</Notice>}
      <div className="panel mb-4 grid gap-3 !p-4 md:grid-cols-3 xl:grid-cols-7">
        <label className="relative md:col-span-3 xl:col-span-2"><span className="sr-only">Rechercher</span>
          <Search aria-hidden className="pointer-events-none absolute start-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-gray" />
          <input className="field !ps-11" type="search" placeholder="Nom, slug, ville, e-mail…" value={q.q} onChange={set('q')} /></label>
        <select className="field" aria-label="État" value={q.status} onChange={set('status')}><option value="">Tous les états</option><option value="ACTIVE">Actif</option><option value="PREPARATION">En préparation</option><option value="SUSPENDED">Suspendu</option><option value="CLOSED">Fermé</option></select>
        <select className="field" aria-label="Abonnement" value={q.sub} onChange={set('sub')}><option value="">Tous les abonnements</option>{Object.entries(SUB_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
        <select className="field" aria-label="Pays" value={q.country} onChange={set('country')}><option value="">Tous les pays</option>{Object.entries(COUNTRY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select className="field" aria-label="Activité" value={q.category} onChange={set('category')}><option value="">Toutes activités</option>{SECTORS.map((s) => <option key={s} value={s}>{SECT[s].name}</option>)}</select>
        <select className="field" aria-label="Tri" value={q.sort} onChange={set('sort')}><option value="created_desc">Plus récents</option><option value="created_asc">Plus anciens</option><option value="name_asc">Nom A→Z</option><option value="name_desc">Nom Z→A</option><option value="cards_desc">Plus de clients</option><option value="status">État</option></select>
        <label className="flex min-h-[44px] items-center gap-2 text-sm font-semibold text-muted xl:col-span-7"><input type="checkbox" className="h-5 w-5 accent-[var(--brand)]" checked={q.archived === 'only'} onChange={(e) => setQ({ ...q, archived: e.target.checked ? 'only' : '', page: 1 })} />Afficher uniquement les commerces archivés</label>
      </div>
      {err && <Notice tone="danger" className="mb-4">{err}</Notice>}
      {!data && !err && <Loading><Skeleton className="h-64" /></Loading>}
      {data?.items.length === 0 && <EmptyState icon={<Store className="h-5 w-5" />} title="Aucun commerce trouvé" action={<button className="btn btn-primary mt-2" onClick={() => setOpen(true)}>Créer un commerce</button>}>Modifiez les filtres ou créez un nouveau commerce.</EmptyState>}
      {data && data.items.length > 0 && (
        <>
          <div className="panel-flush">
            <table className="tbl tbl-stack">
              <thead><tr><th scope="col">Commerce</th><th scope="col">Activité · lieu</th><th scope="col">Contact</th><th scope="col">Clients</th><th scope="col">État</th><th scope="col">Abonnement</th><th scope="col">Créé le</th><th scope="col"><span className="sr-only">Ouvrir</span></th></tr></thead>
              <tbody>
                {data.items.map((r) => (
                  <tr key={r.id}>
                    <td data-label="Commerce"><Link href={`/admin/commerces/${r.id}`} className="flex min-h-[44px] items-center gap-3 font-semibold text-ink hover:text-brand">
                      {r.logoUrl ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={r.logoUrl} alt="" width={36} height={36} className="h-9 w-9 rounded-lg border border-line bg-white object-contain" /> : <span aria-hidden className="grid h-9 w-9 place-items-center rounded-lg bg-brand-soft font-bold text-brand">{r.name[0]}</span>}
                      <span className="min-w-0"><span className="block">{r.name}</span><span className="block text-xs font-normal text-muted">/c/{r.slug}{r.isDemo && <span className="ms-2 badge badge-cyan !py-0.5">Démo</span>}{r.archivedAt && <span className="ms-2 badge badge-neutral !py-0.5">Archivé</span>}</span></span></Link></td>
                    <td data-label="Activité · lieu" className="text-sm">{r.category ? SECT[r.category as keyof typeof SECT]?.name ?? r.category : '—'}<span className="block text-xs text-muted">{[r.city, COUNTRY[r.country]].filter(Boolean).join(', ')}</span></td>
                    <td data-label="Contact" className="text-sm [overflow-wrap:anywhere]">{r.contactEmail ?? '—'}<span className="block text-xs text-muted">{r.phone ?? ''}</span></td>
                    <td data-label="Clients" className="tnum">{r.cards}</td>
                    <td data-label="État"><StatusBadge status={r.status} /></td>
                    <td data-label="Abonnement">{r.subscription ? <><Badge tone={SUB_STATUS[r.subscription.status]?.tone ?? 'neutral'}>{SUB_STATUS[r.subscription.status]?.label ?? r.subscription.status}</Badge><span className="block text-xs text-muted">{r.subscription.renewAt ? `Échéance ${day(r.subscription.renewAt)}` : ''}</span></> : '—'}</td>
                    <td data-label="Créé le" className="text-sm text-muted">{day(r.createdAt)}</td>
                    <td className="md:text-end"><Link href={`/admin/commerces/${r.id}`} className="btn btn-ghost btn-sm">Gérer<ChevronRight aria-hidden className="h-4 w-4 rtl:rotate-180" /></Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager page={q.page} pageSize={data.pageSize} total={data.total} onPage={(page) => setQ({ ...q, page })} />
        </>
      )}
      <MerchantCreateDialog open={open} onClose={() => setOpen(false)} onCreated={(msg) => { setOpen(false); setNotice(msg); load(); }} />
    </div>
  );
}
