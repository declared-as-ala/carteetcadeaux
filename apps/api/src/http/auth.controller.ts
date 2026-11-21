import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import { Request, Response } from 'express';
import { AppConfig } from '../config';
import { E } from '../common/errors';
import { parse, z } from '../common/zod';
import { PrismaService } from '../prisma.service';
import { Access, COOKIE_NAME, CurrentCtx, Ctx } from '../auth/auth.guard';
import { AuthService } from '../auth/auth.service';

const clientIp = (req: Request) => req.ip || req.socket.remoteAddress || 'unknown';

@Controller('v1')
export class AuthController {
  constructor(
    @Inject(AuthService) private auth: AuthService,
    @Inject(PrismaService) private prisma: PrismaService,
    @Inject('CONFIG') private cfg: AppConfig,
  ) {}

  @Post('auth/otp/request')
  @HttpCode(202)
  async request(@Body() body: unknown, @Req() req: Request) {
    const { email } = parse(z.object({ email: z.string().email().max(254) }), body);
    await this.auth.requestOtp(email, clientIp(req));
    // Reponse neutre, identique que le compte existe ou non.
    return { ok: true, message: 'Si cette adresse est valide, un code vient d’être envoyé.' };
  }

  @Post('auth/otp/verify')
  @HttpCode(200)
  async verify(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const b = parse(z.object({
      email: z.string().email().max(254), code: z.string().regex(/^\d{6}$/),
      space: z.enum(['client', 'pro', 'admin']).default('client'), firstName: z.string().trim().max(60).optional(),
    }), body);
    const s = await this.auth.verifyOtp(b.email, b.code, b.space, b.firstName, clientIp(req), req.headers['user-agent']);
    res.cookie(COOKIE_NAME, s.token, {
      httpOnly: true, secure: this.cfg.cookieSecure, sameSite: 'lax', path: '/', expires: s.expiresAt,
    });
    return { csrfToken: s.csrfToken, kind: s.kind, mfa: (s as { mfa?: unknown }).mfa };
  }

  @Post('auth/logout')
  @Access('any')
  @HttpCode(204)
  async logout(@CurrentCtx() ctx: Ctx, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(ctx.session.id);
    res.clearCookie(COOKIE_NAME, { path: '/' });
  }

  /** Amorcage de l'interface : identite, espace, jeton CSRF, contexte commerce (derive cote serveur). */
  @Get('me')
  @Access('any')
  async me(@CurrentCtx() ctx: Ctx) {
    const base = {
      kind: ctx.session.kind, csrfToken: ctx.session.csrfToken,
      user: { firstName: ctx.user.firstName, email: ctx.user.email },
      mfaVerified: !!ctx.session.mfaVerifiedAt,
    };
    if (ctx.session.kind === 'PRO' && ctx.session.activeMerchantId) {
      const ms = await this.prisma.membership.findMany({
        where: { userId: ctx.user.id, status: 'ACTIVE' }, include: { merchant: { select: { id: true, name: true, slug: true, status: true, primaryColor: true, accentColor: true, timezone: true } } },
      });
      const active = ms.find((m) => m.merchantId === ctx.session.activeMerchantId);
      if (!active) throw E.forbidden('Votre accès professionnel a été révoqué.');
      return { ...base, role: active.role, merchant: active.merchant, merchants: ms.map((m) => ({ id: m.merchantId, name: m.merchant.name, role: m.role })) };
    }
    return base;
  }

  @Post('pro/switch-merchant')
  @Access('pro')
  @HttpCode(200)
  async switchMerchant(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    const { merchantId } = parse(z.object({ merchantId: z.string().uuid() }), body);
    const m = await this.prisma.membership.findUnique({ where: { merchantId_userId: { merchantId, userId: ctx.user.id } } });
    if (!m || m.status !== 'ACTIVE') throw E.forbidden();
    await this.prisma.session.update({ where: { id: ctx.session.id }, data: { activeMerchantId: merchantId } });
    return { ok: true };
  }

  // ---- MFA super admin ----
  @Post('admin/mfa/enroll')
  @Access('admin-pre-mfa')
  @HttpCode(200)
  mfaEnroll(@CurrentCtx() ctx: Ctx) { return this.auth.mfaEnroll(ctx.user.id); }

  @Post('admin/mfa/verify')
  @Access('admin-pre-mfa')
  @HttpCode(200)
  async mfaVerify(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    const { code } = parse(z.object({ code: z.string().regex(/^\d{6}$/) }), body);
    await this.auth.mfaVerify(ctx.user.id, ctx.session.id, code);
    return { ok: true };
  }
}
