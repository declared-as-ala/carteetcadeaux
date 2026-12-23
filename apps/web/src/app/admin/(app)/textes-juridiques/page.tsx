'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, api, fmtDate } from '@/lib/api';
import { Tabs } from '@/components/kit';
import { Badge, Loading, Notice, PageHeader, Skeleton, Spinner } from '@/components/ui';

interface Overview { missing: { key: string; label: string; docs: string[]; href: string }[]; docs: { doc: string; lang: string; label: string; status: 'EMPTY' | 'DRAFT' | 'PUBLISHED'; published: { version: number; publishedAt: string } | null; draft: { version: number; placeholders: number } | null; missing: string[] }[] }
interface One { draft: { version: number; content: string } | null; published: { version: number; content: string; publishedAt: string } | null; history: { version: number; status: string; createdAt: string; publishedAt: string | null }[] }
const DOCS = [['mentions', 'Mentions légales'], ['cgu', 'Conditions générales'], ['privacy', 'Confidentialité']] as const;
const LANGS = [['fr', 'Français'], ['en', 'English'], ['ar', 'العربية']] as const;
const PUBLIC_URL: Record<string, string> = { mentions: '/legal/mentions', cgu: '/legal/cgu', privacy: '/confidentialite' };

/** Mentions legales, CGU et confidentialite : brouillon editable, informations manquantes, publication explicite et versionnee. */
export default function TextesJuridiques() {
  const [ov, setOv] = useState<Overview | null>(null);
  const [doc, setDoc] = useState<(typeof DOCS)[number][0]>('mentions');
  const [lang, setLang] = useState<'fr' | 'en' | 'ar'>('fr');
  const [one, setOne] = useState<One | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [showPub, setShowPub] = useState(false);
  const loadOv = useCallback(() => api<Overview>('/v1/admin/legal').then(setOv).catch(() => undefined), []);
  const loadOne = useCallback(() => api<One>(`/v1/admin/legal/${doc}/${lang}`).then((o) => { setOne(o); setText(o.draft?.content ?? o.published?.content ?? ''); }).catch(() => undefined), [doc, lang]);
  useEffect(() => { loadOv(); }, [loadOv]);
  useEffect(() => { setOne(null); setMsg(null); loadOne(); }, [loadOne]);
  async function act(name: string, fn: () => Promise<unknown>, ok: string) {
    setBusy(name); setMsg(null);
    try { await fn(); setMsg({ ok: true, t: ok }); await Promise.all([loadOv(), loadOne()]); } catch (e) { setMsg({ ok: false, t: e instanceof ApiError ? e.message : 'Erreur' }); } finally { setBusy(null); }
  }
  const cur = ov?.docs.find((d) => d.doc === doc && d.lang === lang);
  const placeholders = (text.match(/\[À COMPLÉTER/g) ?? []).length;
  const hasDraft = !!one?.draft;
  return (
    <div className="max-w-5xl">
      <PageHeader title="Textes juridiques" subtitle="Brouillons à compléter, aperçu, publication explicite et versions. Rien n’est inventé : les informations inconnues restent à renseigner." />
      {ov && ov.missing.length > 0 && (
        <Notice tone="warn" live={false} className="mb-4"><strong>Informations à fournir avant publication :</strong>
          <ul className="mt-2 list-disc ps-5">{ov.missing.map((m) => <li key={m.key}><Link className="font-semibold underline" href={m.href}>{m.label}</Link> <span className="text-muted">({m.docs.map((d) => DOCS.find((x) => x[0] === d)?.[1]).join(', ')})</span></li>)}</ul></Notice>
      )}
      <Tabs label="Document" tabs={DOCS.map(([k, l]) => [k, l] as [typeof doc, string])} value={doc} onChange={setDoc} />
      <Tabs label="Langue" tabs={LANGS.map(([k, l]) => [k, l] as [typeof lang, string])} value={lang} onChange={setLang} />
      {!ov || !one ? <Loading><Skeleton className="h-96" /></Loading> : (
        <div className="space-y-4">
          <p className="flex flex-wrap items-center gap-2 text-sm">
            {cur?.published ? <Badge tone="ok">Version {cur.published.version} publiée le {fmtDate(cur.published.publishedAt)}</Badge> : <Badge tone="warn">Aucune version publiée</Badge>}
            {hasDraft ? <Badge tone="cyan">Brouillon v{one.draft!.version}</Badge> : null}
            <Link className="underline" href={PUBLIC_URL[doc]} target="_blank">Voir la page publique</Link>
          </p>
          {msg && <Notice tone={msg.ok ? 'ok' : 'danger'}>{msg.t}</Notice>}
          {placeholders > 0 && <Notice tone="warn" live={false}>{placeholders} passage(s) « [À COMPLÉTER : … ] » restent dans ce texte : la publication est bloquée tant qu’ils n’ont pas été renseignés. La dernière version publiée reste en ligne en attendant.</Notice>}
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-ghost" disabled={!!busy || lang !== 'fr'} title={lang !== 'fr' ? 'Le brouillon automatique est préparé en français' : undefined} onClick={() => { if (!hasDraft || confirm('Remplacer le brouillon actuel par un nouveau brouillon généré ?')) act('gen', () => api(`/v1/admin/legal/${doc}/${lang}/generate`, { method: 'POST' }), 'Brouillon préparé à partir des paramètres vérifiés.'); }}>{busy === 'gen' ? <Spinner /> : null}Préparer un brouillon</button>
            <button className="btn btn-ghost" onClick={() => setShowPub((v) => !v)} aria-pressed={showPub}>{showPub ? 'Modifier' : 'Aperçu'}</button>
          </div>
          {showPub ? (
            <article className="panel whitespace-pre-line leading-relaxed text-ink" dir={lang === 'ar' ? 'rtl' : 'ltr'}>{text || 'Texte vide.'}</article>
          ) : (
            <div><label className="label" htmlFor="lt">Texte du document ({lang.toUpperCase()})</label>
              <textarea id="lt" className="field !min-h-[420px] py-3 font-mono text-sm" dir={lang === 'ar' ? 'rtl' : 'ltr'} maxLength={100000} value={text} onChange={(e) => setText(e.target.value)} /></div>
          )}
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-ghost" disabled={!!busy || !text.trim()} onClick={() => act('save', () => api(`/v1/admin/legal/${doc}/${lang}`, { method: 'PUT', body: { content: text } }), 'Brouillon enregistré.')}>{busy === 'save' ? <Spinner /> : null}Enregistrer le brouillon</button>
            <button className="btn btn-primary" disabled={!!busy || !text.trim() || placeholders > 0} onClick={() => { if (confirm('Publier ce texte ? Il remplacera la version actuellement en ligne.')) act('pub', async () => { await api(`/v1/admin/legal/${doc}/${lang}`, { method: 'PUT', body: { content: text } }); await api(`/v1/admin/legal/${doc}/${lang}/publish`, { method: 'POST' }); }, 'Texte publié.'); }}>{busy === 'pub' ? <Spinner /> : null}Publier</button>
          </div>
          <Notice tone="info" live={false}>Un texte juridique doit être validé par un professionnel du droit pour chaque pays visé (France, Belgique, Tunisie) avant publication. La plateforme ne le valide pas à votre place.</Notice>
          {one.history.length > 0 && <details><summary className="min-h-[44px] cursor-pointer py-2 text-sm font-semibold">Historique des versions</summary>
            <ul className="mt-1 space-y-1 text-sm text-muted">{one.history.map((h) => <li key={h.version}>v{h.version} · {h.status === 'PUBLISHED' ? 'publiée' : h.status === 'DRAFT' ? 'brouillon' : 'archivée'} · {fmtDate(h.publishedAt ?? h.createdAt)}</li>)}</ul></details>}
        </div>
      )}
    </div>
  );
}
