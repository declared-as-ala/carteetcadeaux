import { closeRealtime } from './realtime';
/** Client HTTP : meme origine (/api -> reverse proxy / rewrite), cookie de session HttpOnly, jeton CSRF en memoire. */
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public body?: Record<string, unknown>) {
    super(message);
  }
  /** Reponse incertaine : la requete a pu etre traitee cote serveur. */
  get uncertain() { return this.status === 0 || this.status >= 500; }
}

let csrf: string | null = null;
/** Espace de l'onglet (d'apres l'URL) : le serveur lit le cookie de session de CET espace. */
export const currentSpace = () => (typeof location === 'undefined' ? 'client' : location.pathname.startsWith('/admin') ? 'admin' : location.pathname.startsWith('/pro') ? 'pro' : 'client');
export async function uploadBinary<T = { logoUrl: string }>(path: string, file: File): Promise<T> {
  if (!csrf) await refreshMe().catch(() => undefined);
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': file.type, 'X-Space': currentSpace(), ...(csrf ? { 'X-CSRF-Token': csrf } : {}) }, body: file });
  } catch { throw new ApiError(0, 'RESEAU', 'Connexion perdue.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.code ?? 'ERREUR', data.message ?? 'Erreur', data);
  return data;
}
export const setCsrf = (t: string | null) => { csrf = t; if (!t) closeRealtime(); };

interface Opts { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown; idem?: string; timeoutMs?: number; headers?: Record<string, string> }

export async function api<T = unknown>(path: string, o: Opts = {}): Promise<T> {
  const method = o.method ?? 'GET';
  if (method !== 'GET' && !csrf) await refreshMe().catch(() => undefined);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), o.timeoutMs ?? 12000);
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method, credentials: 'same-origin', signal: ctrl.signal, cache: 'no-store',
      headers: {
        'X-Space': currentSpace(),
        ...(o.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(method !== 'GET' && csrf ? { 'X-CSRF-Token': csrf } : {}),
        ...(o.idem ? { 'Idempotency-Key': o.idem } : {}),
        ...(o.headers ?? {}),
      },
      body: o.body !== undefined ? JSON.stringify(o.body) : undefined,
    });
  } catch {
    // Coupure, timeout ou hors connexion : jamais interprete comme un succes.
    throw new ApiError(0, 'RESEAU', 'Connexion perdue ou délai dépassé.');
  } finally { clearTimeout(timer); }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.code ?? 'ERREUR', data.message ?? 'Une erreur est survenue.', data);
  return data as T;
}

export interface Me {
  kind: 'CLIENT' | 'PRO' | 'ADMIN'; csrfToken: string; mustChangePassword?: boolean;
  user: { firstName: string | null; email: string };
  role?: 'STAFF' | 'MANAGER';
  merchant?: { id: string; name: string; slug: string; status: string; primaryColor: string; accentColor: string; timezone: string };
  merchants?: { id: string; name: string; role: string }[];
}
export async function refreshMe(): Promise<Me> {
  const me = await api<Me>('/v1/me');
  setCsrf(me.csrfToken);
  return me;
}

export const newKey = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(36).slice(2)}`);

export function fmtDate(iso: string | Date, tz = 'Europe/Paris') {
  return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short', timeZone: tz }).format(new Date(iso));
}
