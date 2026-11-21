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

  private setCookie(res: Response, s: { token: string; expiresAt: Date }) {
    res.cookie(COOKIE_NAME, s.token, { httpOnly: true, secure: this.cfg.cookieSecure, sameSite: 'lax', path: '/', expires: s.expiresAt });
  }

  @Post('auth/register')
  @HttpCode(201)
  async register(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const b = parse(z.object({ email: z.string().email().max(254), password: z.string().max(128), firstName: z.string().trim().max(60).optional() }), body);
    const s = await this.auth.register(b.email, b.password, b.firstName, clientIp(req), req.headers['user-agent']);
    this.setCookie(res, s);
    return { csrfToken: s.csrfToken, kind: s.kind };
  }

  @Post('auth/login')
  @HttpCode(200)
  async login(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const b = parse(z.object({ email: z.string().email().max(254), password: z.string().min(1).max(128), space: z.enum(['client', 'pro', 'admin']).default('client') }), body);
    const s = await this.auth.login(b.email, b.password, b.space, clientIp(req), req.headers['user-agent']);
    this.setCookie(res, s);
    return { csrfToken: s.csrfToken, kind: s.kind, mustChangePassword: s.mustChangePassword };
  }

  @Post('auth/password/forgot')
  @HttpCode(202)
  async forgot(@Body() body: unknown, @Req() req: Request) {
    const { email } = parse(z.object({ email: z.string().email().max(254) }), body);
    await this.auth.forgotPassword(email, clientIp(req));
    // Reponse neutre, identique que le compte existe ou non.
    return { ok: true, message: 'Si un compte existe pour cette adresse, un lien vient d’être envoyé.' };
  }

  @Post('auth/password/reset')
  @HttpCode(200)
  async reset(@Body() body: unknown, @Req() req: Request) {
    const b = parse(z.object({ token: z.string().min(20).max(200), password: z.string().max(128) }), body);
    await this.auth.consumePasswordLink(b.token, b.password, clientIp(req));
    return { ok: true };
  }

  @Post('auth/password/change')
  @Access('any')
  @HttpCode(200)
  async change(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    const b = parse(z.object({ currentPassword: z.string().max(128), newPassword: z.string().max(128) }), body);
    await this.auth.changePassword(ctx.user.id, ctx.session.id, b.currentPassword, b.newPassword);
    return { ok: true };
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
      mustChangePassword: ctx.user.mustChangePassword,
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

}
