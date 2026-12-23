'use client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { Tabs } from '@/components/kit';
import { TemplateEditor, TemplateRow } from '@/components/TemplateEditor';
import { Loading, Notice, PageHeader, Skeleton } from '@/components/ui';

const LANGS = [['fr', 'Français'], ['en', 'English'], ['ar', 'العربية']] as const;

/** Modeles des e-mails automatiques de la plateforme (bienvenue, rappel d'essai, devis, relance d'inactivite), par langue. */
export default function ModelesEmail() {
  const [rows, setRows] = useState<TemplateRow[] | null>(null);
  const [key, setKey] = useState('WELCOME');
  const [lang, setLang] = useState<'fr' | 'en' | 'ar'>('fr');
  const load = useCallback(() => api<TemplateRow[]>('/v1/admin/email-templates').then(setRows).catch(() => setRows([])), []);
  useEffect(() => { load(); }, [load]);
  const keys = rows ? [...new Map(rows.map((r) => [r.key, r.label])).entries()] : [];
  const row = rows?.find((r) => r.key === key && r.lang === lang);
  return (
    <div>
      <PageHeader title="Modèles d’e-mails" subtitle="Objet et texte des messages automatiques, par langue. Les liens, l’expéditeur technique et les mentions indispensables sont ajoutés par la plateforme et ne sont pas modifiables." />
      <Notice tone="info" live={false} className="mb-4">Les <strong>messages de service</strong> (bienvenue, rappel d’essai, devis) sont toujours envoyés. Les <strong>messages promotionnels</strong> (relance d’inactivité) ne partent que vers les clients ayant accepté les offres du commerce. Un commerce peut personnaliser sa propre relance depuis son espace.</Notice>
      {!rows ? <Loading><Skeleton className="h-96" /></Loading> : (
        <>
          <Tabs label="Modèles" tabs={keys.map(([k, l]) => [k, l] as [string, string])} value={key} onChange={setKey} />
          <Tabs label="Langue" tabs={LANGS.map(([k, l]) => [k, l] as [typeof lang, string])} value={lang} onChange={setLang} />
          {row && <TemplateEditor key={`${row.key}-${row.lang}`} row={row} onChanged={load} path={(a) => `/v1/admin/email-templates/${row.key}/${row.lang}${a ? `/${a}` : ''}`} testHint="Boîte de test autorisée" />}
          <p className="hint mt-4">L’envoi de test n’est possible que vers votre adresse, l’e-mail de contact ou les adresses listées dans le réglage « Boîtes de test autorisées » des paramètres.</p>
        </>
      )}
    </div>
  );
}
