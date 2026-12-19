'use client';
import { Download, FileImage, Printer } from 'lucide-react';
import { useState } from 'react';
import { Notice, Spinner } from './ui';

const FORMATS = [
  ['a4', 'Affiche A4', 'Impression vitrine (210 × 297 mm)', 210, 297],
  ['a5', 'Affiche A5', 'Comptoir ou table (148 × 210 mm)', 148, 210],
  ['a6', 'Affiche A6', 'Flyer ou carte (105 × 148 mm)', 105, 148],
  ['counter', 'Support de comptoir', 'Chevalet (100 × 140 mm)', 100, 140],
  ['square', 'Visuel carré', 'Publication Instagram (1080 × 1080)', 0, 0],
  ['story', 'Story verticale', 'Instagram / Facebook (1080 × 1920)', 0, 0],
] as const;

/**
 * Supports de communication generes cote serveur (SVG vectoriel avec un vrai QR code : correction Q, zone de silence,
 * noir sur blanc). Exports : SVG (vectoriel), PNG haute definition (rendu local a 300 dpi), PDF (impression du navigateur).
 */
export function SupportsPanel({ base, publicUrl }: { base: string; publicUrl: string }) {
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const q = (inline: boolean) => new URLSearchParams({ ...(title ? { title } : {}), ...(subtitle ? { subtitle } : {}), ...(inline ? { inline: '1' } : {}) }).toString();
  const url = (f: string, inline = false) => `/api${base}/supports/${f}?${q(inline)}`;

  async function png(f: string, mmW: number) {
    setBusy(f); setErr(null);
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
    } catch { setErr('Export PNG impossible dans ce navigateur : utilisez le format SVG.'); } finally { setBusy(null); }
  }
  function pdf(f: string, mmW: number, mmH: number) {
    const w = window.open('', '_blank');
    if (!w) { setErr('Autorisez les fenêtres pour exporter en PDF.'); return; }
    w.document.write(`<!doctype html><html><head><title>${f}</title><style>@page{size:${mmW}mm ${mmH}mm;margin:0}html,body{margin:0}img{width:${mmW}mm;height:${mmH}mm;display:block}</style></head><body><img src="${url(f, true)}" onload="setTimeout(()=>print(),300)"></body></html>`);
    w.document.close();
  }

  return (
    <div>
      <p className="text-sm text-muted">Tous les supports pointent vers l’adresse stable du commerce : <strong className="ltr-keep break-all text-ink">{publicUrl}</strong>. Testez le QR imprimé avant diffusion.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div><label className="label" htmlFor="st">Titre (facultatif)</label><input id="st" className="field" maxLength={40} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Nom du commerce" /></div>
        <div><label className="label" htmlFor="ss">Sous-titre (facultatif)</label><input id="ss" className="field" maxLength={90} value={subtitle} onChange={(e) => setSubtitle(e.target.value)} placeholder="Offre de fidélité" /></div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <a className="btn btn-ghost btn-sm" href={`/api${base}/qr.png`}><Download aria-hidden className="h-4 w-4" />QR (PNG)</a>
        <a className="btn btn-ghost btn-sm" href={`/api${base}/qr.svg`}><Download aria-hidden className="h-4 w-4" />QR (SVG)</a>
      </div>
      {err && <Notice tone="danger" className="mt-3">{err}</Notice>}
      <ul className="mt-2 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {FORMATS.map(([f, label, hint, mw, mh]) => (
          <li key={f} className="panel !p-4">
            <div className="grid h-56 place-items-center overflow-hidden rounded-xl bg-paper p-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url(f, true)} alt={`Aperçu ${label}`} loading="lazy" className="max-h-full max-w-full rounded-md shadow-card" />
            </div>
            <h3 className="mt-3 font-bold text-ink">{label}</h3><p className="text-xs text-muted">{hint}</p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <a className="btn btn-ghost btn-sm" href={url(f)} download aria-label={`${label} (SVG)`}><Download aria-hidden className="h-4 w-4" />SVG</a>
              <button className="btn btn-ghost btn-sm" disabled={busy === f} onClick={() => png(f, mw)}>{busy === f ? <Spinner /> : <FileImage aria-hidden className="h-4 w-4" />}PNG HD</button>
              {mw > 0 && <button className="btn btn-ghost btn-sm" onClick={() => pdf(f, mw, mh)}><Printer aria-hidden className="h-4 w-4" />PDF</button>}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
