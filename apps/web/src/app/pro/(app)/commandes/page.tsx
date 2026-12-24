'use client';
import { Package, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { ApiError, api, fmtDate, newKey } from '@/lib/api';
import { PrintBadge, PrintOrder } from '@/components/PrintBits';
import { Dialog, EmptyState, Loading, Notice, PageHeader, Skeleton, Spinner, cx } from '@/components/ui';

interface Catalog { products: { code: string; label: string; formats: string[]; options: string[]; exclusiveOptions: string[][]; custom?: ('rect' | 'round')[] }[]; currency: string; defaults: Record<string, string | null>; signupUrl: string }

/** Mes commandes Art Vision : demande de devis (jamais une commande ferme), suivi, devis, BAT. */
function Inner() {
  const q = useSearchParams();
  const router = useRouter();
  const [rows, setRows] = useState<PrintOrder[] | null>(null);
  const [cat, setCat] = useState<Catalog | null>(null);
  const [open, setOpen] = useState(q.get('nouveau') === '1');
  const [step, setStep] = useState(0);
  const [f, setF] = useState({ product: '', format: '', quantity: 50, options: [] as string[], shippingCountry: 'FR', name: '', phone: '', email: '', address: '', city: '', postalCode: '', notes: '' });
  const [dims, setDims] = useState({ shape: 'rect' as 'rect' | 'round', width: '', height: '', diameter: '', unit: 'cm' as 'mm' | 'cm' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const key = useRef(newKey());
  useEffect(() => { api<PrintOrder[]>('/v1/manager/print/orders').then(setRows).catch(() => setRows([])); }, []);
  useEffect(() => {
    api<Catalog>('/v1/manager/print/catalog').then((c) => {
      setCat(c);
      const p = c.products.find((x) => x.code === q.get('produit')) ?? c.products[0];
      setF((x) => ({ ...x, product: p?.code ?? '', format: p?.formats[0] ?? '', shippingCountry: c.defaults.country ?? 'FR', name: c.defaults.name ?? '', phone: c.defaults.phone ?? '', email: c.defaults.email ?? '', address: c.defaults.address ?? '', city: c.defaults.city ?? '' }));
    }).catch(() => undefined);
  }, [q]);
  const prod = cat?.products.find((p) => p.code === f.product);
  const CUSTOM = 'Sur mesure';
  const isCustom = f.format === CUSTOM && !!prod?.custom;
  const num = (v: string) => Number(v.replace(',', '.'));
  // Valeurs positives obligatoires (le serveur revalide, avec la conversion cm -> mm).
  const dimsOk = !isCustom || (dims.shape === 'round' ? num(dims.diameter) > 0 : num(dims.width) > 0 && num(dims.height) > 0);
  const dimsBody = isCustom ? { shape: dims.shape, unit: dims.unit, ...(dims.shape === 'round' ? { diameter: num(dims.diameter) } : { width: num(dims.width), height: num(dims.height) }) } : undefined;
  const dimsLabel = isCustom && dimsOk ? (dims.shape === 'round' ? `Sur mesure · Ø ${num(dims.diameter)} ${dims.unit}` : `Sur mesure · ${num(dims.width)} × ${num(dims.height)} ${dims.unit}`) : f.format;
  const previewQs = isCustom && dimsOk ? `&shape=${dims.shape}&unit=${dims.unit}${dims.shape === 'round' ? `&d=${num(dims.diameter)}` : `&w=${num(dims.width)}&h=${num(dims.height)}`}` : '';
  async function submit() {
    setBusy(true); setErr(null);
    try {
      const r = await api<PrintOrder & { notificationPending?: boolean }>('/v1/manager/print/orders', { method: 'POST', idem: key.current, body: {
        product: f.product, format: isCustom ? undefined : f.format || undefined, ...(dimsBody ? { dimensions: dimsBody } : {}), quantity: f.quantity, options: f.options, shippingCountry: f.shippingCountry, notes: f.notes || undefined,
        contact: { name: f.name, phone: f.phone, email: f.email, address: f.address, city: f.city, postalCode: f.postalCode || undefined } } });
      key.current = newKey();
      router.push(`/pro/commandes/${r.id}`);
    } catch (e) { setErr(e instanceof ApiError ? e.message : 'Erreur'); } finally { setBusy(false); }
  }
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: k === 'quantity' ? Number(e.target.value) : e.target.value });

  return (
    <div>
      <PageHeader title="Mes commandes" subtitle="Supports imprimés par Art Vision aux couleurs de votre carte, avec votre QR code d’inscription. Chaque demande fait l’objet d’un devis : rien n’est imprimé ni facturé sans votre accord."
        actions={<button className="btn btn-primary" onClick={() => { setStep(0); setOpen(true); }}><Plus aria-hidden className="h-4 w-4" />Nouvelle demande</button>} />
      {!rows ? <Loading><Skeleton className="h-40" /></Loading> : rows.length === 0 ? <EmptyState icon={<Package className="h-5 w-5" />} title="Aucune commande" action={<button className="btn btn-primary mt-2" onClick={() => setOpen(true)}>Demander un devis</button>}>Affiches, chevalets, autocollants vitrine, cartes PVC, plaques plexiglas et supports NFC.</EmptyState> : (
        <ul className="space-y-2">{rows.map((o) => (
          <li key={o.id}><Link href={`/pro/commandes/${o.id}`} className="panel lift flex flex-wrap items-center justify-between gap-3 !py-4">
            <span><span className="font-mono text-sm text-muted">{o.reference}</span> <span className="font-semibold text-ink">{o.productLabel}{o.format ? ` · ${o.format}` : ''} × {o.quantity}</span><span className="block text-xs text-muted">Demandée le {fmtDate(o.createdAt)}</span></span>
            <PrintBadge s={o.status} /></Link></li>))}</ul>
      )}
      <Dialog wide open={open} onClose={() => !busy && setOpen(false)} title="Demander un devis à Art Vision" description="Aucun prix ni débit à cette étape : Art Vision vous envoie un devis, livraison comprise.">
        {!cat ? <Skeleton className="h-40" /> : cat.products.length === 0 ? <Notice tone="info">Aucun produit n’est disponible pour le moment.</Notice> : (
          <div className="grid gap-4">
            <ol className="grid grid-cols-3 gap-2 text-xs font-bold">{['Produit', 'Coordonnées', 'Récapitulatif'].map((l, i) => <li key={l} className={cx('rounded-lg px-2 py-1.5 text-center', step === i ? 'bg-brand text-white' : 'bg-paper text-muted')}>{i + 1}. {l}</li>)}</ol>
            {step === 0 && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2"><label className="label" htmlFor="pp">Produit</label><select id="pp" className="field" value={f.product} onChange={(e) => { const p = cat.products.find((x) => x.code === e.target.value); setF({ ...f, product: e.target.value, format: p?.formats[0] ?? '', options: [] }); setDims({ shape: 'rect', width: '', height: '', diameter: '', unit: 'cm' }); }}>{cat.products.map((p) => <option key={p.code} value={p.code}>{p.label}</option>)}</select></div>
                <div><label className="label" htmlFor="pf">Format</label><select id="pf" className="field" value={f.format} onChange={(e) => { const next = e.target.value; setF({ ...f, format: next, options: f.options.filter((o) => prod?.options.includes(o)) }); if (next !== CUSTOM) setDims((d) => ({ ...d, width: '', height: '', diameter: '' })); }}>{prod?.formats.map((x) => <option key={x}>{x}</option>)}{prod?.custom && <option value={CUSTOM}>Dimensions personnalisées</option>}</select></div>
                {isCustom && (
                  <fieldset className="grid gap-3 rounded-2xl bg-paper p-3 sm:col-span-2 sm:grid-cols-4"><legend className="label px-1">Dimensions personnalisées</legend>
                    <div><label className="label" htmlFor="ds">Forme</label><select id="ds" className="field" value={dims.shape} onChange={(e) => setDims({ ...dims, shape: e.target.value as 'rect' | 'round' })}>{prod!.custom!.includes('rect') && <option value="rect">Rectangle / carré</option>}{prod!.custom!.includes('round') && <option value="round">Rond</option>}</select></div>
                    {dims.shape === 'round'
                      ? <div><label className="label" htmlFor="dd">Diamètre</label><input id="dd" inputMode="decimal" className="field" value={dims.diameter} onChange={(e) => setDims({ ...dims, diameter: e.target.value })} /></div>
                      : <><div><label className="label" htmlFor="dw">Largeur</label><input id="dw" inputMode="decimal" className="field" value={dims.width} onChange={(e) => setDims({ ...dims, width: e.target.value })} /></div>
                        <div><label className="label" htmlFor="dh">Hauteur</label><input id="dh" inputMode="decimal" className="field" value={dims.height} onChange={(e) => setDims({ ...dims, height: e.target.value })} /></div></>}
                    <div><label className="label" htmlFor="du">Unité</label><select id="du" className="field" value={dims.unit} onChange={(e) => setDims({ ...dims, unit: e.target.value as 'mm' | 'cm' })}><option value="cm">cm</option><option value="mm">mm</option></select></div>
                    <p className="hint sm:col-span-4">Sans tarif ni limite de fabrication validés pour le sur-mesure : le prix est « sur devis » et la faisabilité est confirmée par Art Vision dans le devis.</p>
                  </fieldset>
                )}
                <div><label className="label" htmlFor="pq">Quantité</label><input id="pq" type="number" min={1} className="field" value={f.quantity} onChange={set('quantity')} /></div>
                {prod && prod.options.length > 0 && <fieldset className="sm:col-span-2"><legend className="label">Options</legend>
                  {prod.exclusiveOptions.map((group) => (
                    <select key={group[0]} aria-label={group.join(' / ')} className="field mb-2" value={f.options.find((o) => group.includes(o)) ?? ''}
                      onChange={(e) => {
                        const options = f.options.filter((o) => !group.includes(o));
                        setF({ ...f, options: e.target.value ? [...options, e.target.value] : options });
                      }}>
                      <option value="">Sans option</option>
                      {group.map((option) => <option key={option}>{option}</option>)}
                    </select>
                  ))}<div className="flex flex-wrap gap-2">{prod.options.filter((o) => !prod.exclusiveOptions.some((g) => g.includes(o))).map((o) => <label key={o} className="flex min-h-[44px] items-center gap-2 rounded-xl bg-paper px-3 text-sm"><input type="checkbox" className="h-5 w-5 accent-[var(--brand)]" checked={f.options.includes(o)} onChange={(e) => setF({ ...f, options: e.target.checked ? [...f.options, o] : f.options.filter((x) => x !== o) })} />{o}</label>)}</div></fieldset>}
                <div className="sm:col-span-2"><p className="label">Aperçu du visuel (votre design publié et votre QR d’inscription)</p>
                  <div className="relative h-80 rounded-2xl bg-paper p-3">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={`/api/v1/manager/print/preview?product=${f.product}&format=${encodeURIComponent(isCustom ? '' : f.format)}${previewQs}`} alt="Aperçu du support" className="absolute inset-3 h-[calc(100%-1.5rem)] w-[calc(100%-1.5rem)] rounded-md object-contain shadow-card" /></div>
                  <p className="hint">Support entier, sans recadrage. Le QR renvoie vers {cat.signupUrl}. Pour corriger le visuel, modifiez « Ma carte » ou votre logo, ou ajoutez une consigne.</p></div>
                <div className="sm:col-span-2"><label className="label" htmlFor="pn">Consigne pour Art Vision (facultatif)</label><textarea id="pn" className="field !min-h-[80px] py-2" maxLength={1500} value={f.notes} onChange={set('notes')} /></div>
              </div>
            )}
            {step === 1 && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div><label className="label" htmlFor="c1">Nom</label><input id="c1" className="field" value={f.name} onChange={set('name')} /></div>
                <div><label className="label" htmlFor="c2">Téléphone</label><input id="c2" type="tel" className="field" value={f.phone} onChange={set('phone')} /></div>
                <div className="sm:col-span-2"><label className="label" htmlFor="c3">E-mail</label><input id="c3" type="email" className="field" value={f.email} onChange={set('email')} /></div>
                <div className="sm:col-span-2"><label className="label" htmlFor="c4">Adresse de livraison</label><input id="c4" className="field" value={f.address} onChange={set('address')} /></div>
                <div><label className="label" htmlFor="c5">Code postal</label><input id="c5" className="field" value={f.postalCode} onChange={set('postalCode')} /></div>
                <div><label className="label" htmlFor="c6">Ville</label><input id="c6" className="field" value={f.city} onChange={set('city')} /></div>
                <div><label className="label" htmlFor="c7">Pays de livraison</label><select id="c7" className="field" value={f.shippingCountry} onChange={set('shippingCountry')}><option value="TN">Tunisie</option><option value="FR">France</option><option value="BE">Belgique</option></select></div>
              </div>
            )}
            {step === 2 && (
              <div className="rounded-2xl bg-paper p-4 text-sm">
                <p><strong>{prod?.label}</strong>{dimsLabel ? ` · ${dimsLabel}` : ''} × {f.quantity}{f.options.length ? ` · ${f.options.join(', ')}` : ''}</p>
                <p className="mt-1">Livraison : {[f.name, f.address, f.postalCode, f.city, f.shippingCountry].filter(Boolean).join(', ')}</p>
                <p className="mt-2 font-semibold">Prix : sur devis</p>
                <p className="mt-1 text-muted">Vous recevrez un devis (livraison comprise, devise {cat.currency}). Vous pourrez ensuite l’accepter, puis valider le bon à tirer avant toute impression. L’impression est facturée séparément de l’abonnement.</p>
              </div>
            )}
            {err && <Notice tone="danger">{err}</Notice>}
            <div className="flex flex-wrap justify-between gap-2">
              {step > 0 ? <button className="btn btn-ghost" onClick={() => setStep(step - 1)}>Retour</button> : <span />}
              {step < 2 ? <button className="btn btn-primary" disabled={step === 1 && (!f.name || !f.phone || !f.email || !f.address || !f.city) || !f.product || f.quantity < 1 || !dimsOk} onClick={() => setStep(step + 1)}>Continuer</button>
                : <button className="btn btn-accent" disabled={busy} onClick={submit}>{busy ? <Spinner /> : null}Demander un devis</button>}
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
export default function Commandes() { return <Suspense><Inner /></Suspense>; }
