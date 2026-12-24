'use client';
import { Archive, CalendarClock, Copy, Megaphone, Plus, Send, Ticket, Users, XCircle } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, api, fmtDate } from '@/lib/api';
import { Tabs } from '@/components/kit';
import { TemplateEditor } from '@/components/TemplateEditor';
import { Badge, Dialog, EmptyState, Loading, Notice, PageHeader, Skeleton, Spinner } from '@/components/ui';
import { useProMe } from '@/lib/proContext';

interface Campaign { id: string; name: string; title: string; body: string; segment: string; segmentParams: Record<string, number> | null; channel: 'EMAIL' | 'EMAIL_ONLY' | 'IN_APP'; status: string; scheduledAt: string | null; sentAt: string | null; recipients: number; createdAt: string }
interface Auto { kind: string; enabled: boolean; delayDays: number; title: string; body: string; channel: 'EMAIL' | 'IN_APP'; service: boolean; managedBy?: string | null }
interface Coupon { id: string; code: string; name: string; description: string | null; conditions: string | null; validFrom: string | null; validTo: string | null; maxUses: number | null; perCardLimit: number | null; usedCount: number; status: string }
const CHANNEL: Record<string, string> = { IN_APP: 'Messagerie', EMAIL_ONLY: 'E-mail', EMAIL: 'E-mail + messagerie' };
const VARS: [string, string][] = [['firstName', 'Prénom (facultatif)'], ['merchantName', 'Nom du commerce'], ['remaining', 'Passages restants'], ['reward', 'Cadeau'], ['endDate', 'Date de fin réelle']];
/** Date locale saisie (datetime-local) interpretee dans le FUSEAU DU COMMERCE, convertie en UTC. */
function localToUtc(local: string, tz: string) {
  const [d, t] = local.split('T'); const [y, mo, da] = d.split('-').map(Number); const [h, mi] = (t ?? '00:00').split(':').map(Number);
  const guess = Date.UTC(y, mo - 1, da, h, mi);
  const off = (ts: number) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(ts)).map((x) => [x.type, Number(x.value)])); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ts / 1000) * 1000; };
  let t0 = guess - off(guess); const o2 = off(t0); if (o2 !== off(guess)) t0 = guess - o2; return new Date(t0);
}
const SEG: Record<string, string> = { CARDS: 'Clients sélectionnés', ALL: 'Tous les clients consentants', NEW: 'Nouveaux clients', REGULAR: 'Clients réguliers', INACTIVE: 'Clients inactifs', NEAR_REWARD: 'Proches d’un cadeau', REWARD_AVAILABLE: 'Cadeau disponible', LAST_VISIT: 'Selon la dernière visite' };
const ST: Record<string, { l: string; t: 'neutral' | 'cyan' | 'ok' | 'warn' | 'danger' }> = { DRAFT: { l: 'Brouillon', t: 'neutral' }, SCHEDULED: { l: 'Programmée', t: 'cyan' }, SENDING: { l: 'Envoi…', t: 'warn' }, SENT: { l: 'Envoyée', t: 'ok' }, CANCELLED: { l: 'Annulée', t: 'danger' }, ARCHIVED: { l: 'Archivée', t: 'neutral' } };
const AUTO: Record<string, [string, string]> = {
  WELCOME: ['Message de bienvenue', 'Envoyé après l’inscription (délai en jours).'], INACTIVE: ['Relance des inactifs', 'Envoyé une fois par période d’inactivité (après N jours sans visite).'],
  ONE_LEFT: ['Plus qu’un tampon', 'Envoyé quand il ne manque plus qu’un passage.'], REWARD_AVAILABLE: ['Cadeau disponible', 'Notification de service, une fois par cadeau.'], PROMO: ['Promotion spéciale', 'Envoyée une fois à l’activation (puis à chaque modification).'],
};
interface Tpl { key: string; lang: 'fr' | 'en' | 'ar'; label: string; kind: 'service' | 'promotional'; vars: Record<string, string>; default: { subject: string; body: string }; published: { subject: string; body: string; at: string | null } | null; draft: { subject: string; body: string } | null; status: 'DRAFT' | 'PUBLISHED' | 'DEFAULT' }
const EMPTY_C = { name: '', title: '', body: '', segment: 'ALL', days: '30', minVisits: '3', missing: '2', minDays: '0', maxDays: '60', channel: 'IN_APP', startAt: '', endAt: '' };

export default function Marketing() {
  const me = useProMe();
  const [tab, setTab] = useState<'campaigns' | 'automations' | 'coupons' | 'models'>('campaigns');
  const [cards, setCards] = useState<string[]>([]);
  const [tpls, setTpls] = useState<Tpl[] | null>(null);
  const [tplLang, setTplLang] = useState<'fr' | 'en' | 'ar'>('fr');
  const [modelKey, setModelKey] = useState('M_MISSED');
  const [pv, setPv] = useState<{ html: string; errors: string[]; endDateMissing: boolean; subject: string } | null>(null);
  const [view, setView] = useState<'mobile' | 'desktop'>('mobile');
  const [camps, setCamps] = useState<Campaign[] | null>(null);
  const [autos, setAutos] = useState<Auto[] | null>(null);
  const [coupons, setCoupons] = useState<Coupon[] | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<{ id?: string; f: typeof EMPTY_C } | null>(null);
  const [aud, setAud] = useState<{ recipients: number; consenting: number; totalCards: number; selected: number | null; excluded?: { noConsent: number; emailNotVerified: number; outsideSegment: number } } | null>(null);
  const [sched, setSched] = useState<{ id: string; at: string } | null>(null);
  const [cp, setCp] = useState<null | { code: string; name: string; description: string; conditions: string; validFrom: string; validTo: string; maxUses: string; perCardLimit: string }>(null);
  const [hist, setHist] = useState<{ c: Coupon; rows: { id: string; at: string; cardRef: string | null; actor: string }[] } | null>(null);
  const load = useCallback(() => {
    api<Campaign[]>('/v1/manager/campaigns').then(setCamps).catch(() => setCamps([]));
    api<Auto[]>('/v1/manager/automations').then(setAutos).catch(() => setAutos([]));
    api<Coupon[]>('/v1/manager/coupons').then(setCoupons).catch(() => setCoupons([]));
  }, []);
  useEffect(() => { load(); }, [load]);
  async function act(fn: () => Promise<unknown>, ok: string | ((r: unknown) => string)) {
    setBusy(true); setMsg(null);
    try { const r = await fn(); setMsg({ ok: true, t: typeof ok === 'function' ? ok(r) : ok }); load(); return true; } catch (e) { setMsg({ ok: false, t: e instanceof ApiError ? e.message : 'Erreur' }); return false; } finally { setBusy(false); }
  }
  const params = (f: typeof EMPTY_C) => ({ CARDS: { cardIds: cards }, NEW: { days: +f.days }, INACTIVE: { days: +f.days }, REGULAR: { minVisits: +f.minVisits }, NEAR_REWARD: { missing: +f.missing }, LAST_VISIT: { minDays: +f.minDays, maxDays: +f.maxDays } } as Record<string, Record<string, number | string[]>>)[f.segment] ?? {};
  useEffect(() => {
    if (!edit) return;
    const h = setTimeout(() => api<typeof aud>('/v1/manager/campaigns/audience', { method: 'POST', body: { segment: edit.f.segment, segmentParams: params(edit.f), channel: edit.f.channel } }).then(setAud).catch(() => setAud(null)), 300);
    return () => clearTimeout(h);
  }, [edit]); // eslint-disable-line react-hooks/exhaustive-deps
  // Messages a des clients choisis (fiche client ou liste) : meme editeur, prerempli pour ces cartes seulement.
  useEffect(() => {
    try { const raw = sessionStorage.getItem('cc-msg-cards'); if (raw) { sessionStorage.removeItem('cc-msg-cards'); const ids = JSON.parse(raw) as string[]; if (ids.length) { setCards(ids); setEdit({ f: { ...EMPTY_C, segment: 'CARDS', name: ids.length === 1 ? 'Message à un client' : `Message à ${ids.length} clients` } }); } } } catch { /* stockage indisponible */ }
    api<Tpl[]>('/v1/manager/message-templates').then(setTpls).catch(() => undefined);
  }, []);
  // Apercu mobile/ordinateur avec donnees fictives, controle des variables.
  useEffect(() => {
    if (!edit) { setPv(null); return; }
    const h = setTimeout(() => api<NonNullable<typeof pv>>('/v1/manager/campaigns/preview', { method: 'POST', body: { title: edit.f.title, body: edit.f.body, lang: tplLang, endAt: edit.f.endAt ? localToUtc(edit.f.endAt, me.merchant!.timezone).toISOString() : null } }).then(setPv).catch(() => setPv(null)), 350);
    return () => clearTimeout(h);
  }, [edit, tplLang]); // eslint-disable-line react-hooks/exhaustive-deps
  const ef = (k: keyof typeof EMPTY_C) => ({ value: edit?.f[k] ?? '', onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setEdit((x) => x && { ...x, f: { ...x.f, [k]: e.target.value } }) });
  const writable = me.merchant!.status === 'ACTIVE';

  return (
    <div>
      <PageHeader title="Marketing" subtitle="Campagnes, automatisations et coupons. Les messages commerciaux ne partent qu’aux clients ayant accepté vos offres, avec un plafond d’envois hebdomadaire et une désinscription en un clic." />
      {msg && <Notice tone={msg.ok ? 'ok' : 'danger'} className="mb-4">{msg.t}</Notice>}
      {!writable && <Notice tone="warn" className="mb-4">Le commerce doit être actif pour envoyer des campagnes ; vous pouvez préparer vos brouillons.</Notice>}
      <Tabs label="Marketing" value={tab} onChange={setTab} tabs={[['campaigns', 'Campagnes'], ['models', 'Modèles'], ['automations', 'Automatisations'], ['coupons', 'Coupons']]} />

      {tab === 'models' && (
        <div>
          <Notice tone="info" live={false} className="mb-4">Six modèles personnalisables (objet, texte, langue). Variables : prénom facultatif, nom du commerce, passages restants, cadeau et date de fin réelle. Ces messages sont commerciaux : ils ne partent qu’aux clients consentants. Jamais de QR personnel ni de code de secours.</Notice>
          {!tpls ? <Loading><Skeleton className="h-64" /></Loading> : (<>
            <Tabs label="Modèle" tabs={[...new Map(tpls.map((t) => [t.key, t.label])).entries()].map(([k, l]) => [k, l] as [string, string])} value={modelKey} onChange={setModelKey} />
            <Tabs label="Langue" tabs={[['fr', 'Français'], ['en', 'English'], ['ar', 'العربية']] as [typeof tplLang, string][]} value={tplLang} onChange={setTplLang} />
            {(() => { const row = tpls.find((t) => t.key === modelKey && t.lang === tplLang); return row ? <TemplateEditor key={`${row.key}-${row.lang}`} row={row} onChanged={() => api<Tpl[]>('/v1/manager/message-templates').then(setTpls)} path={(a) => `/v1/manager/message-templates/${row.key}/${row.lang}${a ? `/${a}` : ''}`} testHint="Votre adresse e-mail" /> : null; })()}
          </>)}
        </div>
      )}

      {tab === 'campaigns' && (
        <>
          <div className="mb-4 flex justify-end"><button className="btn btn-primary" onClick={() => { setAud(null); setEdit({ f: EMPTY_C }); }}><Plus aria-hidden className="h-4 w-4" />Nouvelle campagne</button></div>
          {!camps ? <Loading><Skeleton className="h-40" /></Loading> : camps.length === 0 ? <EmptyState icon={<Megaphone className="h-5 w-5" />} title="Aucune campagne">Créez un message pour vos clients : nouveauté, offre du moment, fermeture exceptionnelle…</EmptyState> : (
            <ul className="space-y-3">{camps.map((c) => (
              <li key={c.id} className="panel">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0"><p className="font-bold text-ink">{c.name}</p><p className="text-sm text-muted">{c.title} · {SEG[c.segment]} · {c.channel === 'EMAIL' ? 'E-mail + messagerie' : 'Messagerie de la carte'}</p>
                    <p className="text-xs text-muted">{c.status === 'SENT' ? `Envoyée le ${fmtDate(c.sentAt!)} à ${c.recipients} client(s)` : c.status === 'SCHEDULED' ? `Programmée le ${fmtDate(c.scheduledAt!)}` : `Créée le ${fmtDate(c.createdAt)}`}</p></div>
                  <Badge tone={ST[c.status].t} dot>{ST[c.status].l}</Badge>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {c.status === 'DRAFT' && <>
                    <button className="btn btn-primary btn-sm" disabled={busy || !writable} onClick={() => act(() => api<{ sent: number }>(`/v1/manager/campaigns/${c.id}/publish`, { method: 'POST' }), (r) => `Campagne envoyée à ${(r as { sent: number }).sent} client(s).`)}><Send aria-hidden className="h-4 w-4" />Envoyer</button>
                    <button className="btn btn-ghost btn-sm" disabled={!writable} onClick={() => setSched({ id: c.id, at: new Date(Date.now() + 3600_000).toISOString().slice(0, 16) })}><CalendarClock aria-hidden className="h-4 w-4" />Programmer</button>
                    <button className="btn btn-ghost btn-sm" onClick={() => { const p = c.segmentParams ?? {}; setAud(null); setEdit({ id: c.id, f: { ...EMPTY_C, name: c.name, title: c.title, body: c.body, segment: c.segment, channel: c.channel, days: String(p.days ?? 30), minVisits: String(p.minVisits ?? 3), missing: String(p.missing ?? 2), minDays: String(p.minDays ?? 0), maxDays: String(p.maxDays ?? 60) } }); }}>Modifier</button>
                  </>}
                  {c.status === 'SCHEDULED' && <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => act(() => api(`/v1/manager/campaigns/${c.id}/cancel`, { method: 'POST' }), 'Programmation annulée : la campagne est revenue en brouillon.')}><XCircle aria-hidden className="h-4 w-4" />Annuler la programmation</button>}
                  <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => act(async () => { const r = await api<{ sent: boolean; to: string }>(`/v1/manager/campaigns/${c.id}/test`, { method: 'POST' }); if (!r.sent) throw new ApiError(0, 'ENVOI', 'Envoi de test impossible : l’envoi d’e-mails n’est pas disponible.'); return r; }, `Envoi de test adressé à ${me.user.email}.`)}>Envoi de test</button>
                  <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => act(() => api(`/v1/manager/campaigns/${c.id}/duplicate`, { method: 'POST' }), 'Campagne dupliquée en brouillon.')}><Copy aria-hidden className="h-4 w-4" />Dupliquer</button>
                  {!['SCHEDULED', 'SENDING', 'ARCHIVED'].includes(c.status) && <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => act(() => api(`/v1/manager/campaigns/${c.id}/archive`, { method: 'POST' }), 'Campagne archivée.')}><Archive aria-hidden className="h-4 w-4" />Archiver</button>}
                </div>
              </li>))}</ul>
          )}
        </>
      )}

      {tab === 'automations' && (!autos ? <Loading><Skeleton className="h-40" /></Loading> : (
        <ul className="grid gap-4 lg:grid-cols-2">{autos.map((a) => <AutomationCard key={a.kind} a={a} onSave={(b) => act(() => api(`/v1/manager/automations/${a.kind}`, { method: 'PATCH', body: b }), 'Automatisation enregistrée.')} />)}</ul>
      ))}

      {tab === 'coupons' && (
        <>
          <div className="mb-4 flex justify-end"><button className="btn btn-primary" onClick={() => setCp({ code: '', name: '', description: '', conditions: '', validFrom: '', validTo: '', maxUses: '', perCardLimit: '1' })}><Plus aria-hidden className="h-4 w-4" />Nouveau coupon</button></div>
          {!coupons ? <Loading><Skeleton className="h-40" /></Loading> : coupons.length === 0 ? <EmptyState icon={<Ticket className="h-5 w-5" />} title="Aucun coupon">Créez un code promotionnel indépendant des tampons, utilisable depuis le scanner.</EmptyState> : (
            <div className="panel-flush"><table className="tbl tbl-stack"><thead><tr><th>Code</th><th>Offre</th><th>Validité</th><th>Utilisations</th><th>Statut</th><th /></tr></thead>
              <tbody>{coupons.map((c) => <tr key={c.id}>
                <td data-label="Code" className="font-mono font-bold">{c.code}</td><td data-label="Offre">{c.name}<span className="block text-xs text-muted">{c.perCardLimit ? `${c.perCardLimit} par client` : 'Sans limite par client'}</span></td>
                <td data-label="Validité" className="text-sm">{c.validFrom ? new Date(c.validFrom).toLocaleDateString('fr-FR') : '—'} → {c.validTo ? new Date(c.validTo).toLocaleDateString('fr-FR') : '—'}</td>
                <td data-label="Utilisations" className="tnum">{c.usedCount}{c.maxUses ? ` / ${c.maxUses}` : ''}</td>
                <td data-label="Statut"><Badge tone={c.status === 'ACTIVE' ? 'ok' : c.status === 'PAUSED' ? 'warn' : 'neutral'}>{c.status === 'ACTIVE' ? 'Actif' : c.status === 'PAUSED' ? 'Suspendu' : 'Archivé'}</Badge></td>
                <td className="md:text-end">
                  <button className="btn btn-ghost btn-sm" onClick={async () => setHist({ c, rows: await api(`/v1/manager/coupons/${c.id}/redemptions`) })}>Historique</button>
                  {c.status !== 'ARCHIVED' && <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => act(() => api(`/v1/manager/coupons/${c.id}`, { method: 'PATCH', body: { status: c.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE' } }), 'Coupon mis à jour.')}>{c.status === 'ACTIVE' ? 'Suspendre' : 'Réactiver'}</button>}
                  {c.status !== 'ARCHIVED' && <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => act(() => api(`/v1/manager/coupons/${c.id}`, { method: 'PATCH', body: { status: 'ARCHIVED' } }), 'Coupon archivé.')}>Archiver</button>}
                </td></tr>)}</tbody></table></div>
          )}
          <p className="hint mt-3">Un coupon s’utilise depuis le scanner (onglet « Coupon »). Chaque utilisation est unique et tracée, même en cas de double validation.</p>
        </>
      )}

      <Dialog wide open={!!edit} onClose={() => !busy && setEdit(null)} title={edit?.id ? 'Modifier la campagne' : 'Nouvelle campagne'} description="Brouillon : rien n’est envoyé avant « Envoyer » ou « Programmer ».">
        {edit && <form className="grid gap-3 sm:grid-cols-2" onSubmit={async (e) => {
          e.preventDefault();
          const body = { name: edit.f.name, title: edit.f.title, body: edit.f.body, segment: edit.f.segment, segmentParams: params(edit.f), channel: edit.f.channel,
            startAt: edit.f.startAt ? localToUtc(edit.f.startAt, me.merchant!.timezone).toISOString() : null, endAt: edit.f.endAt ? localToUtc(edit.f.endAt, me.merchant!.timezone).toISOString() : null };
          if (await act(() => (edit.id ? api(`/v1/manager/campaigns/${edit.id}`, { method: 'PATCH', body }) : api('/v1/manager/campaigns', { method: 'POST', body })), 'Brouillon enregistré.')) setEdit(null);
        }}>
          <div><label className="label" htmlFor="k1">Nom interne</label><input id="k1" className="field" required minLength={2} maxLength={80} {...ef('name')} /></div>
          <div><label className="label" htmlFor="k2">Canal</label><select id="k2" className="field" {...ef('channel')}><option value="IN_APP">Messagerie</option><option value="EMAIL_ONLY">E-mail</option><option value="EMAIL">E-mail + messagerie</option></select></div>
          <div className="sm:col-span-2 grid gap-2 sm:grid-cols-2"><div><label className="label" htmlFor="kt">Modèle</label><select id="kt" className="field" defaultValue="" onChange={(e) => { const t = tpls?.find((x) => x.key === e.target.value && x.lang === tplLang); if (t) { const c = t.published ?? t.default; setEdit((x) => x && { ...x, f: { ...x.f, title: c.subject, body: c.body } }); } }}><option value="">Rédiger librement</option>{[...new Map((tpls ?? []).map((t) => [t.key, t.label])).entries()].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
            <div><label className="label" htmlFor="kl">Langue du message</label><select id="kl" className="field" value={tplLang} onChange={(e) => setTplLang(e.target.value as typeof tplLang)}><option value="fr">Français</option><option value="en">English</option><option value="ar">العربية</option></select></div></div>
          <div className="sm:col-span-2"><label className="label" htmlFor="k3">Titre</label><input id="k3" className="field" required minLength={2} maxLength={120} {...ef('title')} /></div>
          <div className="sm:col-span-2"><label className="label" htmlFor="k4">Message</label><textarea id="k4" className="field !min-h-[120px] py-3" required minLength={2} maxLength={2000} dir={tplLang === 'ar' ? 'rtl' : 'ltr'} {...ef('body')} />
            <div className="mt-1 flex flex-wrap gap-1.5">{VARS.map(([v, d]) => <button key={v} type="button" title={d} onClick={() => setEdit((x) => x && { ...x, f: { ...x.f, body: `${x.f.body}{{${v}}}` } })} className="rounded-lg bg-paper px-2 py-1 font-mono text-xs ring-1 ring-inset ring-line">{`{{${v}}}`}</button>)}</div></div>
          <div className="sm:col-span-2"><label className="label" htmlFor="k5">Audience</label><select id="k5" className="field" {...ef('segment')}>{Object.entries(SEG).filter(([k]) => k !== 'CARDS' || cards.length > 0).map(([k, v]) => <option key={k} value={k}>{k === 'CARDS' ? `${v} (${cards.length})` : v}</option>)}</select></div>
          {(edit.f.segment === 'NEW' || edit.f.segment === 'INACTIVE') && <div><label className="label" htmlFor="k6">{edit.f.segment === 'NEW' ? 'Inscrits depuis moins de (jours)' : 'Sans visite depuis (jours)'}</label><input id="k6" type="number" min={1} max={365} className="field" {...ef('days')} /></div>}
          {edit.f.segment === 'REGULAR' && <div><label className="label" htmlFor="k7">Visites minimum (90 j)</label><input id="k7" type="number" min={1} max={100} className="field" {...ef('minVisits')} /></div>}
          {edit.f.segment === 'NEAR_REWARD' && <div><label className="label" htmlFor="k8">Tampons manquants au plus</label><input id="k8" type="number" min={1} max={10} className="field" {...ef('missing')} /></div>}
          {edit.f.segment === 'LAST_VISIT' && <><div><label className="label" htmlFor="k9">Dernière visite il y a au moins (j)</label><input id="k9" type="number" min={0} className="field" {...ef('minDays')} /></div><div><label className="label" htmlFor="k10">et au plus (j)</label><input id="k10" type="number" min={1} className="field" {...ef('maxDays')} /></div></>}
          <div><label className="label" htmlFor="k11">Début de l’offre (facultatif)</label><input id="k11" type="datetime-local" className="field" {...ef('startAt')} /></div>
          <div><label className="label" htmlFor="k12">Fin de l’offre (facultatif)</label><input id="k12" type="datetime-local" className="field" {...ef('endAt')} /></div>
          <div className="rounded-2xl bg-paper p-3 text-sm sm:col-span-2" aria-live="polite"><Users aria-hidden className="me-1 inline h-4 w-4 text-brand" />{aud ? <><strong data-testid="aud-recipients">{aud.recipients}</strong> destinataire(s) éligible(s) — {aud.consenting} client(s) sur {aud.totalCards} ont accepté vos offres.{aud.excluded && (aud.excluded.noConsent > 0 || aud.excluded.emailNotVerified > 0 || aud.excluded.outsideSegment > 0) && <span className="mt-1 block text-muted">Exclus : {aud.excluded.noConsent} sans accord aux offres · {aud.excluded.emailNotVerified} adresse e-mail non vérifiée · {aud.excluded.outsideSegment} hors audience.</span>}</> : 'Calcul de l’audience…'}</div>
          <div className="rounded-2xl border border-line p-3 sm:col-span-2"><div className="flex items-center justify-between gap-2"><p className="text-xs font-bold uppercase text-muted">Aperçu (données fictives)</p>
            <span className="flex gap-1">{(['mobile', 'desktop'] as const).map((v) => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`min-h-[36px] rounded-lg px-2.5 text-xs font-bold ${view === v ? 'bg-brand text-white' : 'bg-paper text-muted'}`}>{v === 'mobile' ? 'Mobile' : 'Ordinateur'}</button>)}</span></div>
            {pv && pv.errors.length > 0 && <Notice tone="danger" live={false} className="mt-2"><ul className="list-disc ps-4">{pv.errors.map((er) => <li key={er}>{er}</li>)}</ul></Notice>}
            {pv?.endDateMissing && <Notice tone="warn" live={false} className="mt-2">Ce message utilise {'{{endDate}}'} : renseignez la fin de l’offre ci-dessus (aucune échéance n’est inventée).</Notice>}
            <div className="mt-2 overflow-auto rounded-xl bg-[#FAF5E9] p-2"><iframe title="Aperçu du message" sandbox="" srcDoc={pv?.html ?? ''} className="mx-auto block h-[420px] border-0 bg-white" style={{ width: view === 'mobile' ? 375 : '100%', maxWidth: '100%' }} /></div></div>
          <button className="btn btn-primary sm:col-span-2" disabled={busy}>{busy ? <Spinner /> : null}Enregistrer le brouillon</button>
        </form>}
      </Dialog>
      <Dialog open={!!sched} onClose={() => setSched(null)} title="Programmer l’envoi">
        {sched && <form className="grid gap-3" onSubmit={async (e) => { e.preventDefault(); if (await act(() => api(`/v1/manager/campaigns/${sched.id}/schedule`, { method: 'POST', body: { at: localToUtc(sched.at, me.merchant!.timezone).toISOString() } }), 'Campagne programmée.')) setSched(null); }}>
          <label className="label" htmlFor="sa">Date et heure d’envoi (fuseau du commerce : {me.merchant!.timezone})</label><input id="sa" type="datetime-local" className="field" required value={sched.at} onChange={(e) => setSched({ ...sched, at: e.target.value })} />
          <button className="btn btn-primary" disabled={busy}>Programmer</button></form>}
      </Dialog>
      <Dialog wide open={!!cp} onClose={() => setCp(null)} title="Nouveau coupon">
        {cp && <form className="grid gap-3 sm:grid-cols-2" onSubmit={async (e) => { e.preventDefault();
          if (await act(() => api('/v1/manager/coupons', { method: 'POST', body: { code: cp.code, name: cp.name, description: cp.description || null, conditions: cp.conditions || null, validFrom: cp.validFrom ? new Date(cp.validFrom).toISOString() : null, validTo: cp.validTo ? new Date(`${cp.validTo}T23:59:59`).toISOString() : null, maxUses: cp.maxUses ? Number(cp.maxUses) : null, perCardLimit: cp.perCardLimit ? Number(cp.perCardLimit) : null } }), 'Coupon créé.')) setCp(null); }}>
          <div><label className="label" htmlFor="q1">Code</label><input id="q1" className="field font-mono uppercase" required pattern="[A-Za-z0-9\-]{3,24}" value={cp.code} onChange={(e) => setCp({ ...cp, code: e.target.value.toUpperCase() })} /></div>
          <div><label className="label" htmlFor="q2">Nom de l’offre</label><input id="q2" className="field" required maxLength={80} value={cp.name} onChange={(e) => setCp({ ...cp, name: e.target.value })} /></div>
          <div className="sm:col-span-2"><label className="label" htmlFor="q3">Description</label><input id="q3" className="field" maxLength={400} value={cp.description} onChange={(e) => setCp({ ...cp, description: e.target.value })} /></div>
          <div className="sm:col-span-2"><label className="label" htmlFor="q4">Conditions</label><input id="q4" className="field" maxLength={600} value={cp.conditions} onChange={(e) => setCp({ ...cp, conditions: e.target.value })} /></div>
          <div><label className="label" htmlFor="q5">Valable du</label><input id="q5" type="date" className="field" value={cp.validFrom} onChange={(e) => setCp({ ...cp, validFrom: e.target.value })} /></div>
          <div><label className="label" htmlFor="q6">au</label><input id="q6" type="date" className="field" value={cp.validTo} onChange={(e) => setCp({ ...cp, validTo: e.target.value })} /></div>
          <div><label className="label" htmlFor="q7">Utilisations maximum (total)</label><input id="q7" type="number" min={1} className="field" value={cp.maxUses} onChange={(e) => setCp({ ...cp, maxUses: e.target.value })} placeholder="Illimité" /></div>
          <div><label className="label" htmlFor="q8">Par client</label><input id="q8" type="number" min={1} className="field" value={cp.perCardLimit} onChange={(e) => setCp({ ...cp, perCardLimit: e.target.value })} placeholder="Illimité" /><p className="hint">« 1 » = usage unique par client (carte scannée obligatoire).</p></div>
          <button className="btn btn-primary sm:col-span-2" disabled={busy}>Créer le coupon</button></form>}
      </Dialog>
      <Dialog open={!!hist} onClose={() => setHist(null)} title={`Utilisations de ${hist?.c.code ?? ''}`}>
        {hist && (hist.rows.length === 0 ? <p className="text-sm text-muted">Aucune utilisation.</p> : <ul className="divide-y divide-line text-sm">{hist.rows.map((r) => <li key={r.id} className="flex justify-between gap-2 py-2"><span>{r.cardRef ? `Carte …${r.cardRef}` : 'Sans carte'} · {r.actor}</span><span className="text-muted">{fmtDate(r.at)}</span></li>)}</ul>)}
      </Dialog>
    </div>
  );
}

function AutomationCard({ a, onSave }: { a: Auto; onSave: (b: Partial<Auto>) => void }) {
  const [f, setF] = useState(a);
  useEffect(() => setF(a), [a]);
  if (a.managedBy) return (
    <li className="panel"><p className="font-bold text-ink">{AUTO[a.kind][0]}</p><p className="mt-1 text-sm text-muted">Cette relance est gérée dans <strong>Relance inactifs</strong> : une seule règle (15, 30, 45, 60 jours ou délai personnalisé), un seul historique, un seul rappel par période d’inactivité.</p><a className="btn btn-ghost btn-sm mt-3" href="/pro/relance">Ouvrir Relance inactifs</a></li>
  );
  return (
    <li className="panel">
      <div className="flex items-start justify-between gap-3"><div><p className="font-bold text-ink">{AUTO[a.kind][0]}</p><p className="text-sm text-muted">{AUTO[a.kind][1]}</p></div>
        <label className="flex min-h-[44px] items-center gap-2 text-sm font-bold"><input type="checkbox" className="h-5 w-5 accent-[var(--brand)]" checked={f.enabled} onChange={(e) => { setF({ ...f, enabled: e.target.checked }); onSave({ enabled: e.target.checked }); }} />{f.enabled ? 'Active' : 'Inactive'}</label></div>
      {a.service && <Badge tone="brand">Notification de service</Badge>}
      <form className="mt-3 grid gap-2" onSubmit={(e) => { e.preventDefault(); onSave({ title: f.title, body: f.body, delayDays: f.delayDays, channel: f.channel }); }}>
        <input className="field" aria-label="Titre" maxLength={120} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
        <textarea className="field !min-h-[80px] py-2" aria-label="Message" maxLength={1000} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
        <div className="grid grid-cols-2 gap-2">
          {(a.kind === 'WELCOME' || a.kind === 'INACTIVE') && <label className="text-xs font-bold text-muted">Délai (jours)<input type="number" min={0} max={365} className="field" value={f.delayDays} onChange={(e) => setF({ ...f, delayDays: Number(e.target.value) })} /></label>}
          <label className="text-xs font-bold text-muted">Canal<select className="field" value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value as Auto['channel'] })}><option value="IN_APP">Messagerie</option><option value="EMAIL">E-mail + messagerie</option></select></label>
        </div>
        <button className="btn btn-ghost btn-sm justify-self-start">Enregistrer le texte</button>
      </form>
    </li>
  );
}
