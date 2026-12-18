import { z } from 'zod';
import { EXTRA_ROUTES } from './openapi-extra';

/**
 * Specification OpenAPI 3.0 de l'API, construite depuis une table de routes unique.
 * Un test (test/openapi.test.ts) verifie que TOUTES les routes reellement montees sont documentees (et inversement).
 * Les schemas de requete ci-dessous reprennent les validations des controleurs (a maintenir ensemble).
 */
type Access = 'public' | 'session' | 'client' | 'pro' | 'manager'  | 'admin';
interface Route {
  method: 'get' | 'post' | 'put' | 'patch' | 'delete'; path: string; tag: string; access: Access; summary: string;
  body?: z.ZodType; idem?: boolean; query?: string[]; returns?: string; binary?: string; errors?: string[];
}

const email = z.string().email().max(254);
const slug = z.string().regex(/^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$/);
const color = z.string().regex(/^#[0-9A-Fa-f]{6}$/);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const merchantCreate = z.object({
  slug, name: z.string().min(2).max(80), primaryColor: color.optional(), accentColor: color.optional(), timezone: z.string().default('Europe/Paris'),
  offerText: z.string().min(3).max(300), termsText: z.string().min(3).max(4000), rewardLabel: z.string().min(2).max(80),
  eligibilityText: z.string().min(3).max(300), threshold: z.number().int().min(1).max(50).default(10), managerEmail: email.optional(),
});

export const ROUTES: Route[] = [
  { method: 'post', path: '/v1/auth/register', tag: 'Auth', access: 'public', summary: 'Crée un compte client (e-mail + mot de passe) et ouvre une session', body: z.object({ email, password: z.string().min(10).max(128), firstName: z.string().max(60).optional() }), returns: '201 { csrfToken, kind }', errors: ['COMPTE_EXISTANT (409)', 'MOT_DE_PASSE_FAIBLE (400)', 'TROP_DE_DEMANDES (429)'] },
  { method: 'post', path: '/v1/auth/login', tag: 'Auth', access: 'public', summary: 'Connexion e-mail + mot de passe (Argon2id) pour un espace ; cookie HttpOnly + jeton CSRF', body: z.object({ email, password: z.string().min(1).max(128), space: z.enum(['client', 'pro', 'admin']).default('client') }), returns: '{ csrfToken, kind, mustChangePassword }', errors: ['IDENTIFIANTS_INVALIDES (401)', 'PAS_ACCES_PRO (403)', 'PAS_ACCES_ADMIN (403)', 'TROP_DE_DEMANDES (429)'] },
  { method: 'post', path: '/v1/auth/password/forgot', tag: 'Auth', access: 'public', summary: 'Envoie un lien de réinitialisation à usage unique (réponse toujours neutre)', body: z.object({ email }), returns: '202 { ok, message }', errors: ['TROP_DE_DEMANDES (429)'] },
  { method: 'post', path: '/v1/auth/password/reset', tag: 'Auth', access: 'public', summary: 'Définit un nouveau mot de passe avec un lien à usage unique ; ferme toutes les sessions', body: z.object({ token: z.string().min(20).max(200), password: z.string().min(10).max(128) }), returns: '{ ok }', errors: ['LIEN_INVALIDE (400)', 'MOT_DE_PASSE_FAIBLE (400)'] },
  { method: 'post', path: '/v1/auth/password/change', tag: 'Auth', access: 'session', summary: 'Change le mot de passe (mot de passe actuel exigé ; autres sessions fermées)', body: z.object({ currentPassword: z.string().max(128), newPassword: z.string().min(10).max(128) }), returns: '{ ok }', errors: ['MOT_DE_PASSE_ACTUEL_INCORRECT (400)'] },
  { method: 'post', path: '/v1/auth/logout', tag: 'Auth', access: 'session', summary: 'Ferme la session', returns: '204' },
  { method: 'get', path: '/v1/me', tag: 'Auth', access: 'session', summary: 'Identité, espace, jeton CSRF, contexte commerce dérivé du serveur', returns: '{ kind, csrfToken, user, role?, merchant? }' },
  { method: 'post', path: '/v1/pro/switch-merchant', tag: 'Auth', access: 'pro', summary: 'Change de commerce actif (adhésion active exigée)', body: z.object({ merchantId: z.string().uuid() }), returns: '{ ok }' },

  { method: 'get', path: '/v1/public/merchants/{slug}', tag: 'Public', access: 'public', summary: 'Page publique d’un commerce (aucune donnée client)', returns: '{ name, logoUrl, offerText, termsText, status, joinOpen, … }', errors: ['COMMERCE_INCONNU (404)'] },
  { method: 'get', path: '/v1/public/merchants/{slug}/logo', tag: 'Public', access: 'public', summary: 'Logo du commerce (image inerte : nosniff + CSP sandbox)', binary: 'image/png | image/jpeg | image/webp' },

  { method: 'post', path: '/v1/me/cards/join', tag: 'Client', access: 'client', summary: 'Rejoint un commerce : crée la carte (0 tampon) ou renvoie l’existante', body: z.object({ slug: z.string().max(64) }), returns: '{ cardId, created }', errors: ['INSCRIPTIONS_FERMEES (403)'] },
  { method: 'get', path: '/v1/me/cards', tag: 'Client', access: 'client', summary: 'Mes cartes', returns: 'CardSummary[]' },
  { method: 'get', path: '/v1/me/cards/{id}', tag: 'Client', access: 'client', summary: 'Détail de ma carte (QR, code de secours, cadeaux, historique)', returns: 'CardDetail', errors: ['CARTE_INCONNUE (404)'] },
  { method: 'post', path: '/v1/me/data-requests', tag: 'Client', access: 'client', summary: 'Demande d’accès ou de fermeture de compte (tracée)', body: z.object({ kind: z.enum(['ACCESS', 'CLOSURE']) }), returns: '202 { ok, message }' },

  { method: 'post', path: '/v1/pro/cards/resolve', tag: 'Pro', access: 'pro', summary: 'Résout un QR personnel ou un code de secours dans le commerce de la session (aucune écriture)', body: z.object({ qr: z.string().min(8).max(300).optional(), code: z.string().min(4).max(32).optional() }), returns: 'ProCardView', errors: ['CARTE_INCONNUE (404)', 'AUTRE_COMMERCE (409)', 'TROP_DE_DEMANDES (429)'] },
  { method: 'get', path: '/v1/pro/cards/{id}', tag: 'Pro', access: 'pro', summary: 'Vue limitée d’une carte du commerce', returns: 'ProCardView', errors: ['CARTE_INCONNUE (404)'] },
  { method: 'post', path: '/v1/pro/cards/{id}/purchases', tag: 'Pro', access: 'pro', summary: 'Ajoute un achat (transaction + verrou carte + idempotence)', idem: true, returns: 'OpResult', errors: ['CLE_IDEMPOTENCE_CONFLIT (409)', 'COMMERCE_NON_ACTIF (403)', 'CARTE_INCONNUE (404)'] },
  { method: 'post', path: '/v1/pro/rewards/{id}/redeem', tag: 'Pro', access: 'pro', summary: 'Utilise un cadeau (usage unique)', idem: true, returns: 'OpResult', errors: ['CADEAU_DEJA_UTILISE (409)', 'CADEAU_INCONNU (404)', 'COMMERCE_NON_ACTIF (403)'] },
  { method: 'get', path: '/v1/pro/actions/{key}', tag: 'Pro', access: 'pro', summary: 'Statut confirmé d’une clé d’idempotence (à consulter avant tout renvoi après un doute)', returns: '{ status: CONFIRMED | UNKNOWN, result? }' },
  { method: 'get', path: '/v1/pro/history', tag: 'Pro', access: 'pro', summary: 'Historique récent du commerce', query: ['limit'], returns: 'Operation[]' },

  { method: 'get', path: '/v1/manager/team', tag: 'Gérant', access: 'manager', summary: 'Membres et invitations en attente', returns: '{ members, invitations }' },
  { method: 'post', path: '/v1/manager/invitations', tag: 'Gérant', access: 'manager', summary: 'Invite une personne (rôle actif seulement après sa connexion)', body: z.object({ email, role: z.enum(['STAFF', 'MANAGER']).default('STAFF') }), returns: '201 { id }' },
  { method: 'delete', path: '/v1/manager/invitations/{id}', tag: 'Gérant', access: 'manager', summary: 'Révoque une invitation', returns: '204' },
  { method: 'delete', path: '/v1/manager/members/{id}', tag: 'Gérant', access: 'manager', summary: 'Révoque un accès (effet immédiat) et ferme ses sessions', returns: '204', errors: ['ACCES_REFUSE (403) : auto-révocation'] },
  { method: 'post', path: '/v1/manager/members/{id}/sessions/revoke', tag: 'Gérant', access: 'manager', summary: 'Ferme les sessions perdues d’un salarié (sans retirer son rôle)', returns: '{ revoked }' },
  { method: 'get', path: '/v1/manager/stats', tag: 'Gérant', access: 'manager', summary: 'KPI distincts sur une période (jours dans le fuseau du commerce)', query: ['from', 'to'], returns: '{ signups, purchasesValidated, purchasesReversed, rewardsEarned, rewardsRedeemed }' },
  { method: 'get', path: '/v1/manager/stats/daily', tag: 'Gérant', access: 'manager', summary: 'Série quotidienne (achats, inscriptions, cadeaux) pour le graphique', query: ['from', 'to'], returns: '{ day, purchases, signups, rewardsEarned, rewardsRedeemed }[]' },
  { method: 'get', path: '/v1/manager/customers', tag: 'Gérant', access: 'manager', summary: 'Clients du commerce (prénom, solde, dernier passage ; jamais d’e-mail)', query: ['q', 'limit'], returns: '{ cardRef, firstName, stampCount, rewardsAvailable, purchases, joinedAt, lastActivityAt }[]' },
  { method: 'get', path: '/v1/manager/operations', tag: 'Gérant', access: 'manager', summary: 'Historique daté avec auteur', query: ['limit'], returns: 'Operation[]' },
  { method: 'post', path: '/v1/manager/operations/{id}/reverse', tag: 'Gérant', access: 'manager', summary: 'Annule le dernier achat d’une carte (motif obligatoire, écriture de compensation)', body: z.object({ reason: z.string().min(3).max(300) }), idem: true, returns: 'OpResult', errors: ['CORRECTION_NON_DERNIERE (409)', 'CORRECTION_CADEAU_UTILISE (409)', 'DEJA_ANNULE (409)'] },
  { method: 'get', path: '/v1/manager/export.csv', tag: 'Gérant', access: 'manager', summary: 'Export CSV des opérations du commerce (anti-injection de formules, tracé)', query: ['from', 'to'], binary: 'text/csv' },

  { method: 'get', path: '/v1/admin/merchants', tag: 'Admin', access: 'admin', summary: 'Liste des commerces', returns: 'MerchantRow[]' },
  { method: 'post', path: '/v1/admin/merchants', tag: 'Admin', access: 'admin', summary: 'Crée un commerce (en préparation) et invite son gérant', body: merchantCreate, returns: '201 { id, slug }', errors: ['SLUG_PRIS (409)'] },
  { method: 'get', path: '/v1/admin/merchants/{id}', tag: 'Admin', access: 'admin', summary: 'Détail (programme, membres, invitations, URL publique)', returns: 'MerchantDetail' },
  { method: 'patch', path: '/v1/admin/merchants/{id}', tag: 'Admin', access: 'admin', summary: 'Branding, textes, seuil (avant activation), abonnement manuel', body: merchantCreate.partial().extend({ logoUrl: z.string().url().nullable().optional(), subscriptionStatus: z.enum(['NONE', 'TRIAL', 'ACTIVE', 'PAST_DUE', 'CANCELLED']).optional() }), returns: '{ ok }', errors: ['REGLES_VERROUILLEES (409)'] },
  { method: 'post', path: '/v1/admin/merchants/{id}/status', tag: 'Admin', access: 'admin', summary: 'Change l’état de service (PREPARATION → ACTIVE ⇄ SUSPENDED → CLOSED définitif)', body: z.object({ status: z.enum(['PREPARATION', 'ACTIVE', 'SUSPENDED', 'CLOSED']) }), returns: '{ status }', errors: ['TRANSITION_INTERDITE (409)'] },
  { method: 'post', path: '/v1/admin/merchants/{id}/invitations', tag: 'Admin', access: 'admin', summary: 'Invite un gérant ou un salarié', body: z.object({ email, role: z.enum(['STAFF', 'MANAGER']).default('MANAGER') }), returns: '201 { id }' },
  { method: 'post', path: '/v1/admin/merchants/{id}/logo', tag: 'Admin', access: 'admin', summary: 'Téléverse le logo (corps binaire PNG/JPEG/WebP ≤ 512 Ko ; SVG refusé)', binary: 'image/png | image/jpeg | image/webp', returns: '{ logoUrl }', errors: ['LOGO_FORMAT (415)', 'LOGO_TROP_GROS (413)'] },
  { method: 'delete', path: '/v1/admin/merchants/{id}/logo', tag: 'Admin', access: 'admin', summary: 'Supprime le logo', returns: '204' },
  { method: 'get', path: '/v1/admin/merchants/{id}/qr.png', tag: 'Admin', access: 'admin', summary: 'QR public d’inscription (PNG)', binary: 'image/png' },
  { method: 'get', path: '/v1/admin/merchants/{id}/qr.svg', tag: 'Admin', access: 'admin', summary: 'QR public d’inscription (SVG)', binary: 'image/svg+xml' },
  { method: 'get', path: '/v1/admin/merchants/{id}/poster.svg', tag: 'Admin', access: 'admin', summary: 'Affiche A5 personnalisable (?title=&subtitle=)', query: ['title', 'subtitle'], binary: 'image/svg+xml' },
  { method: 'get', path: '/v1/admin/audit', tag: 'Admin', access: 'admin', summary: 'Journal d’audit', query: ['merchantId', 'limit'], returns: 'AuditEntry[]' },
  ...(EXTRA_ROUTES as Route[]),
];

const ACCESS_TEXT: Record<Access, string> = {
  public: 'Public', session: 'Session valide (tout espace)', client: 'Session client', pro: 'Salarié ou gérant du commerce de la session',
  manager: 'Gérant du commerce de la session', admin: 'Super admin (mot de passe ; sans MFA)',
};

export function buildOpenApi() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const r of ROUTES) {
    const params: unknown[] = [...(r.path.match(/\{(\w+)\}/g) ?? []).map((p) => ({ name: p.slice(1, -1), in: 'path', required: true, schema: { type: 'string' } })),
      ...(r.query ?? []).map((q) => ({ name: q, in: 'query', schema: { type: 'string' } }))];
    if (r.idem) params.push({ name: 'Idempotency-Key', in: 'header', required: true, description: 'Une clé par intention (8–128 car.) ; réutilisée pour tout renvoi.', schema: { type: 'string', minLength: 8, maxLength: 128 } });
    const write = r.method !== 'get';
    const secured = r.access !== 'public';
    const ok: Record<string, unknown> = r.binary
      ? { description: 'OK', content: { [r.binary.split(' | ')[0]]: { schema: { type: 'string', format: 'binary' } } } }
      : { description: r.returns ?? 'OK', content: { 'application/json': { schema: { type: 'object', description: r.returns } } } };
    (paths[r.path] ??= {})[r.method] = {
      tags: [r.tag], summary: r.summary, description: `**Accès** : ${ACCESS_TEXT[r.access]}.${r.errors ? `\n\n**Erreurs** : ${r.errors.join(', ')}.` : ''}`,
      parameters: params,
      ...(r.body ? { requestBody: { required: true, content: { 'application/json': { schema: z.toJSONSchema(r.body, { io: 'input', unrepresentable: 'any' }) } } } }
        : r.binary && write ? { requestBody: { required: true, content: Object.fromEntries(r.binary.split(' | ').map((t) => [t, { schema: { type: 'string', format: 'binary' } }])) } } : {}),
      responses: {
        '200': ok,
        ...(secured ? { '401': { description: 'SESSION_EXPIREE' }, '403': { description: 'ACCES_REFUSE / CSRF_INVALIDE / COMMERCE_NON_ACTIF' } } : {}),
        '400': { description: 'DONNEES_INVALIDES' }, '429': { description: 'TROP_DE_DEMANDES' },
      },
      ...(secured ? { security: [{ cookieAuth: [], ...(write ? { csrf: [] } : {}) }] } : {}),
      'x-access': r.access,
    };
  }
  return {
    openapi: '3.0.3',
    info: { title: 'Carte et Cadeaux API', version: '1.0.0', description: 'API REST de la plateforme de fidélité par QR code. Erreurs : `{ code, message }` (codes stables). Écritures authentifiées : en-tête `X-CSRF-Token`.' },
    servers: [{ url: '/api', description: 'Via le proxy de l’interface (même origine)' }, { url: 'http://localhost:4000', description: 'Direct (développement)' }],
    tags: [...new Set(ROUTES.map((r) => r.tag))].map((name) => ({ name })),
    components: { securitySchemes: { cookieAuth: { type: 'apiKey', in: 'cookie', name: 'av_session' }, csrf: { type: 'apiKey', in: 'header', name: 'X-CSRF-Token' } } },
    paths,
  };
}
