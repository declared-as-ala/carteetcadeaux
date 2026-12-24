import { Body, Controller, Get, Headers, HttpCode, Inject, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppError } from '../common/errors';
import { parse, z } from '../common/zod';
import { AuditService } from '../common/audit.service';
import { MailService } from '../common/mail.service';
import { normalizeBackupCode } from '../common/crypto';
import { PrismaService } from '../prisma.service';
import { Access, CurrentCtx, Ctx } from '../auth/auth.guard';
import { AUTOMATIONS, AutomationKind, MarketingService, SEGMENTS, Segment, tidy } from '../marketing/marketing.service';
import { TemplatesService, fill } from '../marketing/templates.service';
import { renderMail } from '../common/mail-templates';
import { AppConfig } from '../config';
import { idemKey } from './pro.controller';

const segParams = z.object({ days: z.number().int().min(1).max(365), minVisits: z.number().int().min(1).max(100), missing: z.number().int().min(1).max(10), minDays: z.number().int().min(0).max(730), maxDays: z.number().int().min(1).max(730), cardIds: z.array(z.string().uuid()).max(200) }).partial();
const campaignSchema = z.object({
  name: z.string().trim().min(2).max(80), title: z.string().trim().min(2).max(120), body: z.string().trim().min(2).max(2000),
  imageAssetId: z.string().uuid().nullable().optional(), startAt: z.string().datetime().nullable().optional(), endAt: z.string().datetime().nullable().optional(),
  segment: z.enum(SEGMENTS), segmentParams: segParams.optional(), channel: z.enum(['EMAIL', 'EMAIL_ONLY', 'IN_APP']).default('IN_APP'),
});
const couponSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,24}$/, 'code : 3 à 24 lettres, chiffres ou tirets'), name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(400).nullable().optional(), conditions: z.string().trim().max(600).nullable().optional(),
  validFrom: z.string().datetime().nullable().optional(), validTo: z.string().datetime().nullable().optional(),
  maxUses: z.number().int().min(1).max(1_000_000).nullable().optional(), perCardLimit: z.number().int().min(1).max(100).nullable().optional(),
});
const toDate = (s?: string | null) => (s ? new Date(s) : null);

@Controller('v1')
export class MarketingController {
  constructor(
    @Inject(PrismaService) private prisma: PrismaService,
    @Inject(MarketingService) private mk: MarketingService,
    @Inject(AuditService) private audit: AuditService,
    @Inject(MailService) private mail: MailService,
    @Inject(TemplatesService) private tpl: TemplatesService,
    @Inject('CONFIG') private cfg: AppConfig,
  ) {}

  /** Variables controlees : inconnues refusees ; passage entre crochets a completer refuse ; echeance exigee si {{endDate}} est utilisee. */
  private checkContent(title: string, body: string, endAt?: Date | null) {
    const errors = this.tpl.check('M_FREE', title, body);
    if (errors.length) throw new AppError(400, 'MESSAGE_INVALIDE', errors.join(' '), { errors });
    if (/\{\{\s*endDate\s*\}\}/.test(`${title}${body}`) && !endAt) throw new AppError(400, 'ECHEANCE_MANQUANTE', 'Ce message utilise {{endDate}} : renseignez la date de fin réelle de l’offre (jamais inventée), ou retirez la variable.');
  }

  private async mine(ctx: Ctx, id: string) {
    const c = await this.prisma.campaign.findFirst({ where: { id, merchantId: ctx.merchantId! } });
    if (!c) throw new AppError(404, 'CAMPAGNE_INCONNUE', 'Campagne introuvable.');
    return c;
  }
  private async checkImage(ctx: Ctx, id?: string | null) {
    if (id && !(await this.prisma.merchantAsset.findFirst({ where: { id, merchantId: ctx.merchantId! } }))) throw new AppError(400, 'FICHIER_INCONNU', 'Image introuvable.');
  }

  // ------------------------------------------------------------------------------- campagnes
  @Get('manager/campaigns') @Access('manager')
  campaigns(@CurrentCtx() ctx: Ctx, @Query('archived') archived?: string) {
    return this.prisma.campaign.findMany({ where: { merchantId: ctx.merchantId!, ...(archived === '1' ? {} : { status: { not: 'ARCHIVED' } }) }, orderBy: { createdAt: 'desc' }, take: 200 });
  }

  /** Taille de l'audience (consentement inclus) avant envoi. */
  @Post('manager/campaigns/audience') @Access('manager') @HttpCode(200)
  async audience(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    const b = parse(z.object({ segment: z.enum(SEGMENTS), segmentParams: segParams.optional(), channel: z.enum(['EMAIL', 'EMAIL_ONLY', 'IN_APP']).optional() }), body);
    const [list, total] = await Promise.all([
      this.mk.recipients(ctx.merchantId!, b.segment, { ...(b.segmentParams ?? {}), emailOnly: b.channel === 'EMAIL_ONLY' }),
      this.prisma.loyaltyCard.count({ where: { merchantId: ctx.merchantId!, status: 'ACTIVE' } }),
    ]);
    const consenting = await this.prisma.loyaltyCard.count({ where: { merchantId: ctx.merchantId!, status: 'ACTIVE', marketingConsent: true } });
    const selIds = b.segment === 'CARDS' ? (b.segmentParams?.cardIds ?? []) : null;
    const scope = { merchantId: ctx.merchantId!, status: 'ACTIVE' as const, ...(selIds ? { id: { in: selIds } } : {}) };
    const [inScope, consentingInScope] = await Promise.all([this.prisma.loyaltyCard.count({ where: scope }), this.prisma.loyaltyCard.count({ where: { ...scope, marketingConsent: true } })]);
    // Motifs d'exclusion presentes AVANT confirmation : sans accord aux offres, adresse non verifiee (e-mail seul), hors segment.
    const unverified = b.channel === 'EMAIL_ONLY' ? await this.prisma.loyaltyCard.count({ where: { ...scope, marketingConsent: true, user: { emailVerifiedAt: null } } }) : 0;
    return { recipients: list.length, consenting, totalCards: total, selected: selIds ? inScope : null, excluded: { noConsent: inScope - consentingInScope, emailNotVerified: unverified, outsideSegment: Math.max(0, consentingInScope - unverified - list.length) } };
  }

  @Post('manager/campaigns') @Access('manager') @HttpCode(201)
  async create(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    const b = parse(campaignSchema, body);
    const errs = this.tpl.check('M_FREE', b.title, b.body);
    if (errs.length) throw new AppError(400, 'MESSAGE_INVALIDE', errs.join(' '), { errors: errs });
    await this.checkImage(ctx, b.imageAssetId);
    const c = await this.prisma.campaign.create({ data: { ...b, segmentParams: (b.segmentParams ?? {}) as Prisma.InputJsonValue, startAt: toDate(b.startAt), endAt: toDate(b.endAt), merchantId: ctx.merchantId!, createdById: ctx.user.id } });
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: ctx.merchantId, action: 'campaign.created', targetType: 'campaign', targetId: c.id });
    return c;
  }

  @Patch('manager/campaigns/:id') @Access('manager')
  async update(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const c = await this.mine(ctx, id);
    if (c.status !== 'DRAFT') throw new AppError(409, 'CAMPAGNE_FIGEE', 'Seul un brouillon peut être modifié.');
    const b = parse(campaignSchema.partial(), body);
    await this.checkImage(ctx, b.imageAssetId);
    return this.prisma.campaign.update({ where: { id }, data: { ...b, segmentParams: b.segmentParams as Prisma.InputJsonValue | undefined, startAt: b.startAt === undefined ? undefined : toDate(b.startAt), endAt: b.endAt === undefined ? undefined : toDate(b.endAt) } });
  }

  /** Envoi de test : uniquement a l'adresse du gerant connecte (aucun client). */
  /** Apercu mobile/ordinateur avec donnees fictives (le prenom et les passages restants sont remplaces par des exemples). */
  @Post('manager/campaigns/preview') @Access('manager') @HttpCode(200)
  preview(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    const b = parse(z.object({ title: z.string().max(120), body: z.string().max(2000), endAt: z.string().datetime().nullable().optional(), lang: z.enum(['fr', 'en', 'ar']).default('fr') }), body);
    const vars = { firstName: 'Lina', merchantName: ctx.merchant!.name, remaining: b.lang === 'ar' ? 'زيارة واحدة' : b.lang === 'en' ? 'one visit' : 'un passage', reward: 'votre cadeau', endDate: b.endAt ? new Intl.DateTimeFormat(b.lang === 'ar' ? 'ar-TN' : b.lang === 'en' ? 'en-GB' : 'fr-FR', { dateStyle: 'long', timeZone: ctx.merchant!.timezone }).format(new Date(b.endAt)) : '' };
    const m = renderMail({ subject: tidy(fill(b.title, vars)), eyebrow: ctx.merchant!.name, title: tidy(fill(b.title, vars)), paragraphs: tidy(fill(b.body, vars)).split(/\n+/).filter(Boolean), brandColor: ctx.merchant!.primaryColor, lang: b.lang,
      cta: { label: ({ fr: 'Voir ma carte', en: 'See my card', ar: 'عرض بطاقتي' })[b.lang], url: `${this.cfg.publicBaseUrl}/mes-cartes` }, footnote: `Vous recevez ce message car vous avez accepté les offres de ${ctx.merchant!.name}. Se désinscrire : ${this.cfg.publicBaseUrl}/desinscription` }, this.cfg.publicBaseUrl);
    const errors = this.tpl.check('M_FREE', b.title, b.body);
    return { subject: m.subject, html: m.html, errors, endDateMissing: /\{\{\s*endDate\s*\}\}/.test(`${b.title}${b.body}`) && !b.endAt, dir: b.lang === 'ar' ? 'rtl' : 'ltr' };
  }

  /** Etat reel des envois d'une campagne : acceptes, en echec, ignores (plafond hebdomadaire). Distinction « accepte » / « livre » : seul « accepte » est connu. */
  @Get('manager/campaigns/:id/report') @Access('manager')
  async report(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    await this.mine(ctx, id);
    const g = await this.prisma.campaignDelivery.groupBy({ by: ['status'], where: { campaignId: id }, _count: true });
    return { counts: Object.fromEntries(g.map((x) => [x.status, x._count])), note: '« SENT » = accepté par le service d’envoi (pas une preuve de réception).' };
  }

  @Post('manager/campaigns/:id/test') @Access('manager') @HttpCode(200)
  async test(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    const c = await this.mine(ctx, id);
    const r = await this.mail.deliver(ctx.user.email, { subject: `[TEST] ${ctx.merchant!.name} : ${c.title}`, eyebrow: `Test — ${ctx.merchant!.name}`, title: c.title, paragraphs: c.body.split(/\n+/).filter(Boolean), brandColor: ctx.merchant!.primaryColor, footnote: 'Envoi de test : aucun client n’a reçu ce message.' });
    return { sent: r.sent, to: ctx.user.email, transport: r.transport };
  }

  @Post('manager/campaigns/:id/schedule') @Access('manager') @HttpCode(200)
  async schedule(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { at } = parse(z.object({ at: z.string().datetime() }), body);
    const c = await this.mine(ctx, id);
    if (c.status !== 'DRAFT') throw new AppError(409, 'CAMPAGNE_FIGEE', 'Seul un brouillon peut être programmé.');
    this.checkContent(c.title, c.body, c.endAt);
    if (new Date(at) < new Date(Date.now() - 60_000)) throw new AppError(400, 'DATE_PASSEE', 'Choisissez une date future.');
    if (ctx.merchant!.status !== 'ACTIVE') throw new AppError(409, 'COMMERCE_NON_ACTIF', 'Le commerce doit être actif pour programmer une campagne.');
    await this.prisma.campaign.update({ where: { id }, data: { status: 'SCHEDULED', scheduledAt: new Date(at) } });
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: ctx.merchantId, action: 'campaign.scheduled', targetType: 'campaign', targetId: id });
    return { ok: true };
  }

  @Post('manager/campaigns/:id/publish') @Access('manager') @HttpCode(200)
  async publish(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    const c = await this.mine(ctx, id);
    if (!['DRAFT', 'SCHEDULED'].includes(c.status)) throw new AppError(409, 'CAMPAGNE_FIGEE', 'Cette campagne ne peut plus être envoyée.');
    this.checkContent(c.title, c.body, c.endAt);
    if (ctx.merchant!.status !== 'ACTIVE') throw new AppError(409, 'COMMERCE_NON_ACTIF', 'Le commerce doit être actif pour envoyer une campagne.');
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: ctx.merchantId, action: 'campaign.published', targetType: 'campaign', targetId: id });
    return this.mk.sendCampaign(id);
  }

  @Post('manager/campaigns/:id/cancel') @Access('manager') @HttpCode(200)
  async cancel(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    await this.mine(ctx, id);
    const r = await this.prisma.campaign.updateMany({ where: { id, status: 'SCHEDULED' }, data: { status: 'DRAFT', scheduledAt: null } });
    if (!r.count) throw new AppError(409, 'CAMPAGNE_FIGEE', 'Seule une campagne programmée peut être annulée.');
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: ctx.merchantId, action: 'campaign.unscheduled', targetType: 'campaign', targetId: id });
    return { ok: true };
  }

  @Post('manager/campaigns/:id/duplicate') @Access('manager') @HttpCode(201)
  async duplicate(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    const c = await this.mine(ctx, id);
    return this.prisma.campaign.create({ data: { merchantId: c.merchantId, name: `${c.name} (copie)`.slice(0, 80), title: c.title, body: c.body, imageAssetId: c.imageAssetId, segment: c.segment, segmentParams: c.segmentParams ?? undefined, channel: c.channel, createdById: ctx.user.id } });
  }

  @Post('manager/campaigns/:id/archive') @Access('manager') @HttpCode(200)
  async archive(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    const c = await this.mine(ctx, id);
    if (c.status === 'SENDING' || c.status === 'SCHEDULED') throw new AppError(409, 'CAMPAGNE_EN_COURS', 'Annulez la programmation avant d’archiver.');
    await this.prisma.campaign.update({ where: { id }, data: { status: 'ARCHIVED' } });
    return { ok: true };
  }

  // ------------------------------------------------------------------------------- automatisations
  @Get('manager/automations') @Access('manager')
  async automations(@CurrentCtx() ctx: Ctx) {
    const rows = await this.prisma.automation.findMany({ where: { merchantId: ctx.merchantId! } });
    return (Object.keys(AUTOMATIONS) as AutomationKind[]).map((kind) => {
      const r = rows.find((x) => x.kind === kind);
      const d = AUTOMATIONS[kind];
      return { kind, managedBy: kind === 'INACTIVE' ? 'inactivity' : null, enabled: r?.enabled ?? false, delayDays: r?.delayDays ?? d.delayDays, title: r?.title ?? d.title, body: r?.body ?? d.body, channel: r?.channel ?? 'IN_APP', service: d.service };
    });
  }

  @Patch('manager/automations/:kind') @Access('manager')
  async setAutomation(@CurrentCtx() ctx: Ctx, @Param('kind') kind: string, @Body() body: unknown) {
    if (!(kind in AUTOMATIONS)) throw new AppError(404, 'AUTOMATISATION_INCONNUE', 'Automatisation inconnue.');
    if (kind === 'INACTIVE') throw new AppError(409, 'GEREE_AILLEURS', 'La relance des clients inactifs se règle dans « Relance inactifs » (une seule règle, un seul historique).');
    const d = AUTOMATIONS[kind as AutomationKind];
    const b = parse(z.object({ enabled: z.boolean(), delayDays: z.number().int().min(0).max(365), title: z.string().trim().min(2).max(120), body: z.string().trim().min(2).max(1000), channel: z.enum(['EMAIL', 'IN_APP']) }).partial(), body);
    await this.prisma.automation.upsert({
      where: { merchantId_kind: { merchantId: ctx.merchantId!, kind } },
      update: b, create: { merchantId: ctx.merchantId!, kind, enabled: b.enabled ?? false, delayDays: b.delayDays ?? d.delayDays, title: b.title ?? d.title, body: b.body ?? d.body, channel: b.channel ?? 'IN_APP' },
    });
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: ctx.merchantId, action: 'automation.updated', metadata: { kind, ...b } });
    return { ok: true };
  }

  // ------------------------------------------------------------------------------- coupons
  @Get('manager/coupons') @Access('manager')
  coupons(@CurrentCtx() ctx: Ctx) { return this.prisma.coupon.findMany({ where: { merchantId: ctx.merchantId! }, orderBy: { createdAt: 'desc' } }); }

  @Post('manager/coupons') @Access('manager') @HttpCode(201)
  async createCoupon(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    const b = parse(couponSchema, body);
    if (b.validFrom && b.validTo && b.validFrom > b.validTo) throw new AppError(400, 'DONNEES_INVALIDES', 'Période de validité incohérente.');
    if (await this.prisma.coupon.findUnique({ where: { merchantId_code: { merchantId: ctx.merchantId!, code: b.code } } })) throw new AppError(409, 'CODE_PRIS', 'Ce code existe déjà.');
    const c = await this.prisma.coupon.create({ data: { ...b, validFrom: toDate(b.validFrom), validTo: toDate(b.validTo), merchantId: ctx.merchantId! } });
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: ctx.merchantId, action: 'coupon.created', targetType: 'coupon', targetId: c.id });
    return c;
  }

  @Patch('manager/coupons/:id') @Access('manager')
  async patchCoupon(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const b = parse(couponSchema.omit({ code: true }).partial().extend({ status: z.enum(['ACTIVE', 'PAUSED', 'ARCHIVED']).optional() }), body);
    const c = await this.prisma.coupon.findFirst({ where: { id, merchantId: ctx.merchantId! } });
    if (!c) throw new AppError(404, 'COUPON_INCONNU', 'Coupon introuvable.');
    await this.prisma.coupon.update({ where: { id }, data: { ...b, validFrom: b.validFrom === undefined ? undefined : toDate(b.validFrom), validTo: b.validTo === undefined ? undefined : toDate(b.validTo) } });
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: ctx.merchantId, action: 'coupon.updated', targetType: 'coupon', targetId: id, metadata: { fields: Object.keys(b) } });
    return { ok: true };
  }

  @Get('manager/coupons/:id/redemptions') @Access('manager')
  async redemptions(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    const rows = await this.prisma.couponRedemption.findMany({ where: { couponId: id, merchantId: ctx.merchantId! }, orderBy: { createdAt: 'desc' }, take: 300 });
    const users = await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.actorUserId))] } }, select: { id: true, firstName: true, email: true } });
    const u = new Map(users.map((x) => [x.id, x.firstName ?? x.email]));
    return rows.map((r) => ({ id: r.id, at: r.createdAt, cardRef: r.cardId?.slice(-4) ?? null, actor: u.get(r.actorUserId) }));
  }

  /**
   * Utilisation d'un coupon (salarie ou gerant), independante des tampons. Atomique et idempotente :
   * increment conditionnel (statut, validite, plafond global) + limite par carte sous verrou ; une meme cle rejouee
   * renvoie le meme resultat sans nouvelle utilisation.
   */
  @Post('pro/coupons/redeem') @Access('pro') @HttpCode(200)
  async redeem(@CurrentCtx() ctx: Ctx, @Body() body: unknown, @Headers('idempotency-key') key: string) {
    const k = idemKey(key);
    const b = parse(z.object({ code: z.string().trim().min(3).max(24), cardId: z.string().uuid().optional() }), body);
    const code = b.code.toUpperCase().replace(/[^A-Z0-9-]/g, '');
    const prev = await this.prisma.couponRedemption.findUnique({ where: { merchantId_idempotencyKey: { merchantId: ctx.merchantId!, idempotencyKey: k } }, include: { coupon: true } });
    if (prev) return { ok: true, replayed: true, coupon: { name: prev.coupon.name, code: prev.coupon.code }, usedCount: prev.coupon.usedCount };
    if (ctx.merchant!.status !== 'ACTIVE') throw new AppError(403, 'COMMERCE_NON_ACTIF', 'Le service de ce commerce n’autorise pas cette opération.');
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM coupons WHERE merchant_id = ${ctx.merchantId!}::uuid AND code = ${code} FOR UPDATE`;
      if (!rows.length) throw new AppError(404, 'COUPON_INCONNU', 'Code promotionnel inconnu.');
      const c = await tx.coupon.findUniqueOrThrow({ where: { id: rows[0].id } });
      const now = new Date();
      if (c.status !== 'ACTIVE') throw new AppError(409, 'COUPON_INACTIF', 'Ce coupon n’est pas actif.');
      if ((c.validFrom && c.validFrom > now) || (c.validTo && c.validTo < now)) throw new AppError(409, 'COUPON_EXPIRE', 'Ce coupon n’est pas valable aujourd’hui.');
      if (c.maxUses !== null && c.usedCount >= c.maxUses) throw new AppError(409, 'COUPON_EPUISE', 'Ce coupon a atteint son nombre maximal d’utilisations.');
      if (b.cardId) {
        const card = await tx.loyaltyCard.findFirst({ where: { id: b.cardId, merchantId: ctx.merchantId! } });
        if (!card) throw new AppError(404, 'CARTE_INCONNUE', 'Carte inconnue.');
        if (c.perCardLimit !== null && (await tx.couponRedemption.count({ where: { couponId: c.id, cardId: b.cardId } })) >= c.perCardLimit) throw new AppError(409, 'COUPON_DEJA_UTILISE', 'Ce client a déjà utilisé ce coupon.');
      } else if (c.perCardLimit !== null) {
        throw new AppError(400, 'CARTE_REQUISE', 'Ce coupon est limité par client : scannez d’abord la carte.');
      }
      await tx.couponRedemption.create({ data: { couponId: c.id, merchantId: ctx.merchantId!, cardId: b.cardId ?? null, actorUserId: ctx.user.id, idempotencyKey: k } });
      const u = await tx.coupon.update({ where: { id: c.id }, data: { usedCount: { increment: 1 } } });
      await this.audit.log({ actorUserId: ctx.user.id, merchantId: ctx.merchantId, action: 'coupon.redeemed', targetType: 'coupon', targetId: c.id, metadata: { cardId: b.cardId ?? null } }, tx);
      return { ok: true, coupon: { name: c.name, code: c.code, description: c.description }, usedCount: u.usedCount, remaining: c.maxUses === null ? null : c.maxUses - u.usedCount };
    });
  }

  /** Segments disponibles et leur definition (affiches dans l'interface). */
  @Get('manager/segments') @Access('manager')
  segments() {
    const d: Record<Segment, string> = {
      ALL: 'Tous les clients ayant accepté les communications.', NEW: 'Cartes créées depuis moins de N jours (30 par défaut).',
      REGULAR: 'Au moins N passages validés sur les 90 derniers jours (3 par défaut).', INACTIVE: 'Aucun passage depuis N jours (30 par défaut).',
      NEAR_REWARD: 'Il manque au plus N tampons avant le cadeau (2 par défaut).', REWARD_AVAILABLE: 'Au moins un cadeau disponible non utilisé.',
      LAST_VISIT: 'Dernier passage il y a entre « min » et « max » jours.', CARDS: 'Clients sélectionnés manuellement (les restrictions d’envoi s’appliquent toujours).',
    };
    return SEGMENTS.map((s) => ({ segment: s, description: d[s] }));
  }

}
