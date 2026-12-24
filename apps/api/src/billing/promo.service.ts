import { Inject, Injectable } from '@nestjs/common';
import { Currency, Plan, Prisma, PromoCode } from '@prisma/client';
import { AppError } from '../common/errors';
import { PrismaService } from '../prisma.service';

type Tx = Prisma.TransactionClient;
export const normalizeCode = (c: string) => c.trim().toUpperCase().replace(/\s+/g, '');
export const CODE_RE = /^[A-Z0-9_-]{3,24}$/;

/** Remise mensuelle (unite mineure : centimes EUR, millimes TND), jamais superieure au prix ni negative. */
export function discountFor(promo: Pick<PromoCode, 'percentOff' | 'amountOffCents'>, priceCents: number) {
  const raw = promo.percentOff != null ? Math.round((priceCents * promo.percentOff) / 100) : (promo.amountOffCents ?? 0);
  return Math.max(0, Math.min(raw, priceCents));
}

/**
 * Codes promotionnels des NOUVEAUX abonnements uniquement (jamais une impression ni une carte de fidelite).
 * Un apercu ou un abandon ne consomme rien : la consommation est atomique et a lieu a la creation effective de l'abonnement.
 */
@Injectable()
export class PromoService {
  constructor(@Inject(PrismaService) private prisma: PrismaService) {}

  /** Controle complet d'un code pour une offre donnee, sans rien consommer. */
  async quote(rawCode: string, plan: Pick<Plan, 'id' | 'priceCents' | 'currency' | 'trialDays' | 'periodMonths'>, client: Pick<Prisma.TransactionClient, 'promoCode'> = this.prisma, now = new Date()) {
    const code = normalizeCode(rawCode);
    if (!CODE_RE.test(code)) throw new AppError(404, 'CODE_INCONNU', 'Code promotionnel inconnu.');
    const promo = await client.promoCode.findUnique({ where: { code } });
    if (!promo) throw new AppError(404, 'CODE_INCONNU', 'Code promotionnel inconnu.');
    if (!promo.active) throw new AppError(409, 'CODE_INACTIF', 'Ce code promotionnel n’est pas actif.');
    if ((promo.validFrom && now < promo.validFrom) || (promo.validTo && now > promo.validTo)) throw new AppError(409, 'CODE_EXPIRE', 'Ce code promotionnel n’est pas valable à cette date.');
    if (promo.maxUses != null && promo.usedCount >= promo.maxUses) throw new AppError(409, 'CODE_EPUISE', 'Ce code promotionnel a atteint son nombre maximal d’utilisations.');
    const eligible = (promo.planIds as string[]) ?? [];
    if (eligible.length && !eligible.includes(plan.id)) throw new AppError(409, 'CODE_INCOMPATIBLE', 'Ce code ne s’applique pas à cette offre.');
    if (promo.amountOffCents != null && promo.currency !== plan.currency) throw new AppError(409, 'CODE_INCOMPATIBLE', `Ce code est exprimé en ${promo.currency} : il ne s’applique pas à une offre en ${plan.currency}.`);
    if (plan.periodMonths >= 12 && !promo.allowAnnual) throw new AppError(409, 'CODE_INCOMPATIBLE', 'Ce code ne s’applique pas à la formule annuelle : les deux mois offerts ne se cumulent avec aucune autre remise.');
    // La remise s'exprime PAR MOIS (equivalent mensuel) et ne couvre que les `months` premieres mensualites : sur un trimestre,
    // 50 % sur le premier mois donne 10 + 20 + 20 = 50 DT (precision TND / EUR conservee, jamais negatif).
    const monthlyPrice = Math.round(plan.priceCents / plan.periodMonths);
    const monthly = discountFor(promo, monthlyPrice);
    const covered = Math.min(promo.months, plan.periodMonths);
    const first = Math.min(plan.priceCents, monthly * covered);
    return {
      promo, code, discountCents: monthly, firstPeriodDiscountCents: first, currency: plan.currency as Currency, months: promo.months, periodMonths: plan.periodMonths,
      normalPriceCents: plan.priceCents, discountedPriceCents: plan.priceCents - first, resumePriceCents: plan.priceCents,
      dueDuringTrialCents: 0, trialDays: plan.trialDays,
    };
  }

  /** Consommation ATOMIQUE a la creation de l'abonnement : le quota n'est jamais depasse, meme en cas de derniere utilisation simultanee. */
  async redeem(tx: Tx, promo: PromoCode, merchantId: string, subscriptionId: string) {
    const n = await tx.$executeRaw`UPDATE promo_codes SET used_count = used_count + 1 WHERE id = ${promo.id}::uuid AND active AND (max_uses IS NULL OR used_count < max_uses)`;
    if (n !== 1) throw new AppError(409, 'CODE_EPUISE', 'Ce code promotionnel n’est plus disponible.');
    const mine = await tx.promoRedemption.count({ where: { promoId: promo.id, merchantId } });
    if (mine >= promo.perMerchantLimit) throw new AppError(409, 'CODE_DEJA_UTILISE', 'Ce commerce a déjà utilisé ce code.');
    await tx.promoRedemption.create({ data: { promoId: promo.id, merchantId, subscriptionId } });
    await tx.subscription.update({ where: { id: subscriptionId }, data: { promoCodeId: promo.id } });
  }
}
