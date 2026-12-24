'use client';
import { Copy, Gift } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, fmtDate } from '@/lib/api';
import { Badge, Loading, Notice, PageHeader, Skeleton } from '@/components/ui';

interface R { code: string; link: string; pendingMonths: number; appliedMonths: number; referrals: { n: number; status: string; createdAt: string }[]; text: string }

/** Parrainage : lien et code uniques a copier. Aucune invitation n'est jamais envoyee automatiquement ; aucune coordonnee du filleul n'est affichee. */
export default function Parrainage() {
  const [r, setR] = useState<R | null>(null);
  const [copied, setCopied] = useState('');
  useEffect(() => { api<R>('/v1/manager/referral').then(setR).catch(() => undefined); }, []);
  const copy = (k: string, v: string) => navigator.clipboard?.writeText(v).then(() => { setCopied(k); setTimeout(() => setCopied(''), 1500); }).catch(() => undefined);
  if (!r) return <Loading><Skeleton className="h-48" /></Loading>;
  return (
    <div className="max-w-3xl">
      <PageHeader title="Parrainer un commerce" subtitle={r.text} />
      <section className="panel" aria-labelledby="pl">
        <h2 id="pl" className="flex items-center gap-2 text-lg font-bold"><Gift aria-hidden className="h-5 w-5 text-accent" />Votre lien et votre code</h2>
        <div className="mt-3 grid gap-3">
          <div><p className="label">Lien de parrainage</p><div className="flex gap-2"><input readOnly aria-label="Lien de parrainage" className="field ltr-keep font-mono text-sm" value={r.link} onFocus={(e) => e.currentTarget.select()} /><button className="btn btn-ghost shrink-0" onClick={() => copy('l', r.link)}><Copy aria-hidden className="h-4 w-4" />{copied === 'l' ? 'Copié' : 'Copier'}</button></div></div>
          <div><p className="label">Code</p><div className="flex gap-2"><input readOnly aria-label="Code de parrainage" className="field ltr-keep font-mono text-lg font-bold" value={r.code} /><button className="btn btn-ghost shrink-0" onClick={() => copy('c', r.code)}><Copy aria-hidden className="h-4 w-4" />{copied === 'c' ? 'Copié' : 'Copier'}</button></div></div>
        </div>
        <p className="hint mt-3">Transmettez ce lien vous-même à un commerçant : rien n’est envoyé automatiquement. Le nouveau commerce garde le code reçu par lien ou le saisit à l’inscription.</p>
      </section>
      <dl className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="kpi"><dt className="kpi-label">Mois attribués</dt><dd className="kpi-value">{r.appliedMonths}</dd><dd className="mt-1 text-xs text-muted">Ajoutés à la fin de votre période payée.</dd></div>
        <div className="kpi"><dt className="kpi-label">Mois en attente</dt><dd className="kpi-value">{r.pendingMonths}</dd><dd className="mt-1 text-xs text-muted">Conservés pour votre prochaine période payée.</dd></div>
      </dl>
      <Notice tone="info" live={false} className="mt-4">Le mois est accordé au <strong>premier règlement validé</strong> du nouveau commerce (trimestriel ou annuel). Une inscription, un essai ou un justificatif ne comptent pas. Un mois offert ne génère aucun encaissement.</Notice>
      <section className="panel mt-4" aria-labelledby="ph"><h2 id="ph" className="text-lg font-bold">Vos parrainages</h2>
        {r.referrals.length === 0 ? <p className="mt-2 text-sm text-muted">Aucun commerce parrainé pour l’instant.</p> : (
          <ul className="mt-2 divide-y divide-line text-sm">{r.referrals.map((x) => <li key={x.n} className="flex items-center justify-between gap-3 py-2.5"><span>Commerce parrainé n° {x.n} <span className="text-muted">· {fmtDate(x.createdAt)}</span></span><Badge tone={x.status === 'REWARDED' ? 'ok' : 'warn'}>{x.status === 'REWARDED' ? 'Mois accordé' : 'En attente du premier règlement'}</Badge></li>)}</ul>)}
      </section>
    </div>
  );
}
