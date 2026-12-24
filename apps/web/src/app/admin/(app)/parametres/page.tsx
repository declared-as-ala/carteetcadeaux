'use client';
import { CheckCircle2, Mail, XCircle } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { Badge, Loading, Notice, PageHeader, Skeleton, Spinner } from '@/components/ui';

interface MailStatus { transport: string; configured: boolean; host: string | null; port: number; from: string; realDelivery: boolean; reachable: boolean; sentToday: number; dailyLimit: number; marketingDailyLimit: number }
type S = Record<string, string | number | boolean>;

export default function Parametres() {
  const [mail, setMail] = useState<MailStatus | null>(null);
  const [s, setS] = useState<S | null>(null);
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const load = useCallback(() => { api<MailStatus>('/v1/admin/settings/mail').then(setMail).catch(() => undefined); api<S>('/v1/admin/settings').then(setS).catch(() => setS({})); }, []);
  useEffect(() => { load(); }, [load]);
  const v = (k: string) => (s?.[k] ?? '') as string | number;
  const set = (k: string, val: string | number) => setS((x) => ({ ...(x ?? {}), [k]: val }));

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy('save'); setMsg(null);
    const body: S = {};
    for (const k of ['legal.cgu', 'legal.privacy', 'legal.mentions', 'legal.controller', 'legal.hosting', 'legal.retention', 'legal.processors', 'contact.email', 'contact.phone', 'contact.whatsapp', 'contact.address', 'print.notifyEmail', 'print.products', 'mail.testRecipients', 'reminders.trialDays', 'reminders.paidDays']) if (v(k) !== '') body[k] = String(v(k));
    for (const k of ['trial.days', 'billing.graceDays', 'marketing.maxPerWeek']) if (v(k) !== '') body[k] = Number(v(k));
    try { await api('/v1/admin/settings', { method: 'PUT', body }); setMsg({ ok: true, t: 'Paramètres enregistrés.' }); } catch (x) { setMsg({ ok: false, t: x instanceof ApiError ? x.message : 'Erreur' }); } finally { setBusy(null); }
  }
  async function test() {
    setBusy('test'); setMsg(null);
    try { const r = await api<{ sent: boolean; transport: string; error?: string }>('/v1/admin/settings/mail/test', { method: 'POST', body: { to } });
      setMsg(r.sent ? { ok: true, t: `E-mail de test accepté par le serveur SMTP pour ${to}. Vérifiez la réception (et les indésirables).` } : { ok: false, t: r.transport === 'dev' ? 'Aucun SMTP configuré : l’e-mail n’a PAS été envoyé (mode développement).' : `Échec de l’envoi (${r.error ?? 'erreur'}).` });
    } catch (x) { setMsg({ ok: false, t: x instanceof ApiError ? x.message : 'Erreur' }); } finally { setBusy(null); }
  }

  return (
    <div className="max-w-4xl">
      <PageHeader title="Paramètres techniques" subtitle="Envoi d’e-mails, coordonnées, documents juridiques et règles de la plateforme." />
      {msg && <Notice tone={msg.ok ? 'ok' : 'danger'} className="mb-4">{msg.t}</Notice>}
      <section className="panel mb-5" aria-labelledby="ml">
        <h2 id="ml" className="flex items-center gap-2 text-lg font-bold"><Mail aria-hidden className="h-5 w-5 text-brand" />Envoi d’e-mails</h2>
        {!mail ? <Loading><Skeleton className="mt-3 h-20" /></Loading> : (
          <>
            <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
              <div><dt className="text-muted">Mode</dt><dd className="font-semibold">{mail.realDelivery ? 'SMTP (envoi réel)' : 'Développement (aucun envoi réel)'}</dd></div>
              <div><dt className="text-muted">Serveur</dt><dd className="font-semibold ltr-keep">{mail.host ? `${mail.host}:${mail.port}` : '—'}</dd></div>
              <div><dt className="text-muted">Expéditeur</dt><dd className="font-semibold">{mail.from}</dd></div>
              <div><dt className="text-muted">Envoyés aujourd’hui</dt><dd className="font-semibold">{mail.sentToday} / {mail.dailyLimit} <span className="font-normal text-muted">(offres limitées à {mail.marketingDailyLimit} ; au-delà, elles restent dans la messagerie de la carte)</span></dd></div>
              <div><dt className="text-muted">Connexion au serveur</dt><dd>{mail.reachable ? <Badge tone="ok"><CheckCircle2 aria-hidden className="h-3.5 w-3.5" />Opérationnelle</Badge> : <Badge tone="danger"><XCircle aria-hidden className="h-3.5 w-3.5" />Indisponible</Badge>}</dd></div>
            </dl>
            <p className="hint">Les identifiants SMTP (Brevo) sont stockés uniquement dans la configuration protégée du serveur, jamais dans la base ni dans le code. Pour les modifier, mettez à jour la configuration du serveur puis redémarrez l’API.</p>
            <form className="mt-3 flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); test(); }}>
              <label className="sr-only" htmlFor="tt">Destinataire du test</label><input id="tt" type="email" required className="field" placeholder="vous@exemple.com" value={to} onChange={(e) => setTo(e.target.value)} />
              <button className="btn btn-primary shrink-0" disabled={busy === 'test'}>{busy === 'test' ? <Spinner /> : null}Envoyer un e-mail de test</button>
            </form>
          </>
        )}
      </section>
      {!s ? <Loading><Skeleton className="h-64" /></Loading> : (
        <form onSubmit={save} className="space-y-5">
          <section className="panel grid gap-3 sm:grid-cols-3" aria-labelledby="ct"><h2 id="ct" className="text-lg font-bold sm:col-span-3">Coordonnées publiques</h2>
            <div><label className="label" htmlFor="contact.email">E-mail de contact</label><input id="contact.email" type="email" className="field" value={v('contact.email')} onChange={(e) => set('contact.email', e.target.value)} /><p className="hint">Reçoit aussi les alertes de support et de contact.</p></div>
            <div><label className="label" htmlFor="whatsapp">WhatsApp</label><input id="whatsapp" type="tel" className="field" value={v("contact.whatsapp")} onChange={(e) => set("contact.whatsapp", e.target.value)} /></div>
            <div><label className="label" htmlFor="s2">Téléphone</label><input id="s2" className="field" value={v('contact.phone')} onChange={(e) => set('contact.phone', e.target.value)} /></div>
            <div><label className="label" htmlFor="s3">Adresse</label><input id="s3" className="field" value={v('contact.address')} onChange={(e) => set('contact.address', e.target.value)} /></div>
          </section>
          <section className="panel grid gap-3 sm:grid-cols-3" aria-labelledby="rg"><h2 id="rg" className="text-lg font-bold sm:col-span-3">Règles</h2>
            <div><label className="label" htmlFor="r1">Essai par défaut (jours)</label><input id="r1" type="number" min={0} max={365} className="field" value={v('trial.days')} onChange={(e) => set('trial.days', e.target.value)} placeholder="3" /><p className="hint">Décompté à partir de la première activation effective du commerce, jamais pendant la préparation.</p></div>
            <div><label className="label" htmlFor="r2">Délai de grâce des impayés (jours)</label><input id="r2" type="number" min={0} max={90} className="field" value={v('billing.graceDays')} onChange={(e) => set('billing.graceDays', e.target.value)} placeholder="15" /></div>
            <div><label className="label" htmlFor="r3">Messages commerciaux max. / client / semaine</label><input id="r3" type="number" min={1} max={14} className="field" value={v('marketing.maxPerWeek')} onChange={(e) => set('marketing.maxPerWeek', e.target.value)} placeholder="2" /></div>
          </section>
          <section className="panel grid gap-3 sm:grid-cols-2" aria-labelledby="rm"><h2 id="rm" className="text-lg font-bold sm:col-span-2">Rappels avant expiration</h2>
            <div><label className="label" htmlFor="reminders.trialDays">Avant la fin de l’essai (jours)</label><input id="reminders.trialDays" className="field" placeholder="2,1" value={v('reminders.trialDays')} onChange={(e) => set('reminders.trialDays', e.target.value)} /><p className="hint">Séparés par des virgules. Valeurs de départ : 2 et 1.</p></div>
            <div><label className="label" htmlFor="reminders.paidDays">Avant la fin d’une période payée (jours)</label><input id="reminders.paidDays" className="field" placeholder="7,1" value={v('reminders.paidDays')} onChange={(e) => set('reminders.paidDays', e.target.value)} /><p className="hint">Messages de service envoyés au gérant (espace + e-mail), jamais en double. Valeurs de départ : 7 et 1.</p></div>
          </section>
          <section className="panel grid gap-3" aria-labelledby="mt"><h2 id="mt" className="text-lg font-bold">Boîtes de test autorisées</h2>
            <div><label className="label" htmlFor="mail.testRecipients">Adresses autorisées pour les e-mails de test (séparées par des virgules)</label><input id="mail.testRecipients" className="field" value={v('mail.testRecipients')} onChange={(e) => set('mail.testRecipients', e.target.value)} /><p className="hint">Les envois de test des modèles ne partent que vers votre adresse, l’e-mail de contact ou ces adresses. Jamais vers des clients.</p></div>
          </section>
          <section className="panel grid gap-3 sm:grid-cols-2" aria-labelledby="pr"><h2 id="pr" className="text-lg font-bold sm:col-span-2">Impressions Art Vision</h2>
            <div><label className="label" htmlFor="print.notifyEmail">Destinataire des demandes de devis</label><input id="print.notifyEmail" type="email" className="field" value={v('print.notifyEmail')} onChange={(e) => set('print.notifyEmail', e.target.value)} /><p className="hint">Sans adresse, les demandes restent dans « Impressions » avec l’envoi signalé en attente.</p></div>
            {!String(v('print.notifyEmail')).trim() && <Notice tone="warn" live={false}><span className="sm:col-span-2"><strong>Aucun destinataire des demandes de devis.</strong> Les demandes sont enregistrées dans « Impressions » avec la notification signalée en attente : renseignez l’adresse ci-dessous puis utilisez « Renvoyer la notification » sur chaque demande.</span></Notice>}
            <div><label className="label" htmlFor="pp">Produits proposés (codes séparés par des virgules)</label><input id="pp" className="field" value={v('print.products')} onChange={(e) => set('print.products', e.target.value)} placeholder="poster,counter,sticker,pvc,plexi,nfc" /><p className="hint">Vide = tous les produits du catalogue.</p></div>
          </section>
          {(() => { const miss = ([['legal.cgu', 'Conditions générales'], ['legal.privacy', 'Politique de confidentialité'], ['legal.mentions', 'Mentions légales'], ['legal.controller', 'Responsable du traitement'], ['legal.hosting', 'Hébergeur et pays d’hébergement'], ['legal.retention', 'Durées de conservation'], ['legal.processors', 'Prestataires et sous-traitants'], ['contact.email', 'E-mail de contact']] as const).filter(([k]) => !String(v(k)).trim()); return miss.length ? <Notice tone="warn" live={false}><strong>Champs à compléter :</strong> {miss.map(([k, l]) => <a key={k} className="me-3 underline" href={`#${k}`}>{l}</a>)}. Aucune information juridique, fiscale ou d’hébergement n’est inventée par la plateforme.</Notice> : null; })()}
          <section className="panel grid gap-3" aria-labelledby="lg"><h2 id="lg" className="text-lg font-bold">Documents juridiques</h2>
            <div className="grid gap-3 sm:grid-cols-3">
              <div><label className="label" htmlFor="legal.controller">Responsable du traitement (nom, adresse, contact)</label><textarea id="legal.controller" className="field !min-h-[80px] py-2" value={v('legal.controller')} onChange={(e) => set('legal.controller', e.target.value)} /></div>
              <div><label className="label" htmlFor="legal.hosting">Hébergeur et pays d’hébergement</label><textarea id="legal.hosting" className="field !min-h-[80px] py-2" value={v('legal.hosting')} onChange={(e) => set('legal.hosting', e.target.value)} /></div>
              <div><label className="label" htmlFor="legal.processors">Prestataires et sous-traitants</label><textarea id="legal.processors" className="field !min-h-[80px] py-2" value={v('legal.processors')} onChange={(e) => set('legal.processors', e.target.value)} /></div>
              <div><label className="label" htmlFor="legal.retention">Durées de conservation</label><textarea id="legal.retention" className="field !min-h-[80px] py-2" value={v('legal.retention')} onChange={(e) => set('legal.retention', e.target.value)} /></div>
            </div>
            <Notice tone="warn" live={false}>Ces documents doivent être rédigés ou validés par un professionnel du droit pour chaque pays ciblé (France, Belgique, Tunisie). Ils sont publiés tels quels avec une mention « en cours de validation ».</Notice>
            {([['legal.cgu', 'Conditions générales'], ['legal.privacy', 'Politique de confidentialité'], ['legal.mentions', 'Mentions légales']] as const).map(([k, l]) => (
              <div key={k}><label className="label" htmlFor={k}>{l}</label><textarea id={k} className="field !min-h-[160px] py-3" maxLength={60000} value={v(k)} onChange={(e) => set(k, e.target.value)} /></div>
            ))}
          </section>
          <button className="btn btn-primary btn-lg" disabled={busy === 'save'}>{busy === 'save' ? <Spinner /> : null}Enregistrer les paramètres</button>
        </form>
      )}
    </div>
  );
}
