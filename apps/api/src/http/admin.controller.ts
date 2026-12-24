import { Body, Controller, Delete, Get, HttpCode, Inject, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, Res } from '@nestjs/common';
import { MerchantStatus, Prisma } from '@prisma/client';
import { Response } from 'express';
import * as QRCode from 'qrcode';
import { randomInt } from 'node:crypto';
import { AppConfig } from '../config';
import { AppError } from '../common/errors';
import { normalizeEmail } from '../common/crypto';
import { parse, z } from '../common/zod';
import { AuditService } from '../common/audit.service';
import { MailService } from '../common/mail.service';
import { PrismaService } from '../prisma.service';
import { AuthService } from '../auth/auth.service';
import { hashPassword } from '../auth/password';
import { OutboxService, Rooms } from '../realtime/outbox.service';
import { RealtimeService } from '../realtime/realtime.service';
import { Access, CurrentCtx, Ctx } from '../auth/auth.guard';
import { BillingService } from '../billing/billing.service';
import { csvCell } from './manager.controller';

const color = z.string().regex(/^#[0-9A-Fa-f]{6}$/);
const tz = z.string().refine((v) => { try { new Intl.DateTimeFormat('fr-FR', { timeZone: v }); return true; } catch { return false; } }, 'fuseau invalide');
export const slugSchema = z.string().regex(/^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$/, 'slug invalide (minuscules, chiffres et tirets)');
/** Slugs reserves (routes de l'application). */
const RESERVED = new Set(['admin', 'pro', 'api', 'connexion', 'compte', 'mes-cartes', 'aide', 'tarifs', 'demo', 'contact', 'inscription', 'secteurs', 'faq', 'legal', 'c']);
const phone = z.string().trim().regex(/^[+0-9 ().-]{6,24}$/, 'téléphone invalide');
const fiche = {
  category: z.string().trim().max(40).nullable().optional(), country: z.enum(['FR', 'BE', 'TN']).optional(), city: z.string().trim().max(80).nullable().optional(),
  address: z.string().trim().max(200).nullable().optional(), phone: phone.nullable().optional(), contactEmail: z.string().email().max(254).nullable().optional(),
  website: z.string().url().max(200).nullable().optional(),
};
const managerSchema = z.object({
  firstName: z.string().trim().min(1).max(60), lastName: z.string().trim().min(1).max(60),
  email: z.string().email().max(254), phone: phone.optional(), password: z.string().min(1).max(128),
});

const createSchema = z.object({
  slug: slugSchema, name: z.string().trim().min(2).max(80), primaryColor: color.optional(), accentColor: color.optional(), timezone: tz.default('Europe/Paris'),
  offerText: z.string().trim().min(3).max(300), termsText: z.string().trim().min(3).max(4000),
  rewardLabel: z.string().trim().min(2).max(80), eligibilityText: z.string().trim().min(3).max(300),
  threshold: z.number().int().min(1).max(50).default(10), managerEmail: z.string().email().max(254).optional(),
  manager: managerSchema.optional(), ...fiche,
});
const patchSchema = z.object({
  name: z.string().trim().min(2).max(80), primaryColor: color, accentColor: color, timezone: tz, logoUrl: z.string().url().startsWith('https://').nullable(),
  offerText: z.string().trim().min(3).max(300), termsText: z.string().trim().min(3).max(4000),
  rewardLabel: z.string().trim().min(2).max(80), eligibilityText: z.string().trim().min(3).max(300), threshold: z.number().int().min(1).max(50),
  subscriptionStatus: z.enum(['NONE', 'TRIAL', 'ACTIVE', 'PAST_DUE', 'CANCELLED']), slug: slugSchema, ...fiche,
}).partial();

/** Transitions d'etat autorisees (cahier des charges p.9). FERME est definitif. */
const TRANSITIONS: Record<MerchantStatus, MerchantStatus[]> = {
  PREPARATION: ['ACTIVE', 'CLOSED'],
  ACTIVE: ['SUSPENDED', 'CLOSED'],
  SUSPENDED: ['ACTIVE', 'CLOSED'],
  CLOSED: [],
};
/** Detecte le vrai format par signature (le Content-Type declare ne suffit pas). SVG volontairement refuse (XSS). */
export function sniffImage(b: Buffer): { mime: string } | null {
  if (b.length > 24 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    const w = b.readUInt32BE(16), h = b.readUInt32BE(20);
    return w > 0 && h > 0 && w <= 2048 && h <= 2048 ? { mime: 'image/png' } : null;
  }
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: 'image/jpeg' };
  if (b.length > 12 && b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP') return { mime: 'image/webp' };
  return null;
}
export const xml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]!));

/** Mot de passe temporaire robuste (16 caracteres, alphabet sans ambiguite, au moins un chiffre et un symbole). */
export function generatePassword(len = 16): string {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789', S = '!@#$%&*?-_+';
  const chars = Array.from({ length: len - 2 }, () => A[randomInt(0, A.length)]);
  chars.push(String(randomInt(2, 10)), S[randomInt(0, S.length)]);
  for (let i = chars.length - 1; i > 0; i--) { const j = randomInt(0, i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
  return chars.join('');
}

/** Periode [from, to] en jours calendaires (UTC) ; par defaut les 30 derniers jours. */
function period(q: { from?: string; to?: string }) {
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const today = new Date().toISOString().slice(0, 10);
  const to = q.to && day.test(q.to) ? q.to : today;
  const from = q.from && day.test(q.from) ? q.from : new Date(Date.parse(to) - 29 * 86400_000).toISOString().slice(0, 10);
  if (from > to) throw new AppError(400, 'DONNEES_INVALIDES', 'Période invalide.');
  if ((Date.parse(to) - Date.parse(from)) / 86400_000 > 731) throw new AppError(400, 'DONNEES_INVALIDES', 'Période trop longue (2 ans maximum).');
  return { from, to, lo: new Date(`${from}T00:00:00Z`), hi: new Date(Date.parse(`${to}T00:00:00Z`) + 86400_000) };
}

/**
 * Resume lisible d'un evenement d'audit, calcule a partir de ses donnees (les details techniques restent dans le journal).
 * Une alerte signale une activite a verifier : elle ne conclut jamais a une fraude.
 */
export function describeAudit(r: { action: string; targetId: string | null; merchantId: string | null; metadata: unknown }) {
  const md = (r.metadata ?? {}) as Record<string, unknown>;
  const n = (k: string) => (typeof md[k] === 'number' ? (md[k] as number) : null);
  const ref = r.targetId ? `…${r.targetId.slice(-4).toUpperCase()}` : null;
  const link = r.merchantId ? `/admin/commerces/${r.merchantId}?tab=historique` : null;
  let summary: string | null = null;
  if (r.action === 'alert.card_velocity') summary = `${n('purchases10min') ?? 'Plusieurs'} achats validés en 10 minutes sur la même carte (${ref ?? 'carte'}). Activité à vérifier.`;
  else if (r.action === 'alert.staff_volume') summary = `${n('purchases10min') ?? 'De nombreux'} achats validés en 10 minutes par le même compte professionnel. Activité à vérifier.`;
  else if (r.action === 'auth.account_locked') summary = 'Compte verrouillé temporairement après plusieurs échecs de connexion.';
  else if (r.action === 'auth.login_failed') summary = 'Échec de connexion.';
  else if (r.action === 'operation.reversed') summary = 'Achat annulé par correction.';
  else if (r.action === 'merchant.status_changed' && typeof md.to === 'string') summary = `Statut du commerce : ${md.from ?? '?'} → ${md.to}.`;
  return { summary, ref, link: r.action.startsWith('alert.') || r.action === 'operation.reversed' ? link : null };
}

@Controller('v1/admin')
export class AdminController {
  constructor(
    @Inject(PrismaService) private prisma: PrismaService,
    @Inject(AuditService) private audit: AuditService,
    @Inject(MailService) private mail: MailService,
    @Inject('CONFIG') private cfg: AppConfig,
    @Inject(AuthService) private auth: AuthService,
    @Inject(OutboxService) private outbox: OutboxService,
    @Inject(RealtimeService) private realtime: RealtimeService,
    @Inject(BillingService) private billing: BillingService,
  ) {}

  // =========================================================================================== tableau de bord global
  /**
   * Indicateurs calcules UNIQUEMENT a partir des donnees reelles. Les montants sont separes par devise ; l'encaisse
   * (paiements enregistres) est distingue du previsionnel (revenu mensuel recurrent estime des abonnements actifs).
   * Filtres : periode, pays, commerce.
   */
  @Get('dashboard')
  @Access('admin')
  async dashboard(@Query() q: { from?: string; to?: string; country?: string; merchantId?: string }) {
    const { from, to, lo, hi } = period(q);
    const country = q.country && ['FR', 'BE', 'TN'].includes(q.country) ? q.country : null;
    const merchantId = q.merchantId && /^[0-9a-f-]{36}$/i.test(q.merchantId) ? q.merchantId : null;
    const mw: Prisma.MerchantWhereInput = { isDemo: false, ...(country ? { country } : {}), ...(merchantId ? { id: merchantId } : {}) };
    const ids = (await this.prisma.merchant.findMany({ where: mw, select: { id: true } })).map((m) => m.id);
    const inM = { in: ids };
    const now = new Date();

    const [byStatus, subsByStatus, cards, uniqueClients, newMerchants, newCards, stampsAll, stampsPeriod, rewardsEarned, rewardsUsed, rewardsEarnedP, rewardsUsedP, paymentsP, pendingPay, expiring, activeSubs] = await Promise.all([
      this.prisma.merchant.groupBy({ by: ['status'], where: { ...mw, archivedAt: null }, _count: true }),
      this.prisma.subscription.groupBy({ by: ['status'], where: { merchantId: inM, merchant: { archivedAt: null } }, _count: true }),
      this.prisma.loyaltyCard.count({ where: { merchantId: inM } }),
      this.prisma.loyaltyCard.findMany({ where: { merchantId: inM }, distinct: ['userId'], select: { userId: true } }).then((r) => r.length),
      this.prisma.merchant.count({ where: { ...mw, createdAt: { gte: lo, lt: hi } } }),
      this.prisma.loyaltyCard.count({ where: { merchantId: inM, createdAt: { gte: lo, lt: hi } } }),
      this.netPurchases(ids),
      this.netPurchases(ids, lo, hi),
      this.prisma.reward.count({ where: { merchantId: inM, status: { not: 'CANCELLED' } } }),
      this.prisma.reward.count({ where: { merchantId: inM, status: 'REDEEMED' } }),
      this.prisma.reward.count({ where: { merchantId: inM, status: { not: 'CANCELLED' }, createdAt: { gte: lo, lt: hi } } }),
      this.prisma.reward.count({ where: { merchantId: inM, status: 'REDEEMED', redeemedAt: { gte: lo, lt: hi } } }),
      this.prisma.payment.groupBy({ by: ['currency'], where: { merchantId: inM, paidAt: { gte: lo, lt: hi } }, _sum: { amountCents: true }, _count: true }),
      this.prisma.subscription.count({ where: { merchantId: inM, status: 'PENDING_PAYMENT' } }),
      this.prisma.subscription.count({ where: { merchantId: inM, status: { in: ['ACTIVE', 'TRIAL'] }, renewAt: { gte: now, lt: new Date(now.getTime() + 30 * 86400_000) } } }),
      this.prisma.subscription.findMany({ where: { merchantId: inM, status: 'ACTIVE' }, select: { priceCents: true, discountCents: true, interval: true, periodMonths: true, currency: true } }),
    ]);
    const st = Object.fromEntries(byStatus.map((x) => [x.status, x._count]));
    const sst = Object.fromEntries(subsByStatus.map((x) => [x.status, x._count]));
    const mrr: Record<string, number> = {};
    for (const s of activeSubs) mrr[s.currency] = (mrr[s.currency] ?? 0) + Math.round(Math.max(0, s.priceCents - s.discountCents * s.periodMonths) / Math.max(1, s.periodMonths));

    const series = await this.prisma.$queryRaw<{ day: string; merchants: bigint; cards: bigint; stamps: bigint; redeemed: bigint }[]>`
      SELECT to_char(d, 'YYYY-MM-DD') AS day,
        (SELECT count(*) FROM merchants m WHERE m.id = ANY(${ids}::uuid[]) AND m.created_at::date = d::date) AS merchants,
        (SELECT count(*) FROM loyalty_cards c WHERE c.merchant_id = ANY(${ids}::uuid[]) AND c.created_at::date = d::date) AS cards,
        (SELECT count(*) FROM loyalty_operations o WHERE o.merchant_id = ANY(${ids}::uuid[]) AND o.type = 'PURCHASE' AND o.created_at::date = d::date
           AND NOT EXISTS (SELECT 1 FROM loyalty_operations r WHERE r.reverses_operation_id = o.id)) AS stamps,
        (SELECT count(*) FROM rewards w WHERE w.merchant_id = ANY(${ids}::uuid[]) AND w.status = 'REDEEMED' AND w.redeemed_at::date = d::date) AS redeemed
      FROM generate_series(${from}::date, ${to}::date, interval '1 day') AS d ORDER BY d`;
    const revenueSeries = await this.prisma.$queryRaw<{ day: string; currency: string; cents: bigint }[]>`
      SELECT to_char(p.paid_at::date, 'YYYY-MM-DD') AS day, p.currency::text AS currency, sum(p.amount_cents)::bigint AS cents
      FROM payments p WHERE p.merchant_id = ANY(${ids}::uuid[]) AND p.paid_at >= ${lo} AND p.paid_at < ${hi}
      GROUP BY 1, 2 ORDER BY 1`;
    return {
      from, to, filters: { country, merchantId },
      merchants: { total: ids.length, active: st.ACTIVE ?? 0, preparation: st.PREPARATION ?? 0, suspended: st.SUSPENDED ?? 0, closed: st.CLOSED ?? 0, trial: sst.TRIAL ?? 0, archived: await this.prisma.merchant.count({ where: { ...mw, archivedAt: { not: null } } }) },
      clients: { unique: uniqueClients, cards },
      loyalty: { stamps: stampsAll, rewardsEarned, rewardsUsed },
      period: { newMerchants, newCards, stamps: stampsPeriod, rewardsEarned: rewardsEarnedP, rewardsUsed: rewardsUsedP },
      revenue: {
        collected: paymentsP.map((p) => ({ currency: p.currency, cents: p._sum.amountCents ?? 0, payments: p._count })),
        mrrEstimated: Object.entries(mrr).map(([currency, cents]) => ({ currency, cents })),
      },
      subscriptions: { pendingPayment: pendingPay, expiringIn30Days: expiring, byStatus: sst },
      series: series.map((r) => ({ day: r.day, merchants: Number(r.merchants), cards: Number(r.cards), stamps: Number(r.stamps), redeemed: Number(r.redeemed) })),
      revenueSeries: revenueSeries.map((r) => ({ day: r.day, currency: r.currency, cents: Number(r.cents) })),
    };
  }

  /** Achats valides non annules (= tampons distribues). */
  private async netPurchases(ids: string[], lo?: Date, hi?: Date) {
    const [r] = lo && hi
      ? await this.prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM loyalty_operations o WHERE o.merchant_id = ANY(${ids}::uuid[]) AND o.type = 'PURCHASE' AND o.created_at >= ${lo} AND o.created_at < ${hi} AND NOT EXISTS (SELECT 1 FROM loyalty_operations r WHERE r.reverses_operation_id = o.id)`
      : await this.prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM loyalty_operations o WHERE o.merchant_id = ANY(${ids}::uuid[]) AND o.type = 'PURCHASE' AND NOT EXISTS (SELECT 1 FROM loyalty_operations r WHERE r.reverses_operation_id = o.id)`;
    return Number(r.n);
  }

  // =========================================================================================== commerces
  /**
   * Liste paginee : recherche (nom, slug, ville, e-mail de contact), filtres (etat, abonnement, pays, categorie, archives),
   * tri. Sans parametre `page`, renvoie un tableau simple (compatibilite des anciens clients).
   */
  @Get('merchants')
  @Access('admin')
  async list(@Query() q: Record<string, string | undefined>) {
    const where: Prisma.MerchantWhereInput = {
      ...(q.archived === 'only' ? { archivedAt: { not: null } } : q.archived === 'all' ? {} : { archivedAt: null }),
      ...(q.status ? { status: q.status as MerchantStatus } : {}),
      ...(q.country ? { country: q.country } : {}),
      ...(q.category ? { category: q.category } : {}),
      ...(q.q ? { OR: [{ name: { contains: q.q.slice(0, 60), mode: 'insensitive' } }, { slug: { contains: q.q.slice(0, 60).toLowerCase() } }, { city: { contains: q.q.slice(0, 60), mode: 'insensitive' } }, { contactEmail: { contains: q.q.slice(0, 60), mode: 'insensitive' } }] } : {}),
      ...(q.sub ? { subscriptions: { some: { status: q.sub as never } } } : {}),
    };
    const sortMap: Record<string, Prisma.MerchantOrderByWithRelationInput> = {
      created_desc: { createdAt: 'desc' }, created_asc: { createdAt: 'asc' }, name_asc: { name: 'asc' }, name_desc: { name: 'desc' },
      cards_desc: { cards: { _count: 'desc' } }, status: { status: 'asc' },
    };
    const orderBy = sortMap[q.sort ?? 'created_desc'] ?? sortMap.created_desc;
    const paged = q.page !== undefined;
    const pageSize = Math.min(Math.max(parseInt(q.pageSize ?? '20', 10) || 20, 5), 100);
    const page = Math.max(parseInt(q.page ?? '1', 10) || 1, 1);
    const [total, ms] = await Promise.all([
      this.prisma.merchant.count({ where }),
      this.prisma.merchant.findMany({ where, orderBy, ...(paged ? { skip: (page - 1) * pageSize, take: pageSize } : {}),
        include: { program: true, _count: { select: { cards: true } }, subscriptions: { orderBy: { createdAt: 'desc' }, take: 1, select: { status: true, renewAt: true, endAt: true } } } }),
    ]);
    const items = ms.map((m) => ({
      id: m.id, slug: m.slug, name: m.name, status: m.status, subscriptionStatus: m.subscriptionStatus, cards: m._count.cards, isDemo: m.isDemo,
      threshold: m.program?.threshold, rulesVersion: m.program?.rulesVersion, logoUrl: m.logoUrl, category: m.category, country: m.country, city: m.city,
      phone: m.phone, contactEmail: m.contactEmail, createdAt: m.createdAt, archivedAt: m.archivedAt,
      subscription: m.subscriptions[0] ? { status: m.subscriptions[0].status, renewAt: m.subscriptions[0].renewAt ?? m.subscriptions[0].endAt } : null,
    }));
    return paged ? { items, total, page, pageSize } : items;
  }

  /** Disponibilite d'un slug (format, mots reserves, slugs et anciens slugs existants). */
  @Get('slug-check')
  @Access('admin')
  async slugCheck(@Query('slug') slug = '', @Query('excludeId') excludeId?: string) {
    return this.checkSlug(slug, excludeId);
  }
  private async checkSlug(slug: string, excludeId?: string) {
    if (!slugSchema.safeParse(slug).success) return { slug, available: false, reason: 'FORMAT' };
    if (RESERVED.has(slug)) return { slug, available: false, reason: 'RESERVE' };
    const [m, alias] = await Promise.all([
      this.prisma.merchant.findUnique({ where: { slug }, select: { id: true } }),
      this.prisma.merchantSlugAlias.findUnique({ where: { slug }, select: { merchantId: true } }),
    ]);
    if (m && m.id !== excludeId) return { slug, available: false, reason: 'PRIS' };
    if (alias && alias.merchantId !== excludeId) return { slug, available: false, reason: 'ANCIEN_SLUG' };
    return { slug, available: true };
  }

  @Get('merchants/:id')
  @Access('admin')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    const m = await this.prisma.merchant.findUnique({ where: { id }, include: { program: true, slugAliases: true } });
    if (!m) throw new AppError(404, 'COMMERCE_INCONNU', 'Commerce introuvable.');
    const [invitations, members, sub] = await Promise.all([
      this.prisma.invitation.findMany({ where: { merchantId: id }, orderBy: { createdAt: 'desc' } }),
      this.prisma.membership.findMany({ where: { merchantId: id }, include: { user: { select: { email: true, firstName: true, lastName: true, phone: true, mustChangePassword: true, passwordHash: true } } }, orderBy: { createdAt: 'asc' } }),
      this.billing.current(id),
    ]);
    const { logoData: _l, cardDesign: _d, cardDesignDraft: _dd, ...rest } = m;
    return { ...rest, publicUrl: `${this.cfg.publicBaseUrl}/c/${m.slug}`, oldSlugs: m.slugAliases.map((a) => a.slug),
      subscription: sub,
      invitations: invitations.map((i) => ({ id: i.id, email: i.normalizedEmail, role: i.role, status: i.status })),
      members: members.map((x) => ({ id: x.id, email: x.user.email, firstName: x.user.firstName, lastName: x.user.lastName, phone: x.user.phone, role: x.role, status: x.status,
        mustChangePassword: x.user.mustChangePassword, hasPassword: !!x.user.passwordHash })) };
  }

  @Post('merchants')
  @Access('admin')
  @HttpCode(201)
  async create(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    const b = parse(createSchema, body);
    const avail = await this.checkSlug(b.slug);
    if (!avail.available) throw new AppError(409, 'SLUG_PRIS', avail.reason === 'FORMAT' ? 'Slug invalide.' : avail.reason === 'RESERVE' ? 'Ce slug est réservé.' : 'Ce slug est déjà utilisé.');
    if (b.manager) {
      if (b.manager.email && b.managerEmail) throw new AppError(400, 'DONNEES_INVALIDES', 'Choisissez entre l’invitation et la création directe de l’accès.');
      this.auth.checkPolicy(b.manager.password, false, normalizeEmail(b.manager.email));
    }
    const passwordHash = b.manager ? await hashPassword(b.manager.password) : null;
    const m = await this.prisma.$transaction(async (tx) => {
      const merchant = await tx.merchant.create({ data: {
        slug: b.slug, name: b.name, timezone: b.timezone, offerText: b.offerText, termsText: b.termsText,
        category: b.category ?? null, country: b.country ?? 'FR', city: b.city ?? null, address: b.address ?? null, phone: b.phone ?? null, contactEmail: b.contactEmail ?? null, website: b.website ?? null,
        ...(b.primaryColor ? { primaryColor: b.primaryColor } : {}), ...(b.accentColor ? { accentColor: b.accentColor } : {}),
        program: { create: { threshold: b.threshold, rewardLabel: b.rewardLabel, eligibilityText: b.eligibilityText } },
      } });
      if (b.managerEmail) await tx.invitation.create({ data: { merchantId: merchant.id, normalizedEmail: normalizeEmail(b.managerEmail), role: 'MANAGER', invitedById: ctx.user.id } });
      if (b.manager) await this.createAccess(tx, ctx.user.id, merchant.id, { ...b.manager, passwordHash: passwordHash! });
      await this.billing.create(ctx.user.id, merchant.id, { status: 'PREPARATION' }, tx);
      await this.audit.log({ actorUserId: ctx.user.id, merchantId: merchant.id, action: 'merchant.created', targetType: 'merchant', targetId: merchant.id }, tx);
      await this.outbox.enqueue(tx, { room: Rooms.admin, event: 'merchant.created', payload: { merchantId: merchant.id, name: merchant.name, slug: merchant.slug } });
      return merchant;
    });
    this.realtime.kick();
    const mailed = b.managerEmail ? await this.auth.notifyInvitation(b.managerEmail, m.name, 'MANAGER') : null;
    return { id: m.id, slug: m.slug, invitationEmail: mailed ? { sent: mailed.sent } : undefined, managerCreated: !!b.manager };
  }

  /**
   * Cree (ou rattache) le compte du gerant AVEC un mot de passe temporaire : connexion immediate possible, changement
   * impose a la premiere connexion (controle serveur). Un compte deja existant n'est jamais ecrase : on lui ajoute le role.
   */
  private async createAccess(tx: Prisma.TransactionClient, actorId: string, merchantId: string, a: { firstName: string; lastName: string; email: string; phone?: string; passwordHash: string }, role: 'MANAGER' | 'STAFF' = 'MANAGER') {
    const email = normalizeEmail(a.email);
    let user = await tx.user.findUnique({ where: { normalizedEmail: email } });
    let created = false;
    if (!user) {
      user = await tx.user.create({ data: {
        email: a.email.trim(), normalizedEmail: email, firstName: a.firstName, lastName: a.lastName, phone: a.phone ?? null,
        passwordHash: a.passwordHash, passwordSetAt: new Date(), mustChangePassword: true, emailVerifiedAt: new Date(),
      } });
      created = true;
    } else if (user.isPlatformAdmin) {
      throw new AppError(409, 'COMPTE_ADMIN', 'Cette adresse appartient à un compte administrateur.');
    }
    await tx.membership.upsert({
      where: { merchantId_userId: { merchantId, userId: user.id } },
      update: { role, status: 'ACTIVE', revokedAt: null, revokedBy: null },
      create: { merchantId, userId: user.id, role },
    });
    await this.audit.log({ actorUserId: actorId, merchantId, action: 'access.created_by_admin', targetType: 'user', targetId: user.id, metadata: { role, newAccount: created } }, tx);
    return { user, created };
  }

  /** Ajoute un acces gerant/salarie a un commerce existant, avec mot de passe temporaire. */
  @Post('merchants/:id/access')
  @Access('admin')
  @HttpCode(201)
  async addAccess(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const b = parse(managerSchema.extend({ role: z.enum(['MANAGER', 'STAFF']).default('MANAGER'), notify: z.boolean().default(false) }), body);
    await this.mustMerchant(id);
    this.auth.checkPolicy(b.password, false, normalizeEmail(b.email));
    const passwordHash = await hashPassword(b.password);
    const r = await this.prisma.$transaction((tx) => this.createAccess(tx, ctx.user.id, id, { ...b, passwordHash }, b.role));
    let mail: { sent: boolean } | undefined;
    if (b.notify) {
      const m = await this.prisma.merchant.findUniqueOrThrow({ where: { id }, select: { name: true } });
      mail = await this.mail.deliver(b.email, {
        subject: `Votre accès à ${m.name}`, eyebrow: 'Accès professionnel', title: `Votre espace ${m.name} est prêt`,
        paragraphs: [`Un accès ${b.role === 'MANAGER' ? 'gérant' : 'salarié'} vient d’être créé pour vous sur Carte & Cadeaux.`, 'Votre mot de passe temporaire vous est communiqué séparément par l’équipe Carte & Cadeaux. Il vous sera demandé de le remplacer dès la première connexion.'],
        cta: { label: 'Se connecter', url: `${this.cfg.publicBaseUrl}/pro/connexion` },
      });
    }
    return { userId: r.user.id, newAccount: r.created, mail };
  }

  /** Nouveau mot de passe temporaire pour un membre (perte d'acces). Ferme ses sessions. */
  @Post('merchants/:id/members/:mid/reset-password')
  @Access('admin')
  @HttpCode(200)
  async resetMemberPassword(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Param('mid', ParseUUIDPipe) mid: string, @Body() body: unknown) {
    const { password } = parse(z.object({ password: z.string().min(1).max(128) }), body);
    const mb = await this.prisma.membership.findFirst({ where: { id: mid, merchantId: id }, include: { user: true } });
    if (!mb) throw new AppError(404, 'MEMBRE_INCONNU', 'Membre introuvable.');
    if (mb.user.isPlatformAdmin) throw new AppError(403, 'ACCES_REFUSE', 'Compte administrateur : action impossible ici.');
    this.auth.checkPolicy(password, false, mb.user.normalizedEmail);
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: mb.userId }, data: { passwordHash: await hashPassword(password), passwordSetAt: new Date(), mustChangePassword: true, failedLoginCount: 0, lockedUntil: null } }),
      this.prisma.session.updateMany({ where: { userId: mb.userId, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: id, action: 'access.password_reset_by_admin', targetType: 'user', targetId: mb.userId });
    this.realtime.disconnectUser(mb.userId);
    return { ok: true };
  }

  @Post('merchants/:id/members/:mid/status')
  @Access('admin')
  @HttpCode(200)
  async memberStatus(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Param('mid', ParseUUIDPipe) mid: string, @Body() body: unknown) {
    const { status } = parse(z.object({ status: z.enum(['ACTIVE', 'REVOKED']) }), body);
    const mb = await this.prisma.membership.findFirst({ where: { id: mid, merchantId: id } });
    if (!mb) throw new AppError(404, 'MEMBRE_INCONNU', 'Membre introuvable.');
    await this.prisma.$transaction([
      this.prisma.membership.update({ where: { id: mid }, data: status === 'REVOKED' ? { status, revokedAt: new Date(), revokedBy: ctx.user.id } : { status, revokedAt: null, revokedBy: null } }),
      ...(status === 'REVOKED' ? [this.prisma.session.updateMany({ where: { userId: mb.userId, kind: 'PRO', activeMerchantId: id, revokedAt: null }, data: { revokedAt: new Date() } })] : []),
    ]);
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: id, action: status === 'REVOKED' ? 'membership.revoked_by_admin' : 'membership.reactivated_by_admin', targetType: 'membership', targetId: mid });
    if (status === 'REVOKED') this.realtime.disconnectUser(mb.userId);
    return { status };
  }

  @Patch('merchants/:id')
  @Access('admin')
  async patch(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const b = parse(patchSchema, body);
    const m = await this.prisma.merchant.findUnique({ where: { id }, include: { program: true } });
    if (!m || !m.program) throw new AppError(404, 'COMMERCE_INCONNU', 'Commerce introuvable.');
    // Regles d'un programme actif : jamais modifiees par un simple reglage (migration explicite requise).
    if (b.threshold !== undefined && b.threshold !== m.program.threshold && m.program.activatedAt) {
      throw new AppError(409, 'REGLES_VERROUILLEES', 'Le seuil d’un programme actif ne peut pas être modifié : une migration explicite est requise.');
    }
    if (b.slug && b.slug !== m.slug) {
      const avail = await this.checkSlug(b.slug, id);
      if (!avail.available) throw new AppError(409, 'SLUG_PRIS', 'Ce slug n’est pas disponible.');
    }
    await this.prisma.$transaction(async (tx) => {
      const { threshold, rewardLabel, eligibilityText, slug, ...merchantFields } = b;
      if (slug && slug !== m.slug) {
        // L'ancien slug devient un alias permanent : les QR deja imprimes et les anciens liens restent valides.
        await tx.merchantSlugAlias.deleteMany({ where: { slug, merchantId: id } });
        await tx.merchantSlugAlias.create({ data: { slug: m.slug, merchantId: id } });
        await tx.merchant.update({ where: { id }, data: { slug, ...(m.logoData ? { logoUrl: `/api/v1/public/merchants/${slug}/logo?v=${m.logoVersion}` } : {}) } });
      }
      if (Object.keys(merchantFields).length) await tx.merchant.update({ where: { id }, data: merchantFields });
      if (threshold !== undefined || rewardLabel !== undefined || eligibilityText !== undefined) {
        await tx.loyaltyProgram.update({ where: { id: m.program!.id }, data: {
          ...(threshold !== undefined ? { threshold } : {}), ...(rewardLabel !== undefined ? { rewardLabel } : {}), ...(eligibilityText !== undefined ? { eligibilityText } : {}) } });
      }
      await this.audit.log({ actorUserId: ctx.user.id, merchantId: id, action: 'merchant.updated', targetType: 'merchant', targetId: id, metadata: { fields: Object.keys(b), ...(slug && slug !== m.slug ? { slugFrom: m.slug, slugTo: slug } : {}) } }, tx);
    });
    return { ok: true };
  }

  /** Duplique la CONFIGURATION (programme, textes, couleurs, design) sans clients, cartes, ni acces. */
  @Post('merchants/:id/duplicate')
  @Access('admin')
  @HttpCode(201)
  async duplicate(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const b = parse(z.object({ name: z.string().trim().min(2).max(80), slug: slugSchema }), body);
    const src = await this.prisma.merchant.findUnique({ where: { id }, include: { program: true } });
    if (!src?.program) throw new AppError(404, 'COMMERCE_INCONNU', 'Commerce introuvable.');
    const avail = await this.checkSlug(b.slug);
    if (!avail.available) throw new AppError(409, 'SLUG_PRIS', 'Ce slug n’est pas disponible.');
    const m = await this.prisma.$transaction(async (tx) => {
      const n = await tx.merchant.create({ data: {
        slug: b.slug, name: b.name, timezone: src.timezone, offerText: src.offerText, termsText: src.termsText, primaryColor: src.primaryColor, accentColor: src.accentColor,
        category: src.category, country: src.country, cardDesign: src.cardDesign ?? undefined, cardDesignAt: src.cardDesign ? new Date() : null,
        program: { create: { threshold: src.program!.threshold, rewardLabel: src.program!.rewardLabel, eligibilityText: src.program!.eligibilityText } },
      } });
      await this.billing.create(ctx.user.id, n.id, { status: 'PREPARATION' }, tx);
      await this.audit.log({ actorUserId: ctx.user.id, merchantId: n.id, action: 'merchant.duplicated', targetType: 'merchant', targetId: n.id, metadata: { from: id } }, tx);
      return n;
    });
    return { id: m.id, slug: m.slug };
  }

  /** Archivage (reversible) : masque le commerce des listes. Aucune donnee supprimee. Confirmation par le nom exact. */
  @Post('merchants/:id/archive')
  @Access('admin')
  @HttpCode(200)
  async archive(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const b = parse(z.object({ archived: z.boolean(), confirmName: z.string().optional() }), body);
    const m = await this.mustMerchant(id);
    if (b.archived && b.confirmName?.trim() !== m.name) throw new AppError(400, 'CONFIRMATION_REQUISE', 'Saisissez le nom exact du commerce pour confirmer.');
    if (b.archived && m.status === 'ACTIVE') throw new AppError(409, 'COMMERCE_ACTIF', 'Suspendez ou fermez le commerce avant de l’archiver.');
    await this.prisma.merchant.update({ where: { id }, data: { archivedAt: b.archived ? new Date() : null } });
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: id, action: b.archived ? 'merchant.archived' : 'merchant.unarchived' });
    return { archived: b.archived };
  }

  @Get('merchants/:id/notes')
  @Access('admin')
  async notes(@Param('id', ParseUUIDPipe) id: string) {
    const rows = await this.prisma.adminNote.findMany({ where: { merchantId: id }, orderBy: { createdAt: 'desc' }, take: 200 });
    const authors = await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.authorId))] } }, select: { id: true, email: true } });
    const a = new Map(authors.map((x) => [x.id, x.email]));
    return rows.map((r) => ({ id: r.id, body: r.body, createdAt: r.createdAt, author: a.get(r.authorId) ?? '—' }));
  }

  @Post('merchants/:id/notes')
  @Access('admin')
  @HttpCode(201)
  async addNote(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { body: text } = parse(z.object({ body: z.string().trim().min(1).max(4000) }), body);
    await this.mustMerchant(id);
    const n = await this.prisma.adminNote.create({ data: { merchantId: id, authorId: ctx.user.id, body: text } });
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: id, action: 'merchant.note_added', targetType: 'note', targetId: n.id });
    return { id: n.id };
  }

  /** Statistiques d'un commerce vues par le Super Admin (memes definitions que l'espace gerant). */
  @Get('merchants/:id/stats')
  @Access('admin')
  async merchantStats(@Param('id', ParseUUIDPipe) id: string) {
    await this.mustMerchant(id);
    const [cards, clientsActive30, stamps, earned, used, lastOp] = await Promise.all([
      this.prisma.loyaltyCard.count({ where: { merchantId: id } }),
      this.prisma.loyaltyOperation.findMany({ where: { merchantId: id, createdAt: { gte: new Date(Date.now() - 30 * 86400_000) } }, distinct: ['cardId'], select: { cardId: true } }).then((r) => r.length),
      this.netPurchases([id]),
      this.prisma.reward.count({ where: { merchantId: id, status: { not: 'CANCELLED' } } }),
      this.prisma.reward.count({ where: { merchantId: id, status: 'REDEEMED' } }),
      this.prisma.loyaltyOperation.findFirst({ where: { merchantId: id }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
    ]);
    return { cards, clientsActive30, stamps, rewardsEarned: earned, rewardsUsed: used, lastActivityAt: lastOp?.createdAt ?? null };
  }

  private async mustMerchant(id: string) {
    const m = await this.prisma.merchant.findUnique({ where: { id } });
    if (!m) throw new AppError(404, 'COMMERCE_INCONNU', 'Commerce introuvable.');
    return m;
  }

  /** Logo : corps binaire brut (PNG/JPEG/WebP, 512 Ko max, 2048 px max pour PNG). */
  @Post('merchants/:id/logo')
  @Access('admin')
  @HttpCode(200)
  async uploadLogo(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Req() req: { body: unknown; headers: Record<string, string> }) {
    const m = await this.prisma.merchant.findUnique({ where: { id } });
    if (!m) throw new AppError(404, 'COMMERCE_INCONNU', 'Commerce introuvable.');
    const body = req.body;
    if (!Buffer.isBuffer(body) || body.length === 0) throw new AppError(415, 'LOGO_FORMAT', 'Envoyez un fichier PNG, JPEG ou WebP (SVG refusé).');
    if (body.length > 512 * 1024) throw new AppError(413, 'LOGO_TROP_GROS', 'Logo trop volumineux (512 Ko maximum).');
    const kind = sniffImage(body);
    if (!kind || kind.mime !== req.headers['content-type']) throw new AppError(415, 'LOGO_FORMAT', 'Fichier invalide : PNG (≤ 2048 px), JPEG ou WebP uniquement.');
    const version = m.logoVersion + 1;
    await this.prisma.merchant.update({ where: { id }, data: { logoData: new Uint8Array(body), logoMime: kind.mime, logoVersion: version, logoUrl: `/api/v1/public/merchants/${m.slug}/logo?v=${version}` } });
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: id, action: 'merchant.logo_uploaded', metadata: { bytes: body.length, mime: kind.mime } });
    return { logoUrl: `/api/v1/public/merchants/${m.slug}/logo?v=${version}` };
  }

  @Delete('merchants/:id/logo')
  @Access('admin')
  @HttpCode(204)
  async deleteLogo(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.merchant.update({ where: { id }, data: { logoData: null, logoMime: null, logoUrl: null } });
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: id, action: 'merchant.logo_removed' });
  }

  @Post('merchants/:id/status')
  @Access('admin')
  @HttpCode(200)
  async status(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { status } = parse(z.object({ status: z.enum(['PREPARATION', 'ACTIVE', 'SUSPENDED', 'CLOSED']) }), body);
    const m = await this.prisma.merchant.findUnique({ where: { id }, include: { program: true } });
    if (!m) throw new AppError(404, 'COMMERCE_INCONNU', 'Commerce introuvable.');
    if (!TRANSITIONS[m.status].includes(status)) throw new AppError(409, 'TRANSITION_INTERDITE', `Passage ${m.status} → ${status} interdit.`);
    await this.prisma.$transaction(async (tx) => {
      // Verrou du commerce : serialise le changement avec les ecritures en cours (FOR SHARE cote moteur).
      await tx.$queryRaw`SELECT id FROM merchants WHERE id = ${id}::uuid FOR UPDATE`;
      await tx.merchant.update({ where: { id }, data: { status } });
      // L'activation fixe le seuil : le programme est desormais verrouille.
      if (status === 'ACTIVE') await tx.merchant.update({ where: { id }, data: { onboardingStep: null } });
      if (status === 'ACTIVE' && !m.program?.activatedAt) await tx.loyaltyProgram.update({ where: { merchantId: id }, data: { activatedAt: new Date() } });
      if (status === 'ACTIVE') await this.billing.startTrialIfPending(ctx.user.id, id, tx);
      await this.audit.log({ actorUserId: ctx.user.id, merchantId: id, action: 'merchant.status_changed', targetType: 'merchant', targetId: id, metadata: { from: m.status, to: status } }, tx);
      await this.outbox.enqueue(tx,
        { room: Rooms.admin, event: 'merchant.status_changed', payload: { merchantId: id, name: m.name, from: m.status, to: status } },
        { room: Rooms.merchant(id), event: 'merchant.status_changed', payload: { merchantId: id, to: status } });
    });
    this.realtime.kick();
    return { status };
  }

  @Post('merchants/:id/invitations')
  @Access('admin')
  @HttpCode(201)
  async invite(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const b = parse(z.object({ email: z.string().email().max(254), role: z.enum(['STAFF', 'MANAGER']).default('MANAGER') }), body);
    const inv = await this.prisma.invitation.create({ data: { merchantId: id, normalizedEmail: normalizeEmail(b.email), role: b.role, invitedById: ctx.user.id } });
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: id, action: 'invitation.created_by_admin', targetType: 'invitation', targetId: inv.id, metadata: { role: b.role } });
    const mer = await this.prisma.merchant.findUnique({ where: { id }, select: { name: true } });
    const sent = mer ? await this.auth.notifyInvitation(b.email, mer.name, b.role) : null;
    return { id: inv.id, emailSent: !!sent?.sent };
  }

  // =========================================================================================== audit et alertes
  @Get('audit')
  @Access('admin')
  async auditList(@Query() q: Record<string, string | undefined>) {
    const take = Math.min(Math.max(parseInt(q.limit ?? '100', 10) || 100, 1), 500);
    const where: Prisma.AuditLogWhereInput = {
      ...(q.merchantId && /^[0-9a-f-]{36}$/i.test(q.merchantId) ? { merchantId: q.merchantId } : {}),
      ...(q.action ? { action: { startsWith: q.action.slice(0, 60) } } : {}),
      ...(q.alerts === '1' ? { OR: [{ action: { startsWith: 'alert.' } }, { action: { in: ['auth.account_locked', 'auth.admin_denied'] } }] } : {}),
      ...(q.from || q.to ? { createdAt: { ...(q.from ? { gte: new Date(`${q.from}T00:00:00Z`) } : {}), ...(q.to ? { lt: new Date(Date.parse(`${q.to}T00:00:00Z`) + 86400_000) } : {}) } } : {}),
    };
    const rows = await this.prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, take });
    const users = await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.actorUserId).filter(Boolean) as string[])] } }, select: { id: true, email: true } });
    const merchants = await this.prisma.merchant.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.merchantId).filter(Boolean) as string[])] } }, select: { id: true, name: true } });
    const u = new Map(users.map((x) => [x.id, x.email])), m = new Map(merchants.map((x) => [x.id, x.name]));
    return rows.map((r) => ({ ...r, ...describeAudit(r), actor: r.actorUserId ? u.get(r.actorUserId) ?? null : null, merchant: r.merchantId ? m.get(r.merchantId) ?? null : null }));
  }

  @Get('audit.csv')
  @Access('admin')
  async auditCsv(@CurrentCtx() ctx: Ctx, @Query() q: Record<string, string | undefined>, @Res() res: Response) {
    const rows = await this.auditList({ ...q, limit: '500' });
    const lines = [['date', 'action', 'acteur', 'commerce', 'cible', 'details'].map(csvCell).join(',')];
    for (const r of rows) lines.push([r.createdAt.toISOString(), r.action, r.actor, r.merchant, r.targetType, r.metadata ? JSON.stringify(r.metadata) : ''].map(csvCell).join(','));
    await this.audit.log({ actorUserId: ctx.user.id, action: 'export.audit', metadata: { rows: rows.length } });
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="audit.csv"', 'Cache-Control': 'no-store' }).send('﻿' + lines.join('\r\n') + '\r\n');
  }

  // =========================================================================================== parametres techniques
  /** Etat de l'envoi d'e-mails (aucun secret renvoye : les identifiants SMTP restent dans l'environnement du serveur). */
  @Get('settings/mail')
  @Access('admin')
  async mailStatus() {
    return { ...this.mail.status(), reachable: await this.mail.verify(), sentToday: await this.mail.sentToday() };
  }

  @Post('settings/mail/test')
  @Access('admin')
  @HttpCode(200)
  async mailTest(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    const { to } = parse(z.object({ to: z.string().email().max(254) }), body);
    const r = await this.mail.deliver(to, { subject: 'Test d’envoi Carte & Cadeaux', eyebrow: 'Paramètres techniques', title: 'L’envoi d’e-mails fonctionne', paragraphs: ['Ce message confirme que la configuration SMTP de la plateforme est opérationnelle.'] });
    await this.audit.log({ actorUserId: ctx.user.id, action: 'settings.mail_test', metadata: { sent: r.sent } });
    return r;
  }

  /** Parametres de plateforme modifiables (documents juridiques, coordonnees, essai). Cles autorisees uniquement. */
  static SETTING_KEYS = ['legal.cgu', 'legal.privacy', 'legal.mentions', 'contact.email', 'contact.phone', 'contact.whatsapp', 'contact.address', 'trial.days', 'billing.graceDays', 'marketing.maxPerWeek', 'print.notifyEmail', 'print.products', 'mail.testRecipients', 'reminders.trialDays', 'reminders.paidDays', 'legal.controller', 'legal.hosting', 'legal.retention', 'legal.processors'] as const;

  @Get('settings')
  @Access('admin')
  async settings() {
    const rows = await this.prisma.platformSetting.findMany({ where: { key: { in: [...AdminController.SETTING_KEYS] } } });
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  }

  @Put('settings')
  @Access('admin')
  async putSettings(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    const b = parse(z.partialRecord(z.enum(AdminController.SETTING_KEYS), z.union([z.string().max(60000), z.number(), z.boolean()])), body);
    for (const [key, value] of Object.entries(b)) {
      await this.prisma.platformSetting.upsert({ where: { key }, update: { value: value as Prisma.InputJsonValue, updatedBy: ctx.user.id }, create: { key, value: value as Prisma.InputJsonValue, updatedBy: ctx.user.id } });
    }
    await this.audit.log({ actorUserId: ctx.user.id, action: 'settings.updated', metadata: { keys: Object.keys(b) } });
    return { ok: true };
  }

  // =========================================================================================== demandes entrantes
  @Get('contact-messages')
  @Access('admin')
  contactMessages(@Query('status') status?: string) {
    return this.prisma.contactMessage.findMany({ where: status ? { status } : {}, orderBy: { createdAt: 'desc' }, take: 200 });
  }

  @Post('contact-messages/:id/handled')
  @Access('admin')
  @HttpCode(200)
  async contactHandled(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.contactMessage.update({ where: { id }, data: { status: 'HANDLED' } });
    return { ok: true };
  }

  @Get('data-requests')
  @Access('admin')
  async dataRequests() {
    const rows = await this.prisma.dataRequest.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
    const users = await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.userId) } }, select: { id: true, email: true } });
    const u = new Map(users.map((x) => [x.id, x.email]));
    return rows.map((r) => ({ ...r, email: u.get(r.userId) ?? '—' }));
  }

  /**
   * Traitement d'une demande de suppression : PSEUDONYMISATION du compte (e-mail, nom, telephone effaces, connexion
   * impossible) — les cartes et operations restent dans le journal comptable immuable, sans donnee personnelle.
   */
  @Post('data-requests/:id/process')
  @Access('admin')
  @HttpCode(200)
  async processDataRequest(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const b = parse(z.object({ decision: z.enum(['DONE', 'REJECTED']), note: z.string().trim().max(1000).optional() }), body);
    const r = await this.prisma.dataRequest.findUnique({ where: { id } });
    if (!r || r.status !== 'PENDING') throw new AppError(404, 'DEMANDE_INCONNUE', 'Demande introuvable ou déjà traitée.');
    await this.prisma.$transaction(async (tx) => {
      if (b.decision === 'DONE' && r.kind === 'DELETION') {
        const anon = `supprime-${r.userId.slice(0, 8)}@anonyme.invalid`;
        await tx.user.update({ where: { id: r.userId }, data: { email: anon, normalizedEmail: `${r.userId}@anonyme.invalid`, firstName: null, lastName: null, phone: null, passwordHash: null, status: 'CLOSED' } });
        await tx.session.updateMany({ where: { userId: r.userId, revokedAt: null }, data: { revokedAt: new Date() } });
        await tx.loyaltyCard.updateMany({ where: { userId: r.userId }, data: { marketingConsent: false, consentUpdatedAt: new Date() } });
        await tx.inAppMessage.deleteMany({ where: { userId: r.userId } });
      }
      await tx.dataRequest.update({ where: { id }, data: { status: b.decision, processedAt: new Date(), processedBy: ctx.user.id, note: b.note ?? null } });
      await this.audit.log({ actorUserId: ctx.user.id, action: `privacy.request_${b.decision.toLowerCase()}`, targetType: 'data_request', targetId: id, metadata: { kind: r.kind } }, tx);
    });
    return { ok: true };
  }

  // =========================================================================================== QR et affiche historique
  private async publicUrl(id: string) {
    const m = await this.prisma.merchant.findUnique({ where: { id } });
    if (!m) throw new AppError(404, 'COMMERCE_INCONNU', 'Commerce introuvable.');
    return { m, url: `${this.cfg.publicBaseUrl}/c/${m.slug}` };
  }

  @Get('merchants/:id/qr.svg')
  @Access('admin')
  async qrSvg(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const { m, url } = await this.publicUrl(id);
    const svg = await QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'M', margin: 4 });
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: id, action: 'qr.downloaded', metadata: { format: 'svg' } });
    res.set({ 'Content-Type': 'image/svg+xml', 'Content-Disposition': `attachment; filename="qr-${m.slug}.svg"` }).send(svg);
  }

  @Get('merchants/:id/qr.png')
  @Access('admin')
  async qrPng(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const { m, url } = await this.publicUrl(id);
    const png = await QRCode.toBuffer(url, { type: 'png', errorCorrectionLevel: 'M', margin: 4, width: 1200 });
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: id, action: 'qr.downloaded', metadata: { format: 'png' } });
    res.set({ 'Content-Type': 'image/png', 'Content-Disposition': `attachment; filename="qr-${m.slug}.png"` }).send(png);
  }

  /** Affiche A5 historique (conservee pour compatibilite) : ?title=&subtitle= (textes echappes). */
  @Get('merchants/:id/poster.svg')
  @Access('admin')
  async poster(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Query('title') title: string | undefined, @Query('subtitle') subtitle: string | undefined, @Res() res: Response) {
    const { m, url } = await this.publicUrl(id);
    const qr = await QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'M', margin: 4 });
    const qrData = Buffer.from(qr).toString('base64');
    const t = xml((title ?? m.name).slice(0, 40));
    const s = xml((subtitle ?? m.offerText).slice(0, 90));
    const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="148mm" height="210mm" viewBox="0 0 1480 2100">
  <rect width="1480" height="2100" fill="${m.primaryColor}"/>
  <rect x="60" y="60" width="1360" height="1980" fill="none" stroke="${m.accentColor}" stroke-width="6"/>
  <text x="740" y="420" text-anchor="middle" font-family="Georgia, serif" font-size="150" fill="#F7F1E3">${t}</text>
  <text x="740" y="560" text-anchor="middle" font-family="Georgia, serif" font-size="56" fill="${m.accentColor}">Carte de fidélité</text>
  <rect x="290" y="700" width="900" height="900" rx="24" fill="#FFFFFF"/>
  <image x="320" y="730" width="840" height="840" href="data:image/svg+xml;base64,${qrData}"/>
  <text x="740" y="1740" text-anchor="middle" font-family="Georgia, serif" font-size="64" fill="#F7F1E3">Scannez pour créer ma carte</text>
  <text x="740" y="1850" text-anchor="middle" font-family="Georgia, serif" font-size="46" fill="${m.accentColor}">${s}</text>
</svg>`;
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: id, action: 'poster.downloaded' });
    res.set({ 'Content-Type': 'image/svg+xml', 'Content-Disposition': `attachment; filename="affiche-a5-${m.slug}.svg"` }).send(svg);
  }
}
