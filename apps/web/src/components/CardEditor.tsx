'use client';
import { ImageUp, RotateCcw, Save, Send, Trash2, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiError, api, fmtDate, uploadBinary } from '@/lib/api';
import { DesignedCard, Design, DesignFont, FONT_LABELS, ICONS, ICON_LABELS, IconKey } from './CardDesign';
import { Badge, Loading, Notice, Skeleton, Spinner, cx } from './ui';

interface State {
  merchant: { name: string; slug: string; logoUrl: string | null; offerText: string };
  program: { threshold: number; rewardLabel: string; locked: boolean };
  published: Design; publishedAt: string | null; isCustom: boolean; draft: Design | null; defaults: Design;
  assets: { id: string; kind: string; mime: string; size: number }[];
}
const lum = (h: string) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const STATES = [['empty', 'Vide'], ['partial', 'Partielle'], ['almost', 'Presque complète'], ['full', 'Complète'], ['reward', 'Cadeau disponible']] as const;

/**
 * Editeur visuel de carte. `base` = '/v1/manager' (gerant) ou '/v1/admin/merchants/<id>' (Super Admin).
 * Brouillon enregistre cote serveur, apercu en direct (5 etats), publication explicite. Aucun effet sur les soldes.
 */
export function CardEditor({ base }: { base: string }) {
  const [st, setSt] = useState<State | null>(null);
  const [d, setD] = useState<Design | null>(null);
  const [threshold, setThreshold] = useState(10);
  const [preview, setPreview] = useState<(typeof STATES)[number][0]>('partial');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [dirty, setDirty] = useState(false);

  const load = useCallback(async () => {
    const s = await api<State>(`${base}/design`);
    setSt(s); setD(s.draft ?? s.published); setThreshold(s.program.threshold); setDirty(false);
  }, [base]);
  useEffect(() => { load().catch((e) => setMsg({ ok: false, t: e instanceof ApiError ? e.message : 'Erreur' })); }, [load]);
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); };
    window.addEventListener('beforeunload', h); return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const upd = <K extends keyof Design>(k: K, v: Design[K]) => { setD((x) => (x ? { ...x, [k]: v } : x)); setDirty(true); };
  const col = (k: keyof Design['colors'], v: string) => { setD((x) => (x ? { ...x, colors: { ...x.colors, [k]: v } } : x)); setDirty(true); };
  const warn = useMemo(() => (d && contrast(d.colors.text, d.colors.primary) < 4.5 ? 'Contraste faible entre le texte et la couleur principale : la carte risque d’être peu lisible.' : null), [d]);

  async function run(label: string, fn: () => Promise<unknown>, ok: string) {
    setBusy(label); setMsg(null);
    try { await fn(); setMsg({ ok: true, t: ok }); } catch (e) { setMsg({ ok: false, t: e instanceof ApiError ? e.message : 'Erreur' }); } finally { setBusy(null); }
  }
  const saveDraft = () => run('save', async () => { await api(`${base}/design/draft`, { method: 'PUT', body: d }); setDirty(false); await load(); }, 'Brouillon enregistré. Publiez-le pour l’appliquer aux cartes de vos clients.');
  const publish = () => run('publish', async () => {
    await api(`${base}/design/draft`, { method: 'PUT', body: d });
    await api(`${base}/design/publish`, { method: 'POST', body: !st!.program.locked && threshold !== st!.program.threshold ? { threshold } : {} });
    await load();
  }, 'Design publié : toutes les cartes affichent désormais ce design. Les soldes n’ont pas été modifiés.');
  const cancel = () => run('cancel', async () => { await api(`${base}/design/draft`, { method: 'DELETE' }); await load(); }, 'Modifications annulées : retour au design publié.');
  const reset = () => run('reset', async () => { await api(`${base}/design/reset`, { method: 'POST' }); await load(); setDirty(false); }, 'Brouillon remis au design par défaut (non publié).');
  async function upload(kind: 'STAMP_ICON' | 'BACKGROUND', file: File | null) {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) { setMsg({ ok: false, t: 'Format refusé : PNG, JPEG ou WebP (SVG non accepté).' }); return; }
    if (file.size > 512 * 1024) { setMsg({ ok: false, t: 'Image trop volumineuse (512 Ko maximum).' }); return; }
    await run('upload', async () => {
      const r = await uploadBinary<{ id: string }>(`${base}/assets/${kind}`, file);
      if (kind === 'STAMP_ICON') { upd('stampIcon', 'custom'); upd('stampAssetId', r.id); } else { setD((x) => (x ? { ...x, background: { ...x.background, type: 'image', assetId: r.id } } : x)); setDirty(true); }
      setSt((s) => (s ? { ...s, assets: [{ id: r.id, kind, mime: file.type, size: file.size }, ...s.assets] } : s));
    }, 'Image ajoutée au brouillon.');
  }

  if (!st || !d) return msg ? <Notice tone="danger">{msg.t}</Notice> : <Loading><Skeleton className="h-96" /></Loading>;
  const th = st.program.locked ? st.program.threshold : threshold;
  const pv = { empty: [0, 0], partial: [Math.ceil(th / 3), 0], almost: [th - 1, 0], full: [th, 0], reward: [0, 1] }[preview];
  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
      <DesignFont font={d.font} />
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {st.draft || dirty ? <Badge tone="warn" dot>Brouillon non publié</Badge> : <Badge tone="ok" dot>À jour</Badge>}
          <span className="text-muted">{st.publishedAt ? `Publié le ${fmtDate(st.publishedAt)}` : 'Design par défaut (jamais personnalisé)'}</span>
        </div>
        {msg && <Notice tone={msg.ok ? 'ok' : 'danger'}>{msg.t}</Notice>}

        <section className="panel" aria-labelledby="ed-t"><h2 id="ed-t" className="text-lg font-bold">Textes</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div><label className="label" htmlFor="e1">Nom affiché</label><input id="e1" className="field" maxLength={60} placeholder={st.merchant.name} value={d.displayName ?? ''} onChange={(e) => upd('displayName', e.target.value || null)} /></div>
            <div><label className="label" htmlFor="e2">Titre de la carte</label><input id="e2" className="field" maxLength={60} value={d.title} onChange={(e) => upd('title', e.target.value)} /></div>
            <div className="sm:col-span-2"><label className="label" htmlFor="e3">Description de l’offre</label><input id="e3" className="field" maxLength={200} placeholder={st.merchant.offerText} value={d.description ?? ''} onChange={(e) => upd('description', e.target.value || null)} /></div>
            <div><label className="label" htmlFor="e4">Libellé du cadeau</label><input id="e4" className="field" maxLength={80} placeholder={st.program.rewardLabel} value={d.rewardText ?? ''} onChange={(e) => upd('rewardText', e.target.value || null)} /></div>
            <div><label className="label" htmlFor="e5">Tampons avant le cadeau</label><input id="e5" type="number" min={1} max={50} className="field" value={th} disabled={st.program.locked} onChange={(e) => { setThreshold(Math.min(50, Math.max(1, Number(e.target.value) || 1))); setDirty(true); }} aria-describedby="e5h" />
              <p id="e5h" className="hint">{st.program.locked ? 'Verrouillé : programme actif. Une modification nécessite une migration encadrée par le support pour préserver les droits acquis.' : 'Modifiable jusqu’à l’activation du programme.'}</p></div>
            <div className="sm:col-span-2"><label className="label" htmlFor="e6">Conditions du programme (affichées sous la carte)</label><textarea id="e6" className="field !min-h-[80px] py-3" maxLength={600} value={d.conditions ?? ''} onChange={(e) => upd('conditions', e.target.value || null)} /></div>
          </div>
        </section>

        <section className="panel" aria-labelledby="ed-c"><h2 id="ed-c" className="text-lg font-bold">Couleurs et fond</h2>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
            {([['primary', 'Principale'], ['secondary', 'Secondaire'], ['text', 'Texte'], ['stampEmpty', 'Tampon vide'], ['stampFilled', 'Tampon validé']] as const).map(([k, l]) => (
              <div key={k}><label className="label" htmlFor={`c-${k}`}>{l}</label><input id={`c-${k}`} type="color" className="field !p-1.5" value={d.colors[k]} onChange={(e) => col(k, e.target.value)} /></div>
            ))}
          </div>
          {warn && <Notice tone="warn" className="mt-3">{warn}</Notice>}
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div><label className="label" htmlFor="bgt">Type de fond</label><select id="bgt" className="field" value={d.background.type} onChange={(e) => { setD({ ...d, background: { ...d.background, type: e.target.value as Design['background']['type'] } }); setDirty(true); }}><option value="color">Couleur unie</option><option value="gradient">Dégradé</option><option value="image" disabled={!d.background.assetId && !st.assets.some((a) => a.kind === 'BACKGROUND')}>Image</option></select></div>
            <div><label className="label" htmlFor="bgc">Couleur du fond</label><input id="bgc" type="color" className="field !p-1.5" value={d.background.color} onChange={(e) => { setD({ ...d, background: { ...d.background, color: e.target.value } }); setDirty(true); }} /></div>
            <div><label className="label" htmlFor="bgi">Image de fond</label><label className="btn btn-ghost w-full cursor-pointer"><ImageUp aria-hidden className="h-4 w-4" />Importer<input id="bgi" type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => upload('BACKGROUND', e.target.files?.[0] ?? null)} /></label></div>
          </div>
          {st.assets.filter((a) => a.kind === 'BACKGROUND').length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">{st.assets.filter((a) => a.kind === 'BACKGROUND').map((a) => (
              // eslint-disable-next-line @next/next/no-img-element
              <button key={a.id} type="button" onClick={() => { setD({ ...d, background: { ...d.background, type: 'image', assetId: a.id } }); setDirty(true); }} className={cx('h-14 w-20 overflow-hidden rounded-lg ring-2', d.background.assetId === a.id ? 'ring-accent' : 'ring-transparent')} aria-label="Utiliser cette image"><img src={`/api/v1/public/assets/${a.id}`} alt="" className="h-full w-full object-cover" /></button>
            ))}</div>
          )}
        </section>

        <section className="panel" aria-labelledby="ed-s"><h2 id="ed-s" className="text-lg font-bold">Tampons, icônes et police</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div><label className="label" htmlFor="sf">Police</label><select id="sf" className="field" value={d.font} onChange={(e) => upd('font', e.target.value as Design['font'])}>{Object.entries(FONT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
            <div><label className="label" htmlFor="ss">Forme des tampons</label><select id="ss" className="field" value={d.stampShape} onChange={(e) => upd('stampShape', e.target.value as Design['stampShape'])}><option value="circle">Rond</option><option value="rounded">Arrondi</option><option value="square">Carré</option><option value="hexagon">Hexagone</option><option value="star">Étoile</option></select></div>
          </div>
          <fieldset className="mt-4"><legend className="label">Icône des tampons</legend>
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-8">
              {(Object.keys(ICONS) as IconKey[]).map((k) => { const I = ICONS[k]; return (
                <button key={k} type="button" title={ICON_LABELS[k]} aria-pressed={d.stampIcon === k} onClick={() => upd('stampIcon', k)} className={cx('grid aspect-square place-items-center rounded-xl border', d.stampIcon === k ? 'border-brand bg-brand-soft text-brand' : 'border-line bg-white text-muted hover:text-ink')}><I aria-hidden className="h-5 w-5" /><span className="sr-only">{ICON_LABELS[k]}</span></button>
              ); })}
              <label className={cx('grid aspect-square cursor-pointer place-items-center rounded-xl border text-center text-[11px] font-bold', d.stampIcon === 'custom' ? 'border-brand bg-brand-soft text-brand' : 'border-dashed border-line bg-white text-muted')} title="Icône personnalisée">
                <ImageUp aria-hidden className="h-5 w-5" /><span className="sr-only">Importer une icône personnalisée</span>
                <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => upload('STAMP_ICON', e.target.files?.[0] ?? null)} /></label>
            </div>
            {st.assets.some((a) => a.kind === 'STAMP_ICON') && <div className="mt-2 flex flex-wrap gap-2">{st.assets.filter((a) => a.kind === 'STAMP_ICON').map((a) => (
              // eslint-disable-next-line @next/next/no-img-element
              <button key={a.id} type="button" onClick={() => { upd('stampIcon', 'custom'); upd('stampAssetId', a.id); }} className={cx('grid h-11 w-11 place-items-center rounded-lg border bg-white', d.stampAssetId === a.id && d.stampIcon === 'custom' ? 'border-accent' : 'border-line')} aria-label="Utiliser cette icône"><img src={`/api/v1/public/assets/${a.id}`} alt="" className="h-7 w-7 object-contain" /></button>
            ))}</div>}
            <p className="hint">Icône personnalisée : PNG, JPEG ou WebP, 512 Ko maximum, fond transparent conseillé.</p>
          </fieldset>
          <div className="mt-4"><label className="label" htmlFor="ri">Icône du cadeau</label><select id="ri" className="field sm:max-w-xs" value={d.rewardIcon} onChange={(e) => upd('rewardIcon', e.target.value as IconKey)}>{(Object.keys(ICONS) as IconKey[]).map((k) => <option key={k} value={k}>{ICON_LABELS[k]}</option>)}</select></div>
        </section>

        <div className="material-bottom sticky bottom-[calc(4.5rem+var(--safe-bottom))] z-10 flex flex-wrap gap-2 rounded-2xl border border-line bg-white/95 p-3 shadow-card lg:bottom-3">
          <button className="btn btn-primary" disabled={!!busy} onClick={publish}>{busy === 'publish' ? <Spinner /> : <Send aria-hidden className="h-4 w-4" />}Publier</button>
          <button className="btn btn-ghost" disabled={!!busy || !dirty} onClick={saveDraft}>{busy === 'save' ? <Spinner /> : <Save aria-hidden className="h-4 w-4" />}Enregistrer le brouillon</button>
          <button className="btn btn-ghost" disabled={!!busy || (!st.draft && !dirty)} onClick={cancel}><Undo2 aria-hidden className="h-4 w-4" />Annuler</button>
          <button className="btn btn-ghost" disabled={!!busy} onClick={reset}><RotateCcw aria-hidden className="h-4 w-4" />Design par défaut</button>
        </div>
      </div>

      <aside className="xl:sticky xl:top-6 xl:self-start" aria-label="Aperçu en temps réel">
        <p className="label">Aperçu</p>
        <div role="group" aria-label="État de la carte" className="mb-3 flex flex-wrap gap-1">
          {STATES.map(([k, l]) => <button key={k} type="button" aria-pressed={preview === k} onClick={() => setPreview(k)} className={cx('min-h-[36px] rounded-lg px-2.5 text-xs font-bold', preview === k ? 'bg-ink text-white' : 'bg-white text-muted ring-1 ring-inset ring-line')}>{l}</button>)}
        </div>
        <div className="mx-auto max-w-[22rem]">
          <DesignedCard design={d} name={st.merchant.name} logoUrl={st.merchant.logoUrl} stampCount={pv[0]} threshold={th} rewardLabel={st.program.rewardLabel} rewardsAvailable={pv[1]} cardRef="A1B2" offer={st.merchant.offerText} />
          {d.conditions && <p className="mt-3 whitespace-pre-line text-xs text-muted">{d.conditions}</p>}
        </div>
        <p className="mt-3 text-xs text-muted">Aperçu fidèle de la carte telle qu’elle s’affiche sur le téléphone du client. Changer le design ne modifie jamais les tampons ni les cadeaux déjà acquis.</p>
        {st.assets.length > 0 && <details className="mt-4 text-sm"><summary className="cursor-pointer font-bold text-muted">Images importées ({st.assets.length})</summary>
          <ul className="mt-2 space-y-1">{st.assets.map((a) => <li key={a.id} className="flex items-center justify-between gap-2"><span className="text-xs text-muted">{a.kind === 'STAMP_ICON' ? 'Icône' : a.kind === 'BACKGROUND' ? 'Fond' : 'Campagne'} · {Math.round(a.size / 1024)} Ko</span>
            {base === '/v1/manager' && <button type="button" className="grid h-9 w-9 place-items-center rounded-lg text-danger hover:bg-danger-soft" aria-label="Supprimer l’image" onClick={() => run('del', async () => { await api(`/v1/manager/assets/${a.id}`, { method: 'DELETE' }); await load(); }, 'Image supprimée.')}><Trash2 aria-hidden className="h-4 w-4" /></button>}</li>)}</ul></details>}
      </aside>
    </div>
  );
}
