'use client';
import Link from 'next/link';
import { use, useCallback, useEffect, useState } from 'react';
import { ApiError, api, fmtDate, uploadBinary } from '@/lib/api';
import { useMe } from '@/lib/useMe';

interface Detail {
  id: string; slug: string; name: string; status: 'PREPARATION' | 'ACTIVE' | 'SUSPENDED' | 'CLOSED'; subscriptionStatus: string; publicUrl: string;
  primaryColor: string; accentColor: string; timezone: string; offerText: string; logoUrl: string | null;
  program: { threshold: number; rewardLabel: string; rulesVersion: number; activatedAt: string | null };
  invitations: { id: string; email: string; role: string; status: string }[]; members: { id: string; email: string; role: string; status: string }[];
}
interface Audit { id: string; action: string; createdAt: string; metadata?: unknown }
const NEXT: Record<string, { to: string; label: string; danger?: boolean }[]> = {
  PREPARATION: [{ to: 'ACTIVE', label: 'Activer (verrouille le seuil)' }, { to: 'CLOSED', label: 'Fermer', danger: true }],
  ACTIVE: [{ to: 'SUSPENDED', label: 'Suspendre' }, { to: 'CLOSED', label: 'Fermer', danger: true }],
  SUSPENDED: [{ to: 'ACTIVE', label: 'Réactiver' }, { to: 'CLOSED', label: 'Fermer', danger: true }],
  CLOSED: [],
};
const SUB: Record<string, string> = { NONE: 'Aucun', TRIAL: 'Essai', ACTIVE: 'Actif', PAST_DUE: 'Impayé', CANCELLED: 'Résilié' };
const BEHAVIOR: Record<string, string> = {
  PREPARATION: 'Paramétrage et tests ; la page publique ne propose pas d’inscription réelle.',
  ACTIVE: 'Inscriptions, achats et utilisation des cadeaux autorisés.',
  SUSPENDED: 'Consultation et support ; aucune écriture. Les soldes sont conservés.',
  CLOSED: 'Page explicative ; écritures bloquées. Conservation selon la politique à définir.',
};

export default function Detail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { me } = useMe('ADMIN', '/admin/connexion');
  const [d, setD] = useState<Detail | null>(null);
  const [audit, setAudit] = useState<Audit[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [mgr, setMgr] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [poster, setPoster] = useState({ title: '', subtitle: '' });
  const load = useCallback(async () => {
    try { setD(await api<Detail>(`/v1/admin/merchants/${id}`)); setAudit(await api<Audit[]>(`/v1/admin/audit?merchantId=${id}&limit=30`)); }
    catch (e) { setMsg({ ok: false, t: e instanceof ApiError ? e.message : 'Erreur' }); }
  }, [id]);
  useEffect(() => { if (me?.mfaVerified) load(); else if (me) location.href = '/admin/connexion'; }, [me, load]);

  function pick(f: File | null) {
    setMsg(null); setFile(null); if (preview) URL.revokeObjectURL(preview); setPreview(null);
    if (!f) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type)) { setMsg({ ok: false, t: 'Format refusé : PNG, JPEG ou WebP uniquement (SVG non accepté).' }); return; }
    if (f.size > 512 * 1024) { setMsg({ ok: false, t: 'Fichier trop volumineux (512 Ko maximum).' }); return; }
    setFile(f); setPreview(URL.createObjectURL(f));
  }
  async function act(fn: () => Promise<unknown>, ok: string) {
    setMsg(null); try { await fn(); setMsg({ ok: true, t: ok }); await load(); } catch (e) { setMsg({ ok: false, t: e instanceof ApiError ? e.message : 'Erreur' }); }
  }
  if (!d) return <main className="mx-auto max-w-3xl px-4 pt-safe">{msg ? <p role="alert" className="panel mt-8 text-danger">{msg.t}</p> : <div className="mt-8 h-64 animate-pulse rounded-xl2 bg-line/50" aria-busy="true" aria-label="Chargement" />}</main>;
  const q = `title=${encodeURIComponent(poster.title)}&subtitle=${encodeURIComponent(poster.subtitle)}`;

  return (
    <main className="mx-auto max-w-3xl space-y-4 px-4 pt-safe pb-safe">
      <nav className="py-3"><Link href="/admin/commerces" className="min-h-[44px] py-3 text-sm font-semibold underline underline-offset-4">← Commerces</Link></nav>
      <header><p className="text-xs font-bold tracking-[.08em] text-accent-text">/c/{d.slug}</p><h1 className="font-display text-4xl">{d.name}</h1></header>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`panel font-semibold ${msg.ok ? 'text-ok' : 'text-danger'}`}>{msg.t}</p>}

      <section className="panel" aria-labelledby="st">
        <h2 id="st" className="font-display text-xl">État du service : {({ PREPARATION: 'En préparation', ACTIVE: 'Actif', SUSPENDED: 'Suspendu', CLOSED: 'Fermé' })[d.status]}</h2>
        <p className="mt-1 text-sm text-muted">{BEHAVIOR[d.status]}</p>
        <p className="mt-1 text-sm text-muted">Seuil : {d.program.threshold} · règles v{d.program.rulesVersion} {d.program.activatedAt ? `· verrouillées depuis le ${fmtDate(d.program.activatedAt)}` : '· modifiables avant activation'}</p>
        <div className="mt-3 grid gap-2 sm:flex sm:flex-wrap">
          {NEXT[d.status].map((n) => (
            <button key={n.to} className={`btn ${n.danger ? 'btn-danger' : 'btn-primary'}`}
                    onClick={() => { if (!n.danger || confirm('La fermeture est définitive. Continuer ?')) act(() => api(`/v1/admin/merchants/${id}/status`, { method: 'POST', body: { status: n.to } }), 'État mis à jour.'); }}>{n.label}</button>
          ))}
        </div>
        <label className="label mt-4" htmlFor="sub">Abonnement (suivi manuel, aucun paiement automatique)</label>
        <select id="sub" className="field" value={d.subscriptionStatus} onChange={(e) => act(() => api(`/v1/admin/merchants/${id}`, { method: 'PATCH', body: { subscriptionStatus: e.target.value } }), 'Statut d’abonnement mis à jour.')}>
          {Object.entries(SUB).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </section>

      <section className="panel" aria-labelledby="lg">
        <h2 id="lg" className="font-display text-xl">Logo</h2>
        <div className="mt-3 flex flex-wrap items-center gap-4">
          <div className="grid h-20 w-20 place-items-center overflow-hidden rounded-full border border-line bg-white" aria-label="Logo actuel">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {d.logoUrl ? <img src={d.logoUrl} alt={`Logo de ${d.name}`} className="h-full w-full object-cover" /> : <span className="text-xs text-muted">Aucun</span>}
          </div>
          {preview && (
            <div className="grid h-20 w-20 place-items-center overflow-hidden rounded-full border-2 border-accent bg-white" aria-label="Aperçu du nouveau logo">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={preview} alt="Aperçu du nouveau logo" className="h-full w-full object-cover" />
            </div>
          )}
        </div>
        <label className="label mt-3" htmlFor="lf">Nouveau logo (PNG, JPEG ou WebP, 512 Ko max)</label>
        <input id="lf" type="file" accept="image/png,image/jpeg,image/webp" className="field !py-2" onChange={(e) => pick(e.target.files?.[0] ?? null)} />
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <button className="btn btn-primary" disabled={!file} onClick={() => act(async () => { await uploadBinary(`/v1/admin/merchants/${id}/logo`, file!); pick(null); }, 'Logo mis à jour.')}>Téléverser ce logo</button>
          <button className="btn btn-ghost" disabled={!d.logoUrl} onClick={() => act(() => api(`/v1/admin/merchants/${id}/logo`, { method: 'DELETE' }), 'Logo supprimé.')}>Supprimer le logo</button>
        </div>
      </section>

      <section className="panel" aria-labelledby="qr">
        <h2 id="qr" className="font-display text-xl">QR d’inscription et affiche A5</h2>
        <p className="mt-1 break-all text-sm text-muted">Le QR pointe vers l’URL stable : <strong>{d.publicUrl}</strong></p>
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <a className="btn btn-ghost" href={`/api/v1/admin/merchants/${id}/qr.png`}>QR (PNG)</a>
          <a className="btn btn-ghost" href={`/api/v1/admin/merchants/${id}/qr.svg`}>QR (SVG)</a>
          <a className="btn btn-primary" href={`/api/v1/admin/merchants/${id}/poster.svg?${q}`}>Affiche A5 (SVG)</a>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <div><label className="label" htmlFor="pt">Titre de l’affiche</label><input id="pt" className="field" maxLength={40} value={poster.title} onChange={(e) => setPoster({ ...poster, title: e.target.value })} placeholder={d.name} /></div>
          <div><label className="label" htmlFor="ps">Sous-titre</label><input id="ps" className="field" maxLength={90} value={poster.subtitle} onChange={(e) => setPoster({ ...poster, subtitle: e.target.value })} placeholder={d.offerText} /></div>
        </div>
        <p className="mt-2 text-xs text-muted">Testez le QR imprimé et à l’écran avant diffusion. Les QR du visuel de démonstration ne sont pas opérationnels.</p>
      </section>

      <section className="panel" aria-labelledby="eq">
        <h2 id="eq" className="font-display text-xl">Gérant et accès</h2>
        <ul className="mt-2 divide-y divide-line text-sm">
          {d.members.map((m) => <li key={m.id} className="flex justify-between gap-2 py-2"><span className="min-w-0 break-words [overflow-wrap:anywhere]">{m.email}</span><span className="shrink-0 text-muted">{m.role} · {m.status}</span></li>)}
          {d.invitations.filter((i) => i.status === 'PENDING').map((i) => <li key={i.id} className="flex justify-between gap-2 py-2"><span className="min-w-0 [overflow-wrap:anywhere]">{i.email}</span><span className="shrink-0 text-warn">invité · {i.role}</span></li>)}
        </ul>
        <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); act(async () => { await api(`/v1/admin/merchants/${id}/invitations`, { method: 'POST', body: { email: mgr, role: 'MANAGER' } }); setMgr(''); }, 'Invitation gérant créée.'); }}>
          <label className="sr-only" htmlFor="mg">E-mail du gérant</label>
          <input id="mg" type="email" className="field" placeholder="gerant@commerce.fr" value={mgr} onChange={(e) => setMgr(e.target.value)} required />
          <button className="btn btn-primary shrink-0">Inviter</button>
        </form>
      </section>

      <section className="panel" aria-labelledby="au">
        <h2 id="au" className="font-display text-xl">Audit des interventions</h2>
        <ul className="mt-2 divide-y divide-line text-sm">{audit.map((a) => <li key={a.id} className="flex justify-between gap-2 py-2"><code className="break-all">{a.action}</code><span className="shrink-0 text-muted">{fmtDate(a.createdAt)}</span></li>)}</ul>
        {audit.length === 0 && <p className="text-sm text-muted">Aucune intervention.</p>}
      </section>
    </main>
  );
}
