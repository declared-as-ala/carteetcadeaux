'use client';
import { Check, Copy, Eye, EyeOff, RefreshCw, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { DICTS, SECTORS } from '@/lib/i18n';
import { Dialog, Notice, Spinner, cx } from '@/components/ui';

export const slugify = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
/** Mot de passe aleatoire robuste genere dans le navigateur (crypto.getRandomValues). */
export function genPassword(len = 16) {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789', S = '!@#$%&*?-_+';
  const r = new Uint32Array(len); crypto.getRandomValues(r);
  const c = Array.from(r.slice(0, len - 2), (x) => A[x % A.length]);
  c.push(String(2 + (r[len - 2] % 8)), S[r[len - 1] % S.length]);
  for (let i = c.length - 1; i > 0; i--) { const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1); [c[i], c[j]] = [c[j], c[i]]; }
  return c.join('');
}
const INIT = {
  name: '', slug: '', category: '', country: 'FR', city: '', address: '', phone: '', contactEmail: '',
  offerText: '', rewardLabel: '', threshold: 10, eligibilityText: 'Un achat éligible payé', termsText: '', timezone: 'Europe/Paris', primaryColor: '#0b5743', accentColor: '#e45906',
};
const MGR = { firstName: '', lastName: '', email: '', phone: '', password: '', confirm: '' };
const TZ: Record<string, string> = { FR: 'Europe/Paris', BE: 'Europe/Brussels', TN: 'Africa/Tunis' };

/**
 * Creation d'un commerce. Correctif du bug de focus : chaque champ est un composant STABLE (pas de composant defini
 * dans le rendu) et le Dialog ne reprend plus le focus a chaque frappe ; le slug est genere depuis le nom tant que
 * l'utilisateur ne l'a pas modifie, avec verification de disponibilite (anti-rebond).
 */
export function MerchantCreateDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (msg: string) => void }) {
  const [f, setF] = useState(INIT);
  const [mode, setMode] = useState<'create' | 'invite' | 'later'>('create');
  const [mgr, setMgr] = useState(MGR);
  const [invite, setInvite] = useState('');
  const [show, setShow] = useState(false);
  const [copied, setCopied] = useState(false);
  const [slugState, setSlugState] = useState<{ ok: boolean; msg: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const slugEdited = useRef(false);

  useEffect(() => { if (open) { setF(INIT); setMgr(MGR); setInvite(''); setErr(null); setSlugState(null); slugEdited.current = false; setMode('create'); } }, [open]);
  useEffect(() => {
    if (!f.slug) { setSlugState(null); return; }
    const h = setTimeout(() => api<{ available: boolean; reason?: string }>(`/v1/admin/slug-check?slug=${encodeURIComponent(f.slug)}`)
      .then((r) => setSlugState(r.available ? { ok: true, msg: 'Disponible' } : { ok: false, msg: r.reason === 'FORMAT' ? 'Format invalide (minuscules, chiffres, tirets)' : r.reason === 'RESERVE' ? 'Mot réservé' : r.reason === 'ANCIEN_SLUG' ? 'Ancienne adresse d’un autre commerce' : 'Déjà utilisé' }))
      .catch(() => setSlugState(null)), 300);
    return () => clearTimeout(h);
  }, [f.slug]);

  const field = (k: keyof typeof INIT) => ({ value: String(f[k]), onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const v = e.target.value;
    setF((prev) => {
      const next = { ...prev, [k]: k === 'threshold' ? Number(v) : v } as typeof INIT;
      if (k === 'name' && !slugEdited.current) next.slug = slugify(v);
      if (k === 'country') next.timezone = TZ[v] ?? prev.timezone;
      return next;
    });
  } });
  const mfield = (k: keyof typeof MGR) => ({ value: mgr[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setMgr((p) => ({ ...p, [k]: e.target.value })) });

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(null);
    if (slugState && !slugState.ok) { setErr('Choisissez une adresse (slug) disponible.'); return; }
    if (mode === 'create' && mgr.password !== mgr.confirm) { setErr('La confirmation du mot de passe temporaire ne correspond pas.'); return; }
    setBusy(true);
    try {
      const opt = (v: string) => v.trim() || undefined;
      const body = { ...f, category: opt(f.category), city: opt(f.city), address: opt(f.address), phone: opt(f.phone), contactEmail: opt(f.contactEmail),
        ...(mode === 'create' ? { manager: { firstName: mgr.firstName, lastName: mgr.lastName, email: mgr.email, phone: opt(mgr.phone), password: mgr.password } } : {}),
        ...(mode === 'invite' && invite ? { managerEmail: invite } : {}) };
      const r = await api<{ id: string; invitationEmail?: { sent: boolean } }>('/v1/admin/merchants', { method: 'POST', body });
      onCreated(mode === 'create' ? `Commerce créé. Le gérant peut se connecter avec le mot de passe temporaire (changement imposé à la première connexion). Transmettez-le par un canal sûr.`
        : mode === 'invite' ? (r.invitationEmail?.sent ? 'Commerce créé et invitation envoyée par e-mail.' : 'Commerce créé. ATTENTION : l’e-mail d’invitation n’a pas pu être envoyé (vérifiez l’adresse ou les paramètres d’e-mail).') : 'Commerce créé en préparation.');
    } catch (x) { setErr(x instanceof ApiError ? x.message : 'Erreur'); } finally { setBusy(false); }
  }

  return (
    <Dialog wide open={open} onClose={() => !busy && onClose()} title="Nouveau commerce" description="Créé « en préparation » : aucune inscription client tant qu’il n’est pas activé. Le seuil reste modifiable jusqu’à l’activation.">
      <form onSubmit={submit} className="grid gap-3" noValidate>
        <fieldset className="grid gap-3"><legend className="mb-1 text-sm font-extrabold uppercase tracking-[.08em] text-muted">Commerce</legend>
          <div><label className="label" htmlFor="mn">Nom du commerce</label><input id="mn" className="field" required maxLength={80} autoComplete="off" data-autofocus {...field('name')} /></div>
          <div><label className="label" htmlFor="ms">Adresse de la page (slug)</label>
            <div className="flex items-center rounded-xl border border-[color:var(--field-line)] bg-white ps-3 focus-within:ring-2 focus-within:ring-accent"><span className="ltr-keep shrink-0 text-sm text-muted">/c/</span>
              <input id="ms" className="min-h-[48px] w-full bg-transparent px-1 outline-none ltr-keep" spellCheck={false} autoComplete="off" value={f.slug} aria-describedby="msh"
                     onChange={(e) => { slugEdited.current = true; setF((p) => ({ ...p, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })); }} />
              {slugEdited.current && <button type="button" className="grid h-11 w-11 place-items-center text-gray" title="Régénérer depuis le nom" onClick={() => { slugEdited.current = false; setF((p) => ({ ...p, slug: slugify(p.name) })); }}><RefreshCw aria-hidden className="h-4 w-4" /><span className="sr-only">Régénérer depuis le nom</span></button>}</div>
            <p id="msh" className={cx('hint flex items-center gap-1', slugState ? (slugState.ok ? '!text-ok' : '!text-danger') : '')} aria-live="polite">{slugState ? <>{slugState.ok ? <Check aria-hidden className="h-3.5 w-3.5" /> : <X aria-hidden className="h-3.5 w-3.5" />}{slugState.msg}</> : 'Généré depuis le nom, modifiable. Les anciennes adresses restent valides après un changement.'}</p></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label" htmlFor="mc">Activité</label><select id="mc" className="field" {...field('category')}><option value="">—</option>{SECTORS.map((s) => <option key={s} value={s}>{DICTS.fr.sector[s].name}</option>)}</select></div>
            <div><label className="label" htmlFor="mp">Pays</label><select id="mp" className="field" {...field('country')}><option value="FR">France</option><option value="BE">Belgique</option><option value="TN">Tunisie</option></select></div>
            <div><label className="label" htmlFor="mv">Ville</label><input id="mv" className="field" maxLength={80} autoComplete="off" {...field('city')} /></div>
            <div><label className="label" htmlFor="mt">Téléphone</label><input id="mt" type="tel" className="field" maxLength={24} autoComplete="off" {...field('phone')} /></div>
          </div>
          <div><label className="label" htmlFor="ma">Adresse postale</label><input id="ma" className="field" maxLength={200} autoComplete="off" {...field('address')} /></div>
          <div><label className="label" htmlFor="me">E-mail de contact</label><input id="me" type="email" className="field" autoComplete="off" {...field('contactEmail')} /></div>
        </fieldset>

        <fieldset className="grid gap-3 border-t border-line pt-3"><legend className="mb-1 mt-3 text-sm font-extrabold uppercase tracking-[.08em] text-muted">Programme</legend>
          <div><label className="label" htmlFor="mo">Offre affichée</label><input id="mo" className="field" required maxLength={300} placeholder="Dix cafés payés = un café offert" autoComplete="off" {...field('offerText')} /></div>
          <div className="grid grid-cols-[1fr_6rem] gap-3">
            <div><label className="label" htmlFor="mr">Libellé du cadeau</label><input id="mr" className="field" required maxLength={80} autoComplete="off" {...field('rewardLabel')} /></div>
            <div><label className="label" htmlFor="mh">Tampons</label><input id="mh" type="number" min={1} max={50} className="field" {...field('threshold')} /></div>
          </div>
          <div><label className="label" htmlFor="mi">Éligibilité d’un tampon</label><input id="mi" className="field" required maxLength={300} autoComplete="off" {...field('eligibilityText')} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label" htmlFor="pc">Couleur principale</label><input id="pc" type="color" className="field !p-1.5" {...field('primaryColor')} /></div>
            <div><label className="label" htmlFor="ac">Couleur d’accent</label><input id="ac" type="color" className="field !p-1.5" {...field('accentColor')} /></div>
          </div>
          <div><label className="label" htmlFor="mcd">Conditions du programme</label><textarea id="mcd" className="field !min-h-[90px] py-3" required maxLength={4000} {...field('termsText')} /></div>
        </fieldset>

        <fieldset className="grid gap-3 border-t border-line pt-3"><legend className="mb-1 mt-3 text-sm font-extrabold uppercase tracking-[.08em] text-muted">Accès du gérant</legend>
          <div role="radiogroup" aria-label="Mode d’accès" className="grid gap-1.5">
            {([['create', 'Créer l’accès maintenant (mot de passe temporaire)'], ['invite', 'Envoyer une invitation par e-mail'], ['later', 'Plus tard']] as const).map(([k, l]) => (
              <label key={k} className="flex min-h-[40px] items-center gap-2 text-sm font-semibold"><input type="radio" name="acc" className="h-5 w-5 accent-[var(--brand)]" checked={mode === k} onChange={() => setMode(k)} />{l}</label>
            ))}
          </div>
          {mode === 'create' && (
            <div className="grid gap-3 rounded-2xl bg-paper p-3">
              <div className="grid grid-cols-2 gap-3">
                <div><label className="label" htmlFor="g1">Prénom</label><input id="g1" className="field" required maxLength={60} autoComplete="off" {...mfield('firstName')} /></div>
                <div><label className="label" htmlFor="g2">Nom</label><input id="g2" className="field" required maxLength={60} autoComplete="off" {...mfield('lastName')} /></div>
              </div>
              <div><label className="label" htmlFor="g3">Adresse e-mail</label><input id="g3" type="email" className="field" required autoComplete="off" spellCheck={false} {...mfield('email')} /></div>
              <div><label className="label" htmlFor="g4">Téléphone</label><input id="g4" type="tel" className="field" maxLength={24} autoComplete="off" {...mfield('phone')} /></div>
              <div><label className="label" htmlFor="g5">Mot de passe temporaire</label>
                <div className="relative"><input id="g5" className="field !pe-[8.5rem] ltr-keep" type={show ? 'text' : 'password'} autoComplete="new-password" minLength={10} required {...mfield('password')} />
                  <span className="absolute end-1 top-1/2 flex -translate-y-1/2 gap-0.5">
                    <button type="button" className="grid h-10 w-10 place-items-center rounded-lg text-gray hover:text-ink" aria-label={show ? 'Masquer' : 'Afficher'} aria-pressed={show} onClick={() => setShow((s) => !s)}>{show ? <EyeOff aria-hidden className="h-[18px] w-[18px]" /> : <Eye aria-hidden className="h-[18px] w-[18px]" />}</button>
                    <button type="button" className="grid h-10 w-10 place-items-center rounded-lg text-gray hover:text-ink" aria-label="Générer un mot de passe sécurisé" onClick={() => { const p = genPassword(); setMgr((m) => ({ ...m, password: p, confirm: p })); setShow(true); }}><RefreshCw aria-hidden className="h-[18px] w-[18px]" /></button>
                    <button type="button" className="grid h-10 w-10 place-items-center rounded-lg text-gray hover:text-ink" aria-label="Copier" disabled={!mgr.password} onClick={() => { navigator.clipboard?.writeText(mgr.password).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }}>{copied ? <Check aria-hidden className="h-[18px] w-[18px] text-ok" /> : <Copy aria-hidden className="h-[18px] w-[18px]" />}</button>
                  </span></div>
                <p className="hint">10 caractères minimum. Le gérant devra le remplacer à sa première connexion. Il n’est jamais stocké en clair.</p></div>
              <div><label className="label" htmlFor="g6">Confirmation du mot de passe</label><input id="g6" className="field ltr-keep" type={show ? 'text' : 'password'} autoComplete="new-password" required {...mfield('confirm')} /></div>
            </div>
          )}
          {mode === 'invite' && <div><label className="label" htmlFor="gi">E-mail du gérant</label><input id="gi" type="email" className="field" value={invite} onChange={(e) => setInvite(e.target.value)} autoComplete="off" /></div>}
        </fieldset>
        {err && <Notice tone="danger">{err}</Notice>}
        <button className="btn btn-primary btn-lg" disabled={busy || !f.name || !f.slug || !f.offerText || !f.rewardLabel || !f.termsText || (mode === 'create' && (!mgr.email || !mgr.firstName || !mgr.lastName || mgr.password.length < 10))}>{busy ? <><Spinner />Création…</> : 'Créer le commerce'}</button>
        <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>Annuler</button>
      </form>
    </Dialog>
  );
}
