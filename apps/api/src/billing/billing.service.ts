import { Inject, Injectable } from '@nestjs/common';
import { BillingInterval, Currency, PaymentMethod, Prisma, SubStatus, SubscriptionStatus } from '@prisma/client';
import { AppError } from '../common/errors';
import { AuditService } from '../common/audit.service';
import { MailService } from '../common/mail.service';
import { PrismaService } from '../prisma.service';
import { AppConfig } from '../config';
import { TemplatesService } from '../marketing/templates.service';

type Tx = Prisma.TransactionClient;

/** Transitions d'abonnement autorisees (la suspension et la resiliation n'effacent jamais aucune donnee). */
export const SUB_TRANSITIONS: Record<SubStatus, SubStatus[]> = {
  PREPARATION: ['TRIAL', 'ACTIVE', 'PENDING_PAYMENT', 'CANCELLED'],
  TRIAL: ['ACTIVE', 'PENDING_PAYMENT', 'EXPIRED', 'SUSPENDED', 'CANCELLED'],
  ACTIVE: ['PENDING_PAYMENT', 'EXPIRED', 'SUSPENDED', 'CANCELLED'],
  PENDING_PAYMENT: ['ACTIVE', 'EXPIRED', 'SUSPENDED', 'CANCELLED'],
  EXPIRED: ['ACTIVE', 'PENDING_PAYMENT', 'CANCELLED'],
  SUSPENDED: ['ACTIVE', 'PENDING_PAYMENT', 'CANCELLED'],
  CANCELLED: ['PREPARATION', 'TRIAL', 'ACTIVE'], // reactivation commerciale explicite
};

/** Statut historique affiche sur la fiche commerce (colonne merchants.subscription_status, conservee). */
export const LEGACY: Record<SubStatus, SubscriptionStatus> = {
  PREPARATION: 'NONE', TRIAL: 'TRIAL', ACTIVE: 'ACTIVE', PENDING_PAYMENT: 'PAST_DUE', EXPIRED: 'PAST_DUE', SUSPENDED: 'PAST_DUE', CANCELLED: 'CANCELLED',
};

/** Prix net du mois dont la periode commence a `at` : la remise promotionnelle s'arrete a `discountEndsAt` (null = sans limite). */
export const netCents = (s: { priceCents: number; discountCents: number; discountEndsAt?: Date | null }, at: Date = new Date()) =>
  Math.max(0, s.priceCents - (s.discountEndsAt && at >= s.discountEndsAt ? 0 : s.discountCents));

export const addPeriod = (d: Date, interval: BillingInterval) => {
  const x = new Date(d);
  if (interval === 'YEARLY') x.setUTCFullYear(x.getUTCFullYear() + 1); else x.setUTCMonth(x.getUTCMonth() + 1);
  return x;
};
/** Date et heure de fin dans le fuseau du commerce. */
export const fmtEnd = (d: Date, tz: string) => new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeStyle: 'short', timeZone: tz }).format(d);
export const money = (cents: number, cur: Currency) =>
  new Intl.NumberFormat(cur === 'TND' ? 'fr-TN' : 'fr-FR', { style: 'currency', currency: cur, minimumFractionDigits: cur === 'TND' ? 3 : 2 }).format(cur === 'TND' ? cents / 1000 : cents / 100);
/** Devise de facturation deduite du PAYS du commerce (jamais de la langue) : Tunisie -> TND, Europe (FR, BE) -> EUR. */
export const currencyForCountry = (country: string | null | undefined): Currency => (country === 'TN' ? 'TND' : 'EUR');
/** Duree d'essai par defaut : parametre `trial.days`, sinon 3 jours (decision validee). */
export async function defaultTrialDays(t: { platformSetting: { findUnique: (a: { where: { key: string } }) => Promise<{ value: unknown } | null> } }) {
  const s = await t.platformSetting.findUnique({ where: { key: 'trial.days' } });
  const n = Number(s?.value);
  return Number.isInteger(n) && n >= 0 && n <= 365 ? n : 3;
}
/** Unite mineure : centimes pour EUR, millimes pour TND (1 TND = 1000 millimes). */
export const minorUnit = (cur: Currency) => (cur === 'TND' ? 1000 : 100);

@Injectable()
export class BillingService {
  constructor(
    @Inject(PrismaService) private prisma: PrismaService,
    @Inject(AuditService) private audit: AuditService,
    @Inject(MailService) private mail: MailService,
    @Inject('CONFIG') private cfg: AppConfig,
    @Inject(TemplatesService) private tpl: TemplatesService,
  ) {}

  /** Abonnement courant d'un commerce (le plus recent non resilie, sinon le plus recent). */
  async current(merchantId: string, tx: Tx | PrismaService = this.prisma) {
    return (await tx.subscription.findFirst({ where: { merchantId, status: { not: 'CANCELLED' } }, orderBy: { createdAt: 'desc' }, include: { plan: true } }))
      ?? (await tx.subscription.findFirst({ where: { merchantId }, orderBy: { createdAt: 'desc' }, include: { plan: true } }));
  }

  async create(actorId: string | null, merchantId: string, b: { planId?: string | null; status: SubStatus; interval?: BillingInterval; priceCents?: number; currency?: Currency; trialDays?: number; discountCents?: number; discountNote?: string | null; startAt?: Date }, tx?: Tx) {
    const run = async (t: Tx) => {
      const plan = b.planId ? await t.plan.findUnique({ where: { id: b.planId } }) : null;
      if (b.planId && !plan) throw new AppError(404, 'OFFRE_INCONNUE', 'Offre introuvable.');
      const merchant = await t.merchant.findUniqueOrThrow({ where: { id: merchantId }, select: { country: true, status: true } });
      const currency = b.currency ?? plan?.currency ?? currencyForCountry(merchant.country);
      if (plan && plan.currency !== currencyForCountry(merchant.country) && !b.currency) {
        throw new AppError(409, 'OFFRE_DEVISE', `Cette offre est en ${plan.currency} : elle ne correspond pas au pays de facturation du commerce.`);
      }
      const interval = b.interval ?? plan?.interval ?? 'MONTHLY';
      const start = b.startAt ?? new Date();
      const trialDays = b.trialDays ?? plan?.trialDays ?? (await defaultTrialDays(t));
      // L'essai (72 h pour 3 jours) ne demarre qu'a la premiere activation EFFECTIVE du commerce : rien n'est consomme
      // pendant la preparation. Il ne redemarre jamais ensuite (trialEndsAt n'est jamais remis a null).
      const trialEndsAt = b.status === 'TRIAL' && trialDays > 0 && merchant.status === 'ACTIVE' ? new Date(start.getTime() + trialDays * 86400_000) : null;
      const sub = await t.subscription.create({ data: {
        merchantId, planId: plan?.id ?? null, status: b.status, interval,
        priceCents: b.priceCents ?? plan?.priceCents ?? 0, currency, trialDays: b.status === 'TRIAL' ? trialDays : 0,
        discountCents: b.discountCents ?? 0, discountNote: b.discountNote ?? null,
        trialEndsAt, startAt: b.status === 'PREPARATION' ? null : start,
        renewAt: b.status === 'TRIAL' ? trialEndsAt : b.status === 'ACTIVE' ? addPeriod(start, interval) : null,
        endAt: b.status === 'ACTIVE' ? addPeriod(start, interval) : trialEndsAt,
      } });
      await t.subscriptionEvent.create({ data: { subscriptionId: sub.id, actorUserId: actorId, kind: 'created', toStatus: sub.status, metadata: { planId: plan?.id ?? null, priceCents: sub.priceCents, currency: sub.currency } } });
      await t.merchant.update({ where: { id: merchantId }, data: { subscriptionStatus: LEGACY[sub.status] } });
      await this.audit.log({ actorUserId: actorId, merchantId, action: 'subscription.created', targetType: 'subscription', targetId: sub.id, metadata: { status: sub.status } }, t);
      return sub;
    };
    return tx ? run(tx) : this.prisma.$transaction(run);
  }

  async changeStatus(actorId: string | null, subscriptionId: string, to: SubStatus, reason?: string) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM subscriptions WHERE id = ${subscriptionId}::uuid FOR UPDATE`;
      const s = await tx.subscription.findUnique({ where: { id: subscriptionId } });
      if (!s) throw new AppError(404, 'ABONNEMENT_INCONNU', 'Abonnement introuvable.');
      if (s.status === to) return s;
      if (!SUB_TRANSITIONS[s.status].includes(to)) throw new AppError(409, 'TRANSITION_INTERDITE', `Passage ${s.status} → ${to} interdit.`);
      const now = new Date();
      const data: Prisma.SubscriptionUpdateInput = { status: to };
      if (to === 'ACTIVE' && (!s.endAt || s.endAt < now)) { data.startAt = s.startAt ?? now; data.endAt = addPeriod(now, s.interval); data.renewAt = data.endAt; data.reminderSentAt = null; }
      if (to === 'CANCELLED') data.cancelledAt = now;
      if (to === 'TRIAL' && !s.trialEndsAt) {
        const m = await tx.merchant.findUniqueOrThrow({ where: { id: s.merchantId }, select: { status: true } });
        const days = s.trialDays || (await defaultTrialDays(tx));
        data.trialDays = days;
        if (m.status === 'ACTIVE') { data.trialEndsAt = new Date(now.getTime() + days * 86400_000); data.renewAt = data.trialEndsAt; }
      }
      const u = await tx.subscription.update({ where: { id: s.id }, data });
      await tx.subscriptionEvent.create({ data: { subscriptionId: s.id, actorUserId: actorId, kind: 'status_changed', fromStatus: s.status, toStatus: to, metadata: reason ? { reason } : undefined } });
      await tx.merchant.update({ where: { id: s.merchantId }, data: { subscriptionStatus: LEGACY[to] } });
      await this.audit.log({ actorUserId: actorId, merchantId: s.merchantId, action: 'subscription.status_changed', targetType: 'subscription', targetId: s.id, metadata: { from: s.status, to } }, tx);
      return u;
    });
  }

/**
   * Demarre l'essai en attente au moment de la premiere activation effective du commerce (idempotent : un essai deja
   * demarre n'est jamais relance, meme apres suspension puis reactivation).
   */
  async startTrialIfPending(actorId: string | null, merchantId: string, tx: Tx) {
    const s = await tx.subscription.findFirst({ where: { merchantId, status: 'TRIAL', trialEndsAt: null }, orderBy: { createdAt: 'desc' } });
    if (!s) return null;
    const now = new Date();
    const days = s.trialDays || (await defaultTrialDays(tx));
    const end = new Date(now.getTime() + days * 86400_000);
    // Remise promotionnelle : sa duree (en mensualites) court a partir de la fin de l'essai.
    let discountEndsAt: Date | null | undefined;
    if (s.promoCodeId && s.discountCents > 0) {
      const promo = await tx.promoCode.findUnique({ where: { id: s.promoCodeId }, select: { months: true } });
      if (promo) { discountEndsAt = new Date(end); discountEndsAt.setUTCMonth(discountEndsAt.getUTCMonth() + promo.months); }
    }
    await tx.subscription.update({ where: { id: s.id }, data: { trialDays: days, trialEndsAt: end, renewAt: end, startAt: s.startAt ?? now, reminderSentAt: null, ...(discountEndsAt ? { discountEndsAt } : {}) } });
    await tx.subscriptionEvent.create({ data: { subscriptionId: s.id, actorUserId: actorId, kind: 'trial_started', metadata: { endsAt: end.toISOString(), days } } });
    return end;
  }

  /** Numero de facture sequentiel par annee (CC-2026-00001). Unicite garantie par contrainte + nouvel essai. */
  private async nextInvoiceNumber(tx: Tx) {
    const y = new Date().getUTCFullYear();
    const last = await tx.invoice.findFirst({ where: { number: { startsWith: `CC-${y}-` } }, orderBy: { number: 'desc' }, select: { number: true } });
    const n = last ? Number(last.number.split('-')[2]) + 1 : 1;
    return `CC-${y}-${String(n).padStart(5, '0')}`;
  }

  async issueInvoice(actorId: string | null, subscriptionId: string, tx?: Tx) {
    const run = async (t: Tx) => {
      await t.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"invoice-number"}))`;
      const s = await t.subscription.findUniqueOrThrow({ where: { id: subscriptionId }, include: { plan: true } });
      const start = s.endAt && s.endAt > new Date() ? s.endAt : new Date();
      const amount = netCents(s, start);
      const inv = await t.invoice.create({ data: {
        number: await this.nextInvoiceNumber(t), subscriptionId: s.id, merchantId: s.merchantId, amountCents: amount, currency: s.currency,
        periodStart: start, periodEnd: addPeriod(start, s.interval), dueAt: new Date(Date.now() + 15 * 86400_000),
        label: `${s.plan?.name ?? 'Abonnement Carte & Cadeaux'} — ${s.interval === 'YEARLY' ? 'annuel' : 'mensuel'}`,
      } });
      await t.subscriptionEvent.create({ data: { subscriptionId: s.id, actorUserId: actorId, kind: 'invoice_issued', metadata: { invoiceId: inv.id, number: inv.number, amountCents: amount } } });
      return inv;
    };
    return tx ? run(tx) : this.prisma.$transaction(run);
  }

  /**
   * Enregistrement MANUEL d'un paiement encaisse (especes, virement, cheque...). Associe a une facture ouverte (creee si besoin),
   * prolonge la periode et active l'abonnement. Aucun prelevement automatique n'existe.
   */
  async recordPayment(actorId: string, subscriptionId: string, p: { amountCents: number; method: PaymentMethod; paidAt: Date; reference?: string | null; note?: string | null; invoiceId?: string | null; extendPeriod: boolean }) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM subscriptions WHERE id = ${subscriptionId}::uuid FOR UPDATE`;
      const s = await tx.subscription.findUnique({ where: { id: subscriptionId } });
      if (!s) throw new AppError(404, 'ABONNEMENT_INCONNU', 'Abonnement introuvable.');
      if (p.amountCents <= 0) throw new AppError(400, 'MONTANT_INVALIDE', 'Montant invalide.');
      let invoice = p.invoiceId ? await tx.invoice.findFirst({ where: { id: p.invoiceId, subscriptionId } }) : await tx.invoice.findFirst({ where: { subscriptionId, status: 'ISSUED' }, orderBy: { issuedAt: 'asc' } });
      if (p.invoiceId && !invoice) throw new AppError(404, 'FACTURE_INCONNUE', 'Facture introuvable.');
      if (invoice?.status === 'VOID') throw new AppError(409, 'FACTURE_ANNULEE', 'Cette facture est annulée.');
      if (!invoice && p.extendPeriod) invoice = await this.issueInvoice(actorId, subscriptionId, tx);
      const pay = await tx.payment.create({ data: {
        subscriptionId, merchantId: s.merchantId, invoiceId: invoice?.id ?? null, amountCents: p.amountCents, currency: s.currency,
        method: p.method, reference: p.reference ?? null, note: p.note ?? null, paidAt: p.paidAt, recordedById: actorId,
      } });
      if (invoice) {
        const paid = await tx.payment.aggregate({ where: { invoiceId: invoice.id }, _sum: { amountCents: true } });
        if ((paid._sum.amountCents ?? 0) >= invoice.amountCents) await tx.invoice.update({ where: { id: invoice.id }, data: { status: 'PAID' } });
      }
      if (p.extendPeriod) {
        const base = s.endAt && s.endAt > new Date() ? s.endAt : new Date();
        const end = addPeriod(base, s.interval);
        await tx.subscription.update({ where: { id: s.id }, data: { status: 'ACTIVE', startAt: s.startAt ?? new Date(), endAt: end, renewAt: end, reminderSentAt: null } });
        await tx.merchant.update({ where: { id: s.merchantId }, data: { subscriptionStatus: 'ACTIVE' } });
        if (s.status !== 'ACTIVE') await tx.subscriptionEvent.create({ data: { subscriptionId: s.id, actorUserId: actorId, kind: 'status_changed', fromStatus: s.status, toStatus: 'ACTIVE', metadata: { cause: 'payment' } } });
      }
      await tx.subscriptionEvent.create({ data: { subscriptionId: s.id, actorUserId: actorId, kind: 'payment_recorded', metadata: { paymentId: pay.id, amountCents: p.amountCents, method: p.method } } });
      await this.audit.log({ actorUserId: actorId, merchantId: s.merchantId, action: 'payment.recorded', targetType: 'payment', targetId: pay.id, metadata: { amountCents: p.amountCents, currency: s.currency, method: p.method } }, tx);
      return pay;
    });
  }

  /**
   * Taches periodiques (idempotentes) : fin d'essai / echeance depassee -> en attente de paiement ; impaye au-dela du delai
   * de grace -> expire ; rappel par e-mail aux gerants 7 jours avant l'echeance. Ne suspend JAMAIS un commerce
   * automatiquement (decision manuelle du Super Admin) et ne touche a aucun solde.
   */
  async runLifecycle(now = new Date(), graceDays = 15) {
    let changed = 0, reminders = 0;
    const due = await this.prisma.subscription.findMany({ where: { OR: [
      { status: 'TRIAL', trialEndsAt: { lt: now } },
      { status: 'ACTIVE', endAt: { lt: now } },
    ] }, select: { id: true } });
    for (const d of due) { await this.changeStatus(null, d.id, 'PENDING_PAYMENT', 'échéance dépassée').catch(() => undefined); changed++; }
    const unpaid = await this.prisma.subscription.findMany({ where: { status: 'PENDING_PAYMENT', updatedAt: { lt: new Date(now.getTime() - graceDays * 86400_000) } }, select: { id: true } });
    for (const d of unpaid) { await this.changeStatus(null, d.id, 'EXPIRED', `impayé depuis plus de ${graceDays} jours`).catch(() => undefined); changed++; }

    // Rappel : 24 h avant la fin d'un essai, 7 jours avant l'echeance d'un abonnement actif.
    const soon = await this.prisma.subscription.findMany({
      where: { reminderSentAt: null, OR: [
        { status: 'TRIAL', trialEndsAt: { gt: now, lt: new Date(now.getTime() + 24 * 3600_000) } },
        { status: 'ACTIVE', renewAt: { gt: now, lt: new Date(now.getTime() + 7 * 86400_000) } },
      ] },
      include: { merchant: { select: { name: true, timezone: true, memberships: { where: { role: 'MANAGER', status: 'ACTIVE' }, select: { user: { select: { email: true, locale: true } } } } } } },
    });
    for (const s of soon) {
      const claimed = await this.prisma.subscription.updateMany({ where: { id: s.id, reminderSentAt: null }, data: { reminderSentAt: now } });
      if (claimed.count !== 1) continue;
      for (const m of s.merchant.memberships) {
        const tplContent = s.status === 'TRIAL' ? await this.tpl.content('TRIAL_REMINDER', m.user.locale, { merchantName: s.merchant.name, endDate: fmtEnd(s.trialEndsAt ?? s.renewAt!, s.merchant.timezone), amount: money(netCents(s, s.trialEndsAt ?? s.renewAt!), s.currency) }) : null;
        await this.mail.deliver(m.user.email, {
          subject: `${s.status === 'TRIAL' ? 'Votre essai' : 'Votre abonnement'} arrive à échéance`, eyebrow: 'Abonnement',
          title: s.status === 'TRIAL' ? 'Votre période d’essai se termine bientôt' : 'Votre abonnement arrive à échéance',
          ...(tplContent ?? {}),
          paragraphs: tplContent?.paragraphs ?? [s.status === 'TRIAL' ? `L’essai gratuit de ${s.merchant.name} se termine le ${fmtEnd(s.trialEndsAt ?? s.renewAt!, s.merchant.timezone)}. Pour continuer, réglez l’abonnement mensuel (${money(netCents(s, s.trialEndsAt ?? s.renewAt!), s.currency)}) par virement ou autre moyen convenu avec l’équipe.` : `L’abonnement Carte & Cadeaux de ${s.merchant.name} arrive à échéance le ${fmtEnd(s.renewAt!, s.merchant.timezone)}.`, 'Vos cartes, clients et cadeaux sont conservés dans tous les cas.'],
          facts: [['Commerce', s.merchant.name], ['Fin', fmtEnd((s.status === 'TRIAL' ? s.trialEndsAt : s.renewAt) ?? s.renewAt!, s.merchant.timezone)]],
          cta: { label: 'Ouvrir mon espace', url: `${this.cfg.publicBaseUrl}/pro/abonnement` },
          footnote: 'Message de service lié à votre abonnement.',
        });
      }
      await this.prisma.subscriptionEvent.create({ data: { subscriptionId: s.id, kind: 'reminder_sent', metadata: { recipients: s.merchant.memberships.length } } });
      reminders++;
    }
    return { changed, reminders };
  }
}
