import { Body, Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Response } from 'express';
import { AppError } from '../common/errors';
import { parse, z } from '../common/zod';
import { AuditService } from '../common/audit.service';
import { esc } from '../common/mail-templates';
import { PrismaService } from '../prisma.service';
import { Access, CurrentCtx, Ctx } from '../auth/auth.guard';
import { BillingService, money, netCents } from '../billing/billing.service';
import { PaymentsService } from '../billing/payments.service';
import { csvCell } from './manager.controller';

const cur = z.enum(['EUR', 'TND']);
const planSchema = z.object({
  code: z.string().trim().regex(/^[a-z0-9-]{2,40}$/), name: z.string().trim().min(2).max(60), description: z.string().trim().max(400).nullable().optional(),
  interval: z.enum(['MONTHLY', 'YEARLY']), priceCents: z.number().int().min(0).max(100_000_000), currency: cur,
  trialDays: z.number().int().min(0).max(365).default(0), features: z.array(z.string().trim().min(1).max(120)).max(30).default([]),
  isPublic: z.boolean().default(true), active: z.boolean().default(true), sortOrder: z.number().int().min(0).max(1000).default(0),
  promoLabel: z.string().trim().max(60).nullable().optional(),
});
const subStatus = z.enum(['PREPARATION', 'TRIAL', 'ACTIVE', 'PENDING_PAYMENT', 'EXPIRED', 'SUSPENDED', 'CANCELLED']);
const send = (res: Response, name: string, lines: string[]) =>
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }).send('﻿' + lines.join('\r\n') + '\r\n');

@Controller('v1')
export class BillingController {
  constructor(
    @Inject(PrismaService) private prisma: PrismaService,
    @Inject(BillingService) private billing: BillingService,
    @Inject(AuditService) private audit: AuditService,
    @Inject(PaymentsService) private pay_: PaymentsService,
  ) {}

  // ------------------------------------------------------------------------------- offres (catalogue)
  @Get('admin/plans')
  @Access('admin')
  plans() { return this.prisma.plan.findMany({ orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] }); }

  @Post('admin/plans')
  @Access('admin')
  @HttpCode(201)
  async createPlan(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    const b = parse(planSchema, body);
    if (await this.prisma.plan.findUnique({ where: { code: b.code } })) throw new AppError(409, 'CODE_PRIS', 'Ce code d’offre existe déjà.');
    const p = await this.prisma.plan.create({ data: b });
    await this.audit.log({ actorUserId: ctx.user.id, action: 'plan.created', targetType: 'plan', targetId: p.id, metadata: { priceCents: b.priceCents, currency: b.currency } });
    return p;
  }

  /** Modifier une offre n'affecte PAS les abonnements existants (prix copie a la souscription). */
  @Patch('admin/plans/:id')
  @Access('admin')
  async patchPlan(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const b = parse(planSchema.omit({ code: true }).partial(), body);
    const p = await this.prisma.plan.update({ where: { id }, data: b });
    await this.audit.log({ actorUserId: ctx.user.id, action: 'plan.updated', targetType: 'plan', targetId: id, metadata: { fields: Object.keys(b) } });
    return p;
  }

  /** Offres publiques actives (page Tarifs). Aucune offre => la page l'indique honnetement. */
  @Get('public/plans')
  async publicPlans() {
    const ps = await this.prisma.plan.findMany({ where: { active: true, isPublic: true }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });
    return ps.map((p) => ({ id: p.id, code: p.code, name: p.name, description: p.description, interval: p.interval, periodMonths: p.periodMonths, priceCents: p.priceCents, currency: p.currency, trialDays: p.trialDays, features: p.features, promoLabel: p.promoLabel }));
  }

  // ------------------------------------------------------------------------------- abonnements
  @Get('admin/subscriptions')
  @Access('admin')
  async subscriptions(@Query() q: Record<string, string | undefined>) {
    const now = new Date();
    const where: Prisma.SubscriptionWhereInput = {
      ...(q.status ? { status: q.status as never } : {}),
      ...(q.expiring === '1' ? { status: { in: ['ACTIVE', 'TRIAL'] }, renewAt: { gte: now, lt: new Date(now.getTime() + 30 * 86400_000) } } : {}),
      ...(q.currency ? { currency: q.currency as never } : {}),
      ...(q.q ? { merchant: { name: { contains: q.q.slice(0, 60), mode: 'insensitive' } } } : {}),
    };
    const rows = await this.prisma.subscription.findMany({ where, orderBy: { updatedAt: 'desc' }, take: 300, include: { merchant: { select: { id: true, name: true, slug: true, country: true, status: true } }, plan: { select: { name: true } } } });
    return rows;
  }

  @Get('admin/merchants/:id/subscription')
  @Access('admin')
  async merchantSubscription(@Param('id', ParseUUIDPipe) id: string) {
    const subs = await this.prisma.subscription.findMany({ where: { merchantId: id }, orderBy: { createdAt: 'desc' }, include: {
      plan: true, events: { orderBy: { createdAt: 'desc' }, take: 50 }, payments: { orderBy: { paidAt: 'desc' } }, invoices: { orderBy: { issuedAt: 'desc' } },
    } });
    return { current: subs.find((s) => s.status !== 'CANCELLED') ?? subs[0] ?? null, history: subs };
  }

  @Post('admin/merchants/:id/subscriptions')
  @Access('admin')
  @HttpCode(201)
  async createSub(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const b = parse(z.object({
      planId: z.string().uuid().nullable().optional(), status: subStatus.default('TRIAL'), interval: z.enum(['MONTHLY', 'YEARLY']).optional(),
      priceCents: z.number().int().min(0).optional(), currency: cur.optional(), trialDays: z.number().int().min(0).max(365).optional(),
      discountCents: z.number().int().min(0).optional(), discountNote: z.string().trim().max(200).nullable().optional(),
    }), body);
    const open = await this.prisma.subscription.findFirst({ where: { merchantId: id, status: { notIn: ['CANCELLED', 'EXPIRED'] } } });
    if (open) throw new AppError(409, 'ABONNEMENT_EXISTANT', 'Un abonnement est déjà en cours : modifiez-le ou résiliez-le d’abord.');
    return this.billing.create(ctx.user.id, id, b);
  }

  @Patch('admin/subscriptions/:id')
  @Access('admin')
  async patchSub(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const b = parse(z.object({
      planId: z.string().uuid().nullable(), interval: z.enum(['MONTHLY', 'YEARLY']), priceCents: z.number().int().min(0), currency: cur,
      discountCents: z.number().int().min(0), discountNote: z.string().trim().max(200).nullable(),
      renewAt: z.string().datetime().nullable(), endAt: z.string().datetime().nullable(), trialEndsAt: z.string().datetime().nullable(),
    }).partial(), body);
    const s = await this.prisma.subscription.findUnique({ where: { id } });
    if (!s) throw new AppError(404, 'ABONNEMENT_INCONNU', 'Abonnement introuvable.');
    const data: Prisma.SubscriptionUncheckedUpdateInput = { ...b, renewAt: b.renewAt === undefined ? undefined : b.renewAt && new Date(b.renewAt), endAt: b.endAt === undefined ? undefined : b.endAt && new Date(b.endAt), trialEndsAt: b.trialEndsAt === undefined ? undefined : b.trialEndsAt && new Date(b.trialEndsAt) };
    if (b.renewAt !== undefined) data.reminderSentAt = null;
    await this.prisma.$transaction([
      this.prisma.subscription.update({ where: { id }, data }),
      this.prisma.subscriptionEvent.create({ data: { subscriptionId: id, actorUserId: ctx.user.id, kind: 'updated', metadata: b as Prisma.InputJsonValue } }),
    ]);
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: s.merchantId, action: 'subscription.updated', targetType: 'subscription', targetId: id, metadata: { fields: Object.keys(b) } });
    return { ok: true };
  }

  @Post('admin/subscriptions/:id/status')
  @Access('admin')
  @HttpCode(200)
  async subStatus(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const b = parse(z.object({ status: subStatus, reason: z.string().trim().max(300).optional() }), body);
    return this.billing.changeStatus(ctx.user.id, id, b.status, b.reason);
  }

  @Post('admin/subscriptions/:id/payments')
  @Access('admin')
  @HttpCode(201)
  async pay(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const b = parse(z.object({
      amountCents: z.number().int().min(1).max(100_000_000), method: z.enum(['CASH', 'TRANSFER', 'CHEQUE', 'CARD_MANUAL', 'OTHER', 'D17', 'BANK_DEPOSIT', 'MONEY_ORDER', 'PAYPAL']),
      expectedPeriodNo: z.number().int().min(1).max(1000).optional(), override: z.boolean().optional(),
      paidAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), reference: z.string().trim().max(80).nullable().optional(), note: z.string().trim().max(300).nullable().optional(),
      invoiceId: z.string().uuid().nullable().optional(), extendPeriod: z.boolean().default(true),
    }), body);
    if (b.paidAt > new Date().toISOString().slice(0, 10)) throw new AppError(400, 'DATE_FUTURE', 'La date d’encaissement ne peut pas être dans le futur.');
    const paidAt = new Date(`${b.paidAt}T12:00:00Z`);
    // Prolongation = confirmation interne apres verification des fonds : une seule validation par echeance (parrainage, revenus et factures inclus).
    if (b.extendPeriod) { const r = await this.pay_.recordManual(ctx.user.id, id, { amountCents: b.amountCents, method: b.method, paidAt, reference: b.reference, note: b.note, expectedPeriodNo: b.expectedPeriodNo, override: b.override }); return { ...r.payment, periodNo: r.periodNo, anomaly: r.anomaly }; }
    return this.billing.recordPayment(ctx.user.id, id, { ...b, paidAt });
  }

  /** Montant exact et echeance visee pour l'enregistrement d'un reglement recu hors site (contrat reel, jamais deduit d'une ancienne offre). */
  @Get('admin/subscriptions/:id/due')
  @Access('admin')
  async dueFor(@Param('id', ParseUUIDPipe) id: string) {
    const s = await this.prisma.subscription.findUnique({ where: { id }, include: { merchant: { select: { name: true, country: true, timezone: true } }, plan: { select: { name: true } } } });
    if (!s) throw new AppError(404, 'ABONNEMENT_INCONNU', 'Abonnement introuvable.');
    const d = await this.pay_.due(s, s.merchant.timezone);
    return { subscriptionId: s.id, merchant: s.merchant.name, country: s.merchant.country, plan: s.plan?.name ?? null, status: s.status, ...d, endAt: s.endAt, trialEndsAt: s.trialEndsAt, paidPeriods: s.paidPeriods };
  }

  @Post('admin/subscriptions/:id/invoices')
  @Access('admin')
  @HttpCode(201)
  invoice(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) { return this.billing.issueInvoice(ctx.user.id, id); }

  @Post('admin/invoices/:id/void')
  @Access('admin')
  @HttpCode(200)
  async voidInvoice(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    const inv = await this.prisma.invoice.findUnique({ where: { id }, include: { payments: true } });
    if (!inv) throw new AppError(404, 'FACTURE_INCONNUE', 'Facture introuvable.');
    if (inv.payments.length) throw new AppError(409, 'FACTURE_PAYEE', 'Une facture portant un paiement ne peut pas être annulée.');
    await this.prisma.invoice.update({ where: { id }, data: { status: 'VOID' } });
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: inv.merchantId, action: 'invoice.voided', targetType: 'invoice', targetId: id });
    return { ok: true };
  }

  @Post('admin/billing/run')
  @Access('admin')
  @HttpCode(200)
  async run(@CurrentCtx() ctx: Ctx) {
    const r = await this.billing.runLifecycle();
    await this.audit.log({ actorUserId: ctx.user.id, action: 'billing.lifecycle_run', metadata: r });
    return r;
  }

  // ------------------------------------------------------------------------------- exports CSV
  @Get('admin/exports/payments.csv')
  @Access('admin')
  async paymentsCsv(@CurrentCtx() ctx: Ctx, @Query('from') from: string | undefined, @Query('to') to: string | undefined, @Res() res: Response) {
    const rows = await this.prisma.payment.findMany({
      where: { ...(from || to ? { paidAt: { ...(from ? { gte: new Date(`${from}T00:00:00Z`) } : {}), ...(to ? { lt: new Date(Date.parse(`${to}T00:00:00Z`) + 86400_000) } : {}) } } : {}) },
      orderBy: { paidAt: 'asc' }, include: { subscription: { select: { merchant: { select: { name: true, country: true } } } }, invoice: { select: { number: true } } },
    });
    const lines = [['date', 'commerce', 'pays', 'montant', 'devise', 'moyen', 'reference', 'facture'].map(csvCell).join(',')];
    for (const p of rows) lines.push([p.paidAt.toISOString().slice(0, 10), p.subscription.merchant.name, p.subscription.merchant.country, (p.amountCents / (p.currency === 'TND' ? 1000 : 100)).toFixed(p.currency === 'TND' ? 3 : 2), p.currency, p.method, p.reference, p.invoice?.number].map(csvCell).join(','));
    await this.audit.log({ actorUserId: ctx.user.id, action: 'export.payments', metadata: { rows: rows.length } });
    send(res, 'paiements.csv', lines);
  }

  @Get('admin/exports/subscriptions.csv')
  @Access('admin')
  async subsCsv(@CurrentCtx() ctx: Ctx, @Res() res: Response) {
    const rows = await this.prisma.subscription.findMany({ orderBy: { createdAt: 'asc' }, include: { merchant: { select: { name: true, country: true } }, plan: { select: { name: true } } } });
    const lines = [['commerce', 'pays', 'offre', 'statut', 'periodicite', 'prix', 'remise', 'devise', 'debut', 'fin', 'renouvellement'].map(csvCell).join(',')];
    const u = (c: string) => (c === 'TND' ? 1000 : 100);
    for (const s of rows) lines.push([s.merchant.name, s.merchant.country, s.plan?.name, s.status, s.interval, (s.priceCents / u(s.currency)).toString(), (s.discountCents / u(s.currency)).toString(), s.currency, s.startAt?.toISOString().slice(0, 10), s.endAt?.toISOString().slice(0, 10), s.renewAt?.toISOString().slice(0, 10)].map(csvCell).join(','));
    await this.audit.log({ actorUserId: ctx.user.id, action: 'export.subscriptions', metadata: { rows: rows.length } });
    send(res, 'abonnements.csv', lines);
  }

  @Get('admin/exports/invoices.csv')
  @Access('admin')
  async invoicesCsv(@CurrentCtx() ctx: Ctx, @Res() res: Response) {
    const rows = await this.prisma.invoice.findMany({ orderBy: { issuedAt: 'asc' }, include: { subscription: { select: { merchant: { select: { name: true } } } } } });
    const lines = [['numero', 'commerce', 'emise_le', 'echeance', 'montant', 'devise', 'statut', 'libelle'].map(csvCell).join(',')];
    for (const i of rows) lines.push([i.number, i.subscription.merchant.name, i.issuedAt.toISOString().slice(0, 10), i.dueAt.toISOString().slice(0, 10), (i.amountCents / (i.currency === 'TND' ? 1000 : 100)).toString(), i.currency, i.status, i.label].map(csvCell).join(','));
    await this.audit.log({ actorUserId: ctx.user.id, action: 'export.invoices', metadata: { rows: rows.length } });
    send(res, 'factures.csv', lines);
  }

  /** Facture imprimable (HTML -> « Imprimer / Enregistrer en PDF » du navigateur). Admin, ou gerant du commerce concerne. */
  @Get('billing/invoices/:id/print')
  @Access('any')
  async invoiceHtml(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const inv = await this.prisma.invoice.findUnique({ where: { id }, include: { payments: true, subscription: { include: { merchant: true } } } });
    if (!inv) throw new AppError(404, 'FACTURE_INCONNUE', 'Facture introuvable.');
    const isAdmin = ctx.session.kind === 'ADMIN' && ctx.user.isPlatformAdmin;
    const isManager = ctx.session.kind === 'PRO' && !!(await this.prisma.membership.findFirst({ where: { merchantId: inv.merchantId, userId: ctx.user.id, role: 'MANAGER', status: 'ACTIVE' } }));
    if (!isAdmin && !isManager) throw new AppError(404, 'FACTURE_INCONNUE', 'Facture introuvable.');
    const m = inv.subscription.merchant;
    const paid = inv.payments.reduce((s, p) => s + p.amountCents, 0);
    const d = (x: Date) => x.toLocaleDateString('fr-FR');
    res.set({ 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'", 'Cache-Control': 'no-store' }).send(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Facture ${esc(inv.number)}</title>
<style>body{font-family:'Noto Sans',Arial,sans-serif;color:#16302a;margin:40px;max-width:780px}h1{color:#0b5743;margin:0}table{width:100%;border-collapse:collapse;margin-top:24px}th,td{padding:10px;border-bottom:1px solid #e8e2d3;text-align:left}th{background:#faf5e9}.r{text-align:right}.muted{color:#4f625b;font-size:13px}.top{display:flex;justify-content:space-between;gap:24px}.badge{display:inline-block;padding:4px 10px;border-radius:99px;background:${inv.status === 'PAID' ? '#e4efea;color:#0b5743' : inv.status === 'VOID' ? '#fdecea;color:#b42318' : '#fdf1e3;color:#9a4a05'};font-weight:700;font-size:12px}@media print{body{margin:0}}</style></head><body>
<div class="top"><div><h1>Carte &amp; Cadeaux</h1><p class="muted">Facture ${esc(inv.number)}</p></div><div class="r"><span class="badge">${inv.status === 'PAID' ? 'Payée' : inv.status === 'VOID' ? 'Annulée' : 'À régler'}</span><p class="muted">Émise le ${d(inv.issuedAt)}<br>Échéance ${d(inv.dueAt)}</p></div></div>
<h3>Facturé à</h3><p>${esc(m.name)}<br>${esc(m.address ?? '')}<br>${esc(m.city ?? '')} ${esc(m.country)}</p>
<table><thead><tr><th>Désignation</th><th>Période</th><th class="r">Montant</th></tr></thead><tbody><tr><td>${esc(inv.label)}</td><td>${d(inv.periodStart)} → ${d(inv.periodEnd)}</td><td class="r">${esc(money(inv.amountCents, inv.currency))}</td></tr></tbody></table>
<p class="r"><strong>Total : ${esc(money(inv.amountCents, inv.currency))}</strong><br><span class="muted">Déjà réglé : ${esc(money(paid, inv.currency))}</span></p>
<p class="muted">Document généré par la plateforme. Les mentions légales (identité du prestataire, TVA ou régime fiscal applicable) doivent être complétées et validées par un professionnel avant usage comptable.</p>
</body></html>`);
  }

  // ------------------------------------------------------------------------------- espace gerant
  @Get('manager/subscription')
  @Access('manager')
  async mySub(@CurrentCtx() ctx: Ctx) {
    const s = await this.billing.current(ctx.merchantId!);
    if (!s) return { subscription: null, invoices: [] };
    const invoices = await this.prisma.invoice.findMany({ where: { merchantId: ctx.merchantId! }, orderBy: { issuedAt: 'desc' }, take: 50, select: { id: true, number: true, amountCents: true, currency: true, issuedAt: true, dueAt: true, status: true, label: true } });
    const m = await this.prisma.merchant.findUniqueOrThrow({ where: { id: ctx.merchantId! }, select: { timezone: true, status: true } });
    const net = netCents(s, s.status === 'TRIAL' && s.trialEndsAt ? s.trialEndsAt : new Date());
    // Montant du aujourd hui : 0 pendant l essai (un essai n est pas une recette) ; prix net si un paiement est attendu.
    const dueTodayCents = ['PENDING_PAYMENT', 'EXPIRED'].includes(s.status) ? net : 0;
    return { country: (await this.prisma.merchant.findUniqueOrThrow({ where: { id: ctx.merchantId! }, select: { country: true } })).country, receipts: (await this.prisma.paymentIntent.findMany({ where: { merchantId: ctx.merchantId!, status: 'CONFIRMED' }, orderBy: { decidedAt: 'desc' }, take: 20, select: { id: true, reference: true, amountCents: true, receivedAmountCents: true, currency: true, periodMonths: true, decidedAt: true } })), subscription: { status: s.status, interval: s.interval, periodMonths: s.periodMonths, paidPeriods: s.paidPeriods, priceCents: s.priceCents, discountCents: s.discountCents, currency: s.currency, trialEndsAt: s.trialEndsAt, trialDays: s.trialDays, trialPending: s.status === 'TRIAL' && !s.trialEndsAt, dueTodayCents, nextDueAt: s.status === 'TRIAL' ? s.trialEndsAt : s.renewAt, timezone: m.timezone, merchantStatus: m.status, startAt: s.startAt, endAt: s.endAt, renewAt: s.renewAt, plan: s.plan ? { name: s.plan.name, features: s.plan.features } : null }, invoices };
  }
}
