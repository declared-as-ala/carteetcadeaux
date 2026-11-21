import { Body, Controller, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppError, E } from '../common/errors';
import { generateBackupCode, randomToken } from '../common/crypto';
import { parse, z } from '../common/zod';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma.service';
import { Access, CurrentCtx, Ctx } from '../auth/auth.guard';

@Controller('v1')
export class ClientController {
  constructor(@Inject(PrismaService) private prisma: PrismaService, @Inject(AuditService) private audit: AuditService) {}

  /** Page publique d'un commerce : aucune donnee client, aucune carte. */
  @Get('public/merchants/:slug')
  async merchant(@Param('slug') slug: string) {
    const m = await this.prisma.merchant.findUnique({ where: { slug: slug.toLowerCase() }, include: { program: true } });
    if (!m) throw new NotFoundException({ code: 'COMMERCE_INCONNU', message: 'Commerce introuvable.' });
    return {
      slug: m.slug, name: m.name, logoUrl: m.logoUrl, primaryColor: m.primaryColor, accentColor: m.accentColor,
      offerText: m.offerText, termsText: m.termsText, status: m.status, joinOpen: m.status === 'ACTIVE',
      rewardLabel: m.program?.rewardLabel, threshold: m.program?.threshold, eligibilityText: m.program?.eligibilityText,
    };
  }

  /** Logo public d'un commerce (image inerte : nosniff + CSP sandbox). */
  @Get('public/merchants/:slug/logo')
  async logo(@Param('slug') slug: string, @Res() res: import('express').Response) {
    const m = await this.prisma.merchant.findUnique({ where: { slug: slug.toLowerCase() }, select: { logoData: true, logoMime: true } });
    if (!m?.logoData || !m.logoMime) throw new NotFoundException({ code: 'LOGO_INCONNU', message: 'Pas de logo.' });
    res.set({ 'Content-Type': m.logoMime, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Cache-Control': 'public, max-age=86400', 'Cross-Origin-Resource-Policy': 'same-site' }).send(Buffer.from(m.logoData));
  }

  /** Rejoindre un commerce : cree la carte (0 tampon) ou renvoie la carte existante (jamais de doublon). */
  @Post('me/cards/join')
  @Access('client')
  @HttpCode(200)
  async join(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    const { slug } = parse(z.object({ slug: z.string().min(1).max(64) }), body);
    const m = await this.prisma.merchant.findUnique({ where: { slug: slug.toLowerCase() }, include: { program: true } });
    if (!m || !m.program) throw new NotFoundException({ code: 'COMMERCE_INCONNU', message: 'Commerce introuvable.' });
    const existing = await this.prisma.loyaltyCard.findUnique({ where: { userId_merchantId: { userId: ctx.user.id, merchantId: m.id } } });
    if (existing) return { cardId: existing.id, created: false };
    if (m.status !== 'ACTIVE') {
      throw new AppError(403, 'INSCRIPTIONS_FERMEES', 'Les inscriptions ne sont pas ouvertes pour ce commerce.', { merchantStatus: m.status });
    }
    for (let i = 0; i < 5; i++) {
      try {
        const c = await this.prisma.loyaltyCard.create({ data: {
          userId: ctx.user.id, merchantId: m.id, programId: m.program.id, qrToken: randomToken(24), backupCode: generateBackupCode(10) } });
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

  @Get('me/cards')
  @Access('client')
  async cards(@CurrentCtx() ctx: Ctx) {
    const cards = await this.prisma.loyaltyCard.findMany({
      where: { userId: ctx.user.id }, include: { merchant: true, program: true, _count: { select: { rewards: { where: { status: 'AVAILABLE' } } } } },
      orderBy: { createdAt: 'asc' },
    });
    return cards.map((c) => ({
      id: c.id, stampCount: c.stampCount, threshold: c.program.threshold, rewardsAvailable: c._count.rewards,
      rewardLabel: c.program.rewardLabel,
      merchant: { slug: c.merchant.slug, name: c.merchant.name, logoUrl: c.merchant.logoUrl, primaryColor: c.merchant.primaryColor, accentColor: c.merchant.accentColor, status: c.merchant.status },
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
      qrToken: c.qrToken, backupCode: c.backupCode,
      rewardsAvailable: rewards.filter((r) => r.status === 'AVAILABLE').length,
      rewards: rewards.map((r) => ({ id: r.id, status: r.status, createdAt: r.createdAt, redeemedAt: r.redeemedAt })),
      merchant: { slug: c.merchant.slug, name: c.merchant.name, logoUrl: c.merchant.logoUrl, primaryColor: c.merchant.primaryColor, accentColor: c.merchant.accentColor, timezone: c.merchant.timezone, status: c.merchant.status, termsText: c.merchant.termsText },
      // Historique utile au client : pas d'identite du salarie.
      history: ops.map((o) => ({ id: o.id, type: o.type, at: o.createdAt, stampsAfter: o.stampsAfter, rewardsAvailableAfter: o.rewardsAvailAfter })),
    };
  }

  /** Demande d'acces / fermeture de compte : tracee, traitee par une procedure verifiee (docs/SECURITY.md). */
  @Post('me/data-requests')
  @Access('client')
  @HttpCode(202)
  async dataRequest(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    const { kind } = parse(z.object({ kind: z.enum(['ACCESS', 'CLOSURE']) }), body);
    await this.audit.log({ actorUserId: ctx.user.id, action: `privacy.request.${kind.toLowerCase()}`, targetType: 'user', targetId: ctx.user.id });
    return { ok: true, message: 'Votre demande est enregistrée. Une vérification vous sera demandée avant traitement.' };
  }
}
