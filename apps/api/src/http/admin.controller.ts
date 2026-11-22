import { Body, Controller, Delete, Get, HttpCode, Inject, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { MerchantStatus } from '@prisma/client';
import { Response } from 'express';
import * as QRCode from 'qrcode';
import { AppConfig } from '../config';
import { AppError } from '../common/errors';
import { normalizeEmail } from '../common/crypto';
import { parse, z } from '../common/zod';
import { AuditService } from '../common/audit.service';
import { MailService } from '../common/mail.service';
import { PrismaService } from '../prisma.service';
import { AuthService } from '../auth/auth.service';
import { OutboxService, Rooms } from '../realtime/outbox.service';
import { RealtimeService } from '../realtime/realtime.service';
import { Access, CurrentCtx, Ctx } from '../auth/auth.guard';

const color = z.string().regex(/^#[0-9A-Fa-f]{6}$/);
const tz = z.string().refine((v) => { try { new Intl.DateTimeFormat('fr-FR', { timeZone: v }); return true; } catch { return false; } }, 'fuseau invalide');
const slug = z.string().regex(/^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$/);

const createSchema = z.object({
  slug, name: z.string().trim().min(2).max(80), primaryColor: color.optional(), accentColor: color.optional(), timezone: tz.default('Europe/Paris'),
  offerText: z.string().trim().min(3).max(300), termsText: z.string().trim().min(3).max(4000),
  rewardLabel: z.string().trim().min(2).max(80), eligibilityText: z.string().trim().min(3).max(300),
  threshold: z.number().int().min(1).max(50).default(10), managerEmail: z.string().email().max(254).optional(),
});
const patchSchema = z.object({
  name: z.string().trim().min(2).max(80), primaryColor: color, accentColor: color, timezone: tz, logoUrl: z.string().url().startsWith('https://').nullable(),
  offerText: z.string().trim().min(3).max(300), termsText: z.string().trim().min(3).max(4000),
  rewardLabel: z.string().trim().min(2).max(80), eligibilityText: z.string().trim().min(3).max(300), threshold: z.number().int().min(1).max(50),
  subscriptionStatus: z.enum(['NONE', 'TRIAL', 'ACTIVE', 'PAST_DUE', 'CANCELLED']),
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
const xml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]!));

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
  ) {}

  @Get('merchants')
  @Access('admin')
  async list() {
    const ms = await this.prisma.merchant.findMany({ orderBy: { createdAt: 'desc' }, include: { program: true, _count: { select: { cards: true } } } });
    return ms.map((m) => ({
      id: m.id, slug: m.slug, name: m.name, status: m.status, subscriptionStatus: m.subscriptionStatus, cards: m._count.cards, isDemo: m.isDemo,
      threshold: m.program?.threshold, rulesVersion: m.program?.rulesVersion,
    }));
  }

  @Get('merchants/:id')
  @Access('admin')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    const m = await this.prisma.merchant.findUnique({ where: { id }, include: { program: true } });
    if (!m) throw new AppError(404, 'COMMERCE_INCONNU', 'Commerce introuvable.');
    const invitations = await this.prisma.invitation.findMany({ where: { merchantId: id }, orderBy: { createdAt: 'desc' } });
    const members = await this.prisma.membership.findMany({ where: { merchantId: id }, include: { user: { select: { email: true } } } });
    return { ...m, publicUrl: `${this.cfg.publicBaseUrl}/c/${m.slug}`,
      invitations: invitations.map((i) => ({ id: i.id, email: i.normalizedEmail, role: i.role, status: i.status })),
      members: members.map((x) => ({ id: x.id, email: x.user.email, role: x.role, status: x.status })) };
  }

  @Post('merchants')
  @Access('admin')
  @HttpCode(201)
  async create(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    const b = parse(createSchema, body);
    const exists = await this.prisma.merchant.findUnique({ where: { slug: b.slug } });
    if (exists) throw new AppError(409, 'SLUG_PRIS', 'Ce slug est déjà utilisé.');
    const m = await this.prisma.$transaction(async (tx) => {
      const merchant = await tx.merchant.create({ data: {
        slug: b.slug, name: b.name, timezone: b.timezone, offerText: b.offerText, termsText: b.termsText,
        ...(b.primaryColor ? { primaryColor: b.primaryColor } : {}), ...(b.accentColor ? { accentColor: b.accentColor } : {}),
        program: { create: { threshold: b.threshold, rewardLabel: b.rewardLabel, eligibilityText: b.eligibilityText } },
      } });
      if (b.managerEmail) await tx.invitation.create({ data: { merchantId: merchant.id, normalizedEmail: normalizeEmail(b.managerEmail), role: 'MANAGER', invitedById: ctx.user.id } });
      await this.audit.log({ actorUserId: ctx.user.id, merchantId: merchant.id, action: 'merchant.created', targetType: 'merchant', targetId: merchant.id }, tx);
      await this.outbox.enqueue(tx, { room: Rooms.admin, event: 'merchant.created', payload: { merchantId: merchant.id, name: merchant.name, slug: merchant.slug } });
      return merchant;
    });
    this.realtime.kick();
    if (b.managerEmail) await this.auth.notifyInvitation(b.managerEmail, m.name, 'MANAGER');
    return { id: m.id, slug: m.slug };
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
    await this.prisma.$transaction(async (tx) => {
      const { threshold, rewardLabel, eligibilityText, ...merchantFields } = b;
      if (Object.keys(merchantFields).length) await tx.merchant.update({ where: { id }, data: merchantFields });
      if (threshold !== undefined || rewardLabel !== undefined || eligibilityText !== undefined) {
        await tx.loyaltyProgram.update({ where: { id: m.program!.id }, data: {
          ...(threshold !== undefined ? { threshold } : {}), ...(rewardLabel !== undefined ? { rewardLabel } : {}), ...(eligibilityText !== undefined ? { eligibilityText } : {}) } });
      }
      await this.audit.log({ actorUserId: ctx.user.id, merchantId: id, action: 'merchant.updated', targetType: 'merchant', targetId: id, metadata: { fields: Object.keys(b) } }, tx);
    });
    return { ok: true };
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
      if (status === 'ACTIVE' && !m.program?.activatedAt) await tx.loyaltyProgram.update({ where: { merchantId: id }, data: { activatedAt: new Date() } });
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
    if (mer) await this.auth.notifyInvitation(b.email, mer.name, b.role);
    return { id: inv.id };
  }

  @Get('audit')
  @Access('admin')
  async auditList(@Query('merchantId') merchantId?: string, @Query('limit') limit?: string) {
    const take = Math.min(Math.max(parseInt(limit ?? '100', 10) || 100, 1), 500);
    return this.prisma.auditLog.findMany({ where: merchantId ? { merchantId } : {}, orderBy: { createdAt: 'desc' }, take });
  }

  // ---------- QR public d'inscription (URL stable du commerce ; jamais un QR de demonstration) ----------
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

  /** Affiche A5 (148 x 210 mm) personnalisable : ?title=&subtitle= (textes echappes). */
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
