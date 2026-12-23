'use client';
import { Archive, ArrowLeft, Copy, ExternalLink, ImageUp, KeyRound, Lock, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { use, useCallback, useEffect, useState } from 'react';
import { useRealtime } from '@/lib/realtime';
import { ApiError, api, fmtDate, uploadBinary } from '@/lib/api';
import { DICTS, SECTORS } from '@/lib/i18n';
import { CardEditor } from '@/components/CardEditor';
import { SupportsPanel } from '@/components/SupportsPanel';
import { COUNTRY, Confirm, Tabs, day } from '@/components/kit';
import { Badge, Dialog, KpiCard, Loading, MERCHANT_STATUS, Notice, PageHeader, Skeleton, Spinner, StatusBadge } from '@/components/ui';
import { genPassword, slugify } from '../MerchantCreateDialog';
import { SubscriptionPanel } from './SubscriptionPanel';

interface Member { id: string; email: string; firstName: string | null; lastName: string | null; phone: string | null; role: string; status: string; mustChangePassword: boolean; hasPassword: boolean }
interface Detail {
  id: string; slug: string; name: string; status: 'PREPARATION' | 'ACTIVE' | 'SUSPENDED' | 'CLOSED'; publicUrl: string; oldSlugs: string[]; archivedAt: string | null;
  primaryColor: string; accentColor: string; timezone: string; offerText: string; termsText: string; logoUrl: string | null; createdAt: string;
  category: string | null; country: string; city: string | null; address: string | null; phone: string | null; contactEmail: string | null; website: string | null;
  program: { threshold: number; rewardLabel: string; eligibilityText: string; rulesVersion: number; activatedAt: string | null };
  invitations: { id: string; email: string; role: string; status: string }[]; members: Member[];
}
type Tab = 'apercu' | 'fiche' | 'carte' | 'acces' | 'abonnement' | 'supports' | 'notes' | 'historique';
const NEXT: Record<string, { to: string; label: string; danger?: boolean }[]> = {
  PREPARATION: [{ to: 'ACTIVE', label: 'Activer (verrouille le seuil)' }, { to: 'CLOSED', label: 'Fermer', danger: true }],
  ACTIVE: [{ to: 'SUSPENDED', label: 'Suspendre' }, { to: 'CLOSED', label: 'Fermer', danger: true }],
  SUSPENDED: [{ to: 'ACTIVE', label: 'Réactiver' }, { to: 'CLOSED', label: 'Fermer', danger: true }],
  CLOSED: [],
};
const BEHAVIOR: Record<string, string> = {
  PREPARATION: 'Paramétrage et tests ; la page publique ne propose pas d’inscription.',
  ACTIVE: 'Inscriptions, achats et utilisation des cadeaux autorisés.',
  SUSPENDED: 'Consultation uniquement ; aucune écriture. Cartes, tampons et cadeaux sont conservés.',
  CLOSED: 'État définitif : écritures bloquées. Les soldes ne sont pas effacés.',
};

export default function MerchantDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('apercu');
  // Onglet demande dans l'URL (lien « Voir les opérations » depuis l'audit).
  useEffect(() => { const t = new URLSearchParams(location.search).get('tab'); if ((['apercu', 'fiche', 'carte', 'acces', 'abonnement', 'supports', 'notes', 'historique'] as string[]).includes(t ?? '')) setTab(t as Tab); }, []);
  const [d, setD] = useState<Detail | null>(null);
  const [stats, setStats] = useState<{ cards: number; clientsActive30: number; stamps: number; rewardsEarned: number; rewardsUsed: number; lastActivityAt: string | null } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<Record<string, string | number>>({});
  const [confirm, setConfirm] = useState<null | 'close' | 'archive'>(null);
  const [dup, setDup] = useState<{ open: boolean; name: string; slug: string }>({ open: false, name: '', slug: '' });

  const load = useCallback(async () => {
    try {
      const x = await api<Detail>(`/v1/admin/merchants/${id}`);
      setD(x);
      setForm({ name: x.name, slug: x.slug, category: x.category ?? '', country: x.country, city: x.city ?? '', address: x.address ?? '', phone: x.phone ?? '', contactEmail: x.contactEmail ?? '', website: x.website ?? '',
        primaryColor: x.primaryColor, accentColor: x.accentColor, offerText: x.offerText, termsText: x.termsText, threshold: x.program.threshold, rewardLabel: x.program.rewardLabel, eligibilityText: x.program.eligibilityText });
      api<typeof stats>(`/v1/admin/merchants/${id}/stats`).then(setStats).catch(() => undefined);
    } catch (e) { setMsg({ ok: false, t: e instanceof ApiError ? e.message : 'Erreur' }); }
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useRealtime({ 'merchant.status_changed': (e) => { if (e.merchantId === id) load(); } });

  async function act(fn: () => Promise<unknown>, ok: string) {
    setMsg(null); setBusy(true);
    try { await fn(); setMsg({ ok: true, t: ok }); await load(); } catch (e) { setMsg({ ok: false, t: e instanceof ApiError ? e.message : 'Erreur' }); } finally { setBusy(false); }
  }
  if (!d) return <div>{msg ? <Notice tone="danger">{msg.t}</Notice> : <Loading><Skeleton className="h-64" /></Loading>}</div>;
  const locked = !!d.program.activatedAt;
  const sf = (k: string) => ({ value: String(form[k] ?? ''), onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: k === 'threshold' ? Number(e.target.value) : e.target.value })) });
  const opt = (v: unknown) => (String(v ?? '').trim() ? String(v).trim() : null);

  return (
    <div>
      <Link href="/admin/commerces" className="mb-3 inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink"><ArrowLeft aria-hidden className="h-4 w-4 rtl:rotate-180" />Commerces</Link>
      <PageHeader title={d.name} eyebrow={`/c/${d.slug}`}
        subtitle={<span className="flex flex-wrap items-center gap-2"><StatusBadge status={d.status} />{d.archivedAt && <Badge>Archivé</Badge>}<span>Créé le {day(d.createdAt)} · règles v{d.program.rulesVersion}</span></span>}
        actions={<a className="btn btn-ghost btn-sm" href={d.publicUrl} target="_blank" rel="noreferrer"><ExternalLink aria-hidden className="h-4 w-4" />Page publique</a>} />
      {msg && <Notice tone={msg.ok ? 'ok' : 'danger'} className="mb-4">{msg.t}</Notice>}
      <Tabs label="Sections du commerce" value={tab} onChange={setTab} tabs={[['apercu', 'Aperçu'], ['fiche', 'Fiche & programme'], ['carte', 'Carte'], ['acces', 'Accès'], ['abonnement', 'Abonnement'], ['supports', 'QR & supports'], ['notes', 'Notes'], ['historique', 'Historique']]} />

      {tab === 'apercu' && (
        <div className="space-y-5">
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <KpiCard label="Clients (cartes)" value={stats?.cards ?? '—'} />
            <KpiCard label="Actifs 30 jours" value={stats?.clientsActive30 ?? '—'} tone="ok" />
            <KpiCard label="Tampons distribués" value={stats?.stamps ?? '—'} />
            <KpiCard label="Cadeaux gagnés / utilisés" value={stats ? `${stats.rewardsEarned} / ${stats.rewardsUsed}` : '—'} tone="cyan" />
            <KpiCard label="Dernière activité" value={<span className="text-base">{stats?.lastActivityAt ? fmtDate(stats.lastActivityAt) : '—'}</span>} />
          </dl>
          <section className="panel" aria-labelledby="st"><h2 id="st" className="text-lg font-bold">État du service</h2>
            <p className="mt-1 text-sm text-muted">{BEHAVIOR[d.status]}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {NEXT[d.status].map((n) => <button key={n.to} disabled={busy} className={`btn ${n.danger ? 'btn-ghost !text-danger' : 'btn-primary'}`} onClick={() => (n.danger ? setConfirm('close') : act(() => api(`/v1/admin/merchants/${id}/status`, { method: 'POST', body: { status: n.to } }), 'État mis à jour.'))}>{n.label}</button>)}
              {d.status === 'CLOSED' && <Badge tone="danger">État final : aucune réouverture</Badge>}
            </div></section>
          <section className="panel" aria-labelledby="ac"><h2 id="ac" className="text-lg font-bold">Actions</h2>
            <div className="mt-3 flex flex-wrap gap-2">
              <button className="btn btn-ghost" onClick={() => setDup({ open: true, name: `${d.name} (2)`, slug: slugify(`${d.slug}-2`) })}><Copy aria-hidden className="h-4 w-4" />Dupliquer la configuration</button>
              {d.archivedAt ? <button className="btn btn-ghost" disabled={busy} onClick={() => act(() => api(`/v1/admin/merchants/${id}/archive`, { method: 'POST', body: { archived: false } }), 'Commerce désarchivé.')}><Archive aria-hidden className="h-4 w-4" />Désarchiver</button>
                : <button className="btn btn-ghost" onClick={() => setConfirm('archive')}><Archive aria-hidden className="h-4 w-4" />Archiver</button>}
            </div>
            <p className="hint">La duplication copie le programme, les textes, les couleurs et le design — jamais les clients, cartes ou accès. L’archivage masque le commerce sans supprimer aucune donnée.</p></section>
        </div>
      )}

      {tab === 'fiche' && (
        <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); act(() => api(`/v1/admin/merchants/${id}`, { method: 'PATCH', body: {
          name: form.name, ...(form.slug !== d.slug ? { slug: form.slug } : {}), category: opt(form.category), country: form.country, city: opt(form.city), address: opt(form.address), phone: opt(form.phone), contactEmail: opt(form.contactEmail), website: opt(form.website),
          primaryColor: form.primaryColor, accentColor: form.accentColor, offerText: form.offerText, termsText: form.termsText, rewardLabel: form.rewardLabel, eligibilityText: form.eligibilityText, ...(locked ? {} : { threshold: form.threshold }) } }), 'Modifications enregistrées.'); }}>
          <section className="panel grid gap-3 sm:grid-cols-2" aria-label="Coordonnées">
            <div><label className="label" htmlFor="f1">Nom</label><input id="f1" className="field" required maxLength={80} {...sf('name')} /></div>
            <div><label className="label" htmlFor="f2">Adresse de la page (slug)</label><input id="f2" className="field ltr-keep" required pattern="[a-z0-9]([a-z0-9\-]*[a-z0-9])?" {...sf('slug')} aria-describedby="f2h" />
              <p id="f2h" className="hint">L’ancienne adresse reste valide (QR déjà imprimés).{d.oldSlugs.length ? ` Anciennes : ${d.oldSlugs.join(', ')}` : ''}</p></div>
            <div><label className="label" htmlFor="f3">Activité</label><select id="f3" className="field" {...sf('category')}><option value="">—</option>{SECTORS.map((s) => <option key={s} value={s}>{DICTS.fr.sector[s].name}</option>)}</select></div>
            <div><label className="label" htmlFor="f4">Pays</label><select id="f4" className="field" {...sf('country')}>{Object.entries(COUNTRY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
            <div><label className="label" htmlFor="f5">Ville</label><input id="f5" className="field" maxLength={80} {...sf('city')} /></div>
            <div><label className="label" htmlFor="f6">Téléphone</label><input id="f6" type="tel" className="field" maxLength={24} {...sf('phone')} /></div>
            <div className="sm:col-span-2"><label className="label" htmlFor="f7">Adresse</label><input id="f7" className="field" maxLength={200} {...sf('address')} /></div>
            <div><label className="label" htmlFor="f8">E-mail de contact</label><input id="f8" type="email" className="field" {...sf('contactEmail')} /></div>
            <div><label className="label" htmlFor="f9">Site web</label><input id="f9" type="url" className="field" placeholder="https://" {...sf('website')} /></div>
          </section>
          <section className="panel grid gap-3 sm:grid-cols-2" aria-label="Programme">
            <div className="sm:col-span-2"><label className="label" htmlFor="p1">Offre affichée</label><input id="p1" className="field" required maxLength={300} {...sf('offerText')} /></div>
            <div><label className="label" htmlFor="p2">Libellé du cadeau</label><input id="p2" className="field" required maxLength={80} {...sf('rewardLabel')} /></div>
            <div><label className="label" htmlFor="p3">Seuil {locked && <Lock aria-hidden className="ms-1 inline h-3.5 w-3.5" />}</label><input id="p3" type="number" min={1} max={50} className="field" disabled={locked} {...sf('threshold')} /><p className="hint">{locked ? 'Verrouillé : programme actif (migration explicite requise).' : 'Modifiable jusqu’à l’activation.'}</p></div>
            <div className="sm:col-span-2"><label className="label" htmlFor="p4">Éligibilité d’un tampon</label><input id="p4" className="field" required maxLength={300} {...sf('eligibilityText')} /></div>
            <div><label className="label" htmlFor="p5">Couleur principale</label><input id="p5" type="color" className="field !p-1.5" {...sf('primaryColor')} /></div>
            <div><label className="label" htmlFor="p6">Couleur d’accent</label><input id="p6" type="color" className="field !p-1.5" {...sf('accentColor')} /></div>
            <div className="sm:col-span-2"><label className="label" htmlFor="p7">Conditions du programme</label><textarea id="p7" className="field !min-h-[110px] py-3" required maxLength={4000} {...sf('termsText')} /></div>
          </section>
          <LogoBox id={id} logoUrl={d.logoUrl} name={d.name} onDone={(t) => { setMsg({ ok: true, t }); load(); }} onError={(t) => setMsg({ ok: false, t })} />
          <button className="btn btn-primary btn-lg" disabled={busy}>{busy ? <Spinner /> : null}Enregistrer</button>
        </form>
      )}

      {tab === 'carte' && <CardEditor base={`/v1/admin/merchants/${id}`} />}
      {tab === 'acces' && <AccessPanel id={id} d={d} onChange={load} setMsg={setMsg} />}
      {tab === 'abonnement' && <SubscriptionPanel merchantId={id} />}
      {tab === 'supports' && <div className="panel"><SupportsPanel base={`/v1/admin/merchants/${id}`} publicUrl={d.publicUrl} /></div>}
      {tab === 'notes' && <NotesPanel id={id} />}
      {tab === 'historique' && <HistoryPanel id={id} />}

      <Confirm open={confirm === 'close'} danger title="Fermer ce commerce ?" confirmLabel="Fermer définitivement" typeToConfirm={d.name}
        text={`La fermeture est définitive : les écritures sont bloquées et le commerce ne peut plus être réactivé (${MERCHANT_STATUS[d.status].label} → Fermé). Les soldes ne sont pas effacés.`}
        onCancel={() => setConfirm(null)} onConfirm={async () => { await api(`/v1/admin/merchants/${id}/status`, { method: 'POST', body: { status: 'CLOSED' } }); setConfirm(null); setMsg({ ok: true, t: 'Commerce fermé.' }); load(); }} />
      <Confirm open={confirm === 'archive'} title="Archiver ce commerce ?" confirmLabel="Archiver" typeToConfirm={d.name}
        text="Le commerce est masqué des listes. Aucune donnée n’est supprimée et l’archivage est réversible. Un commerce actif doit d’abord être suspendu ou fermé."
        onCancel={() => setConfirm(null)} onConfirm={async () => { try { await api(`/v1/admin/merchants/${id}/archive`, { method: 'POST', body: { archived: true, confirmName: d.name } }); setConfirm(null); setMsg({ ok: true, t: 'Commerce archivé.' }); load(); } catch (e) { throw new Error(e instanceof ApiError ? e.message : 'Erreur'); } }} />
      <Dialog open={dup.open} onClose={() => setDup({ ...dup, open: false })} title="Dupliquer la configuration" description="Crée un nouveau commerce en préparation avec le même programme et le même design, sans clients ni accès.">
        <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); act(async () => { const r = await api<{ id: string }>(`/v1/admin/merchants/${id}/duplicate`, { method: 'POST', body: { name: dup.name, slug: dup.slug } }); setDup({ ...dup, open: false }); router.push(`/admin/commerces/${r.id}`); }, 'Configuration dupliquée.'); }}>
          <div><label className="label" htmlFor="dn">Nom</label><input id="dn" className="field" required value={dup.name} onChange={(e) => setDup({ ...dup, name: e.target.value, slug: slugify(e.target.value) })} /></div>
          <div><label className="label" htmlFor="ds">Slug</label><input id="ds" className="field ltr-keep" required value={dup.slug} onChange={(e) => setDup({ ...dup, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })} /></div>
          <button className="btn btn-primary" disabled={busy}>Dupliquer</button>
        </form>
      </Dialog>
    </div>
  );
}

function LogoBox({ id, logoUrl, name, onDone, onError }: { id: string; logoUrl: string | null; name: string; onDone: (t: string) => void; onError: (t: string) => void }) {
  const [busy, setBusy] = useState(false);
  async function pick(f: File | null) {
    if (!f) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type)) { onError('Format refusé : PNG, JPEG ou WebP uniquement.'); return; }
    if (f.size > 512 * 1024) { onError('Fichier trop volumineux (512 Ko maximum).'); return; }
    setBusy(true);
    try { await uploadBinary(`/v1/admin/merchants/${id}/logo`, f); onDone('Logo mis à jour.'); } catch (e) { onError(e instanceof ApiError ? e.message : 'Erreur'); } finally { setBusy(false); }
  }
  return (
    <section className="panel flex flex-wrap items-center gap-4" aria-label="Logo">
      <div className="grid h-20 w-20 place-items-center overflow-hidden rounded-2xl border border-line bg-paper">{/* eslint-disable-next-line @next/next/no-img-element */}{logoUrl ? <img src={logoUrl} alt={`Logo de ${name}`} className="h-full w-full object-contain" /> : <span className="text-xs text-muted">Aucun logo</span>}</div>
      <label className="btn btn-ghost cursor-pointer">{busy ? <Spinner /> : <ImageUp aria-hidden className="h-4 w-4" />}Changer le logo<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => pick(e.target.files?.[0] ?? null)} /></label>
      {logoUrl && <button type="button" className="btn btn-ghost !text-danger" disabled={busy} onClick={async () => { await api(`/v1/admin/merchants/${id}/logo`, { method: 'DELETE' }); onDone('Logo supprimé.'); }}>Supprimer</button>}
      <p className="hint w-full">PNG, JPEG ou WebP, 512 Ko maximum. SVG refusé pour des raisons de sécurité.</p>
    </section>
  );
}

function AccessPanel({ id, d, onChange, setMsg }: { id: string; d: Detail; onChange: () => void; setMsg: (m: { ok: boolean; t: string }) => void }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ firstName: '', lastName: '', email: '', phone: '', password: '', role: 'MANAGER', notify: true });
  const [reset, setReset] = useState<{ m: Member; pw: string } | null>(null);
  const [invite, setInvite] = useState('');
  const [busy, setBusy] = useState(false);
  async function act(fn: () => Promise<unknown>, ok: string) { setBusy(true); try { await fn(); setMsg({ ok: true, t: ok }); onChange(); } catch (e) { setMsg({ ok: false, t: e instanceof Error ? e.message : 'Erreur' }); } finally { setBusy(false); } }
  return (
    <div className="space-y-5">
      <section className="panel" aria-labelledby="mb">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 id="mb" className="text-lg font-bold">Gérants et salariés</h2>
          <button className="btn btn-primary btn-sm" onClick={() => { setF({ firstName: '', lastName: '', email: '', phone: '', password: genPassword(), role: 'MANAGER', notify: true }); setOpen(true); }}><UserPlus aria-hidden className="h-4 w-4" />Créer un accès</button></div>
        <ul className="mt-3 divide-y divide-line">
          {d.members.length === 0 && <li className="py-3 text-sm text-muted">Aucun accès. Créez l’accès du gérant pour qu’il puisse se connecter.</li>}
          {d.members.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <span className="min-w-0"><span className="block font-semibold text-ink">{[m.firstName, m.lastName].filter(Boolean).join(' ') || m.email}</span><span className="block text-xs text-muted [overflow-wrap:anywhere]">{m.email}{m.phone ? ` · ${m.phone}` : ''}</span></span>
              <span className="flex flex-wrap items-center gap-1.5">
                <Badge tone={m.role === 'MANAGER' ? 'brand' : 'neutral'}>{m.role === 'MANAGER' ? 'Gérant' : 'Salarié'}</Badge>
                <Badge tone={m.status === 'ACTIVE' ? 'ok' : 'danger'} dot>{m.status === 'ACTIVE' ? 'Actif' : 'Révoqué'}</Badge>
                {m.mustChangePassword && <Badge tone="warn">Mot de passe temporaire</Badge>}
                {!m.hasPassword && <Badge tone="warn">Invitation non acceptée</Badge>}
                <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setReset({ m, pw: genPassword() })}><KeyRound aria-hidden className="h-4 w-4" />Nouveau mot de passe</button>
                <button className={`btn btn-ghost btn-sm ${m.status === 'ACTIVE' ? '!text-danger' : ''}`} disabled={busy} onClick={() => act(() => api(`/v1/admin/merchants/${id}/members/${m.id}/status`, { method: 'POST', body: { status: m.status === 'ACTIVE' ? 'REVOKED' : 'ACTIVE' } }), m.status === 'ACTIVE' ? 'Accès révoqué et sessions fermées.' : 'Accès réactivé.')}>{m.status === 'ACTIVE' ? 'Révoquer' : 'Réactiver'}</button>
              </span>
            </li>
          ))}
          {d.invitations.filter((i) => i.status === 'PENDING').map((i) => <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"><span className="[overflow-wrap:anywhere]">{i.email}</span><Badge tone="warn">Invitation en attente · {i.role === 'MANAGER' ? 'gérant' : 'salarié'}</Badge></li>)}
        </ul>
      </section>
      <section className="panel" aria-labelledby="iv"><h2 id="iv" className="text-lg font-bold">Inviter par e-mail</h2>
        <p className="mt-1 text-sm text-muted">Alternative à la création directe : la personne définit elle-même son mot de passe via un lien.</p>
        <form className="mt-3 flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); act(async () => { const r = await api<{ emailSent: boolean }>(`/v1/admin/merchants/${id}/invitations`, { method: 'POST', body: { email: invite, role: 'MANAGER' } }); setInvite(''); if (!r.emailSent) throw new Error('Invitation enregistrée, mais l’e-mail n’a pas pu être envoyé. Vérifiez les paramètres d’e-mail.'); }, 'Invitation envoyée.'); }}>
          <label className="sr-only" htmlFor="ie">E-mail</label><input id="ie" type="email" className="field" required value={invite} onChange={(e) => setInvite(e.target.value)} placeholder="gerant@commerce.fr" />
          <button className="btn btn-primary shrink-0" disabled={busy}>Inviter</button>
        </form></section>

      <Dialog wide open={open} onClose={() => !busy && setOpen(false)} title="Créer un accès" description="Connexion immédiate avec un mot de passe temporaire ; son remplacement est imposé à la première connexion.">
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); act(async () => { await api(`/v1/admin/merchants/${id}/access`, { method: 'POST', body: { ...f, phone: f.phone || undefined } }); setOpen(false); }, 'Accès créé. Transmettez le mot de passe temporaire par un canal sûr.'); }}>
          <div><label className="label" htmlFor="a1">Prénom</label><input id="a1" className="field" required value={f.firstName} onChange={(e) => setF({ ...f, firstName: e.target.value })} /></div>
          <div><label className="label" htmlFor="a2">Nom</label><input id="a2" className="field" required value={f.lastName} onChange={(e) => setF({ ...f, lastName: e.target.value })} /></div>
          <div><label className="label" htmlFor="a3">E-mail</label><input id="a3" type="email" className="field" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
          <div><label className="label" htmlFor="a4">Téléphone</label><input id="a4" type="tel" className="field" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
          <div><label className="label" htmlFor="a5">Rôle</label><select id="a5" className="field" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}><option value="MANAGER">Gérant</option><option value="STAFF">Salarié</option></select></div>
          <div><label className="label" htmlFor="a6">Mot de passe temporaire</label><div className="flex gap-2"><input id="a6" className="field ltr-keep font-mono" required minLength={10} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /><button type="button" className="btn btn-ghost shrink-0" onClick={() => setF({ ...f, password: genPassword() })}>Générer</button></div></div>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" className="h-5 w-5 accent-[var(--brand)]" checked={f.notify} onChange={(e) => setF({ ...f, notify: e.target.checked })} />Prévenir par e-mail (sans le mot de passe)</label>
          <button className="btn btn-primary sm:col-span-2" disabled={busy}>{busy ? <Spinner /> : null}Créer l’accès</button>
        </form>
      </Dialog>
      <Dialog open={!!reset} onClose={() => setReset(null)} title="Nouveau mot de passe temporaire" description="Les sessions de la personne sont fermées ; elle devra choisir un nouveau mot de passe à sa prochaine connexion.">
        {reset && <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); act(async () => { await api(`/v1/admin/merchants/${id}/members/${reset.m.id}/reset-password`, { method: 'POST', body: { password: reset.pw } }); setReset(null); }, `Mot de passe temporaire défini pour ${reset.m.email}. Transmettez-le par un canal sûr.`); }}>
          <div className="flex gap-2"><input className="field ltr-keep font-mono" aria-label="Mot de passe temporaire" minLength={10} value={reset.pw} onChange={(e) => setReset({ ...reset, pw: e.target.value })} /><button type="button" className="btn btn-ghost shrink-0" onClick={() => navigator.clipboard?.writeText(reset.pw)}>Copier</button></div>
          <button className="btn btn-primary" disabled={busy}>Appliquer</button>
        </form>}
      </Dialog>
    </div>
  );
}

function NotesPanel({ id }: { id: string }) {
  const [notes, setNotes] = useState<{ id: string; body: string; createdAt: string; author: string }[]>([]);
  const [t, setT] = useState('');
  const load = useCallback(() => api<typeof notes>(`/v1/admin/merchants/${id}/notes`).then(setNotes).catch(() => undefined), [id]);
  useEffect(() => { load(); }, [load]);
  return (
    <section className="panel" aria-labelledby="nt"><h2 id="nt" className="text-lg font-bold">Notes administratives privées</h2>
      <p className="mt-1 text-sm text-muted">Visibles uniquement par les Super Admins.</p>
      <form className="mt-3 grid gap-2" onSubmit={async (e) => { e.preventDefault(); if (!t.trim()) return; await api(`/v1/admin/merchants/${id}/notes`, { method: 'POST', body: { body: t } }); setT(''); load(); }}>
        <label className="sr-only" htmlFor="nb">Nouvelle note</label><textarea id="nb" className="field !min-h-[90px] py-3" maxLength={4000} value={t} onChange={(e) => setT(e.target.value)} placeholder="Ex. : rendez-vous de formation prévu jeudi" />
        <button className="btn btn-primary justify-self-start" disabled={!t.trim()}>Ajouter la note</button>
      </form>
      <ul className="mt-4 space-y-3">{notes.map((n) => <li key={n.id} className="rounded-2xl bg-paper p-3"><p className="whitespace-pre-line text-sm text-ink">{n.body}</p><p className="mt-1 text-xs text-muted">{n.author} · {fmtDate(n.createdAt)}</p></li>)}</ul>
    </section>
  );
}

function HistoryPanel({ id }: { id: string }) {
  const [rows, setRows] = useState<{ id: string; action: string; createdAt: string; actor: string | null; metadata: unknown }[] | null>(null);
  useEffect(() => { api<NonNullable<typeof rows>>(`/v1/admin/audit?merchantId=${id}&limit=200`).then(setRows).catch(() => setRows([])); }, [id]);
  return (
    <section className="panel-flush" aria-label="Historique">
      {!rows ? <Loading><Skeleton className="h-40" /></Loading> : (
        <table className="tbl tbl-stack"><thead><tr><th>Date</th><th>Action</th><th>Auteur</th></tr></thead>
          <tbody>{rows.map((a) => <tr key={a.id}><td data-label="Date" className="text-sm">{fmtDate(a.createdAt)}</td><td data-label="Action"><code className="text-[13px]">{a.action}</code></td><td data-label="Auteur" className="text-sm text-muted [overflow-wrap:anywhere]">{a.actor ?? 'Système'}</td></tr>)}</tbody></table>
      )}
    </section>
  );
}
