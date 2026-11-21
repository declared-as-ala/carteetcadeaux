'use client';
import { useEffect, useState } from 'react';
import { ChangePasswordForm } from '@/components/AuthForms';
import { Notice, PageHeader, StatusBadge } from '@/components/ui';
import { api } from '@/lib/api';
import { useProMe } from '@/lib/proContext';

interface Pub { name: string; offerText: string; termsText: string; rewardLabel?: string; threshold?: number; eligibilityText?: string; primaryColor: string; accentColor: string; logoUrl: string | null }

export default function Parametres() {
  const me = useProMe();
  const m = me.merchant!;
  const [p, setP] = useState<Pub | null>(null);
  useEffect(() => { api<Pub>(`/v1/public/merchants/${m.slug}`).then(setP).catch(() => undefined); }, [m.slug]);
  const rows: [string, React.ReactNode][] = [
    ['État du service', <StatusBadge key="s" status={m.status} />],
    ['Offre affichée', p?.offerText ?? '…'],
    ['Cadeau', p?.rewardLabel ?? '…'],
    ['Seuil', p?.threshold ? `${p.threshold} achats validés` : '…'],
    ['Un tampon =', p?.eligibilityText ?? '…'],
    ['Fuseau horaire', m.timezone],
    ['URL publique', <code key="u" className="break-all rounded bg-paper px-1.5 py-0.5 text-[13px]">/c/{m.slug}</code>],
  ];
  return (
    <div>
      <PageHeader title="Paramètres" subtitle="Configuration de votre programme, en lecture seule." />
      <Notice tone="info" className="mb-4">Le nom, le logo, les couleurs, le seuil et l’état du service sont gérés par Art Vision. Le seuil d’un programme actif est verrouillé : un changement exige une migration explicite.</Notice>
      <dl className="panel-flush divide-y divide-line">
        {rows.map(([k, v]) => (
          <div key={k} className="grid gap-1 px-5 py-3.5 sm:grid-cols-[12rem_1fr] sm:gap-4">
            <dt className="text-sm font-semibold text-muted">{k}</dt><dd className="min-w-0 text-sm">{v}</dd>
          </div>
        ))}
      </dl>
      <section className="panel mt-4" aria-labelledby="pwd"><h2 id="pwd" className="mb-3 font-display text-lg font-bold">Mon mot de passe</h2><ChangePasswordForm /></section>
      {p && (
        <section className="panel mt-4" aria-labelledby="cond">
          <h2 id="cond" className="font-display text-lg font-bold">Conditions du programme</h2>
          <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-muted">{p.termsText}</p>
          <div className="mt-4 flex items-center gap-2 text-sm text-muted"><span>Couleurs :</span>
            <span aria-hidden className="h-5 w-5 rounded-full border border-line" style={{ background: p.primaryColor }} /><span aria-hidden className="h-5 w-5 rounded-full border border-line" style={{ background: p.accentColor }} />
            <span className="sr-only">{p.primaryColor} et {p.accentColor}</span></div>
        </section>
      )}
    </div>
  );
}
