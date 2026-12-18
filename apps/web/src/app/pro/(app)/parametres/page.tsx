'use client';
import { ImageUp, Lock } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AccountSecurity } from '@/components/AccountSecurity';
import { Loading, Notice, PageHeader, Skeleton, Spinner, StatusBadge } from '@/components/ui';
import { ApiError, api, uploadBinary } from '@/lib/api';
import { DICTS, SECTORS } from '@/lib/i18n';
import { useProMe } from '@/lib/proContext';

interface Onb { status: string; slug: string; publicUrl: string; program: { threshold: number; rewardLabel: string; eligibilityText: string; locked: boolean }; merchant: { name: string; offerText: string; termsText: string; logoUrl: string | null; primaryColor: string; accentColor: string; category: string | null; city: string | null; phone: string | null; address: string | null } }

/** Gerant : fiche, logo et programme (seuil verrouille apres activation) + compte. Salarie : compte uniquement. */
export default function Parametres() {
  const me = useProMe();
  const manager = me.role === 'MANAGER';
  const [o, setO] = useState<Onb | null>(null);
  const [f, setF] = useState<Record<string, string | number>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const load = useCallback(() => api<Onb>('/v1/manager/onboarding').then((x) => {
    setO(x); setF({ name: x.merchant.name, offerText: x.merchant.offerText, termsText: x.merchant.termsText, threshold: x.program.threshold, rewardLabel: x.program.rewardLabel, eligibilityText: x.program.eligibilityText,
      primaryColor: x.merchant.primaryColor, accentColor: x.merchant.accentColor, category: x.merchant.category ?? '', city: x.merchant.city ?? '', phone: x.merchant.phone ?? '', address: x.merchant.address ?? '' });
  }).catch(() => undefined), []);
  useEffect(() => { if (manager) load(); }, [manager, load]);
  const sf = (k: string) => ({ value: String(f[k] ?? ''), onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: k === 'threshold' ? Number(e.target.value) : e.target.value })) });
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null);
    const n = (v: unknown) => (String(v ?? '').trim() || null);
    try {
      await api('/v1/manager/program', { method: 'PATCH', body: { name: f.name, offerText: f.offerText, termsText: f.termsText, rewardLabel: f.rewardLabel, eligibilityText: f.eligibilityText, primaryColor: f.primaryColor, accentColor: f.accentColor,
        category: n(f.category), city: n(f.city), phone: n(f.phone), address: n(f.address), ...(o?.program.locked ? {} : { threshold: f.threshold }) } });
      setMsg({ ok: true, t: 'Paramètres enregistrés.' }); load();
    } catch (x) { setMsg({ ok: false, t: x instanceof ApiError ? x.message : 'Erreur' }); } finally { setBusy(false); }
  }
  async function logo(file: File | null) {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 512 * 1024) { setMsg({ ok: false, t: 'Logo : PNG, JPEG ou WebP, 512 Ko maximum.' }); return; }
    setBusy(true); try { await uploadBinary('/v1/manager/logo', file); setMsg({ ok: true, t: 'Logo mis à jour.' }); load(); } catch (x) { setMsg({ ok: false, t: x instanceof ApiError ? x.message : 'Erreur' }); } finally { setBusy(false); }
  }

  return (
    <div>
      <PageHeader title={manager ? 'Paramètres' : 'Mon compte'} subtitle={manager ? 'Fiche du commerce, programme de fidélité et compte.' : 'Profil, mot de passe et appareils connectés.'} />
      {msg && <Notice tone={msg.ok ? 'ok' : 'danger'} className="mb-4">{msg.t}</Notice>}
      {manager && (!o ? <Loading><Skeleton className="mb-5 h-64" /></Loading> : (
        <form onSubmit={save} className="mb-6 space-y-5">
          <section className="panel" aria-labelledby="fc">
            <div className="flex flex-wrap items-center justify-between gap-2"><h2 id="fc" className="text-lg font-bold">Fiche du commerce</h2><span className="flex items-center gap-2 text-sm"><StatusBadge status={o.status} /><code className="ltr-keep rounded bg-paper px-1.5 py-0.5 text-[13px]">/c/{o.slug}</code></span></div>
            <div className="mt-3 flex flex-wrap items-center gap-4">
              <div className="grid h-20 w-20 place-items-center overflow-hidden rounded-2xl border border-line bg-paper">{/* eslint-disable-next-line @next/next/no-img-element */}{o.merchant.logoUrl ? <img src={o.merchant.logoUrl} alt="Logo" className="h-full w-full object-contain" /> : <span className="text-xs text-muted">Logo</span>}</div>
              <label className="btn btn-ghost cursor-pointer"><ImageUp aria-hidden className="h-4 w-4" />Changer le logo<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => logo(e.target.files?.[0] ?? null)} /></label>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div><label className="label" htmlFor="m1">Nom</label><input id="m1" className="field" required maxLength={80} {...sf('name')} /></div>
              <div><label className="label" htmlFor="m2">Activité</label><select id="m2" className="field" {...sf('category')}><option value="">—</option>{SECTORS.map((s) => <option key={s} value={s}>{DICTS.fr.sector[s].name}</option>)}</select></div>
              <div><label className="label" htmlFor="m3">Ville</label><input id="m3" className="field" maxLength={80} {...sf('city')} /></div>
              <div><label className="label" htmlFor="m4">Téléphone</label><input id="m4" type="tel" className="field" maxLength={30} {...sf('phone')} /></div>
              <div className="sm:col-span-2"><label className="label" htmlFor="m5">Adresse</label><input id="m5" className="field" maxLength={200} {...sf('address')} /></div>
            </div>
          </section>
          <section className="panel grid gap-3 sm:grid-cols-2" aria-labelledby="pg"><h2 id="pg" className="text-lg font-bold sm:col-span-2">Programme de fidélité</h2>
            <div className="sm:col-span-2"><label className="label" htmlFor="p1">Offre affichée</label><input id="p1" className="field" required maxLength={300} {...sf('offerText')} /></div>
            <div><label className="label" htmlFor="p2">Cadeau</label><input id="p2" className="field" required maxLength={80} {...sf('rewardLabel')} /></div>
            <div><label className="label" htmlFor="p3">Tampons nécessaires {o.program.locked && <Lock aria-hidden className="ms-1 inline h-3.5 w-3.5" />}</label><input id="p3" type="number" min={1} max={50} className="field" disabled={o.program.locked} {...sf('threshold')} /><p className="hint">{o.program.locked ? 'Verrouillé : programme actif. Contactez le support pour une migration qui préserve les droits acquis.' : 'Modifiable jusqu’à l’ouverture des inscriptions.'}</p></div>
            <div className="sm:col-span-2"><label className="label" htmlFor="p4">Un tampon =</label><input id="p4" className="field" required maxLength={300} {...sf('eligibilityText')} /></div>
            <div><label className="label" htmlFor="p5">Couleur principale</label><input id="p5" type="color" className="field !p-1.5" {...sf('primaryColor')} /></div>
            <div><label className="label" htmlFor="p6">Couleur d’accent</label><input id="p6" type="color" className="field !p-1.5" {...sf('accentColor')} /></div>
            <div className="sm:col-span-2"><label className="label" htmlFor="p7">Conditions du programme</label><textarea id="p7" className="field !min-h-[110px] py-3" required maxLength={4000} {...sf('termsText')} /></div>
          </section>
          <button className="btn btn-primary btn-lg" disabled={busy}>{busy ? <Spinner /> : null}Enregistrer</button>
        </form>
      ))}
      <AccountSecurity />
    </div>
  );
}
