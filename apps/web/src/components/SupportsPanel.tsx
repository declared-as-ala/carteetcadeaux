'use client';
import { Download, FileImage, Maximize2, Printer } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { Dialog, Notice, Spinner } from './ui';

const FORMATS = [
  ['a4', 'Affiche A4', 'Impression vitrine (210 × 297 mm)', 210, 297],
  ['a5', 'Affiche A5', 'Comptoir ou table (148 × 210 mm)', 148, 210],
  ['a6', 'Affiche A6', 'Flyer ou carte (105 × 148 mm)', 105, 148],
  ['counter', 'Support de comptoir', 'Chevalet (100 × 140 mm)', 100, 140],
  ['square', 'Visuel carré', 'Publication Instagram (1080 × 1080)', 0, 0],
  ['story', 'Story verticale', 'Instagram / Facebook (1080 × 1920)', 0, 0],
] as const;
interface Palette { bg: string; accent: string; saved: boolean; defaults: { bg: string; accent: string }; card: { bg: string; accent: string }; warnings: string[]; accentRatio: number }
const HEX = /^#[0-9A-Fa-f]{6}$/;

/** Selecteur de couleur + saisie hexadecimale (les deux restent synchronises). */
function ColorField({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <div><label className="label" htmlFor={`${id}-hex`}>{label}</label>
      <div className="flex items-center gap-2">
        <input type="color" aria-label={`${label} (sélecteur)`} className="h-12 w-14 shrink-0 cursor-pointer rounded-lg border border-line bg-white p-1" value={value} onChange={(e) => onChange(e.target.value.toUpperCase())} />
        <input id={`${id}-hex`} className="field ltr-keep font-mono uppercase" maxLength={7} value={text} aria-invalid={!HEX.test(text)}
               onChange={(e) => { const v = e.target.value.startsWith('#') ? e.target.value : `#${e.target.value}`; setText(v); if (HEX.test(v)) onChange(v.toUpperCase()); }} /></div>
    </div>
  );
}

/**
 * Affiche unique « Ticket fidelite » generee cote serveur (SVG vectoriel avec un vrai QR code : correction Q, zone de silence,
 * noir sur blanc, jamais recolore). Couleurs propres au commerce (fond + accent), apercu immediat, export SVG, PNG haute definition
 * (rendu local a 300 dpi) et PDF (impression du navigateur, vectoriel).
 */
export function SupportsPanel({ base, publicUrl }: { base: string; publicUrl: string }) {
  const manager = base === '/v1/manager';
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [lang, setLang] = useState<'fr' | 'en' | 'ar'>('fr');
  const [pal, setPal] = useState<Palette | null>(null);
  const [bg, setBg] = useState<string | null>(null);
  const [accent, setAccent] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [full, setFull] = useState<string | null>(null);

  const load = useCallback(() => (manager ? api<Palette>('/v1/manager/poster-colors').then((p) => { setPal(p); setBg(p.bg); setAccent(p.accent); }).catch(() => undefined) : Promise.resolve()), [manager]);
  useEffect(() => { load(); }, [load]);
  // Avertissement de contraste recalcule par le serveur pour la palette en cours de modification.
  useEffect(() => {
    if (!manager || !bg || !accent || !HEX.test(bg) || !HEX.test(accent)) return;
    const h = setTimeout(() => api<Palette>(`/v1/manager/poster-colors?${new URLSearchParams({ bg, accent })}`).then((p) => setPal((x) => (x ? { ...x, warnings: p.warnings, accentRatio: p.accentRatio } : p))).catch(() => undefined), 250);
    return () => clearTimeout(h);
  }, [manager, bg, accent]);

  const dirty = !!pal && (bg !== pal.bg || accent !== pal.accent);
  const q = (inline: boolean) => new URLSearchParams({ ...(title ? { title } : {}), ...(subtitle ? { subtitle } : {}), lang, ...(manager && bg && accent ? { bg, accent } : {}), ...(inline ? { inline: '1' } : {}) }).toString();
  const url = (f: string, inline = false) => `/api${base}/supports/${f}?${q(inline)}`;

  async function save() {
    if (!bg || !accent) return;
    setBusy('save'); setMsg(null);
    try { const p = await api<Palette>('/v1/manager/poster-colors', { method: 'PUT', body: { bg, accent } }); setPal(p); setBg(p.bg); setAccent(p.accent); setMsg({ ok: true, t: 'Couleurs de l’affiche enregistrées pour votre commerce. Votre carte client n’est pas modifiée.' }); }
    catch (e) { setMsg({ ok: false, t: e instanceof ApiError ? e.message : 'Erreur' }); } finally { setBusy(null); }
  }
  async function resetOriginal() {
    setBusy('reset'); setMsg(null);
    try { const p = await api<Palette>('/v1/manager/poster-colors', { method: 'DELETE' }); setPal(p); setBg(p.bg); setAccent(p.accent); setMsg({ ok: true, t: 'Modèle original rétabli.' }); }
    catch (e) { setMsg({ ok: false, t: e instanceof ApiError ? e.message : 'Erreur' }); } finally { setBusy(null); }
  }

  async function png(f: string, mmW: number) {
    setBusy(f); setMsg(null);
    try {
      const svg = await (await fetch(url(f), { credentials: 'same-origin' })).text();
      const img = new Image();
      const blobUrl = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = blobUrl; });
      const vb = /viewBox="0 0 (\d+) (\d+)"/.exec(svg)!;
      const [w, h] = [Number(vb[1]), Number(vb[2])];
      const scale = mmW ? (mmW / 25.4 * 300) / w : 1; // 300 dpi pour l'impression
      const c = document.createElement('canvas'); c.width = Math.round(w * scale); c.height = Math.round(h * scale);
      const ctx = c.getContext('2d')!; ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(blobUrl);
      const a = document.createElement('a'); a.download = `${f}.png`; a.href = c.toDataURL('image/png'); a.click();
    } catch { setMsg({ ok: false, t: 'Export PNG impossible dans ce navigateur : utilisez le format SVG.' }); } finally { setBusy(null); }
  }
  function pdf(f: string, mmW: number, mmH: number) {
    const w = window.open('', '_blank');
    if (!w) { setMsg({ ok: false, t: 'Autorisez les fenêtres pour exporter en PDF.' }); return; }
    w.document.write(`<!doctype html><html><head><title>${f}</title><style>@page{size:${mmW}mm ${mmH}mm;margin:0}html,body{margin:0}img{width:${mmW}mm;height:${mmH}mm;display:block}</style></head><body><img src="${url(f, true)}" onload="setTimeout(()=>print(),300)"></body></html>`);
    w.document.close();
  }

  return (
    <div>
      <p className="text-sm text-muted">Tous les supports pointent vers l’adresse stable du commerce : <strong className="ltr-keep break-all text-ink">{publicUrl}</strong>. Le QR reste noir sur blanc. Testez le QR imprimé avant diffusion.</p>

      {manager && pal && bg && accent && (
        <section className="mt-4 rounded-2xl bg-paper p-4" aria-labelledby="pc">
          <h3 id="pc" className="font-display text-lg font-bold">Couleurs de l’affiche</h3>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <ColorField id="pbg" label="Fond principal" value={bg} onChange={setBg} />
            <ColorField id="pac" label="Accent" value={accent} onChange={setAccent} />
          </div>
          {pal.warnings.map((w) => <Notice key={w} tone="warn" live={false} className="mt-3">{w} (contraste {pal.accentRatio}:1)</Notice>)}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setBg(pal.card.bg); setAccent(pal.card.accent); }}>Reprendre les couleurs de ma carte</button>
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy === 'reset'} onClick={resetOriginal}>Réinitialiser au modèle original</button>
            <button type="button" className="btn btn-primary btn-sm" disabled={!dirty || busy === 'save' || !HEX.test(bg) || !HEX.test(accent)} onClick={save}>{busy === 'save' ? <Spinner /> : null}Enregistrer</button>
            <button type="button" className="btn btn-quiet btn-sm" disabled={!dirty} onClick={() => { setBg(pal.bg); setAccent(pal.accent); }}>Annuler</button>
          </div>
          <p className="hint">Ces couleurs sont propres à votre commerce et n’affectent pas votre carte client. Le ticket et la marge du QR restent blancs.</p>
        </section>
      )}
      {msg && <Notice tone={msg.ok ? 'ok' : 'danger'} className="mt-3">{msg.t}</Notice>}

      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <div><label className="label" htmlFor="st">Nom affiché en haut (facultatif)</label><input id="st" className="field" maxLength={40} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Nom du commerce" /></div>
        <div><label className="label" htmlFor="ss">Offre dans le ticket (facultatif)</label><input id="ss" className="field" maxLength={90} value={subtitle} onChange={(e) => setSubtitle(e.target.value)} placeholder="Offre de fidélité" /></div>
        <div><label className="label" htmlFor="sl">Langue de l’affiche</label><select id="sl" className="field" value={lang} onChange={(e) => setLang(e.target.value as 'fr' | 'en' | 'ar')}><option value="fr">Français</option><option value="en">English</option><option value="ar">العربية</option></select></div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <a className="btn btn-ghost btn-sm" href={`/api${base}/qr.png`}><Download aria-hidden className="h-4 w-4" />QR (PNG)</a>
        <a className="btn btn-ghost btn-sm" href={`/api${base}/qr.svg`}><Download aria-hidden className="h-4 w-4" />QR (SVG)</a>
      </div>
      <ul className="mt-2 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {FORMATS.map(([f, label, hint, mw, mh]) => (
          <li key={f} className="panel !p-4">
            {/* Support entier, jamais recadre : ratio conserve (contain) dans un cadre de hauteur fixe. */}
            <button type="button" onClick={() => setFull(f)} aria-label={`Aperçu plein écran : ${label}`} className="relative block h-64 w-full overflow-hidden rounded-xl bg-paper p-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url(f, true)} alt={`Aperçu ${label}`} loading="lazy" className="absolute inset-2 h-[calc(100%-1rem)] w-[calc(100%-1rem)] rounded-md object-contain shadow-card" />
              <Maximize2 aria-hidden className="absolute end-3 top-3 h-4 w-4 rounded bg-white/90 p-0.5 text-muted" />
            </button>
            <h3 className="mt-3 font-bold text-ink">{label}</h3><p className="text-xs text-muted">{hint}</p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <a className="btn btn-ghost btn-sm" href={url(f)} download aria-label={`${label} (SVG)`}><Download aria-hidden className="h-4 w-4" />SVG</a>
              <button className="btn btn-ghost btn-sm" disabled={busy === f} onClick={() => png(f, mw)}>{busy === f ? <Spinner /> : <FileImage aria-hidden className="h-4 w-4" />}PNG HD</button>
              {mw > 0 && <button className="btn btn-ghost btn-sm" onClick={() => pdf(f, mw, mh)}><Printer aria-hidden className="h-4 w-4" />PDF</button>}
            </div>
          </li>
        ))}
      </ul>
      <Dialog wide open={!!full} onClose={() => setFull(null)} title="Aperçu de l’affiche">
        {full && <div className="grid h-[75vh] place-items-center">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={url(full, true)} alt="Affiche complète" className="h-full w-full object-contain" /></div>}
      </Dialog>
    </div>
  );
}
