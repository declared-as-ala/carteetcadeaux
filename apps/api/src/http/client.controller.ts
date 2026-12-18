import { Body, Controller, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Res } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Response } from 'express';
import { AppError, E } from '../common/errors';
import { generateBackupCode, randomToken } from '../common/crypto';
import { parse, z } from '../common/zod';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma.service';
import { Access, CurrentCtx, Ctx } from '../auth/auth.guard';
import { effectiveDesign } from '../design/design';

@Controller('v1')
export class ClientController {
  constructor(@Inject(PrismaService) private prisma: PrismaService, @Inject(AuditService) private audit: AuditService) {}

  /** Retrouve un commerce par son slug actuel OU par un ancien slug (les QR deja imprimes restent valides). */
  private async bySlug(raw: string) {
    const slug = raw.toLowerCase();
    const m = await this.prisma.merchant.findUnique({ where: { slug }, include: { program: true } });
    if (m) return { m, movedFrom: null as string | null };
    const alias = await this.prisma.merchantSlugAlias.findUnique({ where: { slug }, include: { merchant: { include: { program: true } } } });
    return alias ? { m: alias.merchant, movedFrom: slug } : { m: null, movedFrom: null };
  }

  /** Page publique d'un commerce : aucune donnee client, aucune carte. */
  @Get('public/merchants/:slug')
  async merchant(@Param('slug') slug: string) {
    const { m, movedFrom } = await this.bySlug(slug);
    if (!m) throw new NotFoundException({ code: 'COMMERCE_INCONNU', message: 'Commerce introuvable.' });
    return {
      slug: m.slug, movedFrom, name: m.name, logoUrl: m.logoUrl, primaryColor: m.primaryColor, accentColor: m.accentColor,
      offerText: m.offerText, termsText: m.termsText, status: m.status, joinOpen: m.status === 'ACTIVE' && !m.archivedAt,
      rewardLabel: m.program?.rewardLabel, threshold: m.program?.threshold, eligibilityText: m.program?.eligibilityText,
      design: effectiveDesign(m), category: m.category, city: m.city,
    };
  }

  /** Logo public d'un commerce (image inerte : nosniff + CSP sandbox). Accepte aussi un ancien slug. */
  @Get('public/merchants/:slug/logo')
  async logo(@Param('slug') slug: string, @Res() res: Response) {
    const { m } = await this.bySlug(slug);
    if (!m?.logoData || !m.logoMime) throw new NotFoundException({ code: 'LOGO_INCONNU', message: 'Pas de logo.' });
    res.set({ 'Content-Type': m.logoMime, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Cache-Control': 'public, max-age=86400', 'Cross-Origin-Resource-Policy': 'same-site' }).send(Buffer.from(m.logoData));
  }

  /**
   * Rejoindre un commerce : cree la carte (0 tampon) ou renvoie la carte existante (jamais de doublon). Un client deja
   * connecte ajoute ainsi une carte d'un nouveau commerce sans recreer de compte. Le consentement marketing est
   * facultatif, explicite et propre a CE commerce.
   */
  @Post('me/cards/join')
  @Access('client')
  @HttpCode(200)
  async join(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    const { slug, marketingConsent } = parse(z.object({ slug: z.string().min(1).max(64), marketingConsent: z.boolean().optional() }), body);
    const { m } = await this.bySlug(slug);
    if (!m || !m.program) throw new NotFoundException({ code: 'COMMERCE_INCONNU', message: 'Commerce introuvable.' });
    const existing = await this.prisma.loyaltyCard.findUnique({ where: { userId_merchantId: { userId: ctx.user.id, merchantId: m.id } } });
    if (existing) return { cardId: existing.id, created: false };
    if (m.status !== 'ACTIVE' || m.archivedAt) {
      throw new AppError(403, 'INSCRIPTIONS_FERMEES', 'Les inscriptions ne sont pas ouvertes pour ce commerce.', { merchantStatus: m.status });
    }
    for (let i = 0; i < 5; i++) {
      try {
        const c = await this.prisma.$transaction(async (tx) => {
          const c = await tx.loyaltyCard.create({ data: {
            userId: ctx.user.id, merchantId: m.id, programId: m.program!.id, qrToken: randomToken(24), backupCode: generateBackupCode(10),
            marketingConsent: !!marketingConsent, consentUpdatedAt: marketingConsent !== undefined ? new Date() : null } });
          if (marketingConsent !== undefined) await tx.consentEvent.create({ data: { cardId: c.id, granted: !!marketingConsent, source: 'SIGNUP' } });
          return c;
        });
        await this.audit.log({ actorUserId: ctx.user.id, merchantId: m.id, action: 'card.created', targetType: 'card', targetId: c.id });
        return { cardId: c.id, created: true };
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
          const again = await this.prisma.loyaltyCard.findUnique({ where: { userId_merchantId: { userId: ctx.user.id, merchantId: m.id } } });
          if (again) return { cardId: again.id, created: false }; // course entre deux requetes : meme carte
          continue; // collision de code de secours : on regenere
        }
        throw e;
      }
    }
    throw new AppError(500, 'ERREUR_INTERNE', 'Impossible de créer la carte.');
  }

  private merchantView(m: { slug: string; name: string; logoUrl: string | null; primaryColor: string; accentColor: string; status: string; cardDesign: unknown }) {
    return { slug: m.slug, name: m.name, logoUrl: m.logoUrl, primaryColor: m.primaryColor, accentColor: m.accentColor, status: m.status, design: effectiveDesign(m) };
  }

  @Get('me/cards')
  @Access('client')
  async cards(@CurrentCtx() ctx: Ctx) {
    const cards = await this.prisma.loyaltyCard.findMany({
      where: { userId: ctx.user.id }, include: { merchant: true, program: true, _count: { select: { rewards: { where: { status: 'AVAILABLE' } } } } },
      orderBy: { createdAt: 'asc' },
    });
    return cards.map((c) => ({
      id: c.id, stampCount: c.stampCount, threshold: c.program.threshold, rewardsAvailable: c._count.rewards,
      rewardLabel: c.program.rewardLabel, marketingConsent: c.marketingConsent, merchant: this.merchantView(c.merchant),
    }));
  }

  @Get('me/cards/:id')
  @Access('client')
  async card(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    // Filtre userId : une carte d'un autre client est indistinguable d'une carte inexistante.
    const c = await this.prisma.loyaltyCard.findFirst({ where: { id, userId: ctx.user.id }, include: { merchant: true, program: true } });
    if (!c) throw E.cardUnknown();
    const [rewards, ops] = await Promise.all([
      this.prisma.reward.findMany({ where: { cardId: c.id }, orderBy: { createdAt: 'asc' } }),
      this.prisma.loyaltyOperation.findMany({ where: { cardId: c.id }, orderBy: { seq: 'desc' }, take: 50 }),
    ]);
    return {
      id: c.id, stampCount: c.stampCount, threshold: c.program.threshold, rewardLabel: c.program.rewardLabel,
      qrToken: c.qrToken, backupCode: c.backupCode, marketingConsent: c.marketingConsent,
      rewardsAvailable: rewards.filter((r) => r.status === 'AVAILABLE').length,
      rewards: rewards.map((r) => ({ id: r.id, status: r.status, createdAt: r.createdAt, redeemedAt: r.redeemedAt })),
      merchant: { ...this.merchantView(c.merchant), timezone: c.merchant.timezone, termsText: c.merchant.termsText },
      // Historique utile au client : pas d'identite du salarie.
      history: ops.map((o) => ({ id: o.id, type: o.type, at: o.createdAt, stampsAfter: o.stampsAfter, rewardsAvailableAfter: o.rewardsAvailAfter })),
    };
  }

  /** Consentement aux communications commerciales d'UN commerce (historise). */
  @Patch('me/cards/:id/consent')
  @Access('client')
  async consent(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { granted } = parse(z.object({ granted: z.boolean() }), body);
    const c = await this.prisma.loyaltyCard.findFirst({ where: { id, userId: ctx.user.id } });
    if (!c) throw E.cardUnknown();
    await this.prisma.$transaction([
      this.prisma.loyaltyCard.update({ where: { id }, data: { marketingConsent: granted, consentUpdatedAt: new Date() } }),
      this.prisma.consentEvent.create({ data: { cardId: id, granted, source: 'CLIENT_SETTINGS' } }),
    ]);
    return { granted };
  }

  // ------------------------------------------------------------------------ boite de reception (service et marketing separes)
  @Get('me/inbox')
  @Access('client')
  async inbox(@CurrentCtx() ctx: Ctx) {
    const rows = await this.prisma.inAppMessage.findMany({ where: { userId: ctx.user.id }, orderBy: { createdAt: 'desc' }, take: 100 });
    const merchants = await this.prisma.merchant.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.merchantId).filter(Boolean) as string[])] } }, select: { id: true, name: true, logoUrl: true, primaryColor: true } });
    const mm = new Map(merchants.map((m) => [m.id, m]));
    return { unread: rows.filter((r) => !r.readAt).length, items: rows.map((r) => ({ id: r.id, kind: r.kind, title: r.title, body: r.body, createdAt: r.createdAt, readAt: r.readAt, merchant: r.merchantId ? mm.get(r.merchantId) ?? null : null })) };
  }

  @Post('me/inbox/read')
  @Access('client')
  @HttpCode(200)
  async read(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    const { ids } = parse(z.object({ ids: z.array(z.string().uuid()).max(200).optional() }), body ?? {});
    const r = await this.prisma.inAppMessage.updateMany({ where: { userId: ctx.user.id, readAt: null, ...(ids ? { id: { in: ids } } : {}) }, data: { readAt: new Date() } });
    return { updated: r.count };
  }

  // ------------------------------------------------------------------------ donnees personnelles
  /** Export immediat des donnees personnelles du client (portabilite) au format JSON. */
  @Get('me/export')
  @Access('client')
  async export(@CurrentCtx() ctx: Ctx, @Res() res: Response) {
    const u = ctx.user;
    const cards = await this.prisma.loyaltyCard.findMany({ where: { userId: u.id }, include: { merchant: { select: { name: true } }, program: { select: { threshold: true, rewardLabel: true } }, rewards: true, operations: { orderBy: { seq: 'asc' } }, consents: { orderBy: { createdAt: 'asc' } } } });
    const inbox = await this.prisma.inAppMessage.findMany({ where: { userId: u.id }, orderBy: { createdAt: 'asc' } });
    const data = {
      exportedAt: new Date().toISOString(),
      account: { email: u.email, firstName: u.firstName, lastName: u.lastName, phone: u.phone, createdAt: u.createdAt, locale: u.locale },
      cards: cards.map((c) => ({
        merchant: c.merchant.name, createdAt: c.createdAt, stamps: c.stampCount, threshold: c.program.threshold, reward: c.program.rewardLabel, marketingConsent: c.marketingConsent,
        consentHistory: c.consents.map((e) => ({ granted: e.granted, source: e.source, at: e.createdAt })),
        rewards: c.rewards.map((r) => ({ status: r.status, createdAt: r.createdAt, redeemedAt: r.redeemedAt })),
        operations: c.operations.map((o) => ({ type: o.type, at: o.createdAt, stampsAfter: o.stampsAfter })),
      })),
      messages: inbox.map((m) => ({ kind: m.kind, title: m.title, body: m.body, at: m.createdAt })),
    };
    await this.audit.log({ actorUserId: u.id, action: 'privacy.export', targetType: 'user', targetId: u.id });
    res.set({ 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="mes-donnees-carte-et-cadeaux.json"', 'Cache-Control': 'no-store' }).send(JSON.stringify(data, null, 2));
  }

  /** Demande d'acces / de suppression : enregistree et traitee par le Super Admin (verification d'identite). */
  @Post('me/data-requests')
  @Access('client')
  @HttpCode(202)
  async dataRequest(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    const { kind } = parse(z.object({ kind: z.enum(['ACCESS', 'CLOSURE', 'DELETION']) }), body);
    const k = kind === 'ACCESS' ? 'ACCESS' : 'DELETION';
    const pending = await this.prisma.dataRequest.findFirst({ where: { userId: ctx.user.id, kind: k, status: 'PENDING' } });
    if (!pending) await this.prisma.dataRequest.create({ data: { userId: ctx.user.id, kind: k } });
    await this.audit.log({ actorUserId: ctx.user.id, action: `privacy.request.${kind.toLowerCase()}`, targetType: 'user', targetId: ctx.user.id });
    return { ok: true, message: 'Votre demande est enregistrée. Une vérification vous sera demandée avant traitement.' };
  }
}
