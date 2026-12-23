'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { Badge, Notice, Spinner, cx } from '@/components/ui';

export interface TemplateRow {
  key: string; lang: 'fr' | 'en' | 'ar'; label: string; kind: 'service' | 'promotional'; vars: Record<string, string>;
  default: { subject: string; body: string }; published: { subject: string; body: string; at: string | null } | null; draft: { subject: string; body: string } | null; status: 'DRAFT' | 'PUBLISHED' | 'DEFAULT';
}
interface Preview { subject: string; html: string; errors: string[]; unknownOrMissing: string[]; dir: 'ltr' | 'rtl' }
const LANG_LABEL = { fr: 'Français', en: 'English', ar: 'العربية' } as const;
const STATUS = { DRAFT: ['Brouillon non publié', 'warn'], PUBLISHED: ['Modèle personnalisé publié', 'ok'], DEFAULT: ['Modèle par défaut', 'neutral'] } as const;

/**
 * Edition d'un modele d'e-mail : objet + texte avec variables, aperçu mobile/ordinateur (donnees fictives),
 * brouillon, publication, restauration du modele par defaut et envoi de test vers une boite autorisee.
 * Les liens fonctionnels, le pied de message et l'expediteur sont ajoutes par le systeme : ils ne sont pas modifiables.
 */
export function TemplateEditor({ row, path, onChanged, testHint }: { row: TemplateRow; path: (action?: string) => string; onChanged: () => void; testHint: string }) {
  const start = row.draft ?? row.published ?? row.default;
  const [subject, setSubject] = useState(start.subject);
  const [body, setBody] = useState(start.body);
  const [view, setView] = useState<'mobile' | 'desktop'>('mobile');
  const [pv, setPv] = useState<Preview | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [to, setTo] = useState('');
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { const s = row.draft ?? row.published ?? row.default; setSubject(s.subject); setBody(s.body); setMsg(null); }, [row]);

  const refresh = useCallback(() => api<Preview>(path('preview'), { method: 'POST', body: { subject, body } }).then(setPv).catch(() => setPv(null)), [path, subject, body]);
  useEffect(() => { const h = setTimeout(refresh, 350); return () => clearTimeout(h); }, [refresh]);

  async function act(name: string, fn: () => Promise<unknown>, ok: string) {
    setBusy(name); setMsg(null);
    try { await fn(); setMsg({ ok: true, t: ok }); onChanged(); } catch (e) { setMsg({ ok: false, t: e instanceof ApiError ? e.message : 'Erreur' }); } finally { setBusy(null); }
  }
  const insert = (v: string) => {
    const el = bodyRef.current; const tag = `{{${v}}}`;
    if (!el) { setBody((b) => b + tag); return; }
    const a = el.selectionStart ?? body.length, z = el.selectionEnd ?? body.length;
    setBody(body.slice(0, a) + tag + body.slice(z)); requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + tag.length, a + tag.length); });
  };
  const [stLabel, stTone] = STATUS[row.status];
  const rtl = row.lang === 'ar';
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <div className="space-y-3">
        <p className="flex flex-wrap items-center gap-2 text-sm"><Badge tone={stTone}>{stLabel}</Badge><Badge tone={row.kind === 'service' ? 'brand' : 'cyan'}>{row.kind === 'service' ? 'Message de service' : 'Message promotionnel'}</Badge><span className="text-muted">{LANG_LABEL[row.lang]}</span></p>
        <div><label className="label" htmlFor={`s-${row.key}-${row.lang}`}>Objet</label>
          <input id={`s-${row.key}-${row.lang}`} className="field" dir={rtl ? 'rtl' : 'ltr'} maxLength={140} value={subject} onChange={(e) => setSubject(e.target.value)} /></div>
        <div><label className="label" htmlFor={`b-${row.key}-${row.lang}`}>Texte du message</label>
          <textarea id={`b-${row.key}-${row.lang}`} ref={bodyRef} className="field !min-h-[220px] py-3" dir={rtl ? 'rtl' : 'ltr'} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} />
          <p className="hint">Séparez les paragraphes par une ligne vide. Aucun lien ni balise : le bouton et {row.kind === 'promotional' ? 'le lien de désinscription sont' : 'les mentions obligatoires sont'} ajoutés automatiquement.</p></div>
        <div><p className="label">Variables permises (cliquez pour insérer)</p>
          <div className="flex flex-wrap gap-2">{Object.entries(row.vars).map(([k, d]) => <button key={k} type="button" title={d} onClick={() => insert(k)} className="rounded-lg bg-paper px-2.5 py-1.5 font-mono text-xs font-semibold text-ink ring-1 ring-inset ring-line hover:bg-brand-soft">{`{{${k}}}`}</button>)}</div></div>
        {pv && pv.errors.length > 0 && <Notice tone="danger" live={false}><ul className="list-disc ps-4">{pv.errors.map((e) => <li key={e}>{e}</li>)}</ul></Notice>}
        {pv && pv.unknownOrMissing.length > 0 && pv.errors.length === 0 && <Notice tone="warn" live={false}>Variables sans donnée d’exemple : {pv.unknownOrMissing.join(', ')}.</Notice>}
        {msg && <Notice tone={msg.ok ? 'ok' : 'danger'}>{msg.t}</Notice>}
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-ghost" disabled={!!busy} onClick={() => act('save', () => api(path(), { method: 'PUT', body: { subject, body } }), 'Brouillon enregistré.')}>{busy === 'save' ? <Spinner /> : null}Enregistrer le brouillon</button>
          <button className="btn btn-primary" disabled={!!busy || !!pv?.errors.length} onClick={() => act('pub', async () => { await api(path(), { method: 'PUT', body: { subject, body } }); await api(path('publish'), { method: 'POST' }); }, 'Modèle publié : il sera utilisé pour les prochains envois.')}>{busy === 'pub' ? <Spinner /> : null}Publier</button>
          <button className="btn btn-quiet" disabled={!!busy || row.status === 'DEFAULT'} onClick={() => { if (confirm('Restaurer le modèle par défaut ? Votre version et votre brouillon seront supprimés.')) act('rst', () => api(path('restore'), { method: 'POST' }), 'Modèle par défaut restauré.'); }}>Restaurer le modèle par défaut</button>
        </div>
        <form className="flex flex-col gap-2 rounded-2xl bg-paper p-3 sm:flex-row sm:items-end" onSubmit={(e) => { e.preventDefault(); act('test', async () => { const r = await api<{ sent: boolean; simulated: boolean }>(path('test'), { method: 'POST', body: { to } }); if (!r.sent) throw new Error(r.simulated ? 'Aucun SMTP configuré : message simulé, rien n’a été envoyé.' : 'Envoi non confirmé par le prestataire.'); }, 'Message de test accepté par le serveur d’envoi. Vérifiez la réception.'); }}>
          <div className="flex-1"><label className="label" htmlFor={`t-${row.key}-${row.lang}`}>Envoi de test</label><input id={`t-${row.key}-${row.lang}`} type="email" required className="field" placeholder={testHint} value={to} onChange={(e) => setTo(e.target.value)} /></div>
          <button className="btn btn-ghost shrink-0" disabled={!!busy}>{busy === 'test' ? <Spinner /> : null}Envoyer le test</button>
        </form>
      </div>
      <div>
        <div className="mb-2 flex gap-1" role="group" aria-label="Taille de l’aperçu">{(['mobile', 'desktop'] as const).map((v) => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={cx('min-h-[40px] rounded-xl px-3 text-sm font-bold', view === v ? 'bg-brand text-white' : 'bg-white text-muted ring-1 ring-inset ring-line')}>{v === 'mobile' ? 'Mobile' : 'Ordinateur'}</button>)}</div>
        <p className="mb-2 text-sm text-muted">Aperçu avec données fictives — objet : <strong className="text-ink">{pv?.subject ?? '…'}</strong></p>
        <div className="overflow-auto rounded-2xl border border-line bg-[#FAF5E9] p-2">
          <iframe title="Aperçu de l’e-mail" sandbox="" srcDoc={pv?.html ?? ''} dir={rtl ? 'rtl' : 'ltr'} className="mx-auto block h-[560px] border-0 bg-white" style={{ width: view === 'mobile' ? 375 : '100%', maxWidth: '100%' }} />
        </div>
      </div>
    </div>
  );
}
