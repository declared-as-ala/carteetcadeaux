import { Body, Controller, Delete, Get, HttpCode, Inject, Param, ParseUUIDPipe, Post, Put, Query, Req, Res } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Response } from 'express';
import * as QRCode from 'qrcode';
import { AppError } from '../common/errors';
import { parse, z } from '../common/zod';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma.service';
import { Access, CurrentCtx, Ctx } from '../auth/auth.guard';
import { AppConfig } from '../config';
import { FORMATS, Format, contrast, defaultDesign, designSchema, effectiveDesign, renderSupport } from '../design/design';
import { sniffImage } from './admin.controller';
import { POSTER_DEFAULTS, isHex, posterPalette, ratio, renderMerchantPoster, savedPalette } from '../design/ticket';

const formatSchema = z.enum(Object.keys(FORMATS) as [Format, ...Format[]]);

/**
 * Editeur de carte (gerant du commerce, ou Super Admin pour n'importe quel commerce) et supports de communication.
 * Brouillon -> apercu -> publication. Les modifications graphiques ne modifient JAMAIS un solde. Le seuil ne peut
 * etre change que tant que le programme n'est pas active (sinon migration explicite, refusee ici).
 */
@Controller('v1')
export class DesignController {
  constructor(
    @Inject(PrismaService) private prisma: PrismaService,
    @Inject(AuditService) private audit: AuditService,
    @Inject('CONFIG') private cfg: AppConfig,
  ) {}

  // ------------------------------------------------------------------------- logique commune
  private async state(merchantId: string) {
    const m = await this.prisma.merchant.findUnique({ where: { id: merchantId }, include: { program: true } });
    if (!m?.program) throw new AppError(404, 'COMMERCE_INCONNU', 'Commerce introuvable.');
    const published = effectiveDesign(m);
    const draft = m.cardDesignDraft ? designSchema.safeParse(m.cardDesignDraft) : null;
    const assets = await this.prisma.merchantAsset.findMany({ where: { merchantId }, orderBy: { createdAt: 'desc' }, select: { id: true, kind: true, mime: true, size: true, createdAt: true } });
    return {
      merchant: { id: m.id, name: m.name, slug: m.slug, logoUrl: m.logoUrl, offerText: m.offerText, termsText: m.termsText, primaryColor: m.primaryColor, accentColor: m.accentColor },
      program: { threshold: m.program.threshold, rewardLabel: m.program.rewardLabel, locked: !!m.program.activatedAt },
      published, publishedAt: m.cardDesignAt, isCustom: !!m.cardDesign,
      draft: draft?.success ? draft.data : null, defaults: defaultDesign(m), assets,
    };
  }

  private async saveDraft(actor: string, merchantId: string, body: unknown) {
    const d = parse(designSchema, body);
    await this.assertAssets(merchantId, [d.background.assetId, d.stampAssetId]);
    await this.prisma.merchant.update({ where: { id: merchantId }, data: { cardDesignDraft: d as unknown as Prisma.InputJsonValue } });
    await this.audit.log({ actorUserId: actor, merchantId, action: 'design.draft_saved' });
    const warn = contrast(d.colors.text, d.colors.primary) < 4.5 ? 'Contraste faible entre le texte et la couleur principale : la carte risque d’être peu lisible.' : null;
    return { ok: true, warning: warn };
  }

  private async assertAssets(merchantId: string, ids: (string | null | undefined)[]) {
    for (const id of ids.filter(Boolean) as string[]) {
      const a = await this.prisma.merchantAsset.findFirst({ where: { id, merchantId } });
      if (!a) throw new AppError(400, 'FICHIER_INCONNU', 'Image introuvable pour ce commerce.');
    }
  }

  private async publish(actor: string, merchantId: string, threshold?: number) {
    return this.prisma.$transaction(async (tx) => {
      const m = await tx.merchant.findUniqueOrThrow({ where: { id: merchantId }, include: { program: true } });
      const draft = designSchema.safeParse(m.cardDesignDraft);
      if (!draft.success) throw new AppError(409, 'AUCUN_BROUILLON', 'Aucun brouillon à publier.');
      if (threshold !== undefined && threshold !== m.program!.threshold) {
        if (m.program!.activatedAt) throw new AppError(409, 'REGLES_VERROUILLEES', 'Le nombre de tampons d’un programme actif ne peut pas être modifié depuis l’éditeur : une migration explicite (support) est requise pour préserver les droits acquis.');
        await tx.loyaltyProgram.update({ where: { id: m.program!.id }, data: { threshold } });
      }
      await tx.merchant.update({ where: { id: merchantId }, data: { cardDesign: draft.data as unknown as Prisma.InputJsonValue, cardDesignDraft: Prisma.DbNull, cardDesignAt: new Date() } });
      await this.audit.log({ actorUserId: actor, merchantId, action: 'design.published', metadata: { threshold: threshold ?? null } }, tx);
      return { ok: true };
    });
  }

  private async uploadAsset(actor: string, merchantId: string, kind: string, req: { body: unknown; headers: Record<string, string> }) {
    if (!['STAMP_ICON', 'BACKGROUND', 'CAMPAIGN'].includes(kind)) throw new AppError(400, 'DONNEES_INVALIDES', 'Type de fichier inconnu.');
    const body = req.body;
    if (!Buffer.isBuffer(body) || !body.length) throw new AppError(415, 'FICHIER_FORMAT', 'Envoyez une image PNG, JPEG ou WebP (SVG refusé).');
    if (body.length > 512 * 1024) throw new AppError(413, 'FICHIER_TROP_GROS', 'Image trop volumineuse (512 Ko maximum).');
    const k = sniffImage(body);
    if (!k || k.mime !== req.headers['content-type']) throw new AppError(415, 'FICHIER_FORMAT', 'Fichier invalide : PNG (≤ 2048 px), JPEG ou WebP uniquement.');
    const count = await this.prisma.merchantAsset.count({ where: { merchantId } });
    if (count >= 60) throw new AppError(409, 'TROP_DE_FICHIERS', 'Limite de 60 images atteinte : supprimez-en avant d’en ajouter.');
    const a = await this.prisma.merchantAsset.create({ data: { merchantId, kind, mime: k.mime, size: body.length, data: new Uint8Array(body) } });
    await this.audit.log({ actorUserId: actor, merchantId, action: 'asset.uploaded', targetType: 'asset', targetId: a.id, metadata: { kind, bytes: body.length } });
    return { id: a.id, url: `/api/v1/public/assets/${a.id}` };
  }

  private async support(merchantId: string, format: Format, q: { title?: string; subtitle?: string; draft?: string; lang?: string; bg?: string; accent?: string }) {
    const m = await this.prisma.merchant.findUnique({ where: { id: merchantId }, include: { program: true } });
    if (!m?.program) throw new AppError(404, 'COMMERCE_INCONNU', 'Commerce introuvable.');
    // Affiche unique « Ticket fidelite » : couleurs enregistrees du commerce (ou palette d'apercu `bg`/`accent`), jamais celles de la carte client.
    return (await renderMerchantPoster(m, this.cfg.publicBaseUrl, format, { title: q.title?.slice(0, 40), subtitle: q.subtitle?.slice(0, 90), lang: q.lang as 'fr', bg: q.bg, accent: q.accent })).svg;
  }

  /** Palette de l'affiche : enregistree par commerce, avec les references (modele original, couleurs de la carte) et les avertissements de contraste. */
  private async posterState(merchantId: string, bgQ?: string, accentQ?: string) {
    const m = await this.prisma.merchant.findUniqueOrThrow({ where: { id: merchantId } });
    const saved = savedPalette(m.posterColors);
    const d = effectiveDesign(m);
    const bg = isHex(bgQ) ? bgQ : saved?.bg ?? POSTER_DEFAULTS.bg, accent = isHex(accentQ) ? accentQ : saved?.accent ?? POSTER_DEFAULTS.accent;
    const p = posterPalette(bg, accent);
    return { bg: p.bg, accent: p.accent, saved: !!saved, defaults: POSTER_DEFAULTS, card: { bg: d.colors.primary.toUpperCase(), accent: d.colors.secondary.toUpperCase() }, warnings: p.warnings, accentRatio: Math.round(ratio(p.accent, p.bg) * 10) / 10 };
  }

  private sendSvg(res: Response, svg: string, name: string, inline: boolean) {
    res.set({ 'Content-Type': 'image/svg+xml; charset=utf-8', 'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${name}.svg"`, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; img-src data:; style-src 'unsafe-inline'", 'Cache-Control': 'no-store' }).send(svg);
  }

  // ------------------------------------------------------------------------- gerant
  @Get('manager/design') @Access('manager')
  mGet(@CurrentCtx() ctx: Ctx) { return this.state(ctx.merchantId!); }
  @Put('manager/design/draft') @Access('manager')
  mDraft(@CurrentCtx() ctx: Ctx, @Body() b: unknown) { return this.saveDraft(ctx.user.id, ctx.merchantId!, b); }
  @Delete('manager/design/draft') @Access('manager') @HttpCode(204)
  async mCancel(@CurrentCtx() ctx: Ctx) { await this.prisma.merchant.update({ where: { id: ctx.merchantId! }, data: { cardDesignDraft: Prisma.DbNull } }); }
  @Post('manager/design/publish') @Access('manager') @HttpCode(200)
  mPublish(@CurrentCtx() ctx: Ctx, @Body() b: unknown) { const { threshold } = parse(z.object({ threshold: z.number().int().min(1).max(50).optional() }), b ?? {}); return this.publish(ctx.user.id, ctx.merchantId!, threshold); }
  @Post('manager/design/reset') @Access('manager') @HttpCode(200)
  async mReset(@CurrentCtx() ctx: Ctx) {
    const m = await this.prisma.merchant.findUniqueOrThrow({ where: { id: ctx.merchantId! } });
    await this.prisma.merchant.update({ where: { id: m.id }, data: { cardDesignDraft: defaultDesign(m) as unknown as Prisma.InputJsonValue } });
    return { ok: true };
  }
  @Post('manager/assets/:kind') @Access('manager') @HttpCode(201)
  mAsset(@CurrentCtx() ctx: Ctx, @Param('kind') kind: string, @Req() req: { body: unknown; headers: Record<string, string> }) { return this.uploadAsset(ctx.user.id, ctx.merchantId!, kind, req); }
  @Delete('manager/assets/:id') @Access('manager') @HttpCode(204)
  async mDelAsset(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) { await this.deleteAsset(ctx.user.id, ctx.merchantId!, id); }
  @Get('manager/poster-colors') @Access('manager')
  mPoster(@CurrentCtx() ctx: Ctx, @Query() q: Record<string, string>) { return this.posterState(ctx.merchantId!, q.bg, q.accent); }
  @Put('manager/poster-colors') @Access('manager')
  async mPosterSave(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    const hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/);
    const b = parse(z.object({ bg: hex, accent: hex }), body);
    await this.prisma.merchant.update({ where: { id: ctx.merchantId! }, data: { posterColors: { bg: b.bg.toUpperCase(), accent: b.accent.toUpperCase() } } }); // propre a ce commerce ; la carte client ne change pas
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: ctx.merchantId, action: 'poster.colors_saved', metadata: b });
    return this.posterState(ctx.merchantId!);
  }
  @Delete('manager/poster-colors') @Access('manager')
  async mPosterReset(@CurrentCtx() ctx: Ctx) {
    await this.prisma.merchant.update({ where: { id: ctx.merchantId! }, data: { posterColors: Prisma.DbNull } });
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: ctx.merchantId, action: 'poster.colors_reset' });
    return this.posterState(ctx.merchantId!);
  }
  @Get('manager/supports/:format') @Access('manager')
  async mSupport(@CurrentCtx() ctx: Ctx, @Param('format') f: string, @Query() q: Record<string, string>, @Res() res: Response) {
    const format = parse(formatSchema, f);
    const svg = await this.support(ctx.merchantId!, format, q);
    if (q.inline !== '1') await this.audit.log({ actorUserId: ctx.user.id, merchantId: ctx.merchantId, action: 'support.downloaded', metadata: { format } });
    this.sendSvg(res, svg, `${format}-${ctx.merchant!.slug}`, q.inline === '1');
  }

  /** QR d'inscription seul (URL stable du commerce), noir sur blanc, zone de silence de 4 modules. */
  @Get('manager/qr.svg') @Access('manager')
  async mQrSvg(@CurrentCtx() ctx: Ctx, @Res() res: Response) {
    const svg = await QRCode.toString(`${this.cfg.publicBaseUrl}/c/${ctx.merchant!.slug}`, { type: 'svg', errorCorrectionLevel: 'Q', margin: 4 });
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: ctx.merchantId, action: 'qr.downloaded', metadata: { format: 'svg' } });
    res.set({ 'Content-Type': 'image/svg+xml', 'Content-Disposition': `attachment; filename="qr-${ctx.merchant!.slug}.svg"` }).send(svg);
  }
  @Get('manager/qr.png') @Access('manager')
  async mQrPng(@CurrentCtx() ctx: Ctx, @Res() res: Response) {
    const png = await QRCode.toBuffer(`${this.cfg.publicBaseUrl}/c/${ctx.merchant!.slug}`, { type: 'png', errorCorrectionLevel: 'Q', margin: 4, width: 1200 });
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: ctx.merchantId, action: 'qr.downloaded', metadata: { format: 'png' } });
    res.set({ 'Content-Type': 'image/png', 'Content-Disposition': `attachment; filename="qr-${ctx.merchant!.slug}.png"` }).send(png);
  }

  // ------------------------------------------------------------------------- Super Admin
  @Get('admin/merchants/:id/design') @Access('admin')
  aGet(@Param('id', ParseUUIDPipe) id: string) { return this.state(id); }
  @Put('admin/merchants/:id/design/draft') @Access('admin')
  aDraft(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.saveDraft(ctx.user.id, id, b); }
  @Delete('admin/merchants/:id/design/draft') @Access('admin') @HttpCode(204)
  async aCancel(@Param('id', ParseUUIDPipe) id: string) { await this.prisma.merchant.update({ where: { id }, data: { cardDesignDraft: Prisma.DbNull } }); }
  @Post('admin/merchants/:id/design/publish') @Access('admin') @HttpCode(200)
  aPublish(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { const { threshold } = parse(z.object({ threshold: z.number().int().min(1).max(50).optional() }), b ?? {}); return this.publish(ctx.user.id, id, threshold); }
  @Post('admin/merchants/:id/design/reset') @Access('admin') @HttpCode(200)
  async aReset(@Param('id', ParseUUIDPipe) id: string) {
    const m = await this.prisma.merchant.findUniqueOrThrow({ where: { id } });
    await this.prisma.merchant.update({ where: { id }, data: { cardDesignDraft: defaultDesign(m) as unknown as Prisma.InputJsonValue } });
    return { ok: true };
  }
  @Post('admin/merchants/:id/assets/:kind') @Access('admin') @HttpCode(201)
  aAsset(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Param('kind') kind: string, @Req() req: { body: unknown; headers: Record<string, string> }) { return this.uploadAsset(ctx.user.id, id, kind, req); }
  @Get('admin/merchants/:id/supports/:format') @Access('admin')
  async aSupport(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Param('format') f: string, @Query() q: Record<string, string>, @Res() res: Response) {
    const format = parse(formatSchema, f);
    const svg = await this.support(id, format, q);
    if (q.inline !== '1') await this.audit.log({ actorUserId: ctx.user.id, merchantId: id, action: 'support.downloaded', metadata: { format } });
    this.sendSvg(res, svg, `${format}`, q.inline === '1');
  }

  private async deleteAsset(actor: string, merchantId: string, id: string) {
    const m = await this.prisma.merchant.findUniqueOrThrow({ where: { id: merchantId } });
    const used = [m.cardDesign, m.cardDesignDraft].some((d) => { const r = designSchema.safeParse(d); return r.success && (r.data.background.assetId === id || r.data.stampAssetId === id); });
    if (used) throw new AppError(409, 'FICHIER_UTILISE', 'Cette image est utilisée par la carte : retirez-la du design avant de la supprimer.');
    const r = await this.prisma.merchantAsset.deleteMany({ where: { id, merchantId } });
    if (!r.count) throw new AppError(404, 'FICHIER_INCONNU', 'Fichier introuvable.');
    await this.audit.log({ actorUserId: actor, merchantId, action: 'asset.deleted', targetType: 'asset', targetId: id });
  }

  // ------------------------------------------------------------------------- public (images de carte et de campagne)
  @Get('public/assets/:id')
  async asset(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const a = await this.prisma.merchantAsset.findUnique({ where: { id } });
    if (!a) throw new AppError(404, 'FICHIER_INCONNU', 'Fichier introuvable.');
    res.set({ 'Content-Type': a.mime, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Cache-Control': 'public, max-age=31536000, immutable', 'Cross-Origin-Resource-Policy': 'same-site' }).send(Buffer.from(a.data));
  }
}
