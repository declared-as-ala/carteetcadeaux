import { Body, Controller, Get, Headers, HttpCode, Inject, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import { Prisma, PrintStatus } from '@prisma/client';
import { Response } from 'express';
import { randomInt } from 'node:crypto';
import { AppError } from '../common/errors';
import { parse, z } from '../common/zod';
import { AuditService } from '../common/audit.service';
import { MailService } from '../common/mail.service';
import { PrismaService } from '../prisma.service';
import { Access, CurrentCtx, Ctx } from '../auth/auth.guard';
import { AppConfig } from '../config';
import { CustomFormat, Format, effectiveDesign, renderSupport } from '../design/design';
import { currencyForCountry, money } from '../billing/billing.service';
import { TemplatesService } from '../marketing/templates.service';
import { sniffImage } from './admin.controller';
import { idemKey } from './pro.controller';

/**
 * Catalogue d'impression Art Vision (configurable : parametre `print.products` = codes actives, separes par des virgules).
 * AUCUN prix n'est affiche ici : chaque demande donne lieu a un devis (livraison comprise) envoye par Art Vision.
 */
export const PRINT_CATALOG = [
  { code: 'poster', label: 'Affiche', formats: ['A4', 'A5', 'A6'], options: ['Papier mat', 'Papier brillant', 'Plastification'], exclusiveOptions: [['Papier mat', 'Papier brillant']] as string[][], visual: { A4: 'a4', A5: 'a5', A6: 'a6' } },
  { code: 'counter', label: 'Chevalet de comptoir', formats: ['100 × 140 mm', 'A5'], options: ['Recto', 'Recto verso'], exclusiveOptions: [['Recto', 'Recto verso']] as string[][], visual: { default: 'counter' } },
  { code: 'sticker', label: 'Autocollant vitrine', custom: ['rect', 'round'] as readonly string[], formats: ['Rond 15 cm', 'Carré 20 cm'], options: ['Pose intérieure (lecture à travers la vitre)', 'Pose extérieure'], exclusiveOptions: [['Pose intérieure (lecture à travers la vitre)', 'Pose extérieure']] as string[][], visual: { default: 'square' } },
  { code: 'pvc', label: 'Cartes PVC', formats: ['85 × 54 mm'], options: ['Recto', 'Recto verso'], exclusiveOptions: [['Recto', 'Recto verso']] as string[][], visual: { default: 'a6' } },
  { code: 'plexi', label: 'Plaque en plexiglas', formats: ['A5', 'A4'], options: ['Support de comptoir', 'Fixation murale'], exclusiveOptions: [['Support de comptoir', 'Fixation murale']] as string[][], visual: { A4: 'a4', A5: 'a5' } },
  { code: 'nfc', label: 'Support NFC (lien d’inscription)', formats: ['Autocollant NFC', 'Présentoir NFC'], options: [], exclusiveOptions: [] as string[][], visual: { default: 'square' } },
] as const;
type Product = (typeof PRINT_CATALOG)[number];

/** Transitions autorisees. Une commande ferme n'existe qu'apres acceptation du devis ET validation du BAT final. */
const NEXT: Record<PrintStatus, PrintStatus[]> = {
  RECEIVED: ['QUOTED', 'REFUSED', 'CANCELLED'],
  QUOTED: ['QUOTE_ACCEPTED', 'REFUSED', 'CANCELLED', 'QUOTED'],
  QUOTE_ACCEPTED: ['PROOF_PENDING', 'CANCELLED'],
  PROOF_PENDING: ['PROOF_APPROVED', 'PROOF_PENDING', 'CANCELLED'],
  PROOF_APPROVED: ['IN_PRODUCTION', 'PROOF_PENDING', 'CANCELLED'],
  IN_PRODUCTION: ['SHIPPED', 'CANCELLED'],
  SHIPPED: ['DELIVERED'],
  DELIVERED: [], REFUSED: [], CANCELLED: [],
};
const MAX_PROOF = 8 * 1024 * 1024;

@Controller('v1')
export class PrintController {
  constructor(
    @Inject(PrismaService) private prisma: PrismaService,
    @Inject(AuditService) private audit: AuditService,
    @Inject(MailService) private mail: MailService,
    @Inject(TemplatesService) private tpl: TemplatesService,
    @Inject('CONFIG') private cfg: AppConfig,
  ) {}

  private async catalog() {
    const s = await this.prisma.platformSetting.findUnique({ where: { key: 'print.products' } });
    const enabled = typeof s?.value === 'string' && s.value.trim() ? s.value.split(',').map((x) => x.trim()) : PRINT_CATALOG.map((p) => p.code);
    return PRINT_CATALOG.filter((p) => enabled.includes(p.code));
  }
  private async notifyTo() {
    const s = await this.prisma.platformSetting.findUnique({ where: { key: 'print.notifyEmail' } });
    return typeof s?.value === 'string' && s.value.includes('@') ? s.value : null;
  }
  private view(o: Prisma.PrintOrderGetPayload<{ include: { proofs: true; events: true } }>, withData = false) {
    return {
      id: o.id, reference: o.reference, dimensions: o.dimensions, product: o.product, productLabel: PRINT_CATALOG.find((p) => p.code === o.product)?.label ?? o.product, format: o.format,
      quantity: o.quantity, options: o.options, shippingCountry: o.shippingCountry, contact: o.contact, notes: o.notes, status: o.status,
      quote: o.quotedAt ? { amountCents: o.quoteAmountCents, shippingCents: o.quoteShippingCents, currency: o.quoteCurrency, note: o.quoteNote, quotedAt: o.quotedAt, decidedAt: o.quoteDecidedAt } : null,
      trackingRef: o.trackingRef, notifiedAt: o.notifiedAt, createdAt: o.createdAt, updatedAt: o.updatedAt,
      proofs: o.proofs.sort((a, b) => b.version - a.version).map((p) => ({ id: p.id, version: p.version, filename: p.filename, mime: p.mime, size: p.size, note: p.note, decision: p.decision, comment: p.comment, decidedAt: p.decidedAt, createdAt: p.createdAt })),
      events: o.events.sort((a, b) => +b.createdAt - +a.createdAt).map((e) => ({ id: e.id, kind: e.kind, message: e.message, fromSupport: e.fromSupport, createdAt: e.createdAt })),
      ...(withData ? { visualSvg: o.visualSvg } : {}),
    };
  }
  private async event(tx: Prisma.TransactionClient, orderId: string, actor: string | null, kind: string, message?: string | null, fromSupport = false) {
    await tx.printEvent.create({ data: { orderId, actorUserId: actor, kind, message: message ?? null, fromSupport } });
  }
  private async transition(tx: Prisma.TransactionClient, orderId: string, to: PrintStatus) {
    const rows = await tx.$queryRaw<{ status: PrintStatus }[]>`SELECT status::text AS status FROM print_orders WHERE id = ${orderId}::uuid FOR UPDATE`;
    if (!rows.length) throw new AppError(404, 'COMMANDE_INCONNUE', 'Demande introuvable.');
    if (!NEXT[rows[0].status].includes(to)) throw new AppError(409, 'TRANSITION_INTERDITE', `Action impossible à l’état actuel de la demande (${rows[0].status}).`);
    await tx.printOrder.update({ where: { id: orderId }, data: { status: to } });
    return rows[0].status;
  }

  // ======================================================================================== gerant
  @Get('manager/print/catalog') @Access('manager')
  async managerCatalog(@CurrentCtx() ctx: Ctx) {
    const m = await this.prisma.merchant.findUniqueOrThrow({ where: { id: ctx.merchantId! } });
    return { products: await this.catalog(), currency: currencyForCountry(m.country), defaults: { name: m.name, phone: m.phone, email: m.contactEmail ?? ctx.user.email, address: m.address, city: m.city, country: m.country }, signupUrl: `${this.cfg.publicBaseUrl}/c/${m.slug}` };
  }

  /** Apercu du visuel (design publie + QR reel d'inscription) avant la demande. */
  @Get('manager/print/preview') @Access('manager')
  async preview(@CurrentCtx() ctx: Ctx, @Query('product') product: string, @Query('format') format: string | undefined, @Query('shape') shape: string | undefined, @Query('w') w: string | undefined, @Query('h') h: string | undefined, @Query('d') d: string | undefined, @Query('unit') unit: string | undefined, @Res() res: Response) {
    const p = (await this.catalog()).find((x) => x.code === product);
    if (!p) throw new AppError(400, 'PRODUIT_INDISPONIBLE', 'Produit indisponible.');
    const dims = shape ? parse(z.object({ shape: z.enum(['rect', 'round']), width: z.coerce.number().positive().optional(), height: z.coerce.number().positive().optional(), diameter: z.coerce.number().positive().optional(), unit: z.enum(['mm', 'cm']) }), { shape, width: w, height: h, diameter: d, unit }) : undefined;
    const svg = await this.visual(ctx.merchantId!, p, format, dims ? this.customFormat(p, dims).custom : undefined);
    res.set({ 'Content-Type': 'image/svg+xml; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; img-src data:; style-src 'unsafe-inline'", 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' }).send(svg);
  }
  /** Dimensions saisies -> libelle, valeurs conservees (unite d'origine + mm), et format de maquette aux proportions reelles. */
  private customFormat(p: Product, d: { shape: 'rect' | 'round'; width?: number; height?: number; diameter?: number; unit: 'mm' | 'cm' }) {
    if (!('custom' in p)) throw new AppError(400, 'DIMENSIONS_INDISPONIBLES', 'Ce produit n’est pas proposé sur mesure.');
    if (!(p.custom as readonly string[]).includes(d.shape)) throw new AppError(400, 'FORME_INDISPONIBLE', 'Cette forme n’est pas disponible pour ce produit.');
    const k = d.unit === 'cm' ? 10 : 1, mm = (v?: number) => (v === undefined ? undefined : Math.round(v * k * 10) / 10);
    const wMm = d.shape === 'round' ? mm(d.diameter) : mm(d.width), hMm = d.shape === 'round' ? mm(d.diameter) : mm(d.height);
    if (!wMm || !hMm || wMm < 1 || hMm < 1) throw new AppError(400, 'DIMENSIONS_INVALIDES', d.shape === 'round' ? 'Indiquez le diamètre.' : 'Indiquez la largeur et la hauteur.');
    if (wMm > 10000 || hMm > 10000) throw new AppError(400, 'DIMENSIONS_INVALIDES', 'Dimensions trop grandes : contactez Art Vision.');
    const label = d.shape === 'round' ? `Sur mesure · Ø ${d.diameter} ${d.unit}` : `Sur mesure · ${d.width} × ${d.height} ${d.unit}`;
    const dimensions = { shape: d.shape, unit: d.unit, ...(d.shape === 'round' ? { diameter: d.diameter } : { width: d.width, height: d.height }), widthMm: wMm, heightMm: hMm };
    // Apercu : proportions reelles, bornees a 2,5:1 pour que le QR reste entier (l'apercu est alors indicatif).
    const ratio = Math.min(2.5, Math.max(0.4, wMm / hMm));
    const custom: CustomFormat = { w: Math.round(ratio >= 1 ? 1000 * ratio : 1000), h: Math.round(ratio >= 1 ? 1000 : 1000 / ratio), unit: 'mm', mw: wMm, mh: hMm, label: 'Sur mesure' };
    return { custom, dimensions, label, indicative: wMm / hMm > 2.5 || wMm / hMm < 0.4 };
  }

  private async visual(merchantId: string, p: Product, format?: string, custom?: CustomFormat) {
    const m = await this.prisma.merchant.findUniqueOrThrow({ where: { id: merchantId }, include: { program: true } });
    const map = p.visual as Record<string, string>;
    const f = (format && map[format]) || map.default || 'a5';
    return renderSupport(custom ?? (f as Format), {
      url: `${this.cfg.publicBaseUrl}/c/${m.slug}`, name: m.name, offer: m.offerText, reward: m.program!.rewardLabel, threshold: m.program!.threshold, design: effectiveDesign(m),
      logo: m.logoData && m.logoMime ? { mime: m.logoMime, b64: Buffer.from(m.logoData).toString('base64') } : null,
    });
  }

  /** Demande de devis (idempotente : un double clic ne cree jamais deux demandes). Aucun debit, aucune commande ferme. */
  @Post('manager/print/orders') @Access('manager') @HttpCode(201)
  async create(@CurrentCtx() ctx: Ctx, @Body() body: unknown, @Headers('idempotency-key') key: string) {
    const k = idemKey(key);
    const b = parse(z.object({
      product: z.string().max(20), format: z.string().max(40).optional(), quantity: z.number().int().min(1).max(100000), options: z.array(z.string().max(80)).max(6).default([]),
      dimensions: z.object({ shape: z.enum(['rect', 'round']), width: z.number().positive().max(100000).optional(), height: z.number().positive().max(100000).optional(), diameter: z.number().positive().max(100000).optional(), unit: z.enum(['mm', 'cm']) }).optional(),
      shippingCountry: z.enum(['TN', 'FR', 'BE']),
      contact: z.object({ name: z.string().trim().min(2).max(80), phone: z.string().trim().min(6).max(30), email: z.string().email().max(254), address: z.string().trim().min(3).max(200), city: z.string().trim().min(1).max(80), postalCode: z.string().trim().max(12).optional() }),
      notes: z.string().trim().max(1500).optional(),
    }), body);
    const prev = await this.prisma.printOrder.findUnique({ where: { merchantId_idempotencyKey: { merchantId: ctx.merchantId!, idempotencyKey: k } }, include: { proofs: true, events: true } });
    if (prev) return { ...this.view(prev), replayed: true };
    const p = (await this.catalog()).find((x) => x.code === b.product);
    if (!p) throw new AppError(400, 'PRODUIT_INDISPONIBLE', 'Ce produit n’est pas disponible actuellement.');
    // Dimensions personnalisees : seulement pour les produits qui les proposent ; valeurs positives, unite conservee, conversion en mm verifiee.
    let custom: CustomFormat | undefined;
    let dimensions: Record<string, unknown> | undefined;
    if (b.dimensions) {
      const c = this.customFormat(p, b.dimensions);
      custom = c.custom; dimensions = c.dimensions; b.format = c.label;
    } else if (b.format && !(p.formats as readonly string[]).includes(b.format)) throw new AppError(400, 'FORMAT_INDISPONIBLE', 'Format indisponible pour ce produit.');
    if (p.exclusiveOptions.some((group) => b.options.filter((option) => group.includes(option)).length > 1)) {
      throw new AppError(400, 'OPTIONS_INCOMPATIBLES', 'Choisissez une seule option par groupe.');
    }
    if (b.options.some((o) => !(p.options as readonly string[]).includes(o))) throw new AppError(400, 'OPTION_INDISPONIBLE', 'Option indisponible pour ce produit.');
    const visualSvg = await this.visual(ctx.merchantId!, p, b.format, custom);
    const reference = `AV-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${String(randomInt(0, 1e6)).padStart(6, '0')}`;
    let order;
    try {
      order = await this.prisma.$transaction(async (tx) => {
        const o = await tx.printOrder.create({ data: { reference, merchantId: ctx.merchantId!, createdById: ctx.user.id, product: p.code, format: b.format ?? null, quantity: b.quantity, options: b.options, shippingCountry: b.shippingCountry, contact: b.contact, notes: b.notes ?? null, visualSvg, idempotencyKey: k, ...(dimensions ? { dimensions: dimensions as Prisma.InputJsonValue } : {}) } });
        await this.event(tx, o.id, ctx.user.id, 'requested', 'Demande de devis envoyée.');
        await this.audit.log({ actorUserId: ctx.user.id, merchantId: ctx.merchantId, action: 'print.requested', targetType: 'print_order', targetId: o.id, metadata: { product: p.code, quantity: b.quantity } }, tx);
        return o;
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const again = await this.prisma.printOrder.findUnique({ where: { merchantId_idempotencyKey: { merchantId: ctx.merchantId!, idempotencyKey: k } }, include: { proofs: true, events: true } });
        if (again) return { ...this.view(again), replayed: true };
      }
      throw e;
    }
    // Notification d'Art Vision : uniquement les donnees necessaires (aucun fichier de clients).
    const to = await this.notifyTo();
    let notified = false;
    if (to) {
      const r = await this.mail.deliver(to, { subject: `[Impression ${reference}] ${ctx.merchant!.name}`, eyebrow: 'Demande de devis', title: `${p.label} · ${b.format ?? ''} × ${b.quantity}`,
        paragraphs: [`Commerce : ${ctx.merchant!.name}`, `Livraison : ${b.shippingCountry}`, ...(dimensions ? [`Format sur mesure : ${b.format}`] : []), ...(b.notes ? [`Consigne : ${b.notes}`] : [])],
        cta: { label: 'Ouvrir la demande', url: `${this.cfg.publicBaseUrl}/admin/impressions/${order.id}` } });
      notified = r.sent;
      if (notified) await this.prisma.printOrder.update({ where: { id: order.id }, data: { notifiedAt: new Date() } });
    }
    const full = await this.prisma.printOrder.findUniqueOrThrow({ where: { id: order.id }, include: { proofs: true, events: true } });
    return { ...this.view(full), notificationPending: !notified };
  }

  /**
   * Renvoi EXPLICITE de la notification d'une demande restee sans envoi (destinataire absent ou echec), apres correction du reglage.
   * Ne cree aucune demande : la meme demande est notifiee, une seule fois, et marquee comme telle seulement si l'envoi est confirme.
   */
  @Post('admin/print/orders/:id/resend-notification') @Access('admin') @HttpCode(200)
  async resend(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    const o = await this.prisma.printOrder.findUnique({ where: { id }, include: { merchant: { select: { name: true } } } });
    if (!o) throw new AppError(404, 'DEMANDE_INCONNUE', 'Demande introuvable.');
    if (o.notifiedAt) return { sent: true, alreadyNotified: true };
    const to = await this.notifyTo();
    if (!to) throw new AppError(409, 'DESTINATAIRE_MANQUANT', 'Aucun destinataire des demandes de devis n’est renseigné : complétez-le dans les paramètres, puis renvoyez.');
    const label = PRINT_CATALOG.find((x) => x.code === o.product)?.label ?? o.product;
    const r = await this.mail.deliver(to, { subject: `[Impression ${o.reference}] ${o.merchant.name}`, eyebrow: 'Demande de devis', title: `${label} · ${o.format ?? ''} × ${o.quantity}`,
      paragraphs: [`Commerce : ${o.merchant.name}`, `Livraison : ${o.shippingCountry}`, ...(o.notes ? [`Consigne : ${o.notes}`] : [])],
      cta: { label: 'Ouvrir la demande', url: `${this.cfg.publicBaseUrl}/admin/impressions/${o.id}` } });
    if (r.sent) await this.prisma.printOrder.update({ where: { id }, data: { notifiedAt: new Date() } });
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: o.merchantId, action: 'print.notification_resent', targetType: 'print_order', targetId: id, metadata: { sent: r.sent } });
    return { sent: r.sent, simulated: r.transport === 'dev' };
  }

  @Get('manager/print/orders') @Access('manager')
  async mine(@CurrentCtx() ctx: Ctx) {
    const rows = await this.prisma.printOrder.findMany({ where: { merchantId: ctx.merchantId! }, orderBy: { createdAt: 'desc' }, take: 200, include: { proofs: true, events: true } });
    return rows.map((o) => this.view(o));
  }
  private async mineOne(ctx: Ctx, id: string) {
    const o = await this.prisma.printOrder.findFirst({ where: { id, merchantId: ctx.merchantId! }, include: { proofs: true, events: true } });
    if (!o) throw new AppError(404, 'COMMANDE_INCONNUE', 'Demande introuvable.');
    return o;
  }
  @Get('manager/print/orders/:id') @Access('manager')
  async mineDetail(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) { return this.view(await this.mineOne(ctx, id), true); }

  /** Decision du gerant sur le devis : accepter ou refuser. */
  @Post('manager/print/orders/:id/quote') @Access('manager') @HttpCode(200)
  async decideQuote(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { decision, comment } = parse(z.object({ decision: z.enum(['ACCEPT', 'REFUSE']), comment: z.string().trim().max(800).optional() }), body);
    await this.mineOne(ctx, id);
    await this.prisma.$transaction(async (tx) => {
      const from = await this.transition(tx, id, decision === 'ACCEPT' ? 'QUOTE_ACCEPTED' : 'REFUSED');
      if (from !== 'QUOTED') throw new AppError(409, 'TRANSITION_INTERDITE', 'Aucun devis en attente de décision.');
      await tx.printOrder.update({ where: { id }, data: { quoteDecidedAt: new Date() } });
      await this.event(tx, id, ctx.user.id, decision === 'ACCEPT' ? 'quote_accepted' : 'quote_refused', comment);
      await this.audit.log({ actorUserId: ctx.user.id, merchantId: ctx.merchantId, action: `print.quote_${decision.toLowerCase()}`, targetType: 'print_order', targetId: id }, tx);
    });
    return { ok: true };
  }

  /** Decision sur la DERNIERE version du BAT : validation explicite ou demande de correction (motif obligatoire). */
  @Post('manager/print/orders/:id/proof') @Access('manager') @HttpCode(200)
  async decideProof(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const b = parse(z.object({ version: z.number().int().min(1), decision: z.enum(['APPROVED', 'CHANGES']), comment: z.string().trim().max(1500).optional() }), body);
    if (b.decision === 'CHANGES' && !b.comment) throw new AppError(400, 'MOTIF_REQUIS', 'Décrivez la correction demandée.');
    await this.mineOne(ctx, id);
    await this.prisma.$transaction(async (tx) => {
      const last = await tx.printProof.findFirst({ where: { orderId: id }, orderBy: { version: 'desc' } });
      if (!last || last.version !== b.version || last.decision) throw new AppError(409, 'BAT_PERIME', 'Ce BAT n’est plus la dernière version à valider.');
      await this.transition(tx, id, b.decision === 'APPROVED' ? 'PROOF_APPROVED' : 'PROOF_PENDING');
      await tx.printProof.update({ where: { id: last.id }, data: { decision: b.decision, comment: b.comment ?? null, decidedAt: new Date(), decidedById: ctx.user.id } });
      await this.event(tx, id, ctx.user.id, b.decision === 'APPROVED' ? 'proof_approved' : 'proof_changes', b.comment ? `BAT v${b.version} : ${b.comment}` : `BAT v${b.version} validé.`);
      await this.audit.log({ actorUserId: ctx.user.id, merchantId: ctx.merchantId, action: `print.proof_${b.decision.toLowerCase()}`, targetType: 'print_order', targetId: id, metadata: { version: b.version } }, tx);
    });
    return { ok: true };
  }

  @Post('manager/print/orders/:id/cancel') @Access('manager') @HttpCode(200)
  async cancel(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    await this.mineOne(ctx, id);
    await this.prisma.$transaction(async (tx) => { await this.transition(tx, id, 'CANCELLED'); await this.event(tx, id, ctx.user.id, 'cancelled', 'Demande annulée par le commerce.'); });
    return { ok: true };
  }

  @Post('manager/print/orders/:id/messages') @Access('manager') @HttpCode(201)
  async managerMessage(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { message } = parse(z.object({ message: z.string().trim().min(1).max(2000) }), body);
    await this.mineOne(ctx, id);
    await this.prisma.$transaction((tx) => this.event(tx, id, ctx.user.id, 'message', message));
    return { ok: true };
  }

  // ======================================================================================== Super Admin
  @Get('admin/print/orders') @Access('admin')
  async all(@Query() q: Record<string, string | undefined>) {
    const rows = await this.prisma.printOrder.findMany({
      where: { ...(q.status ? { status: q.status as PrintStatus } : {}), ...(q.country ? { shippingCountry: q.country } : {}), ...(q.merchantId ? { merchantId: q.merchantId } : {}) },
      orderBy: { createdAt: 'desc' }, take: 300, include: { proofs: true, events: true, merchant: { select: { id: true, name: true, country: true } } },
    });
    return rows.map((o) => ({ ...this.view(o), merchant: o.merchant }));
  }
  @Get('admin/print/orders/:id') @Access('admin')
  async one(@Param('id', ParseUUIDPipe) id: string) {
    const o = await this.prisma.printOrder.findUnique({ where: { id }, include: { proofs: true, events: true, merchant: { select: { id: true, name: true, country: true, slug: true } } } });
    if (!o) throw new AppError(404, 'COMMANDE_INCONNUE', 'Demande introuvable.');
    return { ...this.view(o, true), merchant: o.merchant };
  }

  /** Devis dans la devise du commerce, livraison chiffree a part (aucun prix invente : saisi par Art Vision). */
  @Post('admin/print/orders/:id/quote') @Access('admin') @HttpCode(200)
  async quote(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const b = parse(z.object({ amountCents: z.number().int().min(0).max(1e9), shippingCents: z.number().int().min(0).max(1e8), note: z.string().trim().max(1500).optional() }), body);
    const o = await this.prisma.printOrder.findUnique({ where: { id }, include: { merchant: { select: { country: true, name: true, memberships: { where: { role: 'MANAGER', status: 'ACTIVE' }, select: { user: { select: { email: true, locale: true } } } } } } } });
    if (!o) throw new AppError(404, 'COMMANDE_INCONNUE', 'Demande introuvable.');
    const currency = currencyForCountry(o.merchant.country);
    await this.prisma.$transaction(async (tx) => {
      await this.transition(tx, id, 'QUOTED');
      await tx.printOrder.update({ where: { id }, data: { quoteAmountCents: b.amountCents, quoteShippingCents: b.shippingCents, quoteCurrency: currency, quoteNote: b.note ?? null, quotedAt: new Date(), quoteDecidedAt: null } });
      await this.event(tx, id, ctx.user.id, 'quoted', b.note ?? null, true);
      await this.audit.log({ actorUserId: ctx.user.id, merchantId: o.merchantId, action: 'print.quoted', targetType: 'print_order', targetId: id, metadata: { amountCents: b.amountCents, shippingCents: b.shippingCents, currency } }, tx);
    });
    for (const m of o.merchant.memberships) await this.mail.deliver(m.user.email, { ...(await this.tpl.content('QUOTE_NOTICE', m.user.locale, { merchantName: o.merchant.name, reference: o.reference, amount: money(b.amountCents + b.shippingCents, currency) })), eyebrow: 'Art Vision', cta: { label: 'Voir le devis', url: `${this.cfg.publicBaseUrl}/pro/commandes/${id}` } });
    return { ok: true, currency };
  }

  /** Nouveau BAT (PDF, PNG, JPEG ou WebP, 8 Mo max) : version suivante, nouvelle validation exigee. */
  @Post('admin/print/orders/:id/proofs') @Access('admin') @HttpCode(201)
  async proof(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const b = parse(z.object({ filename: z.string().trim().min(1).max(120), data: z.string().max(Math.ceil(MAX_PROOF * 1.4)), note: z.string().trim().max(1500).optional() }), body);
    const buf = Buffer.from(b.data, 'base64');
    if (!buf.length || buf.length > MAX_PROOF) throw new AppError(413, 'FICHIER_TROP_GROS', 'Fichier trop volumineux (8 Mo maximum).');
    const pdf = buf.subarray(0, 5).toString() === '%PDF-';
    const img = sniffImage(buf);
    if (!pdf && !img) throw new AppError(415, 'FICHIER_FORMAT', 'BAT : PDF, PNG, JPEG ou WebP uniquement.');
    const o = await this.prisma.printOrder.findUnique({ where: { id }, include: { merchant: { select: { memberships: { where: { role: 'MANAGER', status: 'ACTIVE' }, select: { user: { select: { email: true } } } } } } } });
    if (!o) throw new AppError(404, 'COMMANDE_INCONNUE', 'Demande introuvable.');
    const version = await this.prisma.$transaction(async (tx) => {
      await this.transition(tx, id, 'PROOF_PENDING');
      const last = await tx.printProof.findFirst({ where: { orderId: id }, orderBy: { version: 'desc' } });
      const v = (last?.version ?? 0) + 1;
      await tx.printProof.create({ data: { orderId: id, version: v, filename: b.filename.replace(/[^\w.\- ]+/g, '_'), mime: pdf ? 'application/pdf' : img!.mime, size: buf.length, data: new Uint8Array(buf), note: b.note ?? null } });
      await this.event(tx, id, ctx.user.id, 'proof_sent', `BAT v${v} à valider.${b.note ? ` ${b.note}` : ''}`, true);
      return v;
    });
    for (const m of o.merchant.memberships) await this.mail.deliver(m.user.email, { subject: `BAT v${version} à valider — ${o.reference}`, eyebrow: 'Art Vision', title: 'Votre bon à tirer est prêt', paragraphs: ['Vérifiez le BAT puis validez-le ou demandez une correction. Rien n’est imprimé sans votre validation explicite.'], cta: { label: 'Voir le BAT', url: `${this.cfg.publicBaseUrl}/pro/commandes/${id}` } });
    return { version };
  }

  @Post('admin/print/orders/:id/status') @Access('admin') @HttpCode(200)
  async status(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const b = parse(z.object({ status: z.enum(['IN_PRODUCTION', 'SHIPPED', 'DELIVERED', 'REFUSED', 'CANCELLED']), trackingRef: z.string().trim().max(120).optional(), message: z.string().trim().max(800).optional() }), body);
    const o = await this.prisma.printOrder.findUnique({ where: { id } });
    if (!o) throw new AppError(404, 'COMMANDE_INCONNUE', 'Demande introuvable.');
    await this.prisma.$transaction(async (tx) => {
      const from = await this.transition(tx, id, b.status);
      if (b.status === 'IN_PRODUCTION' && from !== 'PROOF_APPROVED') throw new AppError(409, 'BAT_NON_VALIDE', 'La production exige un BAT validé par le commerce.');
      if (b.trackingRef) await tx.printOrder.update({ where: { id }, data: { trackingRef: b.trackingRef } });
      await this.event(tx, id, ctx.user.id, `status_${b.status.toLowerCase()}`, b.message ?? (b.trackingRef ? `Suivi : ${b.trackingRef}` : null), true);
      await this.audit.log({ actorUserId: ctx.user.id, merchantId: o.merchantId, action: 'print.status_changed', targetType: 'print_order', targetId: id, metadata: { from, to: b.status } }, tx);
    });
    return { ok: true };
  }

  @Post('admin/print/orders/:id/messages') @Access('admin') @HttpCode(201)
  async adminMessage(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { message } = parse(z.object({ message: z.string().trim().min(1).max(2000) }), body);
    await this.prisma.$transaction((tx) => this.event(tx, id, ctx.user.id, 'message', message, true));
    return { ok: true };
  }

  /** Fichiers : visuel demande (SVG) et BAT. Admin, ou gerant du commerce concerne. Toujours en piece jointe. */
  @Get('print/orders/:id/visual.svg') @Access('any')
  async visualFile(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const o = await this.allowed(ctx, id);
    res.set({ 'Content-Type': 'image/svg+xml; charset=utf-8', 'Content-Disposition': `inline; filename="${o.reference}.svg"`, 'Content-Security-Policy': "default-src 'none'; img-src data:; style-src 'unsafe-inline'", 'X-Content-Type-Options': 'nosniff' }).send(o.visualSvg);
  }
  @Get('print/proofs/:id') @Access('any')
  async proofFile(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const p = await this.prisma.printProof.findUnique({ where: { id } });
    if (!p) throw new AppError(404, 'FICHIER_INCONNU', 'Fichier introuvable.');
    await this.allowed(ctx, p.orderId);
    res.set({ 'Content-Type': p.mime, 'Content-Disposition': `attachment; filename="BAT-v${p.version}-${p.filename}"`, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Cache-Control': 'private, no-store' }).send(Buffer.from(p.data));
  }
  private async allowed(ctx: Ctx, orderId: string) {
    const o = await this.prisma.printOrder.findUnique({ where: { id: orderId } });
    if (!o) throw new AppError(404, 'COMMANDE_INCONNUE', 'Demande introuvable.');
    const admin = ctx.session.kind === 'ADMIN' && ctx.user.isPlatformAdmin;
    const mgr = ctx.session.kind === 'PRO' && !!(await this.prisma.membership.findFirst({ where: { merchantId: o.merchantId, userId: ctx.user.id, role: 'MANAGER', status: 'ACTIVE' } }));
    if (!admin && !mgr) throw new AppError(404, 'COMMANDE_INCONNUE', 'Demande introuvable.');
    return o;
  }
}
