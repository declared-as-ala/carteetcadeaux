'use client';
import { Gift, Search, Trophy, Users } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { ExportLink, day } from '@/components/kit';
import { Badge, EmptyState, Loading, PageHeader, Skeleton } from '@/components/ui';
import { ServeClient } from '@/components/ServeClient';

interface C { cardId: string; cardRef: string; firstName: string | null; stampCount: number; cardStatus: string; joinedAt: string; lastActivityAt: string | null; visits: number; rewardsEarned: number; rewardsUsed: number; rewardsAvailable: number; marketingConsent: boolean; lastPurchaseAt: string | null; inactiveDays: number | null; neverPurchased: boolean }

/** Analyse des clients du commerce : prenom et reference de carte uniquement (jamais d'e-mail). */
export default function Clients() {
  const [q, setQ] = useState({ q: '', filter: 'all', sort: 'last' });
  const [rows, setRows] = useState<C[] | null>(null);
  const [top, setTop] = useState<C[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setSel((x) => { const n = new Set(x); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const message = () => { try { sessionStorage.setItem('cc-msg-cards', JSON.stringify([...sel].slice(0, 200))); } catch { /* rien */ } location.assign('/pro/marketing'); };
  const load = useCallback(() => { const p = new URLSearchParams({ ...q, limit: '200' }); api<C[]>(`/v1/manager/insights/customers?${p}`).then(setRows).catch(() => setRows([])); }, [q]);
  useEffect(() => { const h = setTimeout(load, q.q ? 250 : 0); return () => clearTimeout(h); }, [load, q.q]);
  useEffect(() => { api<C[]>('/v1/manager/insights/customers?sort=visits&limit=5').then((r) => setTop(r.filter((x) => x.visits > 0))).catch(() => undefined); }, []);
  return (
    <div>
      <PageHeader title="Clients" subtitle="Visites, dernière activité et cadeaux de chaque carte. Seul le prénom est affiché, par respect de la confidentialité."
        actions={<ExportLink href={`/api/v1/manager/insights/export?dataset=customers&format=csv`}>Exporter CSV</ExportLink>} />
      {top.length > 0 && (
        <section className="panel mb-5" aria-labelledby="tp"><h2 id="tp" className="flex items-center gap-2 text-lg font-bold"><Trophy aria-hidden className="h-5 w-5 text-accent" />Clients les plus fidèles</h2>
          <ol className="mt-3 grid gap-2 sm:grid-cols-5">{top.map((c, i) => <li key={c.cardRef} className="rounded-2xl bg-paper p-3 text-center"><p className="text-xs font-bold text-muted">#{i + 1}</p><p className="font-bold text-ink">{c.firstName ?? `Carte …${c.cardRef.slice(-4)}`}</p><p className="text-sm text-muted">{c.visits} visites</p></li>)}</ol></section>
      )}
      {q.filter === 'inactive' && rows && <p className="mb-3 text-sm text-muted" role="status"><strong className="text-ink">{rows.length}</strong> client(s) sans achat validé depuis 30 jours ou plus. Les statistiques sont affichées quel que soit le consentement ; seules les relances respectent l’accord « offres » du client.</p>}
      <div className="panel mb-4 grid gap-3 !p-4 sm:grid-cols-3">
        <label className="relative"><span className="sr-only">Rechercher</span><Search aria-hidden className="pointer-events-none absolute start-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-gray" /><input className="field !ps-11" type="search" placeholder="Prénom ou n° de carte…" value={q.q} onChange={(e) => setQ({ ...q, q: e.target.value })} /></label>
        <select className="field" aria-label="Filtre" value={q.filter} onChange={(e) => setQ({ ...q, filter: e.target.value })}><option value="all">Tous les clients</option><option value="new">Nouveaux (30 j)</option><option value="regular">Réguliers (3 visites et +)</option><option value="inactive">Inactifs : dernier achat il y a 30 jours ou plus</option><option value="never">Jamais d’achat</option><option value="reward">Cadeau disponible</option></select>
        <select className="field" aria-label="Tri" value={q.sort} onChange={(e) => setQ({ ...q, sort: e.target.value })}><option value="last">Dernière activité</option><option value="visits">Nombre de visites</option><option value="joined">Date d’inscription</option><option value="rewards">Cadeaux gagnés</option></select>
      </div>
      {sel.size > 0 && <div className="panel mb-3 flex flex-wrap items-center justify-between gap-2 !p-3" role="status"><span className="text-sm font-semibold">{sel.size} client(s) sélectionné(s)</span><span className="flex gap-2"><button className="btn btn-primary btn-sm" onClick={message}>Envoyer un message</button><button className="btn btn-quiet btn-sm" onClick={() => setSel(new Set())}>Effacer la sélection</button></span></div>}
      {!rows ? <Loading><Skeleton className="h-64" /></Loading> : rows.length === 0 ? <EmptyState icon={<Users className="h-5 w-5" />} title="Aucun client">Aucun client ne correspond. Imprimez votre QR code pour recevoir vos premières inscriptions.</EmptyState> : (
        <div className="panel-flush"><table className="tbl tbl-stack"><thead><tr><th><span className="sr-only">Sélection</span></th><th>Client</th><th>Visites</th><th>Tampons</th><th>Inscription</th><th>Dernier achat validé</th><th>Cadeaux</th><th>Carte</th><th><span className="sr-only">Action</span></th></tr></thead>
          <tbody>{rows.map((c) => <tr key={c.cardRef}>
            <td data-label="Sélection"><input type="checkbox" className="h-5 w-5 accent-[var(--brand)]" aria-label={`Sélectionner ${c.firstName ?? c.cardRef}`} checked={sel.has(c.cardId)} onChange={() => toggle(c.cardId)} /></td>
            <td data-label="Client" className="font-semibold">{c.firstName ?? '—'}<span className="block font-mono text-xs font-normal text-muted">…{c.cardRef}</span></td>
            <td data-label="Visites" className="tnum">{c.visits}</td><td data-label="Tampons" className="tnum">{c.stampCount}</td>
            <td data-label="Inscription" className="text-sm">{day(c.joinedAt)}</td><td data-label="Dernier achat validé" className="text-sm">{c.neverPurchased ? <Badge tone="neutral">Jamais d’achat</Badge> : <>{day(c.lastPurchaseAt)}{c.inactiveDays !== null && <span className={`block text-xs ${c.inactiveDays >= 30 ? 'font-bold text-warn' : 'text-muted'}`}>{c.inactiveDays} j sans achat</span>}</>}</td>
            <td data-label="Cadeaux" className="text-sm">{c.rewardsEarned} gagné(s) · {c.rewardsUsed} utilisé(s){c.rewardsAvailable > 0 && <Badge tone="cyan"><Gift aria-hidden className="h-3 w-3" />{c.rewardsAvailable} dispo</Badge>}</td>
            <td data-label="Carte"><Badge tone={c.cardStatus === 'ACTIVE' ? 'ok' : 'neutral'}>{c.cardStatus === 'ACTIVE' ? 'Active' : 'Fermée'}</Badge>{c.marketingConsent ? <Badge tone="brand">Offres acceptées</Badge> : <Badge tone="neutral">Offres refusées</Badge>}</td>
            <td data-label="Action">{c.cardStatus === 'ACTIVE' && <button className="btn btn-primary btn-sm" onClick={() => setOpen(c.cardId)}>Ouvrir la carte</button>}</td></tr>)}</tbody></table></div>
      )}
      {open && <ServeClient cardId={open} onClose={() => { setOpen(null); load(); }} />}
    </div>
  );
}
