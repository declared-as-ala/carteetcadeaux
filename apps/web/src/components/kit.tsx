'use client';
import { ChevronLeft, ChevronRight, Download } from 'lucide-react';
import { ReactNode, useId, useState } from 'react';
import { Dialog, Notice, Spinner, cx } from './ui';

/* ===================== Composants complementaires (admin, gerant) ===================== */

export const CURRENCY_DIV = { EUR: 100, TND: 1000 } as const;
/** Montant en unite mineure -> texte localise, dans SA devise (aucune conversion). */
export function money(cents: number, cur: string) {
  const c = cur === 'TND' ? 'TND' : 'EUR';
  return new Intl.NumberFormat(c === 'TND' ? 'fr-TN' : 'fr-FR', { style: 'currency', currency: c, minimumFractionDigits: c === 'TND' ? 3 : 2 }).format(cents / CURRENCY_DIV[c]);
}
export const toMinor = (v: string, cur: string) => Math.round(Number(String(v).replace(',', '.')) * (cur === 'TND' ? 1000 : 100));
export const fromMinor = (c: number, cur: string) => (c / (cur === 'TND' ? 1000 : 100)).toString();
export const day = (d?: string | Date | null) => (d ? new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' }).format(new Date(d)) : '—');
export const today = () => new Date().toISOString().slice(0, 10);
export const daysAgo = (n: number) => new Date(Date.now() - n * 86400_000).toISOString().slice(0, 10);

/** Onglets accessibles (role tablist), defilants sur mobile. */
export function Tabs<T extends string>({ tabs, value, onChange, label }: { tabs: [T, string][]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="-mx-1 mb-5 flex gap-1 overflow-x-auto px-1 pb-1">
      {tabs.map(([k, l]) => (
        <button key={k} role="tab" aria-selected={value === k} onClick={() => onChange(k)}
                className={cx('min-h-[44px] shrink-0 rounded-xl px-4 text-sm font-bold transition-colors', value === k ? 'bg-brand text-white shadow-sm' : 'bg-white text-muted ring-1 ring-inset ring-line hover:text-ink')}>{l}</button>
      ))}
    </div>
  );
}

/** Periode predefinie (aujourd'hui, 7, 30, 90 jours, annee) ou personnalisee. */
export function PeriodPicker({ from, to, onChange }: { from: string; to: string; onChange: (p: { from: string; to: string }) => void }) {
  const presets: [string, string, string][] = [['Aujourd’hui', today(), today()], ['7 jours', daysAgo(6), today()], ['30 jours', daysAgo(29), today()], ['90 jours', daysAgo(89), today()], ['Année', `${new Date().getFullYear()}-01-01`, today()]];
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="flex flex-wrap gap-1" role="group" aria-label="Période">
        {presets.map(([l, f, t]) => <button key={l} type="button" onClick={() => onChange({ from: f, to: t })} className={cx('min-h-[40px] rounded-lg px-3 text-sm font-bold', from === f && to === t ? 'bg-brand text-white' : 'bg-white text-muted ring-1 ring-inset ring-line hover:text-ink')}>{l}</button>)}
      </div>
      <label className="text-xs font-bold text-muted">Du<input type="date" className="field !min-h-[40px] !py-1" value={from} max={to} onChange={(e) => onChange({ from: e.target.value, to })} /></label>
      <label className="text-xs font-bold text-muted">Au<input type="date" className="field !min-h-[40px] !py-1" value={to} min={from} max={today()} onChange={(e) => onChange({ from, to: e.target.value })} /></label>
    </div>
  );
}

/** Courbes (SVG) multi-series avec tableau alternatif pour lecteurs d'ecran. */
export function LineChart({ series, labels, height = 180, title }: { series: { name: string; color: string; values: number[] }[]; labels: string[]; height?: number; title: string }) {
  const id = useId();
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const w = 600, h = height, n = Math.max(1, labels.length - 1);
  const pt = (v: number, i: number) => `${(i / n) * w},${h - 8 - (v / max) * (h - 16)}`;
  return (
    <figure>
      <svg viewBox={`0 0 ${w} ${h}`} className="h-auto w-full" role="img" aria-labelledby={id} preserveAspectRatio="none">
        <title id={id}>{title}</title>
        {[0.25, 0.5, 0.75].map((g) => <line key={g} x1="0" x2={w} y1={h * g} y2={h * g} stroke="var(--line)" strokeWidth="1" />)}
        {series.map((s) => (
          <g key={s.name}>
            <polyline fill="none" stroke={s.color} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" points={s.values.map(pt).join(' ')} />
          </g>
        ))}
      </svg>
      <figcaption className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <span className="flex flex-wrap gap-3">{series.map((s) => <span key={s.name} className="flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />{s.name} ({s.values.reduce((a, b) => a + b, 0)})</span>)}</span>
        <span>{labels[0]} → {labels[labels.length - 1]}</span>
      </figcaption>
      <table className="sr-only"><caption>{title}</caption><thead><tr><th>Jour</th>{series.map((s) => <th key={s.name}>{s.name}</th>)}</tr></thead>
        <tbody>{labels.map((l, i) => <tr key={l}><th>{l}</th>{series.map((s) => <td key={s.name}>{s.values[i]}</td>)}</tr>)}</tbody></table>
    </figure>
  );
}

/** Barres horizontales (repartitions). */
export function HBars({ rows, unit = '' }: { rows: { label: string; value: number }[]; unit?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-1.5">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[3.5rem_1fr_3rem] items-center gap-2 text-sm">
          <span className="text-muted">{r.label}</span>
          <span className="h-3 overflow-hidden rounded-full bg-paper"><span className="bar-grow block h-full rounded-full bg-brand" style={{ width: `${(r.value / max) * 100}%` }} /></span>
          <span className="tnum text-end font-bold text-ink">{r.value}{unit}</span>
        </li>
      ))}
    </ul>
  );
}

export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <nav aria-label="Pagination" className="mt-4 flex items-center justify-between gap-3 text-sm">
      <span className="text-muted">{total} résultat{total > 1 ? 's' : ''} · page {page}/{pages}</span>
      <span className="flex gap-2">
        <button className="btn btn-ghost btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft aria-hidden className="h-4 w-4 rtl:rotate-180" />Précédent</button>
        <button className="btn btn-ghost btn-sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Suivant<ChevronRight aria-hidden className="h-4 w-4 rtl:rotate-180" /></button>
      </span>
    </nav>
  );
}

/** Dialogue de confirmation d'une action sensible (avec saisie de confirmation facultative). */
export function Confirm({ open, title, text, confirmLabel, danger, typeToConfirm, onCancel, onConfirm }: {
  open: boolean; title: string; text: ReactNode; confirmLabel: string; danger?: boolean; typeToConfirm?: string; onCancel: () => void; onConfirm: () => Promise<void> | void;
}) {
  const [v, setV] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ok = !typeToConfirm || v.trim() === typeToConfirm;
  return (
    <Dialog open={open} onClose={() => { if (!busy) { setV(''); setErr(null); onCancel(); } }} title={title}>
      <div className="text-sm text-muted">{text}</div>
      {typeToConfirm && <div className="mt-3"><label className="label" htmlFor="cf">Saisissez « {typeToConfirm} » pour confirmer</label><input id="cf" className="field" value={v} onChange={(e) => setV(e.target.value)} autoComplete="off" /></div>}
      {err && <Notice tone="danger" className="mt-3">{err}</Notice>}
      <div className="mt-5 grid gap-2">
        <button className={cx('btn', danger ? 'btn-danger' : 'btn-primary')} disabled={!ok || busy} onClick={async () => { setBusy(true); setErr(null); try { await onConfirm(); setV(''); } catch (e) { setErr(e instanceof Error ? e.message : 'Erreur'); } finally { setBusy(false); } }}>{busy ? <Spinner /> : null}{confirmLabel}</button>
        <button className="btn btn-ghost" disabled={busy} onClick={() => { setV(''); onCancel(); }}>Annuler</button>
      </div>
    </Dialog>
  );
}

/** Lien de telechargement d'un export (cookie de session, meme origine). */
export function ExportLink({ href, children }: { href: string; children: ReactNode }) {
  return <a className="btn btn-ghost btn-sm" href={href}><Download aria-hidden className="h-4 w-4" />{children}</a>;
}

/** Lit un fichier en base64 (sans l'en-tete data:) pour les pieces jointes. */
export const fileToBase64 = (f: File) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] ?? ''); r.onerror = rej; r.readAsDataURL(f); });

export const SUB_STATUS: Record<string, { label: string; tone: 'neutral' | 'brand' | 'cyan' | 'ok' | 'warn' | 'danger' }> = {
  PREPARATION: { label: 'En préparation', tone: 'neutral' }, TRIAL: { label: 'Essai gratuit', tone: 'cyan' }, ACTIVE: { label: 'Actif', tone: 'ok' },
  PENDING_PAYMENT: { label: 'En attente de paiement', tone: 'warn' }, EXPIRED: { label: 'Expiré', tone: 'danger' }, SUSPENDED: { label: 'Suspendu', tone: 'warn' }, CANCELLED: { label: 'Résilié', tone: 'danger' },
};
export const COUNTRY: Record<string, string> = { FR: 'France', BE: 'Belgique', TN: 'Tunisie' };
