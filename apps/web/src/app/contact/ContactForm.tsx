'use client';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-client';
import { Notice, Spinner } from '@/components/ui';

function Form() {
  const { t } = useI18n();
  const q = useSearchParams();
  const [f, setF] = useState({ name: '', email: '', company: '', phone: '', topic: ['demo', 'sales', 'support', 'partnership', 'other'].includes(q.get('sujet') ?? '') ? q.get('sujet')! : 'demo', message: '', website: '' });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      await api('/v1/public/contact', { method: 'POST', body: { ...f, company: f.company || undefined, phone: f.phone || undefined, website: f.website || undefined } });
      setDone(true);
    } catch (x) { setErr(x instanceof ApiError ? x.message : t.common.error); } finally { setBusy(false); }
  }
  if (done) return <Notice tone="ok">{t.contact.sent}</Notice>;
  return (
    <form onSubmit={submit} className="panel grid gap-4 !p-6 sm:grid-cols-2">
      <div><label className="label" htmlFor="cn">{t.contact.name}</label><input id="cn" className="field" required minLength={2} maxLength={80} value={f.name} onChange={set('name')} autoComplete="name" /></div>
      <div><label className="label" htmlFor="ce">{t.contact.email}</label><input id="ce" type="email" className="field" required value={f.email} onChange={set('email')} autoComplete="email" /></div>
      <div><label className="label" htmlFor="cc">{t.contact.company}</label><input id="cc" className="field" maxLength={120} value={f.company} onChange={set('company')} autoComplete="organization" /></div>
      <div><label className="label" htmlFor="cp">{t.contact.phone}</label><input id="cp" type="tel" className="field" maxLength={30} value={f.phone} onChange={set('phone')} autoComplete="tel" /></div>
      <div className="sm:col-span-2"><label className="label" htmlFor="ct">{t.contact.topic}</label>
        <select id="ct" className="field" value={f.topic} onChange={set('topic')}>{Object.entries(t.contact.topics).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
      <div className="sm:col-span-2"><label className="label" htmlFor="cm">{t.contact.message}</label><textarea id="cm" className="field !min-h-[140px] py-3" required minLength={10} maxLength={4000} value={f.message} onChange={set('message')} /></div>
      {/* Champ piege anti-robot : invisible pour les humains. */}
      <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden"><label htmlFor="cw">Site web</label><input id="cw" tabIndex={-1} autoComplete="off" value={f.website} onChange={set('website')} /></div>
      {err && <Notice tone="danger" className="sm:col-span-2">{err}</Notice>}
      <button className="btn btn-primary btn-lg sm:col-span-2" disabled={busy}>{busy ? <Spinner /> : null}{t.contact.send}</button>
    </form>
  );
}
export function ContactForm() { return <Suspense><Form /></Suspense>; }
