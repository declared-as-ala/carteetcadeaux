import { Body, Controller, Get, Headers, HttpCode, Inject, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { AppError, E } from '../common/errors';
import { AuditService } from '../common/audit.service';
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
    @Inject(AuditService) private audit: AuditService,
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

  /** Service depuis la liste : reserve au gerant et aux salaries explicitement habilites. Camera et code de secours : inchanges. */
  private async assertList(ctx: Ctx) {
    if (ctx.role === 'MANAGER') return;
    const m = await this.prisma.membership.findFirst({ where: { merchantId: ctx.merchantId!, userId: ctx.user.id, status: 'ACTIVE' }, select: { canServeFromList: true } });
    if (!m?.canServeFromList) throw new AppError(403, 'ACCES_LISTE_NON_AUTORISE', 'Vous n’êtes pas habilité à servir un client depuis la liste : utilisez le scanner ou demandez l’habilitation au gérant.');
  }

  /**
   * Recherche d'un client DU commerce par prenom ou fin de reference. Liste volontairement minimale : prenom, reference tronquee, statut.
   * Plusieurs correspondances => jamais de choix automatique (les homonymes sont signales). Aucun QR, code, e-mail ni autre carte.
   */
  @Get('customers')
  @Access('pro')
  async customers(@CurrentCtx() ctx: Ctx, @Query('q') q?: string) {
    await this.assertList(ctx);
    const term = (q ?? '').trim().slice(0, 40);
    if (term.length < 2) return { results: [], ambiguous: false };
    await this.limits.hit(`cust-search:${ctx.user.id}`, 120, 60);
    const hex = /^[0-9a-f]{3,12}$/i.test(term) ? term.toLowerCase() : null;
    const rows = await this.prisma.$queryRaw<{ id: string; first_name: string | null; status: string }[]>`
      SELECT c.id, u.first_name, c.status::text AS status FROM loyalty_cards c JOIN users u ON u.id = c.user_id
      WHERE c.merchant_id = ${ctx.merchantId!}::uuid AND (u.first_name ILIKE ${term.replace(/[%_\\]/g, '\\$&') + '%'}
        OR (${hex}::text IS NOT NULL AND right(c.id::text, length(${hex ?? ''}::text)) = ${hex ?? ''}::text))
      ORDER BY u.first_name NULLS LAST, c.id LIMIT 30`;
    const names = new Map<string, number>();
    for (const r of rows) { const k = (r.first_name ?? '').toLowerCase(); names.set(k, (names.get(k) ?? 0) + 1); }
    return {
      results: rows.map((r) => ({ cardId: r.id, firstName: r.first_name, ref: r.id.slice(-4).toUpperCase(), status: r.status, sameName: (names.get((r.first_name ?? '').toLowerCase()) ?? 0) > 1 })),
      ambiguous: rows.length > 1,
    };
  }

  @Post('cards/:id/purchases')
  @Access('pro')
  @HttpCode(200)
  async purchase(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Headers('idempotency-key') key: string, @Headers('x-source') source?: string, @Headers('x-expected-stamps') expected?: string) {
    const src = source === 'list' ? 'list' : source === 'backup' ? 'backup' : 'camera';
    if (src === 'list') await this.assertList(ctx);
    const exp = expected !== undefined && /^\d{1,3}$/.test(expected) ? Number(expected) : undefined;
    try {
      return await this.engine.addPurchase({ userId: ctx.user.id, merchantId: ctx.merchantId! }, id, idemKey(key), { source: src, expectedStamps: src === 'list' ? exp : undefined });
    } catch (e) {
      if (e instanceof AppError) this.audit.log({ actorUserId: ctx.user.id, merchantId: ctx.merchantId, action: 'purchase.refused', targetType: 'card', targetId: id, metadata: { source: src, code: e.code } }).catch(() => undefined);
      throw e;
    }
  }

  /**
   * Remise d'un cadeau. Depuis la liste, la preuve de presence est exigee : QR personnel OU code de secours de CETTE carte
   * (jamais le simple choix d'une ligne), afin d'eviter une remise au mauvais client.
   */
  @Post('rewards/:id/redeem')
  @Access('pro')
  @HttpCode(200)
  async redeem(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Headers('idempotency-key') key: string, @Headers('x-source') source?: string, @Body() body?: unknown) {
    if (source === 'list') {
      await this.assertList(ctx);
      const b = parse(z.object({ qr: z.string().min(8).max(300).optional(), code: z.string().min(4).max(32).optional() }).refine((v) => !!v.qr !== !!v.code, 'qr ou code'), body ?? {});
      const rw = await this.prisma.reward.findFirst({ where: { id, merchantId: ctx.merchantId! }, include: { card: { select: { qrToken: true, backupCode: true } } } });
      const ok = !!rw && (b.qr ? b.qr.trim().split('/').pop()!.trim() === rw.card.qrToken : normalizeBackupCode(b.code!) === rw.card.backupCode);
      if (!ok) {
        await this.limits.hit(`resolve-fail:u:${ctx.user.id}`, 10, 300);
        throw new AppError(403, 'PREUVE_CARTE_REQUISE', 'Pour remettre un cadeau depuis la liste, présentez le QR personnel ou le code de secours du client.');
      }
    }
    const r = await this.engine.redeemReward({ userId: ctx.user.id, merchantId: ctx.merchantId! }, id, idemKey(key));
    if (!r.replayed) this.audit.log({ actorUserId: ctx.user.id, merchantId: ctx.merchantId, action: 'reward.redeemed', targetType: 'reward', targetId: id, metadata: { source: source === 'list' ? 'list' : 'camera', operationId: r.operationId } }).catch(() => undefined);
    return r;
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
