import { Body, Controller, Get, Headers, HttpCode, Inject, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { E } from '../common/errors';
import { normalizeBackupCode } from '../common/crypto';
import { parse, z } from '../common/zod';
import { RateLimitService } from '../common/rate-limit.service';
import { PrismaService } from '../prisma.service';
import { Access, CurrentCtx, Ctx } from '../auth/auth.guard';
import { EngineService } from '../loyalty/engine.service';

export function idemKey(h: string | undefined): string {
  if (!h || h.length < 8 || h.length > 128 || !/^[A-Za-z0-9_\-:.]+$/.test(h)) throw E.idemRequired();
  return h;
}

@Controller('v1/pro')
export class ProController {
  constructor(
    @Inject(PrismaService) private prisma: PrismaService,
    @Inject(EngineService) private engine: EngineService,
    @Inject(RateLimitService) private limits: RateLimitService,
  ) {}

  /** Vue limitee d'une carte DU commerce de la session (jamais d'e-mail). */
  private async cardView(merchantId: string, where: { id?: string; qrToken?: string; backupCode?: string }) {
    const c = await this.prisma.loyaltyCard.findFirst({ where: { merchantId, ...where }, include: { user: { select: { firstName: true } }, program: true } });
    if (!c) return null;
    const [rewards, ops] = await Promise.all([
      this.prisma.reward.findMany({ where: { cardId: c.id, status: 'AVAILABLE' }, orderBy: { createdAt: 'asc' }, select: { id: true, createdAt: true } }),
      this.prisma.loyaltyOperation.findMany({ where: { cardId: c.id }, orderBy: { seq: 'desc' }, take: 5, include: { } }),
    ]);
    return {
      cardId: c.id,
      // Repere client limite : prenom ou fin d'identifiant de carte.
      clientLabel: c.user.firstName ?? `Carte …${c.id.slice(-4)}`,
      stampCount: c.stampCount, threshold: c.program.threshold, rewardLabel: c.program.rewardLabel,
      rewardsAvailable: rewards.length, rewards,
      recent: ops.map((o) => ({ id: o.id, type: o.type, at: o.createdAt, stampsAfter: o.stampsAfter })),
    };
  }

  /** Resolution d'un QR personnel ou d'un code de secours dans CE commerce uniquement. Aucune ecriture. */
  @Post('cards/resolve')
  @Access('pro')
  @HttpCode(200)
  async resolve(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    const b = parse(z.object({ qr: z.string().min(8).max(300).optional(), code: z.string().min(4).max(32).optional() }).refine((v) => !!v.qr !== !!v.code, 'qr ou code'), body);
    const failUser = `resolve-fail:u:${ctx.user.id}`;
    const failMerchant = `resolve-fail:m:${ctx.merchantId}`;
    // Anti-bruteforce du code de secours : echecs limites par salarie ET par commerce.
    if ((await this.limits.count(failUser, 300)) >= 10 || (await this.limits.count(failMerchant, 300)) >= 60) throw E.rateLimited(300);

    if (b.qr) {
      const token = b.qr.trim().split('/').pop()!.trim();
      const found = await this.prisma.loyaltyCard.findUnique({ where: { qrToken: token }, select: { id: true, merchantId: true } });
      if (!found) { await this.limits.record(failUser); await this.limits.record(failMerchant); throw E.cardUnknown(); }
      if (found.merchantId !== ctx.merchantId) { await this.limits.record(failUser); throw E.otherMerchant(); }
      return this.cardView(ctx.merchantId!, { id: found.id });
    }
    const view = await this.cardView(ctx.merchantId!, { backupCode: normalizeBackupCode(b.code!) });
    if (!view) { await this.limits.record(failUser); await this.limits.record(failMerchant); throw E.cardUnknown(); }
    return view;
  }

  @Get('cards/:id')
  @Access('pro')
  async card(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    const v = await this.cardView(ctx.merchantId!, { id });
    if (!v) throw E.cardUnknown();
    return v;
  }

  @Post('cards/:id/purchases')
  @Access('pro')
  @HttpCode(200)
  purchase(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Headers('idempotency-key') key: string) {
    return this.engine.addPurchase({ userId: ctx.user.id, merchantId: ctx.merchantId! }, id, idemKey(key));
  }

  @Post('rewards/:id/redeem')
  @Access('pro')
  @HttpCode(200)
  redeem(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Headers('idempotency-key') key: string) {
    return this.engine.redeemReward({ userId: ctx.user.id, merchantId: ctx.merchantId! }, id, idemKey(key));
  }

  /** Resultat confirme d'une action (meme cle) : a consulter avant toute nouvelle tentative apres un doute reseau. */
  @Get('actions/:key')
  @Access('pro')
  action(@CurrentCtx() ctx: Ctx, @Param('key') key: string) {
    return this.engine.actionStatus(ctx.merchantId!, idemKey(key));
  }

  @Get('history')
  @Access('pro')
  async history(@CurrentCtx() ctx: Ctx, @Query('limit') limit?: string) {
    const take = Math.min(Math.max(parseInt(limit ?? '20', 10) || 20, 1), 100);
    const ops = await this.prisma.loyaltyOperation.findMany({ where: { merchantId: ctx.merchantId! }, orderBy: { createdAt: 'desc' }, take });
    const users = await this.prisma.user.findMany({ where: { id: { in: [...new Set(ops.map((o) => o.actorUserId))] } }, select: { id: true, firstName: true } });
    const name = new Map(users.map((u) => [u.id, u.firstName ?? 'Collègue']));
    return ops.map((o) => ({
      id: o.id, type: o.type, at: o.createdAt, cardRef: o.cardId.slice(-4), stampsAfter: o.stampsAfter, actor: name.get(o.actorUserId), reason: o.reason,
    }));
  }
}
