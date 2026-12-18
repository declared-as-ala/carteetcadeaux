'use client';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import { ReactNode, useEffect, useRef } from 'react';
import { useLiveState } from '@/lib/realtime';

/* ===================== Design system : primitives reutilisables ===================== */

export function cx(...a: (string | false | null | undefined)[]) { return a.filter(Boolean).join(' '); }

type Tone = 'neutral' | 'brand' | 'cyan' | 'ok' | 'warn' | 'danger';
export function Badge({ tone = 'neutral', children, dot }: { tone?: Tone; children: ReactNode; dot?: boolean }) {
  return (
    <span className={`badge badge-${tone}`}>
      {dot && <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

const NOTICE_ICON = { info: Info, warn: AlertTriangle, danger: XCircle, ok: CheckCircle2 } as const;
/** Notification en ligne. `live` : annoncee aux lecteurs d ecran (alert pour danger, status sinon). */
export function Notice({ tone = 'info', children, live = true, className }: { tone?: keyof typeof NOTICE_ICON; children: ReactNode; live?: boolean; className?: string }) {
  const Icon = NOTICE_ICON[tone];
  return (
    <div role={live ? (tone === 'danger' ? 'alert' : 'status') : undefined} className={cx('notice', `notice-${tone}`, className)}>
      <Icon aria-hidden className="mt-0.5 h-[18px] w-[18px] shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('skel', className)} aria-hidden />;
}
/** Zone de chargement annoncee une seule fois. */
export function Loading({ label = 'Chargement…', children }: { label?: string; children: ReactNode }) {
  return <div aria-busy="true" aria-live="polite"><span className="sr-only">{label}</span>{children}</div>;
}

export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      {icon && <div aria-hidden className="grid h-11 w-11 place-items-center rounded-full bg-brand-soft text-brand">{icon}</div>}
      <p className="font-display text-lg font-bold">{title}</p>
      {children && <p className="max-w-sm text-sm text-muted">{children}</p>}
      {action}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions, eyebrow }: { title: string; subtitle?: ReactNode; actions?: ReactNode; eyebrow?: string }) {
  return (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1 className="text-[1.75rem] font-bold leading-tight text-brand sm:text-[2rem]">{title}</h1>
        {subtitle && <p className="mt-1 max-w-2xl text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

export function KpiCard({ label, value, hint, icon, tone = 'brand' }: { label: string; value: ReactNode; hint?: string; icon?: ReactNode; tone?: 'brand' | 'cyan' | 'ok' | 'warn' }) {
  const toneCls = { brand: 'bg-brand-soft text-brand', cyan: 'bg-accent-soft text-accent-text', ok: 'bg-ok-soft text-ok', warn: 'bg-warn-soft text-warn' }[tone];
  return (
    <div className="kpi">
      <dt className="kpi-label flex items-start justify-between gap-2">
        <span>{label}</span>
        {icon && <span aria-hidden className={cx('grid h-8 w-8 shrink-0 place-items-center rounded-lg', toneCls)}>{icon}</span>}
      </dt>
      <dd className="kpi-value">{value}</dd>
      {hint && <dd className="mt-2 text-xs leading-snug text-muted">{hint}</dd>}
    </div>
  );
}

/** Histogramme accessible (div + tableau alternatif pour lecteurs d ecran). */
export function BarChart({ data, label, height = 160, unit = '' }: { data: { label: string; value: number }[]; label: string; height?: number; unit?: string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const total = data.reduce((s, d) => s + d.value, 0);
  return (
    <figure>
      <figcaption className="sr-only">{label}</figcaption>
      <div role="img" aria-label={`${label} : total ${total}${unit}`} className="flex items-end gap-1" style={{ height }}>
        {data.map((d, i) => (
          <div key={d.label + i} className="group relative flex h-full min-w-0 flex-1 flex-col justify-end" title={`${d.label} : ${d.value}${unit}`}>
            <div className="bar-grow w-full rounded-t-md bg-brand/85 transition-colors group-hover:bg-brand" style={{ height: `${Math.max(d.value ? 4 : 0, (d.value / max) * 100)}%`, animationDelay: `${Math.min(i, 20) * 12}ms` }} />
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between text-[11px] text-muted" aria-hidden><span>{data[0]?.label}</span><span>{data[data.length - 1]?.label}</span></div>
      <table className="sr-only"><caption>{label}</caption><tbody>{data.map((d, i) => <tr key={i}><th scope="row">{d.label}</th><td>{d.value}</td></tr>)}</tbody></table>
    </figure>
  );
}

/** Dialogue modal accessible : focus pris puis restitue, Echap, clic exterieur, feuille basse sur mobile. */
export function Dialog({ open, onClose, title, description, children, footer, wide }: { open: boolean; onClose: () => void; title: string; description?: string; children?: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const prev = useRef<HTMLElement | null>(null);
  // onClose est souvent une fonction flechee recreee a chaque rendu : on la lit via une ref pour que l'effet
  // ci-dessous ne se relance QU'A l'ouverture. Sinon chaque frappe re-donnait le focus au premier champ
  // (bug « le curseur revient dans le Slug ») et reinitialisait le defilement.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    prev.current = document.activeElement as HTMLElement | null;
    const el = ref.current!;
    const focusable = () => [...el.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input,select,textarea,[tabindex]:not([tabindex="-1"])')];
    const auto = el.querySelector<HTMLElement>('[data-autofocus]');
    (auto ?? focusable()[0] ?? el).focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); closeRef.current(); }
      if (e.key === 'Tab') {
        const f = focusable(); if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', key);
    const overflow = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', key); document.body.style.overflow = overflow; prev.current?.focus?.({ preventScroll: true }); };
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" onMouseDown={(e) => { if (e.target === e.currentTarget) closeRef.current(); }}>
      <div aria-hidden className="absolute inset-0 bg-navy/50 backdrop-blur-[2px]" />
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}
           className={`sheet-in relative max-h-[90dvh] w-full overflow-y-auto overscroll-contain rounded-t-3xl bg-card p-5 pb-[calc(1.25rem+var(--safe-bottom))] shadow-lift sm:rounded-3xl ${wide ? 'sm:max-w-2xl' : 'sm:max-w-md'}`}>
        <h2 className="font-display text-xl font-bold">{title}</h2>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
        {children && <div className="mt-4">{children}</div>}
        {footer && <div className="mt-5 grid gap-2">{footer}</div>}
      </div>
    </div>
  );
}

export const MERCHANT_STATUS: Record<string, { label: string; tone: Tone }> = {
  PREPARATION: { label: 'En préparation', tone: 'neutral' },
  ACTIVE: { label: 'Actif', tone: 'ok' },
  SUSPENDED: { label: 'Suspendu', tone: 'warn' },
  CLOSED: { label: 'Fermé', tone: 'danger' },
};
export function StatusBadge({ status }: { status: string }) {
  const s = MERCHANT_STATUS[status] ?? { label: status, tone: 'neutral' as Tone };
  return <Badge tone={s.tone} dot>{s.label}</Badge>;
}

export function Spinner({ className }: { className?: string }) {
  return <span aria-hidden className={cx('inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent', className)} />;
}

/** Etat de la connexion temps reel. Texte + point colore (jamais la couleur seule). */
export function LiveIndicator({ className, dark }: { className?: string; dark?: boolean }) {
  const s = useLiveState();
  const label = s === 'live' ? 'En direct' : s === 'connecting' ? 'Connexion…' : 'Hors ligne : reconnexion…';
  const dot = s === 'live' ? 'bg-ok' : s === 'connecting' ? 'bg-warn' : 'bg-danger';
  return (
    <span role="status" aria-live="polite" className={cx('inline-flex items-center gap-1.5 text-xs font-semibold', dark ? 'text-white/70' : 'text-muted', className)}>
      <span aria-hidden className={cx('h-2 w-2 rounded-full', dot, s === 'live' && 'live-dot')} />{label}
    </span>
  );
}
