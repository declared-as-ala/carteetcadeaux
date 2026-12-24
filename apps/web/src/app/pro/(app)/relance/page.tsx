'use client';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, api, fmtDate } from '@/lib/api';
import { Tabs } from '@/components/kit';
import { TemplateEditor, TemplateRow } from '@/components/TemplateEditor';
import { Badge, Loading, Notice, PageHeader, Skeleton, Spinner } from '@/components/ui';

interface State {
  enabled: boolean; paused: boolean; includeExisting: boolean; enabledAt: string | null; merchantActive: boolean; days: number; note: string;
  audience: { inactive: number; eligible: number; excluded: { noConsent: number; emailNotVerified: number; alreadyReminded: number; inactiveBeforeActivation: number } };
  history: { counts: Record<string, number>; rows: { id: string; cardRef: string; status: string; reason: string | null; attempts: number; at: string }[] };
  templates: TemplateRow[];
}
const ST: Record<string, [string, 'ok' | 'warn' | 'danger' | 'neutral' | 'cyan']> = {
  PENDING: ['En attente', 'warn'], ACCEPTED: ['Accepté par le prestataire', 'ok'], SIMULATED: ['Simulé (aucun envoi réel)', 'neutral'], FAILED: ['Échec', 'danger'], SKIPPED: ['Non envoyé (plus éligible)', 'neutral'],
};
const LANGS = [['fr', 'Français'], ['en', 'English'], ['ar', 'العربية']] as const;

/** Relance automatique des clients inactifs depuis 30 jours : desactivee par defaut, audience visible avant activation, pause et historique. */
export default function Relance() {
  const [s, setS] = useState<State | null>(null);
  const [lang, setLang] = useState<'fr' | 'en' | 'ar'>('fr');
  const [busy, setBusy] = useState(false);
  const [includeExisting, setIncludeExisting] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const load = useCallback(() => api<State>('/v1/manager/inactivity').then((x) => { setS(x); setIncludeExisting(x.includeExisting); }).catch(() => undefined), []);
  useEffect(() => { load(); }, [load]);
  async function set(body: Record<string, boolean | number>, ok: string) {
    setBusy(true); setMsg(null);
    try { await api('/v1/manager/inactivity', { method: 'PUT', body }); setMsg({ ok: true, t: ok }); await load(); } catch (e) { setMsg({ ok: false, t: e instanceof ApiError ? e.message : 'Erreur' }); } finally { setBusy(false); }
  }
  if (!s) return <Loading><Skeleton className="h-64" /></Loading>;
  const a = s.audience;
  const row = s.templates.find((t) => t.lang === lang)!;
  return (
    <div className="max-w-5xl">
      <PageHeader title="Relance des clients inactifs" subtitle="Un message automatique, une seule fois, aux clients sans achat depuis 30 jours qui ont accepté vos offres." />
      {msg && <Notice tone={msg.ok ? 'ok' : 'danger'} className="mb-4">{msg.t}</Notice>}
      {!s.merchantActive && <Notice tone="warn" className="mb-4">Votre commerce n’est pas actif : aucune relance n’est envoyée.</Notice>}
      <section className="panel mb-5" aria-labelledby="st">
        <h2 id="st" className="flex flex-wrap items-center gap-2 text-lg font-bold">État <Badge tone={s.enabled ? (s.paused ? 'warn' : 'ok') : 'neutral'} dot>{s.enabled ? (s.paused ? 'En pause' : 'Active') : 'Désactivée'}</Badge></h2>
        <p className="mt-1 text-sm text-muted">{s.note}</p>
        <dl className="mt-4 grid gap-3 sm:grid-cols-4" data-testid="audience">
          <div className="rounded-2xl bg-paper p-3"><dt className="text-xs font-bold uppercase text-muted">Inactifs (30 j et +)</dt><dd className="tnum text-2xl font-extrabold">{a.inactive}</dd></div>
          <div className="rounded-2xl bg-brand-soft p-3"><dt className="text-xs font-bold uppercase text-brand">Destinataires éligibles</dt><dd className="tnum text-2xl font-extrabold text-brand" data-testid="eligible">{a.eligible}</dd></div>
          <div className="rounded-2xl bg-paper p-3 sm:col-span-2"><dt className="text-xs font-bold uppercase text-muted">Exclus</dt>
            <dd className="mt-1 text-sm">{a.excluded.noConsent} sans accord offres · {a.excluded.emailNotVerified} e-mail non vérifié · {a.excluded.alreadyReminded} déjà relancés{a.excluded.inactiveBeforeActivation ? ` · ${a.excluded.inactiveBeforeActivation} inactifs avant l’activation` : ''}</dd></div>
        </dl>
        <div className="mt-4 flex flex-wrap items-end gap-3"><div><label className="label" htmlFor="rd">Délai d’inactivité avant relance</label>
          <select id="rd" className="field" value={[15, 30, 45, 60].includes(s.days) ? String(s.days) : 'custom'} disabled={busy} onChange={(e) => { if (e.target.value !== 'custom') set({ days: Number(e.target.value) }, `Relance après ${e.target.value} jours sans achat.`); }}>
            {[15, 30, 45, 60].map((n) => <option key={n} value={n}>{n} jours</option>)}<option value="custom">Personnalisé{![15, 30, 45, 60].includes(s.days) ? ` (${s.days} j)` : ''}</option></select></div>
          <div><label className="label" htmlFor="rc">Délai personnalisé (jours)</label><input id="rc" type="number" min={7} max={365} className="field w-28" defaultValue={s.days} key={s.days} onBlur={(e) => { const n = Number(e.target.value); if (n >= 7 && n <= 365 && n !== s.days) set({ days: n }, `Relance après ${n} jours sans achat.`); }} /></div>
          <p className="hint max-w-md">Un seul rappel par période d’inactivité ; un achat remet le compteur à zéro.</p></div>
        {!s.enabled ? (
          <div className="mt-4 space-y-3">
            <label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-0.5 h-5 w-5 accent-[var(--brand)]" checked={includeExisting} onChange={(e) => setIncludeExisting(e.target.checked)} /><span>Inclure aussi les clients <strong>déjà inactifs</strong> à l’activation ({a.eligible + a.excluded.inactiveBeforeActivation} personne(s)). Sans cette case, seuls ceux qui deviennent inactifs après l’activation sont relancés : aucun envoi rétroactif.</span></label>
            <button className="btn btn-primary" disabled={busy || !s.merchantActive} onClick={() => { if (confirm('Activer la relance automatique ? Vérifiez l’aperçu du message ci-dessous.')) set({ enabled: true, includeExisting }, 'Relance activée.'); }}>{busy ? <Spinner /> : null}Activer la relance</button>
          </div>
        ) : (
          <div className="mt-4 flex flex-wrap gap-2">
            <button className="btn btn-ghost" disabled={busy} onClick={() => set({ paused: !s.paused }, s.paused ? 'Relance reprise.' : 'Relance mise en pause : aucun envoi tant qu’elle n’est pas reprise.')}>{s.paused ? 'Reprendre' : 'Mettre en pause'}</button>
            <button className="btn btn-quiet" disabled={busy} onClick={() => set({ enabled: false }, 'Relance désactivée.')}>Désactiver</button>
            {s.enabledAt && <span className="self-center text-sm text-muted">Active depuis le {fmtDate(s.enabledAt)}</span>}
          </div>
        )}
      </section>

      <section className="mb-5" aria-labelledby="mm"><h2 id="mm" className="mb-3 text-lg font-bold">Votre message</h2>
        <Tabs label="Langue" tabs={LANGS.map(([k, l]) => [k, l] as [typeof lang, string])} value={lang} onChange={setLang} />
        {row && <TemplateEditor key={row.lang} row={row} onChanged={load} path={(act) => `/v1/manager/inactivity/template/${row.lang}${act ? `/${act}` : ''}`} testHint="Votre adresse e-mail" />}
        <p className="hint mt-3">Le message est envoyé dans la langue de chaque client. Sans personnalisation, le modèle de la plateforme est utilisé. L’envoi de test part uniquement vers votre adresse.</p>
      </section>

      <section className="panel" aria-labelledby="hi"><h2 id="hi" className="text-lg font-bold">Historique des envois</h2>
        <p className="mt-1 text-sm text-muted">« Accepté par le prestataire » signifie que le serveur d’envoi a pris le message en charge ; la réception dans la boîte du client n’est pas garantie.</p>
        <p className="mt-2 flex flex-wrap gap-2 text-sm">{Object.entries(s.history.counts).map(([k, n]) => <Badge key={k} tone={ST[k]?.[1] ?? 'neutral'}>{ST[k]?.[0] ?? k} : {n}</Badge>)}{Object.keys(s.history.counts).length === 0 && <span className="text-muted">Aucun envoi pour l’instant.</span>}</p>
        {s.history.rows.length > 0 && <div className="panel-flush mt-3"><table className="tbl tbl-stack"><thead><tr><th>Date</th><th>Carte</th><th>Résultat</th></tr></thead>
          <tbody>{s.history.rows.map((r) => <tr key={r.id}><td data-label="Date" className="text-sm">{fmtDate(r.at)}</td><td data-label="Carte" className="font-mono text-sm">…{r.cardRef}</td>
            <td data-label="Résultat"><Badge tone={ST[r.status]?.[1] ?? 'neutral'}>{ST[r.status]?.[0] ?? r.status}</Badge>{r.reason && <span className="block text-xs text-muted">{r.reason}</span>}</td></tr>)}</tbody></table></div>}
      </section>
    </div>
  );
}
