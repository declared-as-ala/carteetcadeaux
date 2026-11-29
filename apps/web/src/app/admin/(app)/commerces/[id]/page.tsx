'use client';
import { ArrowLeft, Download, ImageUp, Lock, Printer, QrCode, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { use, useCallback, useEffect, useState } from 'react';
import { useRealtime } from '@/lib/realtime';
import { ApiError, api, fmtDate, uploadBinary } from '@/lib/api';
import { Badge, Dialog, Loading, MERCHANT_STATUS, Notice, PageHeader, Skeleton, Spinner, StatusBadge } from '@/components/ui';

interface Detail {
  id: string; slug: string; name: string; status: 'PREPARATION' | 'ACTIVE' | 'SUSPENDED' | 'CLOSED'; subscriptionStatus: string; publicUrl: string;
  primaryColor: string; accentColor: string; timezone: string; offerText: string; termsText: string; logoUrl: string | null;
  program: { threshold: number; rewardLabel: string; eligibilityText: string; rulesVersion: number; activatedAt: string | null };
  invitations: { id: string; email: string; role: string; status: string }[]; members: { id: string; email: string; role: string; status: string }[];
}
interface Audit { id: string; action: string; createdAt: string; metadata?: unknown }
const NEXT: Record<string, { to: string; label: string; danger?: boolean }[]> = {
  PREPARATION: [{ to: 'ACTIVE', label: 'Activer (verrouille le seuil)' }, { to: 'CLOSED', label: 'Fermer', danger: true }],
  ACTIVE: [{ to: 'SUSPENDED', label: 'Suspendre' }, { to: 'CLOSED', label: 'Fermer', danger: true }],
  SUSPENDED: [{ to: 'ACTIVE', label: 'Réactiver' }, { to: 'CLOSED', label: 'Fermer', danger: true }],
  CLOSED: [],
};
const BEHAVIOR: Record<string, string> = {
  PREPARATION: 'Paramétrage et tests ; la page publique ne propose pas d’inscription réelle.',
  ACTIVE: 'Inscriptions, achats et utilisation des cadeaux autorisés.',
  SUSPENDED: 'Consultation et support ; aucune écriture. Les soldes sont conservés.',
  CLOSED: 'Page explicative ; écritures bloquées. Conservation selon la politique à définir.',
};
const SUB: Record<string, string> = { NONE: 'Aucun', TRIAL: 'Essai', ACTIVE: 'Actif', PAST_DUE: 'Impayé', CANCELLED: 'Résilié' };
const TOC = [['etat', 'État du service'], ['marque', 'Marque & programme'], ['logo', 'Logo'], ['qr', 'QR & affiche A5'], ['equipe', 'Gérant & accès'], ['audit', 'Audit']];

export default function MerchantDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [d, setD] = useState<Detail | null>(null);
  const [audit, setAudit] = useState<Audit[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [mgr, setMgr] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [poster, setPoster] = useState({ title: '', subtitle: '' });
  const [form, setForm] = useState<Partial<Detail & { threshold: number; rewardLabel: string; eligibilityText: string }>>({});
  const [confirmClose, setConfirmClose] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const x = await api<Detail>(`/v1/admin/merchants/${id}`);
      setD(x); setAudit(await api<Audit[]>(`/v1/admin/audit?merchantId=${id}&limit=30`));
      setForm({ name: x.name, primaryColor: x.primaryColor, accentColor: x.accentColor, offerText: x.offerText, termsText: x.termsText, timezone: x.timezone, threshold: x.program.threshold, rewardLabel: x.program.rewardLabel, eligibilityText: x.program.eligibilityText });
    } catch (e) { setMsg({ ok: false, t: e instanceof ApiError ? e.message : 'Erreur' }); }
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useRealtime({ 'merchant.status_changed': (e) => { if (e.merchantId === id) load(); } });

  async function act(fn: () => Promise<unknown>, ok: string) {
    setMsg(null); setBusy(true);
    try { await fn(); setMsg({ ok: true, t: ok }); await load(); } catch (e) { setMsg({ ok: false, t: e instanceof ApiError ? e.message : 'Erreur' }); } finally { setBusy(false); }
  }
  function pick(f: File | null) {
    setMsg(null); setFile(null); if (preview) URL.revokeObjectURL(preview); setPreview(null);
    if (!f) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type)) { setMsg({ ok: false, t: 'Format refusé : PNG, JPEG ou WebP uniquement (SVG non accepté).' }); return; }
    if (f.size > 512 * 1024) { setMsg({ ok: false, t: 'Fichier trop volumineux (512 Ko maximum).' }); return; }
    setFile(f); setPreview(URL.createObjectURL(f));
  }

  if (!d) return <div>{msg ? <Notice tone="danger">{msg.t}</Notice> : <Loading><Skeleton className="h-64" /></Loading>}</div>;
  const q = `title=${encodeURIComponent(poster.title)}&subtitle=${encodeURIComponent(poster.subtitle)}`;
  const locked = !!d.program.activatedAt;
  const sf = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: k === 'threshold' ? Number(e.target.value) : e.target.value });

  return (
    <div>
      <Link href="/admin/commerces" className="mb-3 inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink"><ArrowLeft aria-hidden className="h-4 w-4" />Commerces</Link>
      <PageHeader title={d.name} eyebrow={`/c/${d.slug}`} subtitle={<span className="flex flex-wrap items-center gap-2"><StatusBadge status={d.status} /><span>Règles v{d.program.rulesVersion} · abonnement {SUB[d.subscriptionStatus]} (suivi manuel)</span></span>} />
      {msg && <Notice tone={msg.ok ? 'ok' : 'danger'} className="mb-4">{msg.t}</Notice>}

      <div className="grid gap-6 lg:grid-cols-[13rem_1fr]">
        <nav aria-label="Sections" className="hidden lg:block"><ul className="sticky top-6 space-y-1">{TOC.map(([h, l]) => <li key={h}><a href={`#${h}`} className="flex min-h-[44px] items-center rounded-lg px-3 text-sm font-semibold text-muted hover:bg-card hover:text-ink">{l}</a></li>)}</ul></nav>

        <div className="min-w-0 space-y-5">
          <section id="etat" className="panel" aria-labelledby="st">
            <h2 id="st" className="font-display text-lg font-bold">État du service</h2>
            <p className="mt-1 text-sm text-muted">{BEHAVIOR[d.status]}</p>
            <div className="mt-3 grid gap-2 sm:flex sm:flex-wrap">
              {NEXT[d.status].map((n) => (
                <button key={n.to} disabled={busy} className={`btn ${n.danger ? 'btn-ghost !text-danger' : 'btn-primary'}`}
                        onClick={() => (n.danger ? setConfirmClose(true) : act(() => api(`/v1/admin/merchants/${id}/status`, { method: 'POST', body: { status: n.to } }), 'État mis à jour.'))}>{n.label}</button>
              ))}
              {d.status === 'CLOSED' && <Badge tone="danger">État final : aucune réouverture</Badge>}
            </div>
            <label className="label mt-4" htmlFor="sub">Abonnement (suivi manuel, aucun paiement automatique)</label>
            <select id="sub" className="field sm:max-w-xs" value={d.subscriptionStatus} onChange={(e) => act(() => api(`/v1/admin/merchants/${id}`, { method: 'PATCH', body: { subscriptionStatus: e.target.value } }), 'Statut d’abonnement mis à jour.')}>
              {Object.entries(SUB).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </section>

          <section id="marque" className="panel" aria-labelledby="mq">
            <h2 id="mq" className="font-display text-lg font-bold">Marque & programme</h2>
            <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); act(() => api(`/v1/admin/merchants/${id}`, { method: 'PATCH', body: { name: form.name, primaryColor: form.primaryColor, accentColor: form.accentColor, offerText: form.offerText, termsText: form.termsText, rewardLabel: form.rewardLabel, eligibilityText: form.eligibilityText, ...(locked ? {} : { threshold: form.threshold }) } }), 'Modifications enregistrées.'); }}>
              <div><label className="label" htmlFor="fn">Nom</label><input id="fn" className="field" value={form.name ?? ''} onChange={sf('name')} required autoComplete="off" /></div>
              <div><label className="label" htmlFor="fr">Libellé du cadeau</label><input id="fr" className="field" value={form.rewardLabel ?? ''} onChange={sf('rewardLabel')} required autoComplete="off" /></div>
              <div className="sm:col-span-2"><label className="label" htmlFor="fo">Offre affichée</label><input id="fo" className="field" value={form.offerText ?? ''} onChange={sf('offerText')} required autoComplete="off" /></div>
              <div><label className="label" htmlFor="fe">Éligibilité d’un tampon</label><input id="fe" className="field" value={form.eligibilityText ?? ''} onChange={sf('eligibilityText')} required autoComplete="off" /></div>
              <div><label className="label" htmlFor="ft">Seuil {locked && <Lock aria-hidden className="ml-1 inline h-3.5 w-3.5 text-gray" />}</label><input id="ft" type="number" className="field" value={form.threshold ?? 10} min={1} max={50} onChange={sf('threshold')} disabled={locked} aria-describedby="th" /><p id="th" className="hint">{locked ? 'Verrouillé : programme actif (migration explicite requise).' : 'Modifiable jusqu’à l’activation.'}</p></div>
              <div><label className="label" htmlFor="fp">Couleur principale</label><input id="fp" type="color" className="field !p-1.5" value={form.primaryColor ?? '#0b5743'} onChange={sf('primaryColor')} /></div>
              <div><label className="label" htmlFor="fa">Couleur d’accent</label><input id="fa" type="color" className="field !p-1.5" value={form.accentColor ?? '#e45906'} onChange={sf('accentColor')} /></div>
              <div className="sm:col-span-2"><label className="label" htmlFor="fc">Conditions du programme</label><textarea id="fc" className="field !min-h-[110px] py-3" value={form.termsText ?? ''} onChange={sf('termsText')} required /></div>
              <div className="sm:col-span-2"><button className="btn btn-primary" disabled={busy}>{busy ? <Spinner /> : null}Enregistrer</button></div>
            </form>
          </section>

          <section id="logo" className="panel" aria-labelledby="lg">
            <h2 id="lg" className="font-display text-lg font-bold">Logo</h2>
            <div className="mt-3 flex flex-wrap items-center gap-4">
              <div className="grid h-20 w-20 place-items-center overflow-hidden rounded-2xl border border-line bg-paper" aria-label="Logo actuel">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {d.logoUrl ? <img src={d.logoUrl} alt={`Logo de ${d.name}`} width={80} height={80} className="h-full w-full object-cover" /> : <span className="text-xs text-muted">Aucun</span>}
              </div>
              {preview && (
                <div className="grid h-20 w-20 place-items-center overflow-hidden rounded-2xl border-2 border-accent bg-paper" aria-label="Aperçu du nouveau logo">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={preview} alt="Aperçu du nouveau logo" width={80} height={80} className="h-full w-full object-cover" />
                </div>
              )}
            </div>
            <label className="label mt-3" htmlFor="lf">Nouveau logo (PNG, JPEG ou WebP, 512 Ko max)</label>
            <input id="lf" type="file" accept="image/png,image/jpeg,image/webp" className="field !py-2.5" onChange={(e) => pick(e.target.files?.[0] ?? null)} />
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <button className="btn btn-primary" disabled={!file || busy} onClick={() => act(async () => { await uploadBinary(`/v1/admin/merchants/${id}/logo`, file!); pick(null); }, 'Logo mis à jour.')}><ImageUp aria-hidden className="h-4 w-4" />Téléverser ce logo</button>
              <button className="btn btn-ghost" disabled={!d.logoUrl || busy} onClick={() => act(() => api(`/v1/admin/merchants/${id}/logo`, { method: 'DELETE' }), 'Logo supprimé.')}>Supprimer le logo</button>
            </div>
          </section>

          <section id="qr" className="panel" aria-labelledby="qrt">
            <h2 id="qrt" className="flex items-center gap-2 font-display text-lg font-bold"><QrCode aria-hidden className="h-[18px] w-[18px] text-brand" />QR d’inscription et affiche A5</h2>
            <p className="mt-1 break-all text-sm text-muted">Le QR pointe vers l’URL stable : <strong className="text-ink">{d.publicUrl}</strong></p>
            <div className="mt-3 grid gap-2 sm:grid-cols-3">
              <a className="btn btn-ghost" href={`/api/v1/admin/merchants/${id}/qr.png`}><Download aria-hidden className="h-4 w-4" />QR (PNG)</a>
              <a className="btn btn-ghost" href={`/api/v1/admin/merchants/${id}/qr.svg`}><Download aria-hidden className="h-4 w-4" />QR (SVG)</a>
              <a className="btn btn-primary" href={`/api/v1/admin/merchants/${id}/poster.svg?${q}`}><Printer aria-hidden className="h-4 w-4" />Affiche A5 (SVG)</a>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div><label className="label" htmlFor="pt">Titre de l’affiche</label><input id="pt" className="field" maxLength={40} value={poster.title} onChange={(e) => setPoster({ ...poster, title: e.target.value })} placeholder={d.name} autoComplete="off" /></div>
              <div><label className="label" htmlFor="ps">Sous-titre</label><input id="ps" className="field" maxLength={90} value={poster.subtitle} onChange={(e) => setPoster({ ...poster, subtitle: e.target.value })} placeholder={d.offerText} autoComplete="off" /></div>
            </div>
            <p className="hint">Testez le QR imprimé et à l’écran avant diffusion. Les QR du visuel de démonstration ne sont pas opérationnels.</p>
          </section>

          <section id="equipe" className="panel" aria-labelledby="eq">
            <h2 id="eq" className="font-display text-lg font-bold">Gérant et accès</h2>
            <ul className="mt-2 divide-y divide-line text-sm">
              {d.members.map((m) => <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5"><span className="min-w-0 [overflow-wrap:anywhere]">{m.email}</span><span className="flex gap-1.5"><Badge tone={m.role === 'MANAGER' ? 'brand' : 'neutral'}>{m.role === 'MANAGER' ? 'Gérant' : 'Salarié'}</Badge><Badge tone={m.status === 'ACTIVE' ? 'ok' : 'danger'} dot>{m.status === 'ACTIVE' ? 'Actif' : 'Révoqué'}</Badge></span></li>)}
              {d.invitations.filter((i) => i.status === 'PENDING').map((i) => <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5"><span className="min-w-0 [overflow-wrap:anywhere]">{i.email}</span><Badge tone="warn">Invité · {i.role === 'MANAGER' ? 'gérant' : 'salarié'}</Badge></li>)}
            </ul>
            <form className="mt-3 flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); act(async () => { await api(`/v1/admin/merchants/${id}/invitations`, { method: 'POST', body: { email: mgr, role: 'MANAGER' } }); setMgr(''); }, 'Invitation gérant créée.'); }}>
              <label className="sr-only" htmlFor="mg">E-mail du gérant</label>
              <input id="mg" type="email" className="field" placeholder="gerant@commerce.fr…" value={mgr} onChange={(e) => setMgr(e.target.value)} required autoComplete="off" spellCheck={false} />
              <button className="btn btn-primary shrink-0" disabled={busy}><UserPlus aria-hidden className="h-4 w-4" />Inviter</button>
            </form>
          </section>

          <section id="audit" className="panel" aria-labelledby="au">
            <h2 id="au" className="font-display text-lg font-bold">Audit des interventions</h2>
            <ul className="mt-2 divide-y divide-line text-sm">{audit.map((a) => <li key={a.id} className="flex flex-wrap justify-between gap-2 py-2.5"><code className="break-all text-[13px]">{a.action}</code><span className="shrink-0 text-muted">{fmtDate(a.createdAt)}</span></li>)}</ul>
            {audit.length === 0 && <p className="text-sm text-muted">Aucune intervention.</p>}
          </section>
        </div>
      </div>

      <Dialog open={confirmClose} onClose={() => setConfirmClose(false)} title="Fermer ce commerce ?"
              description={`La fermeture est définitive : les écritures sont bloquées et le commerce ne peut plus être réactivé (${MERCHANT_STATUS[d.status].label} → Fermé). Les soldes ne sont pas effacés.`}
              footer={<><button className="btn btn-danger" onClick={() => { setConfirmClose(false); act(() => api(`/v1/admin/merchants/${id}/status`, { method: 'POST', body: { status: 'CLOSED' } }), 'Commerce fermé.'); }}>Fermer définitivement</button><button className="btn btn-ghost" onClick={() => setConfirmClose(false)}>Annuler</button></>} />
    </div>
  );
}
