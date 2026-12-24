import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { AppError } from '../common/errors';
import { PrismaService } from '../prisma.service';
import { addMonthsCal } from './billing.service';

type Tx = Prisma.TransactionClient;
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const normalizeRef = (c: string) => c.trim().toUpperCase().replace(/\s+/g, '');

/**
 * Parrainage entre commercants : un mois calendaire offert au parrain pour chaque filleul dont le PREMIER paiement positif est
 * confirme (trimestriel ou annuel). Inscription, essai, justificatif ou renouvellement ne declenchent rien. Contrainte d'unicite en base :
 * un seul parrain par filleul, un seul credit par filleul, un seul reglement a l'origine d'une attribution.
 */
@Injectable()
export class ReferralService {
  constructor(@Inject(PrismaService) private prisma: PrismaService) {}

  async codeFor(merchantId: string) {
    const m = await this.prisma.merchant.findUniqueOrThrow({ where: { id: merchantId }, select: { referralCode: true } });
    if (m.referralCode) return m.referralCode;
    for (let i = 0; i < 8; i++) {
      const code = [...randomBytes(7)].map((x) => ALPHABET[x % ALPHABET.length]).join('');
      try { const u = await this.prisma.merchant.update({ where: { id: merchantId }, data: { referralCode: code } }); return u.referralCode!; }
      catch (e) { if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e; }
    }
    throw new AppError(500, 'CODE_INDISPONIBLE', 'Impossible de générer le code : réessayez.');
  }

  /** Valide un code de parrainage a l'inscription (sans rien creer). Renvoie le commerce parrain. */
  async resolve(rawCode: string, refereeEmail?: string) {
    const code = normalizeRef(rawCode);
    const referrer = code ? await this.prisma.merchant.findUnique({ where: { referralCode: code }, select: { id: true, name: true, status: true, memberships: { where: { role: 'MANAGER' }, select: { user: { select: { normalizedEmail: true } } } } } }) : null;
    if (!referrer) throw new AppError(404, 'PARRAINAGE_INCONNU', 'Code de parrainage inconnu.');
    if (refereeEmail && referrer.memberships.some((m) => m.user.normalizedEmail === refereeEmail.trim().toLowerCase())) throw new AppError(409, 'AUTO_PARRAINAGE', 'Un commerce ne peut pas se parrainer lui-même.');
    return { id: referrer.id, code };
  }

  /** Rattache le filleul (a l'inscription, dans la meme transaction). Un seul parrain par nouveau commerce. */
  async attach(tx: Tx, refereeMerchantId: string, referrerMerchantId: string, code: string) {
    if (refereeMerchantId === referrerMerchantId) throw new AppError(409, 'AUTO_PARRAINAGE', 'Un commerce ne peut pas se parrainer lui-même.');
    await tx.referral.create({ data: { referrerMerchantId, refereeMerchantId, code } });
  }

  /** Appelee dans la transaction de validation d'un reglement : le premier paiement positif du filleul cree UN credit d'un mois. */
  async onPaymentConfirmed(tx: Tx, merchantId: string, paymentId: string, amountCents: number, isFirstPayment: boolean): Promise<string | null> {
    if (!isFirstPayment || amountCents <= 0) return null;
    const r = await tx.referral.findUnique({ where: { refereeMerchantId: merchantId } });
    if (!r || r.status !== 'PENDING') return null;
    const claimed = await tx.referral.updateMany({ where: { id: r.id, status: 'PENDING' }, data: { status: 'REWARDED', rewardPaymentId: paymentId, rewardedAt: new Date() } });
    if (claimed.count !== 1) return null; // confirmation simultanee ou repetee : aucun second credit
    await tx.referralCredit.createMany({ data: [{ referralId: r.id, referrerMerchantId: r.referrerMerchantId, months: 1 }], skipDuplicates: true });
    return r.referrerMerchantId;
  }

  /**
   * Applique les mois en attente du parrain a SA fin de droits acquise (prolongation de service, jamais un encaissement). Sans periode payante
   * en cours, le credit est conserve pour sa prochaine periode payee.
   */
  async applyCredits(tx: Tx, referrerMerchantId: string) {
    const credits = await tx.referralCredit.findMany({ where: { referrerMerchantId, status: 'PENDING' }, orderBy: { createdAt: 'asc' } });
    if (!credits.length) return 0;
    const sub = await tx.subscription.findFirst({ where: { merchantId: referrerMerchantId, status: 'ACTIVE', endAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' } });
    if (!sub) return 0;
    await tx.$queryRaw`SELECT id FROM subscriptions WHERE id = ${sub.id}::uuid FOR UPDATE`;
    const tz = (await tx.merchant.findUniqueOrThrow({ where: { id: referrerMerchantId }, select: { timezone: true } })).timezone;
    let end = (await tx.subscription.findUniqueOrThrow({ where: { id: sub.id } })).endAt!;
    let n = 0;
    for (const c of credits) {
      const claimed = await tx.referralCredit.updateMany({ where: { id: c.id, status: 'PENDING' }, data: { status: 'APPLIED', appliedAt: new Date() } });
      if (claimed.count !== 1) continue;
      end = addMonthsCal(end, c.months, tz);
      await tx.referralCredit.update({ where: { id: c.id }, data: { appliedUntil: end } });
      n++;
    }
    if (n) {
      await tx.subscription.update({ where: { id: sub.id }, data: { endAt: end, renewAt: end, reminderSentAt: null } });
      await tx.subscriptionEvent.create({ data: { subscriptionId: sub.id, kind: 'referral_months_applied', metadata: { months: n, until: end.toISOString() } } });
    }
    return n;
  }

  /** Remboursement/litige du premier reglement d'un filleul : le dossier est signale, aucun droit n'est retire en silence. */
  async flagIfRewardedBy(tx: Tx, paymentId: string, reason: string) {
    await tx.referral.updateMany({ where: { rewardPaymentId: paymentId }, data: { status: 'FLAGGED', flagReason: reason } });
  }
}
