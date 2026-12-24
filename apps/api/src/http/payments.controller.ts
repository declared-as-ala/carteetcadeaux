import { Body, Controller, Get, Header, HttpCode, Inject, Param, ParseUUIDPipe, Post, Put, Query, Res } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Response } from 'express';
import { AppError } from '../common/errors';
import { parse, z } from '../common/zod';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma.service';
import { Access, CurrentCtx, Ctx } from '../auth/auth.guard';
import { AppConfig } from '../config';
import { BillingService, addMonthsCal, money, netCents } from '../billing/billing.service';
import { PAY_METHODS, PAYPAL_INTEGRATED, MethodCode, PaymentsService } from '../billing/payments.service';
import { ReferralService } from '../billing/referral.service';
import { csvCell } from './manager.controller';

const CODES = Object.keys(PAY_METHODS) as [MethodCode, ...MethodCode[]];
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** Reglement des abonnements (gerant), rapprochement et configuration (Super Admin), parrainage, tableau de bord des revenus. */
@Controller('v1')
export class PaymentsController {
  constructor(
    @Inject(PrismaService) private prisma: PrismaService,
    @Inject(AuditService) private audit: AuditService,
    @Inject(BillingService) private billing: BillingService,
    @Inject(PaymentsService) private pay: PaymentsService,
    @Inject(ReferralService) private referrals: ReferralService,
    @Inject('CONFIG') private cfg: AppConfig,
  ) {}

  // ============================================================================================ gerant : « Regler mon abonnement »
  @Get('manager/payment-options') @Access('manager')
  async options(@CurrentCtx() ctx: Ctx) {
    const m = await this.prisma.merchant.findUniqueOrThrow({ where: { id: ctx.merchantId! } });
    const sub = await this.billing.current(m.id);
    const methods = await this.pay.methodsFor(m.country);
    const plans = (await this.prisma.plan.findMany({ where: { active: true, isPublic: true, currency: sub?.currency ?? (m.country === 'TN' ? 'TND' : 'EUR'), periodMonths: { in: [3, 12] } }, orderBy: { sortOrder: 'asc' } }))
      .map((p) => ({ id: p.id, name: p.name, periodMonths: p.periodMonths, priceCents: p.priceCents, currency: p.currency }));
    if (!sub) return { subscription: null, methods, plans, intents: [] };
    const due = await this.pay.due(sub, m.timezone);
    const intents = await this.prisma.paymentIntent.findMany({ where: { merchantId: m.id }, orderBy: { createdAt: 'desc' }, take: 30, select: { id: true, reference: true, method: true, amountCents: true, currency: true, periodMonths: true, status: true, declaredPaidAt: true, operationRef: true, rejectionReason: true, createdAt: true, proofName: true } });
    return { subscription: { status: sub.status, priceCents: sub.priceCents, ...due, monthlyEquivalentCents: Math.round(due.amountCents / sub.periodMonths), endAt: sub.endAt, trialEndsAt: sub.trialEndsAt, paidPeriods: sub.paidPeriods }, methods, plans, intents, country: m.country, note: 'Aucun prélèvement automatique : le service s’active après rapprochement du règlement reçu.' };
  }

  /** Renouvellement : choix de la prochaine duree (3 ou 12 mois), applicable a la fin des droits acquis. Jamais un deuxieme essai. */
  @Post('manager/subscription/next-plan') @Access('manager') @HttpCode(200)
  async nextPlan(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    const { planId } = parse(z.object({ planId: z.string().uuid() }), body);
    const sub = await this.billing.current(ctx.merchantId!);
    if (!sub) throw new AppError(409, 'ABONNEMENT_REQUIS', 'Aucun abonnement.');
    const plan = await this.prisma.plan.findFirst({ where: { id: planId, active: true, isPublic: true } });
    if (!plan || plan.currency !== sub.currency || ![3, 12].includes(plan.periodMonths)) throw new AppError(409, 'OFFRE_INCOMPATIBLE', 'Cette formule n’est pas disponible pour votre contrat.');
    const open = await this.prisma.paymentIntent.count({ where: { subscriptionId: sub.id, status: { in: ['PENDING', 'SUBMITTED'] } } });
    if (open) throw new AppError(409, 'REGLEMENT_EN_COURS', 'Un règlement est en cours : terminez-le ou annulez-le avant de changer de formule.');
    await this.prisma.subscription.update({ where: { id: sub.id }, data: { planId: plan.id, periodMonths: plan.periodMonths, priceCents: plan.priceCents, discountCents: 0, discountEndsAt: null, promoCodeId: null } });
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: ctx.merchantId, action: 'subscription.next_plan', targetType: 'subscription', targetId: sub.id, metadata: { planId, periodMonths: plan.periodMonths } });
    return { ok: true, note: 'Applicable à la prochaine échéance. L’essai n’est jamais redonné.' };
  }

  @Post('manager/payment-intents') @Access('manager') @HttpCode(201)
  async createIntent(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    const { method } = parse(z.object({ method: z.enum(CODES) }), body);
    const it = await this.pay.createIntent(ctx.merchantId!, method);
    return this.viewIntent(it, method);
  }

  private async viewIntent(it: { id: string; reference: string; amountCents: number; currency: string; periodMonths: number; periodNo: number; status: string; method: string; subscriptionId: string }, code?: MethodCode) {
    const sub = await this.prisma.subscription.findUnique({ where: { id: it.subscriptionId }, include: { merchant: { select: { country: true, timezone: true } } } });
    const methods = sub ? await this.pay.methodsFor(sub.merchant.country) : [];
    const m = methods.find((x) => (code ? x.code === code : PAY_METHODS[x.code].pm === it.method));
    const d = sub ? await this.pay.due(sub, sub.merchant.timezone) : null;
    return { id: it.id, reference: it.reference, amountCents: it.amountCents, currency: it.currency, periodMonths: it.periodMonths, status: it.status, method: m?.code ?? null, fields: m?.fields ?? [], periodStart: d?.periodStart ?? null, periodEnd: d?.periodEnd ?? null };
  }

  @Post('manager/payment-intents/:id/submit') @Access('manager') @HttpCode(200)
  async submit(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const b = parse(z.object({ declaredPaidAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), operationRef: z.string().trim().max(80).optional(), proof: z.object({ name: z.string().trim().min(1).max(120), dataB64: z.string().max(4_400_000) }).optional() }), body);
    if (b.declaredPaidAt > new Date().toISOString().slice(0, 10)) throw new AppError(400, 'DATE_FUTURE', 'La date du règlement ne peut pas être dans le futur.');
    const it = await this.prisma.paymentIntent.findFirst({ where: { id, merchantId: ctx.merchantId! } });
    if (!it) throw new AppError(404, 'REGLEMENT_INCONNU', 'Règlement introuvable.');
    if (!['PENDING', 'SUBMITTED', 'REJECTED'].includes(it.status)) throw new AppError(409, 'REGLEMENT_CLOS', 'Ce règlement est clos.');
    let proof: { mime: string; data: Buffer; name: string } | null = null;
    if (b.proof) {
      const buf = Buffer.from(b.proof.dataB64, 'base64');
      const t = this.pay.sniffProof(buf);
      if (!t) throw new AppError(400, 'JUSTIFICATIF_INVALIDE', 'Justificatif refusé : PDF, JPG ou PNG de 3 Mo maximum.');
      proof = { mime: t.mime, data: buf, name: b.proof.name.replace(/[^\w.\- ]/g, '_').slice(0, 100) };
    }
    const days = await this.pay.retentionDays();
    await this.prisma.paymentIntent.update({ where: { id }, data: { status: 'SUBMITTED', declaredPaidAt: new Date(`${b.declaredPaidAt}T12:00:00Z`), operationRef: b.operationRef ?? null, rejectionReason: null,
      ...(proof ? { proofData: new Uint8Array(proof.data), proofMime: proof.mime, proofName: proof.name, proofUploadedAt: new Date(), proofPurgeAt: new Date(Date.now() + days * 86400_000) } : {}) } });
    await this.audit.log({ actorUserId: ctx.user.id, merchantId: ctx.merchantId, action: 'payment_intent.submitted', targetType: 'payment_intent', targetId: id, metadata: { hasProof: !!proof } });
    return { status: 'SUBMITTED', message: 'En cours de vérification : votre service est activé après rapprochement du règlement reçu. La pièce jointe seule ne prouve pas le paiement.' };
  }

  @Post('manager/payment-intents/:id/cancel') @Access('manager') @HttpCode(200)
  async cancel(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    const r = await this.prisma.paymentIntent.updateMany({ where: { id, merchantId: ctx.merchantId!, status: 'PENDING' }, data: { status: 'CANCELLED' } });
    if (r.count !== 1) throw new AppError(409, 'ANNULATION_IMPOSSIBLE', 'Seul un règlement non encore déclaré peut être annulé.');
    return { ok: true };
  }

  /** Recu imprimable (apres validation uniquement). */
  @Get('manager/payment-intents/:id/receipt') @Access('manager') @Header('Cache-Control', 'no-store')
  async receipt(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const it = await this.prisma.paymentIntent.findFirst({ where: { id, merchantId: ctx.merchantId!, status: 'CONFIRMED' }, include: { subscription: true } });
    if (!it) throw new AppError(404, 'RECU_INDISPONIBLE', 'Reçu disponible uniquement après validation du règlement.');
    const m = await this.prisma.merchant.findUniqueOrThrow({ where: { id: it.merchantId } });
    const start = it.decidedAt ?? new Date();
    res.set({ 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'", 'X-Content-Type-Options': 'nosniff' }).send(
      `<!doctype html><meta charset="utf-8"><title>Reçu ${esc(it.reference)}</title><body style="font-family:sans-serif;max-width:560px;margin:2rem auto"><h1>Reçu de règlement</h1><p><strong>${esc(m.name)}</strong></p>
<p>Référence : ${esc(it.reference)}<br>Montant reçu : ${esc(money(it.receivedAmountCents ?? it.amountCents, it.currency))}<br>Période : ${it.periodMonths} mois<br>Validé le : ${esc(new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: m.timezone }).format(start))}</p><p style="color:#555">Carte &amp; Cadeaux — aucun prélèvement automatique.</p></body>`);
  }

  // ============================================================================================ parrainage (gerant)
  @Get('manager/referral') @Access('manager')
  async myReferral(@CurrentCtx() ctx: Ctx) {
    const code = await this.referrals.codeFor(ctx.merchantId!);
    const [refs, credits] = await Promise.all([
      this.prisma.referral.findMany({ where: { referrerMerchantId: ctx.merchantId! }, orderBy: { createdAt: 'desc' }, select: { id: true, status: true, createdAt: true, rewardedAt: true } }),
      this.prisma.referralCredit.findMany({ where: { referrerMerchantId: ctx.merchantId! }, select: { status: true, months: true, appliedUntil: true } }),
    ]);
    return {
      code, link: `${this.cfg.publicBaseUrl}/inscription?ref=${code}`,
      pendingMonths: credits.filter((c) => c.status === 'PENDING').reduce((n, c) => n + c.months, 0), appliedMonths: credits.filter((c) => c.status === 'APPLIED').reduce((n, c) => n + c.months, 0),
      referrals: refs.map((r, i) => ({ n: refs.length - i, status: r.status === 'FLAGGED' ? 'REWARDED' : r.status, createdAt: r.createdAt })), // aucune coordonnee du filleul
      text: 'Parrainez un nouveau commerce. Dès son premier règlement validé, vous gagnez un mois d’abonnement.',
    };
  }

  // ============================================================================================ Super Admin
  @Get('admin/payment-config') @Access('admin')
  async getConfig() { return { config: await this.pay.config(), methods: Object.fromEntries(Object.entries(PAY_METHODS).map(([k, v]) => [k, { country: v.country, required: v.required, optional: v.optional }])), paypalIntegrated: PAYPAL_INTEGRATED, retentionDays: await this.pay.retentionDays() }; }

  @Put('admin/payment-config') @Access('admin')
  async putConfig(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    const field = z.string().trim().max(200);
    const one = z.object({ enabled: z.boolean().optional(), approved: z.boolean().optional() }).catchall(field);
    const b = parse(z.object({ config: z.partialRecord(z.enum(CODES), one), retentionDays: z.number().int().min(30).max(3650).optional() }), body);
    await this.prisma.platformSetting.upsert({ where: { key: 'pay.config' }, update: { value: b.config as Prisma.InputJsonValue, updatedBy: ctx.user.id }, create: { key: 'pay.config', value: b.config as Prisma.InputJsonValue, updatedBy: ctx.user.id } });
    if (b.retentionDays) await this.prisma.platformSetting.upsert({ where: { key: 'pay.proofRetentionDays' }, update: { value: b.retentionDays, updatedBy: ctx.user.id }, create: { key: 'pay.proofRetentionDays', value: b.retentionDays, updatedBy: ctx.user.id } });
    await this.audit.log({ actorUserId: ctx.user.id, action: 'payment_config.updated', metadata: { methods: Object.keys(b.config) } }); // jamais les coordonnees dans le journal
    return { ok: true };
  }

  @Get('admin/payment-intents') @Access('admin')
  async intents(@Query() q: Record<string, string | undefined>) {
    const where: Prisma.PaymentIntentWhereInput = { ...(q.status ? { status: q.status } : {}), ...(q.currency === 'EUR' || q.currency === 'TND' ? { currency: q.currency } : {}) };
    const rows = await this.prisma.paymentIntent.findMany({ where, orderBy: { createdAt: 'desc' }, take: 300, include: { subscription: { select: { merchant: { select: { name: true, country: true } }, plan: { select: { name: true } } } } } });
    return rows.map((r) => ({ id: r.id, reference: r.reference, merchant: r.subscription.merchant.name, country: r.subscription.merchant.country, plan: r.subscription.plan?.name ?? null, method: r.method, amountCents: r.amountCents, currency: r.currency, periodMonths: r.periodMonths, status: r.status, declaredPaidAt: r.declaredPaidAt, operationRef: r.operationRef, hasProof: !!r.proofData, anomaly: r.anomaly, rejectionReason: r.rejectionReason, receivedAmountCents: r.receivedAmountCents, createdAt: r.createdAt }));
  }

  @Get('admin/payment-intents/:id') @Access('admin')
  async intent(@Param('id', ParseUUIDPipe) id: string) {
    const r = await this.prisma.paymentIntent.findUnique({ where: { id }, include: { subscription: { select: { merchant: { select: { id: true, name: true, country: true } } } } } });
    if (!r) throw new AppError(404, 'REGLEMENT_INCONNU', 'Règlement introuvable.');
    const journal = await this.prisma.auditLog.findMany({ where: { targetType: 'payment_intent', targetId: id }, orderBy: { createdAt: 'asc' }, select: { action: true, createdAt: true, actorUserId: true, metadata: true } });
    const { proofData: _p, ...rest } = r; void _p;
    return { ...rest, hasProof: !!r.proofData, journal };
  }

  /** Justificatif prive : acces reserve au Super Admin (aucun lien public). */
  @Get('admin/payment-intents/:id/proof') @Access('admin')
  async proof(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const r = await this.prisma.paymentIntent.findUnique({ where: { id }, select: { proofData: true, proofMime: true, proofName: true } });
    if (!r?.proofData) throw new AppError(404, 'JUSTIFICATIF_ABSENT', 'Aucun justificatif (absent ou purgé).');
    res.set({ 'Content-Type': r.proofMime ?? 'application/octet-stream', 'Content-Disposition': `inline; filename="${(r.proofName ?? 'justificatif').replace(/[^\w.\- ]/g, '_')}"`, 'Content-Security-Policy': "default-src 'none'", 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' }).send(r.proofData);
  }

  @Post('admin/payment-intents/:id/confirm') @Access('admin') @HttpCode(200)
  confirm(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const b = parse(z.object({ receivedAmountCents: z.number().int().min(1).max(1_000_000_000), receivedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), override: z.boolean().optional() }), body);
    if (b.receivedAt > new Date().toISOString().slice(0, 10)) throw new AppError(400, 'DATE_FUTURE', 'La date de réception ne peut pas être dans le futur.');
    return this.pay.confirm(ctx.user.id, id, { receivedAmountCents: b.receivedAmountCents, receivedAt: new Date(`${b.receivedAt}T12:00:00Z`), override: b.override });
  }
  @Post('admin/payment-intents/:id/reject') @Access('admin') @HttpCode(200)
  reject(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { reason } = parse(z.object({ reason: z.string().trim().min(3).max(300) }), body);
    return this.pay.reject(ctx.user.id, id, reason);
  }
  @Post('admin/payment-intents/:id/refund') @Access('admin') @HttpCode(200)
  refund(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { reason } = parse(z.object({ reason: z.string().trim().min(3).max(300) }), body);
    return this.pay.refund(ctx.user.id, id, reason);
  }

  @Get('admin/referrals') @Access('admin')
  async adminReferrals(@Query('status') status?: string) {
    const rows = await this.prisma.referral.findMany({ where: status ? { status } : {}, orderBy: { createdAt: 'desc' }, take: 300, include: { credit: true } });
    const ids = [...new Set(rows.flatMap((r) => [r.referrerMerchantId, r.refereeMerchantId]))];
    const names = new Map((await this.prisma.merchant.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((m) => [m.id, m.name]));
    const pays = new Map((await this.prisma.paymentIntent.findMany({ where: { paymentId: { in: rows.map((r) => r.rewardPaymentId).filter(Boolean) as string[] } }, select: { id: true, paymentId: true, reference: true } })).map((p) => [p.paymentId, p]));
    return rows.map((r) => ({ id: r.id, referrer: names.get(r.referrerMerchantId), referee: names.get(r.refereeMerchantId), status: r.status, flagReason: r.flagReason, createdAt: r.createdAt, rewardedAt: r.rewardedAt, credit: r.credit ? { status: r.credit.status, months: r.credit.months, appliedUntil: r.credit.appliedUntil } : null, paymentIntentId: r.rewardPaymentId ? pays.get(r.rewardPaymentId)?.id ?? null : null, paymentReference: r.rewardPaymentId ? pays.get(r.rewardPaymentId)?.reference ?? null : null }));
  }

  // ============================================================================================ Revenus (Super Admin)
  private revFilters(q: Record<string, string | undefined>) {
    const from = /^\d{4}-\d{2}-\d{2}$/.test(q.from ?? '') ? q.from! : new Date(Date.now() - 365 * 86400_000).toISOString().slice(0, 10);
    const to = /^\d{4}-\d{2}-\d{2}$/.test(q.to ?? '') ? q.to! : new Date().toISOString().slice(0, 10);
    const gran = (['month', 'quarter', 'year'] as const).includes(q.granularity as 'month') ? q.granularity as 'month' | 'quarter' | 'year' : 'month';
    return { from, to, gran, country: ['TN', 'FR', 'BE'].includes(q.country ?? '') ? q.country! : null, currency: q.currency === 'EUR' || q.currency === 'TND' ? q.currency : null, plan: q.plan?.slice(0, 60) || null, method: q.method && /^[A-Z_0-9]{2,20}$/.test(q.method) ? q.method : null };
  }

  /** Lignes d'encaissement (une ligne = un reglement confirme) : source unique des indicateurs ET de l'export, donc totaux identiques. */
  private async revLines(f: ReturnType<PaymentsController['revFilters']>) {
    return this.prisma.$queryRaw<{ id: string; paid_at: Date; amount: number; currency: string; method: string; reference: string | null; merchant: string; country: string; plan: string | null; plan_code: string | null; period_months: number; refunded: boolean; first: boolean }[]>(Prisma.sql`
      SELECT p.id, p.paid_at, p.amount_cents AS amount, p.currency::text AS currency, p.method::text AS method, p.reference, m.name AS merchant, m.country, pl.name AS plan, pl.code AS plan_code, s.period_months,
        EXISTS (SELECT 1 FROM payment_intents i WHERE i.payment_id = p.id AND i.status = 'REFUNDED') AS refunded,
        NOT EXISTS (SELECT 1 FROM payments p0 WHERE p0.subscription_id = p.subscription_id AND (p0.paid_at, p0.id) < (p.paid_at, p.id)) AS first
      FROM payments p JOIN subscriptions s ON s.id = p.subscription_id JOIN merchants m ON m.id = p.merchant_id LEFT JOIN plans pl ON pl.id = s.plan_id
      WHERE m.is_demo = false AND p.paid_at >= ${f.from}::date AND p.paid_at < (${f.to}::date + 1)
        ${f.country ? Prisma.sql`AND m.country = ${f.country}` : Prisma.empty} ${f.currency ? Prisma.sql`AND p.currency::text = ${f.currency}` : Prisma.empty}
        ${f.plan ? Prisma.sql`AND pl.code = ${f.plan}` : Prisma.empty} ${f.method ? Prisma.sql`AND p.method::text = ${f.method}` : Prisma.empty}
      ORDER BY p.paid_at DESC, p.id LIMIT 5000`);
  }

  @Get('admin/revenue') @Access('admin')
  async revenue(@Query() q: Record<string, string | undefined>) {
    const f = this.revFilters(q);
    const lines = await this.revLines(f);
    const cur = (c: string) => lines.filter((l) => l.currency === c);
    const per: Record<string, unknown> = {};
    const now = new Date();
    for (const c of f.currency ? [f.currency] : ['TND', 'EUR']) {
      const L = cur(c);
      const collected = L.reduce((n, l) => n + l.amount, 0), refunded = L.filter((l) => l.refunded).reduce((n, l) => n + l.amount, 0);
      const inv = await this.prisma.$queryRaw<{ s: bigint | null }[]>(Prisma.sql`SELECT coalesce(sum(i.amount_cents), 0) AS s FROM invoices i JOIN merchants m ON m.id = i.merchant_id WHERE m.is_demo = false AND i.status <> 'VOID' AND i.currency::text = ${c} AND i.issued_at >= ${f.from}::date AND i.issued_at < (${f.to}::date + 1) ${f.country ? Prisma.sql`AND m.country = ${f.country}` : Prisma.empty}`);
      const verifying = await this.prisma.paymentIntent.aggregate({ where: { status: 'SUBMITTED', currency: c as 'EUR' }, _sum: { amountCents: true }, _count: true });
      const bucket = (d: Date) => (f.gran === 'year' ? String(d.getUTCFullYear()) : f.gran === 'quarter' ? `${d.getUTCFullYear()}-T${Math.floor(d.getUTCMonth() / 3) + 1}` : d.toISOString().slice(0, 7));
      const series: Record<string, number> = {};
      for (const l of L.filter((x) => !x.refunded)) series[bucket(l.paid_at)] = (series[bucket(l.paid_at)] ?? 0) + l.amount;
      const subs = await this.prisma.subscription.findMany({ where: { currency: c as 'EUR', merchant: { isDemo: false, ...(f.country ? { country: f.country } : {}) } }, select: { status: true, paidPeriods: true, endAt: true, priceCents: true, discountCents: true, periodMonths: true, merchant: { select: { timezone: true } } } });
      const upcoming = subs.filter((s) => s.status === 'ACTIVE' && s.endAt && s.endAt > now && s.endAt < new Date(now.getTime() + 30 * 86400_000));
      per[c] = {
        invoiced: Number(inv[0].s ?? 0), collected, refunds: refunded, net: collected - refunded, pendingVerification: { amount: verifying._sum.amountCents ?? 0, count: verifying._count },
        paidActive: subs.filter((s) => s.status === 'ACTIVE').length, trialsRunning: subs.filter((s) => s.status === 'TRIAL').length,
        newSubscribers: L.filter((l) => l.first && !l.refunded).length, renewalsDone: L.filter((l) => !l.first && !l.refunded).length,
        renewalsUpcoming: { count: upcoming.length, expectedAmount: upcoming.reduce((n, s) => n + netCents(s, s.endAt!, s.merchant.timezone), 0) },
        unpaid: subs.filter((s) => ['PENDING_PAYMENT', 'EXPIRED'].includes(s.status) && s.paidPeriods > 0).length,
        series: Object.entries(series).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => ({ k, v })),
        byMethod: Object.entries(L.filter((l) => !l.refunded).reduce<Record<string, number>>((a, l) => ({ ...a, [l.method]: (a[l.method] ?? 0) + l.amount }), {})).map(([k, v]) => ({ k, v })),
      };
    }
    return {
      from: f.from, to: f.to, granularity: f.gran, perCurrency: per,
      lines: lines.slice(0, 500).map((l) => ({ id: l.id, paidAt: l.paid_at, amountCents: l.amount, currency: l.currency, method: l.method, reference: l.reference, merchant: l.merchant, country: l.country, plan: l.plan, periodMonths: l.period_months, refunded: l.refunded })),
      definitions: {
        invoiced: 'Chiffre d’affaires facturé : factures émises dans la période, hors factures annulées. Dépend de la date de facturation.',
        collected: 'Encaissements confirmés : règlements validés après rapprochement des fonds, à la date de règlement. Un justificatif en attente n’est jamais compté.',
        refunds: 'Règlements validés puis remboursés ou contestés (retirés des encaissements nets).',
        net: 'Encaissements nets = encaissements confirmés − remboursements. Un abonnement annuel encaissé à 200 € compte une seule fois, à la date du règlement.',
        pendingVerification: 'Montants déclarés par les commerces, en cours de vérification : à vérifier, pas encore de l’argent reçu.',
        unpaid: 'Impayés réellement échus : anciens clients payants dont l’échéance est dépassée. Un essai terminé sans souscription n’est pas un impayé.',
        access: 'La durée d’accès (3 ou 12 mois) est distincte de la date de facturation et de la date de règlement.',
        currencies: 'Les montants en DT et en euros sont séparés : aucune addition ni conversion.',
        scope: 'Abonnements uniquement : les commandes d’impression sont suivies séparément. Démonstrations exclues.',
      },
    };
  }

  @Get('admin/revenue.csv') @Access('admin')
  async revenueCsv(@Query() q: Record<string, string | undefined>, @Res() res: Response) {
    const f = this.revFilters(q);
    const lines = await this.revLines(f);
    const u = (c: string) => (c === 'TND' ? 1000 : 100);
    const rows: unknown[][] = [['date_reglement', 'commerce', 'pays', 'formule', 'duree_mois', 'moyen', 'reference', 'montant', 'devise', 'rembourse']];
    for (const l of lines) rows.push([l.paid_at.toISOString().slice(0, 10), l.merchant, l.country, l.plan ?? '', l.period_months, l.method, l.reference ?? '', (l.amount / u(l.currency)).toString(), l.currency, l.refunded ? 'oui' : 'non']);
    for (const c of ['TND', 'EUR']) { const t = lines.filter((l) => l.currency === c && !l.refunded).reduce((n, l) => n + l.amount, 0); rows.push(['TOTAL_ENCAISSE', '', '', '', '', '', '', (t / u(c)).toString(), c, '']); }
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="revenus.csv"', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }).send('﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n');
  }
}
void addMonthsCal;
