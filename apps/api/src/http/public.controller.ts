import { Body, Controller, Get, HttpCode, Inject, Param, Patch, Post, Req, Res } from '@nestjs/common';
import { Request, Response } from 'express';
import { AppConfig } from '../config';
import { AppError } from '../common/errors';
import { hmac, normalizeEmail, randomToken, sha256 } from '../common/crypto';
import { parse, z } from '../common/zod';
import { AuditService } from '../common/audit.service';
import { MailService } from '../common/mail.service';
import { RateLimitService } from '../common/rate-limit.service';
import { PrismaService } from '../prisma.service';
import { Access, CurrentCtx, Ctx, SPACE_COOKIE } from '../auth/auth.guard';
import { AuthService } from '../auth/auth.service';
import { hashPassword } from '../auth/password';
import { BillingService, currencyForCountry } from '../billing/billing.service';
import { MarketingService } from '../marketing/marketing.service';
import { TemplatesService } from '../marketing/templates.service';
import { PromoService } from '../billing/promo.service';
import { ReferralService } from '../billing/referral.service';
import { slugSchema, sniffImage } from './admin.controller';

const RESERVED = new Set(['admin', 'pro', 'api', 'connexion', 'compte', 'mes-cartes', 'aide', 'tarifs', 'demo', 'contact', 'inscription', 'secteurs', 'faq', 'legal', 'c']);
export const slugify = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'commerce';
const STEPS = ['program', 'design', 'qr', 'done'] as const;
/** Regle unique (serveur) de l etat de mise en place : un commerce ACTIF est ouvert, quelle que soit l etape memorisee. */
export function setupState(m: { status: string; onboardingStep: string | null }) {
  if (m.status === 'ACTIVE') return { setup: 'OPEN' as const, resumeStep: null };
  if (m.status === 'PREPARATION') return { setup: 'PREPARING' as const, resumeStep: m.onboardingStep ?? 'done' };
  return { setup: m.status as 'SUSPENDED' | 'CLOSED', resumeStep: null };
}

@Controller('v1')
export class PublicController {
  constructor(
    @Inject(PrismaService) private prisma: PrismaService,
    @Inject(AuditService) private audit: AuditService,
    @Inject(MailService) private mail: MailService,
    @Inject(RateLimitService) private limits: RateLimitService,
    @Inject(AuthService) private auth: AuthService,
    @Inject(BillingService) private billing: BillingService,
    @Inject(MarketingService) private mk: MarketingService,
    @Inject(TemplatesService) private tpl: TemplatesService,
    @Inject(PromoService) private promos: PromoService,
    @Inject(ReferralService) private referrals: ReferralService,
    @Inject('CONFIG') private cfg: AppConfig,
  ) {}

  private ip(req: Request) {
    const h = this.cfg.clientIpHeader ? req.headers[this.cfg.clientIpHeader] : undefined;
    const v = (Array.isArray(h) ? h[0] : h)?.split(',')[0].trim();
    return hmac(this.cfg.appSecret, `ip:${(v && v.length <= 64 ? v : undefined) || req.ip || 'unknown'}`).slice(0, 24);
  }

  // ------------------------------------------------------------------------------ contenus publics
  /** Documents juridiques et coordonnees, parametres par le Super Admin (a faire valider par un professionnel). */
  @Get('public/site')
  async site() {
    const rows = await this.prisma.platformSetting.findMany({ where: { key: { in: ['legal.cgu', 'legal.privacy', 'legal.mentions', 'contact.email', 'contact.phone', 'contact.whatsapp', 'contact.address', 'trial.days'] } } });
    const s = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    return {
      legal: { cgu: s['legal.cgu'] ?? null, privacy: s['legal.privacy'] ?? null, mentions: s['legal.mentions'] ?? null, requiresProfessionalReview: true },
      contact: { email: s['contact.email'] ?? null, phone: s['contact.phone'] ?? null, whatsapp: typeof s['contact.whatsapp'] === 'string' ? s['contact.whatsapp'] : null, address: s['contact.address'] ?? null },
      trialDays: typeof s['trial.days'] === 'number' ? s['trial.days'] : null,
    };
  }

  /** Apercu d'un code promotionnel pour une offre : tarif normal, remise, prix apres essai, duree et tarif de reprise. Ne consomme rien. */
  @Post('public/promo/preview')
  @HttpCode(200)
  async promoPreview(@Body() body: unknown, @Req() req: Request) {
    const b = parse(z.object({ code: z.string().trim().min(1).max(40), planId: z.string().uuid() }), body);
    await this.limits.hit(`promo:ip:${this.ip(req)}`, 20, 3600);
    const plan = await this.prisma.plan.findFirst({ where: { id: b.planId, active: true, isPublic: true } });
    if (!plan) throw new AppError(404, 'OFFRE_INCONNUE', 'Offre introuvable.');
    const q = await this.promos.quote(b.code, plan);
    return { code: q.code, name: q.promo.name, discountCents: q.discountCents, firstPeriodDiscountCents: q.firstPeriodDiscountCents, periodMonths: q.periodMonths, currency: q.currency, months: q.months, normalPriceCents: q.normalPriceCents, discountedPriceCents: q.discountedPriceCents, resumePriceCents: q.resumePriceCents, dueDuringTrialCents: 0, trialDays: q.trialDays };
  }

  /** Verifie un code de parrainage (lien ?ref=) sans rien reveler sur le parrain. */
  @Get('public/referral/:code')
  async referralCheck(@Param('code') code: string, @Req() req: Request) {
    await this.limits.hit(`ref:ip:${this.ip(req)}`, 30, 3600);
    try { await this.referrals.resolve(code); return { valid: true }; } catch { return { valid: false }; }
  }

  @Post('public/contact')
  @HttpCode(202)
  async contact(@Body() body: unknown, @Req() req: Request) {
    const b = parse(z.object({
      name: z.string().trim().min(2).max(80), email: z.string().email().max(254), company: z.string().trim().max(120).optional(), phone: z.string().trim().max(30).optional(),
      topic: z.enum(['demo', 'sales', 'support', 'partnership', 'other']).default('other'), message: z.string().trim().min(10).max(4000),
      website: z.string().max(0).optional(), // champ piege anti-robot : doit rester vide
    }), body);
    await this.limits.hit(`contact:ip:${this.ip(req)}`, 5, 3600);
    const m = await this.prisma.contactMessage.create({ data: { name: b.name, email: b.email, company: b.company, phone: b.phone, topic: b.topic, message: b.message } });
    const to = await this.prisma.platformSetting.findUnique({ where: { key: 'contact.email' } });
    if (typeof to?.value === 'string' && to.value.includes('@')) {
      await this.mail.deliver(to.value, { subject: `[Contact] ${b.topic} — ${b.name}`, eyebrow: 'Nouveau contact', title: `Message de ${b.name}`, paragraphs: [b.message], facts: [['E-mail', b.email], ['Société', b.company ?? '—'], ['Téléphone', b.phone ?? '—'], ['Sujet', b.topic]] });
    }
    return { ok: true, id: m.id };
  }

  /** Desinscription en un clic depuis un e-mail commercial (lien signe, propre a une carte). */
  @Post('public/unsubscribe')
  @HttpCode(200)
  async unsubscribe(@Body() body: unknown) {
    const b = parse(z.object({ c: z.string().uuid(), t: z.string().min(10).max(64) }), body);
    if (!this.mk.checkUnsubscribe(b.c, b.t)) throw new AppError(400, 'LIEN_INVALIDE', 'Lien de désinscription invalide.');
    const card = await this.prisma.loyaltyCard.findUnique({ where: { id: b.c }, include: { merchant: { select: { name: true } } } });
    if (!card) throw new AppError(400, 'LIEN_INVALIDE', 'Lien de désinscription invalide.');
    if (card.marketingConsent) {
      await this.prisma.$transaction([
        this.prisma.loyaltyCard.update({ where: { id: card.id }, data: { marketingConsent: false, consentUpdatedAt: new Date() } }),
        this.prisma.consentEvent.create({ data: { cardId: card.id, granted: false, source: 'UNSUBSCRIBE_LINK' } }),
      ]);
    }
    return { ok: true, merchant: card.merchant.name };
  }

  // ------------------------------------------------------------------------------ verification d'adresse e-mail
  @Post('me/email/send-verification')
  @Access('any')
  @HttpCode(200)
  async sendVerification(@CurrentCtx() ctx: Ctx) {
    if (ctx.user.emailVerifiedAt) return { alreadyVerified: true, sent: false };
    await this.limits.hit(`verify:user:${ctx.user.id}`, 5, 3600);
    const token = randomToken(32);
    await this.prisma.passwordToken.create({ data: { userId: ctx.user.id, purpose: 'VERIFY', tokenHash: sha256(token), expiresAt: new Date(Date.now() + 2 * 86400_000) } });
    const r = await this.mail.deliver(ctx.user.email, { subject: 'Confirmez votre adresse e-mail', eyebrow: 'Vérification', title: 'Confirmez votre adresse e-mail', paragraphs: ['Cliquez sur le bouton ci-dessous pour confirmer votre adresse. Ce lien est valable 48 heures.'], cta: { label: 'Confirmer mon adresse', url: `${this.cfg.publicBaseUrl}/verifier-email?token=${token}` } });
    return { alreadyVerified: false, sent: r.sent, transport: r.transport };
  }

  @Post('auth/email/verify')
  @HttpCode(200)
  async verify(@Body() body: unknown, @Req() req: Request) {
    const { token } = parse(z.object({ token: z.string().min(20).max(200) }), body);
    await this.limits.hit(`verify:ip:${this.ip(req)}`, 30, 3600);
    const row = await this.prisma.passwordToken.findUnique({ where: { tokenHash: sha256(token) } });
    if (!row || row.purpose !== 'VERIFY' || row.usedAt || row.expiresAt <= new Date()) throw new AppError(400, 'LIEN_INVALIDE', 'Ce lien est invalide ou a expiré.');
    const claimed = await this.prisma.passwordToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } });
    if (claimed.count !== 1) throw new AppError(400, 'LIEN_INVALIDE', 'Ce lien est invalide ou a expiré.');
    await this.prisma.user.update({ where: { id: row.userId }, data: { emailVerifiedAt: new Date() } });
    await this.audit.log({ actorUserId: row.userId, action: 'auth.email_verified' });
    return { ok: true };
  }

  // ------------------------------------------------------------------------------ inscription autonome d'un commerce
  @Post('public/signup/slug-suggestion')
  @HttpCode(200)
  async suggest(@Body() body: unknown) {
    const { name } = parse(z.object({ name: z.string().trim().min(2).max(80) }), body);
    const base = slugify(name);
    for (let i = 0; i < 20; i++) {
      const s = i === 0 ? base : `${base}-${i + 1}`;
      if (RESERVED.has(s)) continue;
      const [m, a] = await Promise.all([this.prisma.merchant.findUnique({ where: { slug: s } }), this.prisma.merchantSlugAlias.findUnique({ where: { slug: s } })]);
      if (!m && !a) return { slug: s };
    }
    return { slug: `${base}-${Date.now().toString(36)}` };
  }

  /**
   * Cree en une transaction : compte gerant (mot de passe choisi), commerce EN PREPARATION, programme par defaut et
   * abonnement d'essai (duree : offre choisie, sinon parametre `trial.days`, sinon 3 jours ; decompte a l'activation). Ouvre la session pro.
   * Le commerce ne peut etre active qu'apres verification de l'adresse e-mail et configuration du programme.
   */
  @Post('public/signup')
  @HttpCode(201)
  async signup(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const b = parse(z.object({
      planId: z.string().uuid().optional(),
      expectedPriceCents: z.number().int().nonnegative().optional(),
      expectedTrialDays: z.number().int().nonnegative().optional(),
      promoCode: z.string().trim().max(40).optional(), referralCode: z.string().trim().max(20).optional(), expectedDiscountCents: z.number().int().nonnegative().optional(), lang: z.enum(['fr', 'en', 'ar']).optional(),
      account: z.object({ firstName: z.string().trim().min(1).max(60), lastName: z.string().trim().min(1).max(60), email: z.string().email().max(254), phone: z.string().trim().regex(/^[+0-9 ().-]{6,24}$/).optional(), password: z.string().max(128) }),
      merchant: z.object({ name: z.string().trim().min(2).max(80), slug: slugSchema.optional(), category: z.string().trim().max(40).optional(), country: z.enum(['FR', 'BE', 'TN']), city: z.string().trim().max(80).optional(), phone: z.string().trim().max(30).optional() }),
      acceptTerms: z.literal(true),
    }), body);
    await this.limits.hit(`signup:ip:${this.ip(req)}`, 5, 3600);
    const email = normalizeEmail(b.account.email);
    this.auth.checkPolicy(b.account.password, false, email);
    if (await this.prisma.user.findUnique({ where: { normalizedEmail: email } })) throw new AppError(409, 'COMPTE_EXISTANT', 'Un compte existe déjà avec cette adresse. Connectez-vous à l’espace pro ou contactez-nous.');
    const slug = b.merchant.slug ?? (await this.suggest({ name: b.merchant.name })).slug;
    if (RESERVED.has(slug) || (await this.prisma.merchant.findUnique({ where: { slug } })) || (await this.prisma.merchantSlugAlias.findUnique({ where: { slug } }))) throw new AppError(409, 'SLUG_PRIS', 'Cette adresse de page est déjà utilisée.');
    // Offre rattachee au PAYS de facturation (TN -> TND, FR/BE -> EUR) ; sans offre choisie, l'offre publique de la devise.
    const cur = currencyForCountry(b.merchant.country);
    const plan = b.planId ? await this.prisma.plan.findFirst({ where: { id: b.planId, active: true, isPublic: true } })
      : await this.prisma.plan.findFirst({ where: { active: true, isPublic: true, currency: cur, interval: 'MONTHLY' }, orderBy: { sortOrder: 'asc' } });
    if (b.planId && !plan) throw new AppError(404, 'OFFRE_INCONNUE', 'Offre introuvable.');
    if (!plan) throw new AppError(409, "OFFRE_INDISPONIBLE", "Aucune offre publique disponible pour votre pays de facturation.");
    if (plan.currency !== cur) throw new AppError(409, 'OFFRE_DEVISE', `Cette offre est en ${plan.currency} : choisissez l’offre de votre pays de facturation.`);
    if ((b.expectedPriceCents !== undefined && b.expectedPriceCents !== plan?.priceCents) ||
        (b.expectedTrialDays !== undefined && b.expectedTrialDays !== plan?.trialDays)) {
      throw new AppError(409, "OFFRE_MODIFIEE", "L’offre a changé. Rechargez la page pour confirmer le nouveau tarif.");
    }
    // Code promotionnel (facultatif) : valide ici, consomme plus bas dans la MEME transaction que la creation de l'abonnement.
    const promoQuote = b.promoCode ? await this.promos.quote(b.promoCode, plan) : null;
    if (promoQuote && b.expectedDiscountCents !== undefined && b.expectedDiscountCents !== promoQuote.discountCents) {
      throw new AppError(409, 'OFFRE_MODIFIEE', 'La remise a changé. Vérifiez le nouveau total avant de confirmer.');
    }
    // Parrainage (champ distinct des codes promotionnels) : valide cote serveur ; un seul parrain, jamais d'auto-parrainage.
    const referrer = b.referralCode ? await this.referrals.resolve(b.referralCode, b.account.email) : null;
    const trialDays = plan.trialDays;
    const tz = b.merchant.country === 'TN' ? 'Africa/Tunis' : b.merchant.country === 'BE' ? 'Europe/Brussels' : 'Europe/Paris';
    const passwordHash = await hashPassword(b.account.password);
    const { user, merchant } = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({ data: { email: b.account.email.trim(), normalizedEmail: email, firstName: b.account.firstName, lastName: b.account.lastName, phone: b.account.phone ?? null, passwordHash, passwordSetAt: new Date(), locale: b.lang ?? 'fr' } });
      const merchant = await tx.merchant.create({ data: {
        slug, name: b.merchant.name, timezone: tz, country: b.merchant.country, city: b.merchant.city ?? null, category: b.merchant.category ?? null, phone: b.merchant.phone ?? null, contactEmail: b.account.email.trim(),
        offerText: '10 passages = 1 cadeau offert', termsText: 'Un tampon par passage avec achat. Le cadeau est remis sur présentation de la carte. Offre non cumulable, sans contrepartie monétaire.',
        onboardingStep: 'program', signupSource: 'SELF',
        program: { create: { threshold: 10, rewardLabel: 'Un cadeau offert', eligibilityText: 'Un passage avec achat' } },
        memberships: { create: { userId: user.id, role: 'MANAGER' } },
      } });
      const sub = await this.billing.create(user.id, merchant.id, { planId: plan.id, status: 'TRIAL', trialDays, ...(promoQuote ? { discountCents: promoQuote.discountCents, discountNote: `Code ${promoQuote.code} (${promoQuote.months} mois)` } : {}) }, tx);
      if (referrer) await this.referrals.attach(tx, merchant.id, referrer.id, referrer.code);
      if (promoQuote) await this.promos.redeem(tx, await tx.promoCode.findUniqueOrThrow({ where: { id: promoQuote.promo.id } }), merchant.id, sub.id);
      await this.audit.log({ actorUserId: user.id, merchantId: merchant.id, action: 'merchant.self_signup', targetType: 'merchant', targetId: merchant.id, metadata: { planId: plan.id, trialDays, ...(promoQuote ? { promo: promoQuote.code } : {}) } }, tx);
      return { user, merchant };
    });
    const s = await this.auth.openSession(user.id, 'PRO', merchant.id, req.headers['user-agent']);
    res.cookie(SPACE_COOKIE.PRO, s.token, { httpOnly: true, secure: this.cfg.cookieSecure, sameSite: 'lax', path: '/', expires: s.expiresAt });
    // Verification de l'adresse (necessaire pour activer le commerce).
    const token = randomToken(32);
    await this.prisma.passwordToken.create({ data: { userId: user.id, purpose: 'VERIFY', tokenHash: sha256(token), expiresAt: new Date(Date.now() + 2 * 86400_000) } });
    const welcome = await this.tpl.content('WELCOME', b.lang ?? 'fr', { firstName: b.account.firstName, merchantName: merchant.name, trialDays });
    const mail = await this.mail.deliver(user.email, {
      ...welcome, eyebrow: 'Inscription',
      cta: { label: ({ fr: 'Confirmer mon adresse', en: 'Confirm my email', ar: 'تأكيد بريدي الإلكتروني' })[b.lang ?? 'fr'], url: `${this.cfg.publicBaseUrl}/verifier-email?token=${token}` },
    });
    return { csrfToken: s.csrfToken, merchantId: merchant.id, slug, trialDays, verificationEmailSent: mail.sent };
  }

  // ------------------------------------------------------------------------------ parcours de demarrage (gerant)
  @Get('manager/onboarding')
  @Access('manager')
  async onboarding(@CurrentCtx() ctx: Ctx) {
    const m = await this.prisma.merchant.findUniqueOrThrow({ where: { id: ctx.merchantId! }, include: { program: true } });
    return {
      ...setupState(m), step: m.status === 'ACTIVE' ? null : m.onboardingStep, steps: STEPS, emailVerified: !!ctx.user.emailVerifiedAt, status: m.status, slug: m.slug, signupSource: m.signupSource, publicUrl: `${this.cfg.publicBaseUrl}/c/${m.slug}`,
      program: { threshold: m.program!.threshold, rewardLabel: m.program!.rewardLabel, eligibilityText: m.program!.eligibilityText, locked: !!m.program!.activatedAt },
      merchant: { name: m.name, offerText: m.offerText, termsText: m.termsText, logoUrl: m.logoUrl, primaryColor: m.primaryColor, accentColor: m.accentColor, category: m.category, city: m.city, phone: m.phone, address: m.address },
    };
  }

  /** Programme et fiche (seuil modifiable uniquement avant activation). */
  @Patch('manager/program')
  @Access('manager')
  async program(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    const b = parse(z.object({
      threshold: z.number().int().min(1).max(50), rewardLabel: z.string().trim().min(2).max(80), eligibilityText: z.string().trim().min(3).max(300),
      offerText: z.string().trim().min(3).max(300), termsText: z.string().trim().min(3).max(4000), name: z.string().trim().min(2).max(80),
      primaryColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/), accentColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
      city: z.string().trim().max(80).nullable(), phone: z.string().trim().max(30).nullable(), address: z.string().trim().max(200).nullable(), category: z.string().trim().max(40).nullable(),
    }).partial(), body);
    const m = await this.prisma.merchant.findUniqueOrThrow({ where: { id: ctx.merchantId! }, include: { program: true } });
    if (b.threshold !== undefined && b.threshold !== m.program!.threshold && m.program!.activatedAt) throw new AppError(409, 'REGLES_VERROUILLEES', 'Le seuil d’un programme actif ne peut pas être modifié : contactez le support pour une migration.');
    const { threshold, rewardLabel, eligibilityText, ...mf } = b;
    await this.prisma.$transaction(async (tx) => {
      if (Object.keys(mf).length) await tx.merchant.update({ where: { id: m.id }, data: mf });
      if (threshold !== undefined || rewardLabel || eligibilityText) await tx.loyaltyProgram.update({ where: { id: m.program!.id }, data: { ...(threshold !== undefined ? { threshold } : {}), ...(rewardLabel ? { rewardLabel } : {}), ...(eligibilityText ? { eligibilityText } : {}) } });
      await this.audit.log({ actorUserId: ctx.user.id, merchantId: m.id, action: 'merchant.updated_by_manager', metadata: { fields: Object.keys(b) } }, tx);
    });
    return { ok: true };
  }

  @Post('manager/onboarding/step')
  @Access('manager')
  @HttpCode(200)
  async step(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    const { step } = parse(z.object({ step: z.enum(STEPS) }), body);
    const m = await this.prisma.merchant.findUniqueOrThrow({ where: { id: ctx.merchantId! }, select: { status: true } });
    // Une fois ouvert, revisiter une etape (personnalisation) ne relance jamais la mise en place.
    if (m.status === 'PREPARATION') await this.prisma.merchant.update({ where: { id: ctx.merchantId! }, data: { onboardingStep: step === 'done' ? null : step } });
    return { step, setup: setupState({ status: m.status, onboardingStep: null }).setup };
  }

  /** Activation par le gerant d'un commerce inscrit en autonomie : e-mail verifie + abonnement d'essai ou actif. */
  @Post('manager/onboarding/activate')
  @Access('manager')
  @HttpCode(200)
  async activate(@CurrentCtx() ctx: Ctx) {
    const m = await this.prisma.merchant.findUniqueOrThrow({ where: { id: ctx.merchantId! }, include: { program: true } });
    if (m.status !== 'PREPARATION') throw new AppError(409, 'DEJA_ACTIVE', 'Ce commerce n’est plus en préparation.');
    if (m.signupSource !== 'SELF') throw new AppError(403, 'ACTIVATION_ADMIN', 'L’activation de ce commerce est réalisée par l’équipe Carte & Cadeaux.');
    if (!ctx.user.emailVerifiedAt) throw new AppError(409, 'EMAIL_NON_VERIFIE', 'Confirmez d’abord votre adresse e-mail (lien reçu par e-mail).');
    const sub = await this.billing.current(m.id);
    if (!sub || !['TRIAL', 'ACTIVE'].includes(sub.status)) throw new AppError(409, 'ABONNEMENT_REQUIS', 'Un essai ou un abonnement actif est nécessaire pour ouvrir les inscriptions.');
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM merchants WHERE id = ${m.id}::uuid FOR UPDATE`;
      await tx.merchant.update({ where: { id: m.id }, data: { status: 'ACTIVE', onboardingStep: null } });
      if (!m.program!.activatedAt) await tx.loyaltyProgram.update({ where: { id: m.program!.id }, data: { activatedAt: new Date() } });
      await this.billing.startTrialIfPending(ctx.user.id, m.id, tx);
      await this.audit.log({ actorUserId: ctx.user.id, merchantId: m.id, action: 'merchant.status_changed', metadata: { from: 'PREPARATION', to: 'ACTIVE', by: 'manager_onboarding' } }, tx);
    });
    return { status: 'ACTIVE' };
  }

  /** Logo televerse par le gerant (memes controles que l'administration). */
  @Post('manager/logo')
  @Access('manager')
  @HttpCode(200)
  async logo(@CurrentCtx() ctx: Ctx, @Req() req: { body: unknown; headers: Record<string, string> }) {
    const m = await this.prisma.merchant.findUniqueOrThrow({ where: { id: ctx.merchantId! } });
    const body = req.body;
    if (!Buffer.isBuffer(body) || !body.length) throw new AppError(415, 'LOGO_FORMAT', 'Envoyez un fichier PNG, JPEG ou WebP (SVG refusé).');
    if (body.length > 512 * 1024) throw new AppError(413, 'LOGO_TROP_GROS', 'Logo trop volumineux (512 Ko maximum).');
    const kind = sniffImage(body);
    if (!kind || kind.mime !== req.headers['content-type']) throw new AppError(415, 'LOGO_FORMAT', 'Fichier invalide : PNG (≤ 2048 px), JPEG ou WebP uniquement.');
    const version = m.logoVersion + 1;
    const logoUrl = `/api/v1/public/merchants/${m.slug}/logo?v=${version}`;
    await this.prisma.merchant.update({ where: { id: m.id }, data: { logoData: new Uint8Array(body), logoMime: kind.mime, logoVersion: version, logoUrl } });
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: m.id, action: 'merchant.logo_uploaded', metadata: { bytes: body.length, by: 'manager' } });
    return { logoUrl };
  }
}
