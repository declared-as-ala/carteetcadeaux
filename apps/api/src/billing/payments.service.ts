import { Inject, Injectable } from '@nestjs/common';
import { Currency, PaymentMethod, Prisma, Subscription } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { AppError } from '../common/errors';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma.service';
import { BillingService, accessEnd, addMonthsCal, currencyForCountry, netCents } from './billing.service';
import { ReferralService } from './referral.service';

type Tx = Prisma.TransactionClient;

/**
 * Moyens de reglement par pays de facturation. Aucune coordonnee n'est inventee : un moyen n'est VISIBLE que s'il est active,
 * marque « approuve » par le Super Admin et que tous ses champs obligatoires sont renseignes. PayPal exige une integration
 * officielle (identifiants marchands + notifications signees) qui n'est pas livree : il n'est jamais propose tant qu'elle n'existe pas.
 */
export const PAY_METHODS = {
  d17: { country: 'TN', pm: 'D17' as PaymentMethod, required: ['beneficiary', 'phone'], optional: ['qrNote'] },
  transfer_tn: { country: 'TN', pm: 'TRANSFER' as PaymentMethod, required: ['holder', 'bank', 'rib'], optional: [] as string[] },
  deposit: { country: 'TN', pm: 'BANK_DEPOSIT' as PaymentMethod, required: ['holder', 'bank', 'rib'], optional: [] as string[] },
  money_order: { country: 'TN', pm: 'MONEY_ORDER' as PaymentMethod, required: ['beneficiary', 'address'], optional: [] as string[] },
  transfer_eu: { country: 'EU', pm: 'TRANSFER' as PaymentMethod, required: ['holder', 'iban'], optional: ['bic'] },
  paypal: { country: 'EU', pm: 'PAYPAL' as PaymentMethod, required: ['account'], optional: [] as string[] },
} as const;
export type MethodCode = keyof typeof PAY_METHODS;
export interface MethodConf { enabled?: boolean; approved?: boolean; [k: string]: unknown }
export type PayConfig = Partial<Record<MethodCode, MethodConf>>;
export const PAYPAL_INTEGRATED = false;

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newRef = () => {
  const d = new Date(); const b = randomBytes(6);
  return `CC-${String(d.getUTCFullYear()).slice(2)}${String(d.getUTCMonth() + 1).padStart(2, '0')}-${[...b].map((x) => ALPHABET[x % ALPHABET.length]).join('')}`;
};

@Injectable()
export class PaymentsService {
  constructor(
    @Inject(PrismaService) private prisma: PrismaService,
    @Inject(AuditService) private audit: AuditService,
    @Inject(BillingService) private billing: BillingService,
    @Inject(ReferralService) private referrals: ReferralService,
  ) {}

  async config(): Promise<PayConfig> {
    const s = await this.prisma.platformSetting.findUnique({ where: { key: 'pay.config' } });
    return s && typeof s.value === 'object' && s.value ? (s.value as PayConfig) : {};
  }
  async retentionDays() {
    const s = await this.prisma.platformSetting.findUnique({ where: { key: 'pay.proofRetentionDays' } });
    const n = Number(s?.value); return Number.isInteger(n) && n >= 30 && n <= 3650 ? n : 365;
  }
  /** Un moyen est propose seulement s'il est active, approuve, complet, et (PayPal) reellement integre. */
  isVisible(code: MethodCode, c: MethodConf | undefined) {
    if (!c?.enabled || !c.approved) return false;
    if (code === 'paypal' && !PAYPAL_INTEGRATED) return false;
    return PAY_METHODS[code].required.every((k) => typeof c[k] === 'string' && (c[k] as string).trim().length > 0);
  }
  async methodsFor(country: string) {
    const area = country === 'TN' ? 'TN' : 'EU';
    const cfg = await this.config();
    return (Object.keys(PAY_METHODS) as MethodCode[]).filter((k) => PAY_METHODS[k].country === area && this.isVisible(k, cfg[k])).map((k) => {
      const c = cfg[k]!; const def = PAY_METHODS[k];
      return { code: k, fields: [...def.required, ...def.optional].filter((f) => typeof c[f] === 'string' && (c[f] as string).trim()).map((f) => ({ key: f, value: c[f] as string })) };
    });
  }

  /** Debut de la prochaine periode payante et montant exact a regler (remise comprise), dans la devise du contrat. */
  async due(sub: Subscription, tz: string, now = new Date()) {
    let start: Date | null;
    if (sub.status === 'TRIAL' && !sub.trialEndsAt) start = null; // apres l'ouverture du programme et l'essai de sept jours
    else { const cur = accessEnd(sub); start = cur && cur > now ? cur : now; }
    let amount = netCents(sub, start ?? now, tz);
    // Avant l'ouverture, la duree de la remise n'est pas encore datee : seule la premiere periode en beneficie (au plus `months` mensualites).
    if (!start && sub.promoCodeId && sub.discountCents > 0 && !sub.discountEndsAt && sub.paidPeriods === 0) {
      const promo = await this.prisma.promoCode.findUnique({ where: { id: sub.promoCodeId }, select: { months: true } });
      amount = Math.max(0, sub.priceCents - sub.discountCents * Math.min(promo?.months ?? 0, sub.periodMonths));
    }
    return { amountCents: amount, currency: sub.currency, periodMonths: sub.periodMonths, periodStart: start, periodEnd: start ? addMonthsCal(start, sub.periodMonths, tz) : null, periodNo: sub.paidPeriods + 1 };
  }

  /** Cree l'intention de reglement (ou renvoie celle deja ouverte pour le meme moyen et la meme echeance : aucun doublon). */
  async createIntent(merchantId: string, code: MethodCode) {
    const m = await this.prisma.merchant.findUniqueOrThrow({ where: { id: merchantId } });
    const visible = (await this.methodsFor(m.country)).find((x) => x.code === code);
    if (!visible) throw new AppError(409, 'MOYEN_INDISPONIBLE', 'Ce moyen de règlement n’est pas disponible pour votre pays de facturation.');
    const sub = await this.billing.current(merchantId);
    if (!sub || ['CANCELLED', 'PREPARATION'].includes(sub.status)) throw new AppError(409, 'ABONNEMENT_REQUIS', 'Aucun abonnement à régler.');
    if (sub.currency !== currencyForCountry(m.country)) throw new AppError(409, 'DEVISE_INCOHERENTE', 'La devise de votre contrat ne correspond pas à votre pays de facturation : contactez l’équipe.');
    const d = await this.due(sub, m.timezone);
    if (d.amountCents <= 0) throw new AppError(409, 'RIEN_A_REGLER', 'Aucun montant à régler pour cette échéance.');
    const open = await this.prisma.paymentIntent.findFirst({ where: { subscriptionId: sub.id, periodNo: d.periodNo, method: PAY_METHODS[code].pm, status: { in: ['PENDING', 'SUBMITTED'] } } });
    if (open) return open;
    for (let i = 0; i < 5; i++) {
      try {
        const it = await this.prisma.paymentIntent.create({ data: { reference: newRef(), subscriptionId: sub.id, merchantId, planId: sub.planId, method: PAY_METHODS[code].pm, amountCents: d.amountCents, currency: sub.currency as Currency, periodMonths: sub.periodMonths, periodNo: d.periodNo } });
        await this.audit.log({ merchantId, action: 'payment_intent.created', targetType: 'payment_intent', targetId: it.id, metadata: { method: code, amountCents: d.amountCents, currency: sub.currency, periodNo: d.periodNo } });
        return it;
      } catch (e) { if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e; }
    }
    throw new AppError(500, 'REFERENCE_INDISPONIBLE', 'Impossible de générer une référence : réessayez.');
  }

  sniffProof(buf: Buffer): { mime: string; ext: string } | null {
    if (buf.length > 3 * 1024 * 1024 || buf.length < 8) return null;
    if (buf.subarray(0, 4).toString('latin1') === '%PDF') return { mime: 'application/pdf', ext: 'pdf' };
    if (buf[0] === 0x89 && buf.subarray(1, 4).toString('latin1') === 'PNG') return { mime: 'image/png', ext: 'png' };
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
    return null;
  }

  async purgeProofs(now = new Date()) {
    const r = await this.prisma.paymentIntent.updateMany({ where: { proofData: { not: null }, proofPurgeAt: { lt: now } }, data: { proofData: null } });
    return r.count;
  }

  // ------------------------------------------------------------------------------------------------- validation par le Super Admin
  /**
   * Validation du reglement apres RAPPROCHEMENT des fonds recus. Une seule validation effective par echeance (index unique partiel +
   * verrou sur l'abonnement) ; montant inferieur = refuse (paiement partiel a rapprocher) ; superieur = valide avec « override » et signale.
   */
  async confirm(actorId: string, intentId: string, b: { receivedAmountCents: number; receivedAt: Date; override?: boolean }) {
    return this.prisma.$transaction(async (tx) => {
      const pre = await tx.paymentIntent.findUnique({ where: { id: intentId } });
      if (!pre) throw new AppError(404, 'REGLEMENT_INCONNU', 'Règlement introuvable.');
      await tx.$queryRaw`SELECT id FROM subscriptions WHERE id = ${pre.subscriptionId}::uuid FOR UPDATE`;
      const it = await tx.paymentIntent.findUniqueOrThrow({ where: { id: intentId } });
      if (!['PENDING', 'SUBMITTED'].includes(it.status)) throw new AppError(409, 'DEJA_TRAITE', `Ce règlement est déjà ${it.status === 'CONFIRMED' ? 'validé' : 'clos'}.`);
      const sub = await tx.subscription.findUniqueOrThrow({ where: { id: it.subscriptionId } });
      if (it.periodNo !== sub.paidPeriods + 1) {
        await tx.paymentIntent.update({ where: { id: it.id }, data: { anomaly: 'DOUBLE_ECHEANCE' } });
        throw new AppError(409, 'ECHEANCE_DEJA_REGLEE', 'Cette échéance est déjà réglée : ce règlement est un doublon à rapprocher (remboursement ou report), il ne prolonge pas une seconde fois.');
      }
      if (b.receivedAmountCents < it.amountCents) {
        await tx.paymentIntent.update({ where: { id: it.id }, data: { anomaly: 'PARTIEL', receivedAmountCents: b.receivedAmountCents } });
        throw new AppError(409, 'PAIEMENT_PARTIEL', `Montant reçu inférieur au montant dû (${b.receivedAmountCents} < ${it.amountCents}) : règlement partiel à rapprocher, aucune prolongation.`);
      }
      let anomaly: string | null = null;
      if (b.receivedAmountCents > it.amountCents) {
        if (!b.override) throw new AppError(409, 'PAIEMENT_EXCEDENTAIRE', 'Montant reçu supérieur au montant dû : confirmez explicitement pour valider et signaler l’excédent.');
        anomaly = 'EXCEDENTAIRE';
      }
      const pay = await this.billing.recordPayment(actorId, sub.id, { amountCents: b.receivedAmountCents, method: it.method, paidAt: b.receivedAt, reference: it.reference, note: `Règlement ${it.reference}`, extendPeriod: true }, tx);
      await tx.paymentIntent.update({ where: { id: it.id }, data: { status: 'CONFIRMED', decidedById: actorId, decidedAt: new Date(), receivedAmountCents: b.receivedAmountCents, anomaly, paymentId: pay.id } });
      const referrerId = await this.referrals.onPaymentConfirmed(tx, sub.merchantId, pay.id, b.receivedAmountCents, sub.paidPeriods === 0);
      await this.referrals.applyCredits(tx, sub.merchantId); // mois en attente du payeur lui-meme (s il est parrain)
      if (referrerId) await this.referrals.applyCredits(tx, referrerId); // mois du parrain du payeur
      await this.audit.log({ actorUserId: actorId, merchantId: sub.merchantId, action: 'payment_intent.confirmed', targetType: 'payment_intent', targetId: it.id, metadata: { amountCents: b.receivedAmountCents, anomaly, paymentId: pay.id } }, tx);
      return { ok: true, paymentId: pay.id, anomaly };
    });
  }

  /**
   * Enregistrement MANUEL d'un reglement effectivement recu HORS SITE (seule voie de prolongation). Une seule validation par echeance :
   * `expectedPeriodNo` (l'echeance affichee a l'ecran) est controle sous verrou, et l'index unique partiel refuse un second reglement
   * confirme pour la meme echeance. Montant inferieur = refuse ; superieur = valide avec `override` et signale. Parrainage declenche une seule fois.
   */
  async recordManual(actorId: string, subscriptionId: string, b: { amountCents: number; method: PaymentMethod; paidAt: Date; reference?: string | null; note?: string | null; expectedPeriodNo?: number; override?: boolean }) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM subscriptions WHERE id = ${subscriptionId}::uuid FOR UPDATE`;
      const sub = await tx.subscription.findUnique({ where: { id: subscriptionId } });
      if (!sub) throw new AppError(404, 'ABONNEMENT_INCONNU', 'Abonnement introuvable.');
      const tz = (await tx.merchant.findUniqueOrThrow({ where: { id: sub.merchantId }, select: { timezone: true } })).timezone;
      const periodNo = sub.paidPeriods + 1;
      if (b.expectedPeriodNo !== undefined && b.expectedPeriodNo !== periodNo) {
        throw new AppError(409, 'ECHEANCE_DEJA_REGLEE', 'Cette échéance est déjà réglée (ou l’écran n’est plus à jour) : rechargez la page avant d’enregistrer un autre règlement. Rien n’a été prolongé.');
      }
      const d = await this.due(sub, tz);
      if (b.amountCents < d.amountCents) throw new AppError(409, 'PAIEMENT_PARTIEL', `Montant reçu inférieur au montant dû (${b.amountCents} < ${d.amountCents}) : règlement partiel à rapprocher, aucune prolongation.`);
      let anomaly: string | null = null;
      if (b.amountCents > d.amountCents) {
        if (!b.override) throw new AppError(409, 'PAIEMENT_EXCEDENTAIRE', 'Montant reçu supérieur au montant dû : confirmez explicitement pour enregistrer et signaler l’excédent.');
        anomaly = 'EXCEDENTAIRE';
      }
      const pay = await this.billing.recordPayment(actorId, sub.id, { amountCents: b.amountCents, method: b.method, paidAt: b.paidAt, reference: b.reference ?? null, note: b.note ?? 'Règlement reçu hors site', extendPeriod: true }, tx);
      await tx.paymentIntent.create({ data: { reference: newRef(), subscriptionId: sub.id, merchantId: sub.merchantId, planId: sub.planId, method: b.method, amountCents: d.amountCents, currency: sub.currency, periodMonths: sub.periodMonths, periodNo, status: 'CONFIRMED',
        declaredPaidAt: b.paidAt, operationRef: b.reference ?? null, decidedById: actorId, decidedAt: new Date(), receivedAmountCents: b.amountCents, anomaly, paymentId: pay.id } });
      const referrerId = await this.referrals.onPaymentConfirmed(tx, sub.merchantId, pay.id, b.amountCents, sub.paidPeriods === 0);
      await this.referrals.applyCredits(tx, sub.merchantId);
      if (referrerId) await this.referrals.applyCredits(tx, referrerId);
      await this.audit.log({ actorUserId: actorId, merchantId: sub.merchantId, action: 'payment.manual_confirmed', targetType: 'payment', targetId: pay.id, metadata: { amountCents: b.amountCents, method: b.method, periodNo, anomaly } }, tx);
      return { payment: pay, periodNo, anomaly };
    });
  }

  async reject(actorId: string, intentId: string, reason: string) {
    const it = await this.prisma.paymentIntent.findUnique({ where: { id: intentId } });
    if (!it) throw new AppError(404, 'REGLEMENT_INCONNU', 'Règlement introuvable.');
    if (!['PENDING', 'SUBMITTED'].includes(it.status)) throw new AppError(409, 'DEJA_TRAITE', 'Ce règlement est déjà clos.');
    await this.prisma.paymentIntent.update({ where: { id: it.id }, data: { status: 'REJECTED', rejectionReason: reason, decidedById: actorId, decidedAt: new Date() } });
    await this.audit.log({ actorUserId: actorId, merchantId: it.merchantId, action: 'payment_intent.rejected', targetType: 'payment_intent', targetId: it.id, metadata: { reason } });
    return { ok: true };
  }

  /** Remboursement : trace, et si ce reglement avait declenche un mois de parrainage, le dossier est SIGNALE (jamais retire en silence). */
  async refund(actorId: string, intentId: string, reason: string) {
    return this.prisma.$transaction(async (tx) => {
      const it = await tx.paymentIntent.findUnique({ where: { id: intentId } });
      if (!it) throw new AppError(404, 'REGLEMENT_INCONNU', 'Règlement introuvable.');
      if (it.status !== 'CONFIRMED') throw new AppError(409, 'NON_REMBOURSABLE', 'Seul un règlement validé peut être remboursé.');
      await tx.paymentIntent.update({ where: { id: it.id }, data: { status: 'REFUNDED', rejectionReason: reason, decidedById: actorId, decidedAt: new Date() } });
      if (it.paymentId) await this.referrals.flagIfRewardedBy(tx, it.paymentId, `Règlement ${it.reference} remboursé ou contesté : ${reason}`);
      await this.audit.log({ actorUserId: actorId, merchantId: it.merchantId, action: 'payment_intent.refunded', targetType: 'payment_intent', targetId: it.id, metadata: { reason } }, tx);
      return { ok: true };
    });
  }
}
