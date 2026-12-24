import { Body, Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppError } from '../common/errors';
import { parse, z } from '../common/zod';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma.service';
import { Access, CurrentCtx, Ctx } from '../auth/auth.guard';
import { CODE_RE, normalizeCode } from '../billing/promo.service';

export const LEGAL_DOCS = ['cgu', 'mentions', 'privacy'] as const;
type Doc = (typeof LEGAL_DOCS)[number];
const DOC_LABEL: Record<Doc, string> = { cgu: 'Conditions générales d’utilisation', mentions: 'Mentions légales', privacy: 'Politique de confidentialité' };
const LANGS = ['fr', 'en', 'ar'] as const;
const TODO = (what: string) => `[À COMPLÉTER : ${what}]`;
const PLACEHOLDER = /\[À COMPLÉTER/;

/** Informations a fournir pour pouvoir publier les textes (cle de parametre, libelle, documents concernes). */
const REQUIRED: { key: string; label: string; docs: Doc[]; field: string }[] = [
  { key: 'legal.controller', label: 'Identité de l’éditeur et responsable du traitement (raison sociale, adresse, immatriculation)', docs: ['mentions', 'privacy', 'cgu'], field: 'legal.controller' },
  { key: 'contact.email', label: 'Adresse e-mail de contact', docs: ['mentions', 'privacy', 'cgu'], field: 'contact.email' },
  { key: 'legal.hosting', label: 'Hébergeur et pays d’hébergement', docs: ['mentions', 'privacy'], field: 'legal.hosting' },
  { key: 'legal.processors', label: 'Prestataires et sous-traitants (e-mails, hébergement…)', docs: ['privacy'], field: 'legal.processors' },
  { key: 'legal.retention', label: 'Durées de conservation des données', docs: ['privacy'], field: 'legal.retention' },
];

/** Codes promotionnels d'abonnement (Super Admin) et textes juridiques versionnes (brouillon -> publication explicite). */
@Controller('v1')
export class CommerceController {
  constructor(@Inject(PrismaService) private prisma: PrismaService, @Inject(AuditService) private audit: AuditService) {}

  // ================================================================================== codes promotionnels
  @Get('admin/promo-codes') @Access('admin')
  list() { return this.prisma.promoCode.findMany({ orderBy: { createdAt: 'desc' }, take: 200 }); }

  @Post('admin/promo-codes') @Access('admin') @HttpCode(201)
  async create(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    const b = parse(z.object({
      code: z.string().trim().min(3).max(24), name: z.string().trim().min(2).max(80),
      percentOff: z.number().int().min(1).max(100).optional(), amountOffCents: z.number().int().min(1).max(100_000_000).optional(), currency: z.enum(['EUR', 'TND']).optional(),
      months: z.number().int().min(1).max(36).default(1), planIds: z.array(z.string().uuid()).max(20).default([]),
      validFrom: z.string().datetime().optional(), validTo: z.string().datetime().optional(),
      maxUses: z.number().int().min(1).max(1_000_000).optional(), perMerchantLimit: z.number().int().min(1).max(10).default(1), allowAnnual: z.boolean().default(false),
    }), body);
    const code = normalizeCode(b.code);
    if (!CODE_RE.test(code)) throw new AppError(400, 'CODE_INVALIDE', 'Le code contient 3 à 24 caractères : lettres, chiffres, tirets.');
    if ((b.percentOff == null) === (b.amountOffCents == null)) throw new AppError(400, 'REMISE_INVALIDE', 'Choisissez soit un pourcentage, soit un montant fixe.');
    if (b.amountOffCents != null && !b.currency) throw new AppError(400, 'DEVISE_REQUISE', 'Un montant fixe doit être exprimé dans une devise (EUR ou TND).');
    if (b.validFrom && b.validTo && b.validFrom > b.validTo) throw new AppError(400, 'DATES_INVALIDES', 'La date de fin précède la date de début.');
    if (b.planIds.length) {
      const plans = await this.prisma.plan.findMany({ where: { id: { in: b.planIds } } });
      if (plans.length !== b.planIds.length) throw new AppError(400, 'OFFRE_INCONNUE', 'Une offre éligible est inconnue.');
      if (b.amountOffCents != null && plans.some((p) => p.currency !== b.currency)) throw new AppError(400, 'DEVISE_INCOMPATIBLE', 'Un montant fixe ne peut cibler que des offres de la même devise.');
    }
    try {
      const p = await this.prisma.promoCode.create({ data: {
        code, name: b.name, active: false, percentOff: b.percentOff ?? null, amountOffCents: b.amountOffCents ?? null, currency: b.amountOffCents != null ? b.currency! : null,
        months: b.months, planIds: b.planIds, validFrom: b.validFrom ? new Date(b.validFrom) : null, validTo: b.validTo ? new Date(b.validTo) : null, maxUses: b.maxUses ?? null, perMerchantLimit: b.perMerchantLimit, allowAnnual: b.allowAnnual } });
      await this.audit.log({ actorUserId: ctx.user.id, action: 'promo.created', targetType: 'promo', targetId: p.id, metadata: { months: b.months } });
      return p; // créé INACTIF : l'activation est une action explicite
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new AppError(409, 'CODE_EXISTANT', 'Ce code existe déjà.');
      throw e;
    }
  }

  @Patch('admin/promo-codes/:id') @Access('admin')
  async patch(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const b = parse(z.object({ active: z.boolean().optional(), name: z.string().trim().min(2).max(80).optional(), validFrom: z.string().datetime().nullable().optional(), validTo: z.string().datetime().nullable().optional(), maxUses: z.number().int().min(1).max(1_000_000).nullable().optional() }), body);
    const cur = await this.prisma.promoCode.findUnique({ where: { id } });
    if (!cur) throw new AppError(404, 'CODE_INCONNU', 'Code introuvable.');
    if (b.maxUses != null && b.maxUses < cur.usedCount) throw new AppError(409, 'QUOTA_INFERIEUR', 'Le quota ne peut pas être inférieur au nombre d’utilisations déjà consommées.');
    const p = await this.prisma.promoCode.update({ where: { id }, data: { ...(b.active !== undefined ? { active: b.active } : {}), ...(b.name ? { name: b.name } : {}),
      ...(b.validFrom !== undefined ? { validFrom: b.validFrom ? new Date(b.validFrom) : null } : {}), ...(b.validTo !== undefined ? { validTo: b.validTo ? new Date(b.validTo) : null } : {}), ...(b.maxUses !== undefined ? { maxUses: b.maxUses } : {}) } });
    await this.audit.log({ actorUserId: ctx.user.id, action: 'promo.updated', targetType: 'promo', targetId: id, metadata: { fields: Object.keys(b) } });
    return p;
  }

  // ================================================================================== textes juridiques
  private doc(d: string): Doc { if (!(LEGAL_DOCS as readonly string[]).includes(d)) throw new AppError(404, 'DOCUMENT_INCONNU', 'Document inconnu.'); return d as Doc; }
  private lang(l: string) { if (!(LANGS as readonly string[]).includes(l)) throw new AppError(404, 'LANGUE_INCONNUE', 'Langue inconnue.'); return l; }
  private async settings() {
    const rows = await this.prisma.platformSetting.findMany({ where: { key: { in: ['contact.email', 'contact.phone', 'contact.address', 'legal.controller', 'legal.hosting', 'legal.retention', 'legal.processors', 'trial.days'] } } });
    return Object.fromEntries(rows.map((r) => [r.key, typeof r.value === 'string' ? r.value.trim() : r.value])) as Record<string, string | number | undefined>;
  }

  /** Vue d'ensemble : informations manquantes (avec lien de saisie) et etat de chaque document par langue. */
  @Get('admin/legal') @Access('admin')
  async overview() {
    const s = await this.settings();
    const missing = REQUIRED.filter((r) => !String(s[r.key] ?? '').trim()).map((r) => ({ key: r.key, label: r.label, docs: r.docs, href: `/admin/parametres#${r.field}` }));
    const rows = await this.prisma.legalDocument.findMany({ orderBy: { version: 'desc' } });
    const docs = LEGAL_DOCS.flatMap((doc) => LANGS.map((lang) => {
      const all = rows.filter((r) => r.doc === doc && r.lang === lang);
      const pub = all.find((r) => r.status === 'PUBLISHED'), draft = all.find((r) => r.status === 'DRAFT');
      return { doc, lang, label: DOC_LABEL[doc], published: pub ? { version: pub.version, publishedAt: pub.publishedAt } : null,
        draft: draft ? { version: draft.version, updatedAt: draft.createdAt, placeholders: (draft.content.match(/\[À COMPLÉTER/g) ?? []).length } : null,
        status: draft ? 'DRAFT' : pub ? 'PUBLISHED' : 'EMPTY', missing: missing.filter((m) => m.docs.includes(doc)).map((m) => m.key) };
    }));
    return { missing, docs };
  }

  @Get('admin/legal/:doc/:lang') @Access('admin')
  async one(@Param('doc') d: string, @Param('lang') l: string) {
    const doc = this.doc(d), lang = this.lang(l);
    const all = await this.prisma.legalDocument.findMany({ where: { doc, lang }, orderBy: { version: 'desc' }, take: 20 });
    return { doc, lang, label: DOC_LABEL[doc], draft: all.find((r) => r.status === 'DRAFT') ?? null, published: all.find((r) => r.status === 'PUBLISHED') ?? null,
      history: all.map((r) => ({ version: r.version, status: r.status, createdAt: r.createdAt, publishedAt: r.publishedAt })) };
  }

  private async saveDraft(doc: Doc, lang: string, content: string) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`legal:${doc}:${lang}`}))`;
      const draft = await tx.legalDocument.findFirst({ where: { doc, lang, status: 'DRAFT' } });
      if (draft) return tx.legalDocument.update({ where: { id: draft.id }, data: { content } });
      const last = await tx.legalDocument.findFirst({ where: { doc, lang }, orderBy: { version: 'desc' } });
      return tx.legalDocument.create({ data: { doc, lang, version: (last?.version ?? 0) + 1, content, status: 'DRAFT' } });
    });
  }

  @Put('admin/legal/:doc/:lang') @Access('admin')
  async save(@CurrentCtx() ctx: Ctx, @Param('doc') d: string, @Param('lang') l: string, @Body() body: unknown) {
    const { content } = parse(z.object({ content: z.string().trim().min(1).max(100000) }), body);
    const r = await this.saveDraft(this.doc(d), this.lang(l), content);
    await this.audit.log({ actorUserId: ctx.user.id, action: 'legal.draft_saved', targetType: 'legal', targetId: r.id, metadata: { doc: d, lang: l, version: r.version } });
    return { version: r.version, placeholders: (content.match(/\[À COMPLÉTER/g) ?? []).length };
  }

  /**
   * Prepare un BROUILLON a partir des parametres verifies. Toute information absente reste un passage « [À COMPLÉTER : … ] » :
   * rien n'est invente (identite, adresse, hebergeur, durees, clauses commerciales non validees).
   */
  @Post('admin/legal/:doc/:lang/generate') @Access('admin') @HttpCode(200)
  async generate(@CurrentCtx() ctx: Ctx, @Param('doc') d: string, @Param('lang') l: string) {
    const doc = this.doc(d), lang = this.lang(l);
    if (lang !== 'fr') throw new AppError(400, 'LANGUE_NON_GENEREE', 'Le brouillon automatique est préparé en français : rédigez ou faites traduire la version validée pour cette langue.');
    const s = await this.settings();
    const v = (k: string, what: string) => (String(s[k] ?? '').trim() ? String(s[k]) : TODO(what));
    const plans = await this.prisma.plan.findMany({ where: { active: true, isPublic: true }, orderBy: { sortOrder: 'asc' } });
    const retention = await this.prisma.platformSetting.findUnique({ where: { key: 'pay.proofRetentionDays' } });
    const proofDays = Number.isInteger(Number(retention?.value)) && Number(retention?.value) > 0 ? Number(retention?.value) : 365;
    const price = (p: { priceCents: number; currency: string }) => (p.currency === 'TND' ? `${p.priceCents / 1000} DT` : `${p.priceCents / 100} €`);
    const prices = plans.length ? plans.map((p) => `${p.name} : ${price(p)} ${p.periodMonths > 1 ? `pour ${p.periodMonths} mois` : 'par mois'} (${p.currency})`).join(' ; ') : TODO('tarifs en vigueur');
    const trial = plans.find((p) => p.periodMonths >= 3)?.trialDays ?? (typeof s['trial.days'] === 'number' ? s['trial.days'] : 3);
    const contact = [s['contact.email'] ? `E-mail : ${s['contact.email']}` : TODO('e-mail de contact'), s['contact.phone'] ? `Téléphone : ${s['contact.phone']}` : null, s['contact.address'] ? `Adresse : ${s['contact.address']}` : null].filter(Boolean).join('\n');
    const T: Record<Doc, string> = {
      mentions: `MENTIONS LÉGALES — BROUILLON À VALIDER PAR UN PROFESSIONNEL DU DROIT

Éditeur du site
${v('legal.controller', 'raison sociale, forme juridique, numéro d’immatriculation, adresse du siège')}

Directeur de la publication
${TODO('nom du directeur de la publication')}

Contact
${contact}

Hébergement
${v('legal.hosting', 'hébergeur (nom, adresse) et pays d’hébergement')}

Propriété intellectuelle
${TODO('mentions relatives aux marques, au logo et aux contenus')}`,
      cgu: `CONDITIONS GÉNÉRALES D’UTILISATION — BROUILLON À VALIDER PAR UN PROFESSIONNEL DU DROIT

1. Le service
Carte & Cadeaux est une plateforme de cartes de fidélité numériques : un commerce propose un programme, ses clients créent une carte accessible depuis leur téléphone sans application à télécharger, et un tampon est ajouté après chaque achat confirmé par le commerce.

2. Les rôles
Le commerce définit son programme, ses conditions et valide les achats. Le client détient sa carte (un compte avec une adresse e-mail vérifiée). La plateforme fournit l’outil ; elle ne vend pas les produits du commerce.

3. Essai et tarifs
L’essai gratuit est de ${trial} jours (${trial * 24} heures), décompté une seule fois à partir de l’ouverture effective du programme ; aucune somme n’est due pendant l’essai. Deux durées sont proposées, réglées d’avance : 3 mois ou 12 mois (la formule annuelle comprend douze mois d’accès pour le prix de dix mensualités, soit deux mois offerts, sans jamais créditer quatorze mois). Tarifs en vigueur : ${prices}. Les tarifs dépendent du pays de facturation du commerce, indépendamment de la langue, sans conversion automatique. Les abonnements souscrits avant ces formules conservent leurs conditions.

4. Règlement
Le règlement se fait HORS DU SITE, d’avance : le commerce contacte l’équipe sur WhatsApp, qui lui communique les instructions en privé selon son pays de facturation (moyens acceptés : D17, virement bancaire, versement bancaire et mandat postal en Tunisie ; PayPal et virement bancaire en Europe). Aucun paiement ne s’effectue sur le site et il n’y a aucun prélèvement automatique. Le service est activé après confirmation manuelle de la réception effective des fonds. Au renouvellement, le commerce choisit la durée suivante, qui s’ajoute à la fin de ses droits acquis ; un changement de formule ne donne jamais un second essai. Sans règlement, le service passe en attente de paiement et les cartes, clients et cadeaux sont conservés. ${TODO('délais de paiement, remboursements et conséquences détaillées d’un impayé')}

Parrainage : un commerce peut parrainer un nouveau commerce ; dès le premier règlement validé du parrainé, le parrain gagne un mois calendaire de service supplémentaire (prolongation de service, sans encaissement). ${TODO('conditions et plafonds éventuels du parrainage')}

5. Résiliation
${TODO('conditions et préavis de résiliation, sort des données après résiliation')}

6. Supports imprimés
Les supports imprimés commandés auprès d’Art Vision font l’objet d’un devis séparé (livraison comprise) et d’un bon à tirer à valider avant production ; ils ne sont pas inclus dans l’abonnement. ${TODO('conditions de vente, de retour et de garantie des impressions')}

7. Responsabilité, droit applicable et litiges
${TODO('limitation de responsabilité, droit applicable et juridiction compétente')}

Éditeur : ${v('legal.controller', 'identité de l’éditeur')}
Contact : ${s['contact.email'] ?? TODO('e-mail de contact')}`,
      privacy: `POLITIQUE DE CONFIDENTIALITÉ — BROUILLON À VALIDER PAR UN PROFESSIONNEL DU DROIT

1. Responsable du traitement
${v('legal.controller', 'identité et coordonnées du responsable du traitement')}

2. Données utilisées
Adresse e-mail (vérifiée), prénom et nom (facultatifs pour un client), mot de passe (conservé uniquement sous forme chiffrée), cartes de fidélité, tampons, cadeaux et historique des opérations (date, type, auteur de la validation), consentement aux offres de chaque commerce, sessions de connexion et journaux de sécurité. Pour un commerce : coordonnées de la fiche, abonnement et demandes d’impression.

3. Finalités
Gérer la carte de fidélité et reconnaître le client d’un appareil à l’autre ; sécuriser le service et prévenir les abus ; envoyer les messages de service (mot de passe, invitations, alertes) ; envoyer des offres uniquement si le client les a acceptées auprès du commerce concerné.

4. Consentements
Le consentement aux offres est donné et retiré commerce par commerce, depuis la carte ou par le lien de désinscription présent dans chaque message promotionnel. Il n’est jamais partagé entre commerces.

5. Qui voit quoi
Un commerce ne voit que les clients de son propre programme, et jamais l’adresse e-mail dans l’interface de validation.

6. Prestataires et pays
Règlements : lorsqu’un règlement reçu hors site est confirmé, la plateforme conserve son montant, sa date, son moyen et une référence facultative. Les anciennes pièces justificatives éventuelles sont accessibles au seul Super Admin et supprimées après ${proofDays} jours. Aucun code PIN ni code reçu par SMS n’est demandé ; aucune coordonnée de carte bancaire n’est conservée.

Parrainage : le lien de parrainage relie deux commerces ; aucune coordonnée du filleul n’est communiquée au parrain.

Prestataires : ${v('legal.processors', 'prestataires et sous-traitants')}
Hébergement : ${v('legal.hosting', 'hébergeur et pays d’hébergement')}

7. Durées de conservation
${v('legal.retention', 'durée de conservation par catégorie de données : comptes, opérations, journaux, sauvegardes')}

8. Vos droits
Accès, rectification, export, fermeture de compte, suppression ou anonymisation : depuis « Mon compte » ou en écrivant à ${s['contact.email'] ?? TODO('e-mail de contact')}. Une vérification de votre identité peut être demandée.
${TODO('droit de réclamation auprès de l’autorité de protection des données compétente selon le pays')}`,
    };
    const r = await this.saveDraft(doc, lang, T[doc]);
    await this.audit.log({ actorUserId: ctx.user.id, action: 'legal.draft_generated', targetType: 'legal', targetId: r.id, metadata: { doc, lang, version: r.version } });
    return { version: r.version, placeholders: (T[doc].match(/\[À COMPLÉTER/g) ?? []).length };
  }

  /** Publication EXPLICITE : refusee tant qu'un passage « À COMPLÉTER » subsiste ; la version precedente reste publiee jusque-la. */
  @Post('admin/legal/:doc/:lang/publish') @Access('admin') @HttpCode(200)
  async publish(@CurrentCtx() ctx: Ctx, @Param('doc') d: string, @Param('lang') l: string) {
    const doc = this.doc(d), lang = this.lang(l);
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`legal:${doc}:${lang}`}))`;
      const draft = await tx.legalDocument.findFirst({ where: { doc, lang, status: 'DRAFT' } });
      if (!draft) throw new AppError(409, 'AUCUN_BROUILLON', 'Aucun brouillon à publier.');
      const n = (draft.content.match(/\[À COMPLÉTER/g) ?? []).length;
      if (PLACEHOLDER.test(draft.content)) throw new AppError(409, 'BROUILLON_INCOMPLET', `Le brouillon contient encore ${n} passage(s) à compléter : renseignez-les avant de publier.`, { placeholders: n });
      await tx.legalDocument.updateMany({ where: { doc, lang, status: 'PUBLISHED' }, data: { status: 'ARCHIVED' } });
      const p = await tx.legalDocument.update({ where: { id: draft.id }, data: { status: 'PUBLISHED', publishedAt: new Date() } });
      await this.audit.log({ actorUserId: ctx.user.id, action: 'legal.published', targetType: 'legal', targetId: p.id, metadata: { doc, lang, version: p.version } }, tx);
      return { version: p.version, publishedAt: p.publishedAt };
    });
  }

  /** Texte PUBLIE (derniere version validee). Rien n'est renvoye tant qu'aucune version n'a ete publiee explicitement. */
  @Get('public/legal/:doc')
  async publicDoc(@Param('doc') d: string, @Query('lang') l?: string) {
    const doc = this.doc(d === 'confidentialite' ? 'privacy' : d);
    const lang = (LANGS as readonly string[]).includes(l ?? '') ? l! : 'fr';
    const p = (await this.prisma.legalDocument.findFirst({ where: { doc, lang, status: 'PUBLISHED' } })) ?? (lang !== 'fr' ? await this.prisma.legalDocument.findFirst({ where: { doc, lang: 'fr', status: 'PUBLISHED' } }) : null);
    return p ? { published: true, content: p.content, version: p.version, publishedAt: p.publishedAt, lang: p.lang } : { published: false };
  }
}
